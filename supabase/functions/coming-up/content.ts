// What a "Coming up" email says (used by index.ts, and by the tests to make
// sample emails). No network and no imports, so it runs anywhere.
export type Fam = { name: string; site: string };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LIVING_AGES = new Set([18, 21, 25, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90, 95]);
const ANNIVERSARIES = new Set([10, 20, 25, 30, 40, 50, 60, 65, 70, 75]);
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const yearOf = (v: unknown) => { const m = String(v ?? '').match(/\d{4}/); return m ? Number(m[0]) : null; };
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

export type Tree = {
  people: Map<string, any>; details: Map<string, any>; unions: any[]; birthdays: any[]; anniversaries?: any[];
};

const name = (t: Tree, id: string) => { const p = t.people.get(id); return [p?.given_name, p?.surname].filter(Boolean).join(' '); };

// What one receiver may see, and what is coming up for them.
// seen: whose branch-only details this receiver may see (admins: everyone).
export function comingUp(t: Tree, admin: boolean, kind: 'weekly' | 'monthly', today: Date, seen: Set<string> = new Set()) {
  const det = (id: string) => { const d = t.details.get(id); return d && (admin || d.visibility === 'public' || seen.has(id)) ? d : null; };
  const alive = (id: string) => t.people.get(id)?.is_living !== false && !yearOf(det(id)?.death_date);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const end = kind === 'weekly' ? new Date(start.getTime() + 7 * 864e5) : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const from = kind === 'weekly' ? start : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));

  const birthdays: { date: Date; text: string }[] = [];
  for (const bd of t.birthdays) {
    if (!t.people.has(bd.person_id) || !alive(bd.person_id)) continue;
    for (const y of [from.getUTCFullYear(), from.getUTCFullYear() + 1]) {
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      const date = new Date(Date.UTC(y, bd.month - 1, bd.month === 2 && bd.day === 29 && !leap ? 28 : bd.day));
      if (date >= from && date < end) {
        const b = yearOf(det(bd.person_id)?.birth_date);
        birthdays.push({ date, text: `${name(t, bd.person_id)}${b ? ` turns ${y - b}` : ''}` });
      }
    }
  }
  // Wedding anniversaries (day and month, members only) of couples who are
  // both living and still together. The year comes from the marriage year,
  // shown only when the receiver may see both partners' details.
  let anniversaries = 0;
  const unionById = new Map(t.unions.map((u) => [u.id, u]));
  for (const an of t.anniversaries || []) {
    const u = unionById.get(an.union_id);
    if (!u || ['divorced', 'separated', 'widowed'].includes(u.status) || !alive(u.partner_a) || !alive(u.partner_b)) continue;
    const m = admin || (det(u.partner_a) && det(u.partner_b)) ? yearOf(u.start_date) : null;
    for (const y of [from.getUTCFullYear(), from.getUTCFullYear() + 1]) {
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      const date = new Date(Date.UTC(y, an.month - 1, an.month === 2 && an.day === 29 && !leap ? 28 : an.day));
      if (date >= from && date < end) {
        anniversaries++;
        birthdays.push({ date, text: `💍 ${name(t, u.partner_a)} and ${name(t, u.partner_b)}: ${m && y > m ? `${ordinal(y - m)} wedding anniversary` : 'wedding anniversary'}` });
      }
    }
  }
  birthdays.sort((a, b) => a.date.getTime() - b.date.getTime() || a.text.localeCompare(b.text));

  // This year's round numbers: in every monthly email, and in the weekly
  // email of the first Monday of the month.
  const year = start.getUTCFullYear();
  const milestones: string[] = [];
  if (kind === 'monthly' || start.getUTCDate() <= 7) {
    for (const p of t.people.values()) {
      const b = yearOf(det(p.id)?.birth_date);
      const d = yearOf(det(p.id)?.death_date);
      if (b && b <= year) {
        const n = year - b;
        if (p.is_living === true && !d && (LIVING_AGES.has(n) || n >= 100)) milestones.push(`${name(t, p.id)} turns ${n}`);
        else if ((p.is_living === false || d) && n >= 100 && n % 25 === 0) milestones.push(`${name(t, p.id)} would have been ${n} (born ${b})`);
      }
      if (d && d < year && (year - d === 10 || (year - d >= 25 && (year - d) % 25 === 0))) milestones.push(`${year - d} years since ${name(t, p.id)} passed away (${d})`);
    }
    for (const u of t.unions) {
      const m = yearOf(u.start_date);
      if (!m || ['divorced', 'separated'].includes(u.status) || !ANNIVERSARIES.has(year - m)) continue;
      if (!admin && !(det(u.partner_a) && det(u.partner_b))) continue; // marriage years follow the couple's details
      const together = alive(u.partner_a) && alive(u.partner_b);
      milestones.push(together ? `${name(t, u.partner_a)} and ${name(t, u.partner_b)}: ${ordinal(year - m)} wedding anniversary (married ${m})`
        : `${year - m} years since ${name(t, u.partner_a)} and ${name(t, u.partner_b)} married (${m})`);
    }
  }
  return { birthdays, anniversaries, milestones, year, from, end };
}

export function email(fam: Fam, who: string, kind: 'weekly' | 'monthly', c: ReturnType<typeof comingUp>, stopUrl: string) {
  const SITE = fam.site;
  const when = (d: Date) => kind === 'weekly' ? `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  const subject = kind === 'weekly' ? `Coming up this week in ${fam.name}` : `Coming up in ${MONTHS[c.from.getUTCMonth()]} in ${fam.name}`;
  const li = (s: string) => `<li style="margin:0 0 6px">${s}</li>`;
  const bdWords = c.anniversaries ? (c.anniversaries === c.birthdays.length ? 'Anniversaries' : 'Birthdays and anniversaries') : 'Birthdays';
  const bdTitle = kind === 'weekly' ? `${bdWords} this week` : `${bdWords} in ${MONTHS[c.from.getUTCMonth()]}`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1e2a24;max-width:560px">
<p style="margin:0 0 14px">Dear ${esc(who)},</p>
<p style="margin:0 0 14px">Here is what is coming up in the family.</p>
${c.birthdays.length ? `<h3 style="font-size:16px;margin:18px 0 8px">🎂 ${bdTitle}</h3><ul style="padding-left:20px;margin:0">${c.birthdays.map((b) => li(`<strong>${esc(when(b.date))}</strong> · ${esc(b.text)}`)).join('')}</ul>` : ''}
${c.milestones.length ? `<h3 style="font-size:16px;margin:18px 0 8px">🗓 This year (${c.year})</h3><ul style="padding-left:20px;margin:0">${c.milestones.map((m) => li(esc(m))).join('')}</ul>` : ''}
<p style="margin:20px 0"><a href="${SITE}#/dashboard" style="background:#17706b;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:bold;display:inline-block">Open the family tree</a></p>
<p style="color:#5b6b61;font-size:12px;margin-top:24px;border-top:1px solid #cdd9cb;padding-top:10px">${esc(fam.name)} · ${SITE}<br>
You asked for this ${kind === 'weekly' ? 'weekly' : 'monthly'} email under My account › Reminder emails. <a href="${stopUrl}" style="color:#5b6b61">Stop these emails</a>.</p>
</div>`;
  const text = [`Dear ${who},`, '', 'Here is what is coming up in the family.',
    ...(c.birthdays.length ? ['', `${bdTitle}:`, ...c.birthdays.map((b) => `- ${when(b.date)}: ${b.text}`)] : []),
    ...(c.milestones.length ? ['', `This year (${c.year}):`, ...c.milestones.map((m) => `- ${m}`)] : []),
    '', `Open the family tree: ${SITE}#/dashboard`, '', `Stop these emails: ${stopUrl}`].join('\n');
  return { subject, html, text };
}

