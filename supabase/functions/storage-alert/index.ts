// Storage warning email for the site owner (Sunil, 29 Nov 2026).
//
// Two ways in:
//  - the daily schedule (pg_cron), which sends the header x-cron-key with a
//    key kept in the database (public.app_secrets). It emails the owner when
//    files or the database pass 80% of the free plan, once per month each;
//  - the owner, signed in, pressing "Email me these numbers now" on the
//    Storage page. That always sends, so the owner can check it works.
// Everyone else is refused, admins included.
//
// Secret (Supabase → Edge Functions → Secrets): GMAIL_APP_PASSWORD, the same
// one the other emails use. Deployed with verify_jwt off because it checks the
// caller itself. Kept in one file (no shared imports) so it can be pasted into
// the Supabase dashboard editor as it is.
import { createClient } from 'npm:@supabase/supabase-js@2.89.0';
import nodemailer from 'npm:nodemailer@6.9.16';

const SENDER = 'helloquantumnexus@gmail.com';
const SENDER_NAME = 'Jaggi family tree';
const SITE = 'https://familytree.sjaggi.com/';
const ORIGINS = ['https://familytree.sjaggi.com', 'https://skjaggi.github.io', 'http://localhost:8765'];
const WARN_AT = 80;

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : `${(b / 1024 ** 2).toFixed(1)} MB`);
const pct = (used: number, limit: number) => Math.round((used / limit) * 100);

Deno.serve(async (req) => {
  const headers = { ...cors(req), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Who is asking: the schedule, or the signed-in owner?
  let byHand = false;
  const cronKey = req.headers.get('x-cron-key');
  if (cronKey) {
    const { data: ok } = await db.rpc('check_app_secret', { n: 'storage_alert_key', v: cronKey });
    if (!ok) return reply(403, { error: 'Wrong key.' });
  } else {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: who } = await db.auth.getUser(jwt);
    if (!who?.user) return reply(401, { error: 'Please sign in first.' });
    const { data: mine } = await db.from('site_owners').select('user_id').eq('user_id', who.user.id).maybeSingle();
    if (!mine) return reply(403, { error: 'Only the site owner can do this.' });
    byHand = true;
  }

  const { data: owners } = await db.from('site_owners').select('user_id');
  const to: string[] = [];
  for (const o of owners || []) {
    const { data } = await db.auth.admin.getUserById(o.user_id);
    if (data?.user?.email) to.push(data.user.email);
  }
  if (!to.length) return reply(400, { error: 'No owner email address found.' });

  const { data: r, error } = await db.rpc('_storage_report');
  if (error || !r) return reply(500, { error: 'Could not read the storage numbers.' });
  const measures = [
    { id: 'files', name: 'Photos and files', used: Number(r.files_bytes), limit: Number(r.files_limit) },
    { id: 'database', name: 'Database', used: Number(r.db_bytes), limit: Number(r.db_limit) },
  ].map((m) => ({ ...m, percent: pct(m.used, m.limit) }));

  // The schedule only writes when something passed 80% and has not been
  // reported yet this month.
  const month = new Date().toISOString().slice(0, 7);
  let over = measures.filter((m) => m.percent >= WARN_AT);
  if (!byHand) {
    if (!over.length) return reply(200, { sent: false, reason: 'below 80%' });
    const { data: done } = await db.from('storage_alerts').select('measure').eq('month', month);
    const already = new Set((done || []).map((d: any) => d.measure));
    over = over.filter((m) => !already.has(m.id));
    if (!over.length) return reply(200, { sent: false, reason: 'already sent this month' });
  }

  const pass = Deno.env.get('GMAIL_APP_PASSWORD');
  if (!pass) return reply(503, { error: 'not_configured' });
  const colour = (p: number) => (p >= 90 ? '#b3261e' : p >= 70 ? '#a06a00' : '#1f5a2a');
  const rows = measures.map((m) => `<tr><td style="padding:6px 12px 6px 0">${m.name}</td>
    <td style="padding:6px 12px 6px 0">${mb(m.used)} of ${mb(m.limit)}</td>
    <td style="padding:6px 0;font-weight:700;color:${colour(m.percent)}">${m.percent}%</td></tr>`).join('');
  const lead = over.length
    ? `<p><b>${over.map((m) => m.name).join(' and ')} ${over.length > 1 ? 'have' : 'has'} passed ${WARN_AT}%</b> of the free plan on the family tree site.</p>`
    : '<p>Here are the family tree site\'s storage numbers, as you asked. Nothing is near the limit.</p>';
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1e2a24;max-width:560px">
    ${lead}
    <table style="border-collapse:collapse;margin:8px 0 14px">${rows}</table>
    <p>Downloads per month are on Supabase's Usage page: <a href="https://supabase.com/dashboard/org/_/usage">supabase.com usage</a>.</p>
    <p><a href="${SITE}#/storage">Open the Storage page</a> to see the biggest files. Only you can see it.</p>
  </div>`;
  try {
    const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: SENDER, pass } });
    await mail.sendMail({
      from: `"${SENDER_NAME}" <${SENDER}>`,
      to: to.join(', '),
      subject: over.length ? `${SENDER_NAME}: storage is ${Math.max(...over.map((m) => m.percent))}% full` : `${SENDER_NAME}: storage numbers`,
      html,
    });
  } catch (e) {
    return reply(502, { error: `The email could not be sent: ${(e as Error).message}` });
  }
  if (!byHand) await db.from('storage_alerts').insert(over.map((m) => ({ measure: m.id, month, percent: m.percent })));
  return reply(200, { sent: true, to });
});
