// What the "Coming up" emails say (supabase/functions/coming-up/content.ts),
// with the made-up Harper family. Needs esbuild (tests/browser/run.sh installs it).
// Run: node tests/coming-up.test.mjs [dir]   (dir: also save sample emails as .html)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('./browser/.vendor/package.json', import.meta.url));
const { transformSync } = require('esbuild');
const src = readFileSync(new URL('../supabase/functions/coming-up/content.ts', import.meta.url), 'utf8');
const js = transformSync(src, { loader: 'ts', format: 'esm' }).code;
const { comingUp, email } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
// The function itself must at least be valid TypeScript.
transformSync(readFileSync(new URL('../supabase/functions/coming-up/index.ts', import.meta.url), 'utf8'), { loader: 'ts' });

let failed = 0;
const ok = (cond, what) => { if (cond) console.log('ok:', what); else { failed++; console.error('FAIL', what); } };
const seed = JSON.parse(readFileSync(new URL('./browser/fixtures/sample-family.json', import.meta.url)));
const id = (g) => seed.people.find((p) => p.given_name.startsWith(g)).id;
const birthdays = [['Emily', 12, 14], ['Noah', 12, 10], ['Walter', 12, 11], ['Lily', 12, 29], ['Ryan', 1, 3]].map(([g, month, day]) => ({ person_id: id(g), month, day }));
const tree = (details) => ({ people: new Map(seed.people.map((p) => [p.id, p])), details: new Map(details.map((d) => [d.person_id, d])), unions: seed.unions, birthdays });
// As Emily sees it: public details, plus her own branch (here, simply everyone).
const t = tree(seed.person_details);
const all = new Set(seed.people.map((p) => p.id));
const fam = { name: 'The Harpers', site: 'https://app.sjaggi.com/?family=harpers' };

// Monday 7 December 2026: birthdays this week, and the year's milestones (first Monday).
const wk = comingUp(t, false, 'weekly', new Date('2026-12-07T14:00:00Z'), all);
ok(wk.birthdays.map((b) => b.text).join('|') === 'Noah Brooks turns 11', 'weekly: Monday to Sunday (Emily on the 14th is next week), the dead left out');
ok(wk.milestones.includes('Linda Harper turns 70'), "first Monday of the month: this year's milestones too");
ok(comingUp(t, false, 'weekly', new Date('2026-12-14T14:00:00Z'), all).milestones.length === 0, 'later Mondays: birthdays only');
const mo = comingUp(t, false, 'monthly', new Date('2026-12-01T14:00:00Z'), all);
ok(mo.birthdays.length === 3 && mo.birthdays.at(-1).text === 'Lily Carter turns 8', 'monthly: every birthday this month');
const jan = comingUp(t, false, 'monthly', new Date('2027-01-01T14:00:00Z'), all);
ok(jan.birthdays.length === 1 && jan.birthdays[0].text === 'Ryan Carter turns 40', 'a new year');
// Branch-only years are never used for someone who is not an admin.
const hidden = tree(seed.person_details.map((d) => ({ ...d, visibility: d.person_id === id('Noah') || d.person_id === id('Linda') ? 'branch' : d.visibility })));
ok(comingUp(hidden, false, 'weekly', new Date('2026-12-07T14:00:00Z'), new Set([id('Noah')])).birthdays[0].text === 'Noah Brooks turns 11', 'a branch-only year the member may see is used');
const wkH = comingUp(hidden, false, 'weekly', new Date('2026-12-07T14:00:00Z'), new Set());
ok(wkH.birthdays[0].text === 'Noah Brooks' && !wkH.milestones.includes('Linda Harper turns 70'), 'a branch-only birth year is not shown');
ok(comingUp(hidden, true, 'weekly', new Date('2026-12-07T14:00:00Z')).birthdays[0].text === 'Noah Brooks turns 11', 'the admin sees it');
// Wedding anniversaries (day and month): living couples only; years from the marriage year.
const uid = (g) => seed.unions.find((u) => [u.partner_a, u.partner_b].includes(id(g))).id;
const withAnn = { ...t, anniversaries: [{ union_id: uid('Daniel'), month: 12, day: 9 }, { union_id: uid('Walter'), month: 12, day: 8 }] };
const wkA = comingUp(withAnn, false, 'weekly', new Date('2026-12-07T14:00:00Z'), all);
ok(wkA.birthdays.map((b) => b.text).join('|') === '💍 Daniel Brooks and Emily Carter: 17th wedding anniversary|Noah Brooks turns 11' && wkA.anniversaries === 1, 'anniversaries this week, in date order, couples who have died left out');
ok(comingUp({ ...withAnn, details: new Map() }, false, 'weekly', new Date('2026-12-07T14:00:00Z')).birthdays[0].text === '💍 Daniel Brooks and Emily Carter: wedding anniversary', 'no marriage year shown without the couple\'s details');
ok(email(fam, 'Emily', 'weekly', wkA, '#').html.includes('Birthdays and anniversaries this week'), 'the heading names anniversaries too');
const e = email(fam, 'Emily', 'weekly', wk, 'https://app.sjaggi.com/?family=harpers&stop-reminders=x');
ok(e.subject === 'Coming up this week in The Harpers', 'subject');
ok(e.html.includes('Thursday 10 December</strong> · Noah Brooks turns 11') && e.html.includes('Stop these emails'), 'email body and Stop link');
ok(/Stop these emails: https/.test(e.text), 'plain-text copy');
const dir = process.argv[2];
if (dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/weekly.html`, e.html);
  writeFileSync(`${dir}/monthly.html`, email(fam, 'Emily', 'monthly', mo, '#').html);
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('all coming-up email tests passed');
