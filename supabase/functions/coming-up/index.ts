// "Coming up" emails (Sunil, 10 Dec 2026). A family member can ask, under
// My account › Reminder emails, for an email every Monday (birthdays and
// anniversaries in the coming week) or on the 1st of each month (those of
// that month and this year's round-number birthdays, anniversaries and
// remembrance years).
//
// Called three ways (deployed with verify_jwt off; it checks each caller):
//  - the daily run (pg_cron, header x-cron-key = app_secrets 'reminders_key'):
//    emails everyone who is due today, once a day at most;
//  - a signed-in member, { preview: 'weekly' | 'monthly' }: returns their
//    email as it would look today, so they see it before turning it on;
//  - anyone with a "Stop these emails" link, { stop: <token> }: turns it off.
//
// Privacy: birthdays (day and month) are for family members, and every
// receiver is a member. Birth, death and marriage years are used only where
// that member could read them on the site (public details, their own
// branch, everything for an admin): visible_people_for() in the database.
// Secret: GMAIL_APP_PASSWORD (as send-invite and weekly-summary).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.89.0';
import nodemailer from 'npm:nodemailer@6.9.16';
import { FAMILY } from '../_shared/family.ts';
import { comingUp, email, type Tree } from './content.ts';

const SENDER = 'helloquantumnexus@gmail.com';
const FAM = { name: 'the Jaggi family', site: FAMILY.site };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': FAMILY.origins.includes(origin) ? origin : FAMILY.origins[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

async function loadTree(db: SupabaseClient): Promise<Tree> {
  const [p, d, u, b, a] = await Promise.all([
    db.from('people').select('id, given_name, surname, gender, is_living'),
    db.from('person_details').select('person_id, visibility, birth_date, death_date'),
    db.from('unions').select('id, partner_a, partner_b, status, start_date'),
    db.from('birthdays').select('person_id, month, day'),
    db.from('anniversaries').select('union_id, month, day'),
  ]);
  return {
    people: new Map((p.data || []).map((x: any) => [x.id, x])),
    details: new Map((d.data || []).map((x: any) => [x.person_id, x])),
    unions: u.data || [],
    birthdays: b.data || [],
    anniversaries: a.error ? [] : a.data || [],
  };
}

async function seenBy(db: SupabaseClient, userId: string, admin: boolean) {
  if (admin) return new Set<string>();
  const { data } = await db.rpc('visible_people_for', { u: userId });
  return new Set<string>((data || []).map((r: any) => (typeof r === 'string' ? r : Object.values(r)[0]) as string));
}

const firstName = (profile: any) => (profile?.display_name || '').trim().split(/\s+/)[0] || 'family member';
const stopLink = (token: string) => `${FAMILY.site}?stop-reminders=${token}`;

// The daily run: weekly emails go on Mondays, monthly ones on the 1st.
async function dailyRun(db: SupabaseClient, today: Date) {
  const isMonday = today.getUTCDay() === 1;
  const isFirst = today.getUTCDate() === 1;
  if (!isMonday && !isFirst) return { sent: 0, skipped: 0, failed: 0 };
  const due = [...(isMonday ? ['weekly'] : []), ...(isFirst ? ['monthly'] : [])];
  const day = today.toISOString().slice(0, 10);
  const { data: rows } = await db.from('reminder_emails').select('user_id, frequency, token, last_sent').in('frequency', due);
  const todo = (rows || []).filter((r: any) => r.last_sent !== day);
  if (!todo.length) return { sent: 0, skipped: 0, failed: 0 };
  const pass = Deno.env.get('GMAIL_APP_PASSWORD');
  if (!pass) throw new Error('GMAIL_APP_PASSWORD is not set');
  const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: SENDER, pass } });
  const tree = await loadTree(db);
  const { data: removed } = await db.from('removed_members').select('email');
  const gone = new Set((removed || []).map((r: any) => String(r.email).toLowerCase()));
  let sent = 0, skipped = 0, failed = 0;
  for (const r of todo) {
    // Still a member (removed members are not emailed).
    const { data: profile } = await db.from('profiles').select('id, email, display_name, role').eq('id', r.user_id).maybeSingle();
    if (!profile?.email || gone.has(profile.email.toLowerCase())) { skipped++; continue; }
    const admin = profile.role === 'admin';
    const c = comingUp(tree, admin, r.frequency, today, await seenBy(db, r.user_id, admin));
    await db.from('reminder_emails').update({ last_sent: day }).eq('user_id', r.user_id);
    if (!c.birthdays.length && !c.milestones.length) { skipped++; continue; } // nothing to say: no email
    const e = email(FAM, firstName(profile), r.frequency, c, stopLink(r.token));
    try {
      await mail.sendMail({ from: `"${FAMILY.senderName}" <${SENDER}>`, to: profile.email, subject: e.subject, html: e.html, text: e.text,
        headers: { 'List-Unsubscribe': `<${stopLink(r.token)}>` } });
      sent++;
    } catch (err) { console.error('coming-up email', (err as Error).message); failed++; }
    await sleep(300);
  }
  return { sent, skipped, failed };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const body = await req.json().catch(() => ({}));

  const cronKey = req.headers.get('x-cron-key');
  if (cronKey) {
    const { data: ok } = await db.rpc('check_app_secret', { n: 'reminders_key', v: cronKey });
    if (!ok) return reply(403, { error: 'Wrong key.' });
    try { return reply(200, await dailyRun(db, body?.today ? new Date(body.today) : new Date())); }
    catch (e) { return reply(500, { error: (e as Error).message }); }
  }

  // "Stop these emails": the token alone is enough, no sign-in.
  if (body?.stop) {
    const token = String(body.stop);
    if (!/^[0-9a-f-]{36}$/i.test(token)) return reply(400, { error: 'That link is not complete.' });
    const { data } = await db.from('reminder_emails').delete().eq('token', token).select('user_id');
    return reply(200, { stopped: !!data?.length });
  }

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = await db.auth.getUser(jwt);
  if (!who?.user) return reply(401, { error: 'Please sign in first.' });
  const { data: profile } = await db.from('profiles').select('id, email, display_name, role').eq('id', who.user.id).maybeSingle();
  if (!profile) return reply(401, { error: 'Please sign in first.' });
  const kind = body?.preview === 'monthly' ? 'monthly' : 'weekly';
  const admin = profile.role === 'admin';
  const c = comingUp(await loadTree(db), admin, kind, new Date(), await seenBy(db, who.user.id, admin));
  const e = email(FAM, firstName(profile), kind, c, stopLink('00000000-0000-0000-0000-000000000000'));
  return reply(200, { subject: e.subject, html: e.html, empty: !c.birthdays.length && !c.milestones.length });
});
