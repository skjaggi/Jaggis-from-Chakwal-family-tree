// "How are we related?", the mistake checker and the life timeline
// (site/js/kin.js), on the made-up Harper family. Run: node tests/kin.test.mjs
import { readFileSync } from 'node:fs';
import { buildFamily } from '../site/js/model.js';
import { relationBetween, dateChecks, lifeEvents } from '../site/js/kin.js';
let failed = 0;
const ok = (cond, what) => { if (cond) console.log('ok:', what); else { failed++; console.error('FAIL', what); } };
const seed = JSON.parse(readFileSync(new URL('./browser/fixtures/sample-family.json', import.meta.url)));
const make = (s) => buildFamily({ people: s.people.map((p, i) => ({ ...p, _order: i })), details: s.person_details, parentChild: s.parent_child, unions: s.unions });
const fam = make(seed);
const id = (given) => seed.people.find((p) => p.given_name.startsWith(given)).id;
const rel = (a, b) => relationBetween(fam, id(a), id(b));
for (const [a, b] of [['Walter', 'Emily'], ['Emily', 'Walter'], ['Emily', 'Sophia'], ['Emily', 'Ryan'], ['Lily', 'Olivia'], ['Olivia', 'Susan'],
  ['Walter', 'Robert'], ['Robert', 'Dorothy'], ['Daniel', 'Ryan'], ['Daniel', 'Karen'], ['Daniel', 'Megan'], ['Emily', 'Daniel'], ['Mason', 'Noah']]) {
  const r = rel(a, b);
  console.log(`   ${a} → ${b}: ${r?.sentence} | ${r?.back} | path ${r?.path.length}`);
}
ok(rel('Walter', 'Emily').word === 'granddaughter', 'Emily is Walter\'s granddaughter');
ok(rel('Emily', 'Walter').word === 'grandfather', 'Walter is Emily\'s grandfather');
ok(rel('Emily', 'Sophia').word === 'first cousin', 'Emily and Sophia are first cousins');
ok(rel('Emily', 'Ryan').word === 'brother', 'Ryan is Emily\'s brother');
ok(rel('Lily', 'Olivia').word === 'first cousin', 'Lily and Olivia are first cousins');
ok(rel('Olivia', 'Susan').word === 'great-aunt', 'Susan is Olivia\'s great-aunt');
ok(rel('Walter', 'Robert').word === 'son-in-law', 'Robert is Walter\'s son-in-law');
ok(rel('Robert', 'Dorothy').word === 'mother-in-law', 'Dorothy is Robert\'s mother-in-law');
ok(rel('Emily', 'Daniel').word === 'husband', 'Daniel is Emily\'s husband');
ok(rel('Walter', 'Emily').path.length === 3, 'the path goes Walter, Linda, Emily');
ok(rel('Emily', 'Sophia').shared.length === 2, 'cousins share both grandparents');

ok(dateChecks(fam, { thisYear: 2026 }).length === 0, 'the Harper dates have no mistakes');
const bad = structuredClone(seed);
const d = (g) => bad.person_details.find((x) => x.person_id === id(g));
d('Emily').birth_date = '2021'; // after her mother Linda? no: Linda living. Before her own daughter Olivia (2012)
d('Walter').death_date = '1920';
d('Noah').birth_date = '1950';
bad.unions.find((u) => [u.partner_a, u.partner_b].includes(id('Robert'))).start_date = '1962';
const checks = dateChecks(make(bad), { thisYear: 2026 });
checks.forEach((c) => console.log(`   [${c.level}] ${c.text}`));
ok(checks.some((c) => /Walter.*died \(1920\) before being born/.test(c.text)), 'died before born');
ok(checks.some((c) => /Olivia.*born before her mother, Emily/.test(c.text)), 'child born before parent');
ok(checks.some((c) => /Robert Carter would have been 8 when marrying/.test(c.text)), 'married very young');
ok(checks.some((c) => /Linda Harper.*after her father, Walter James Harper, died in 1920/.test(c.text)), 'born after father died');
ok(checks[0].level === 'error', 'errors come first');

const tl = lifeEvents(fam, id('Walter'), { thisYear: 2026 });
tl.forEach((e) => console.log(`   ${e.year} ${e.age ?? ''} ${e.text}`));
ok(tl[0].text.startsWith('Born') && tl.at(-1).text.startsWith('Died'), 'timeline runs from birth to death');
ok(tl.some((e) => /Married Dorothy/.test(e.text) && e.age === 23), 'marriage with age');
ok(tl.some((e) => /Granddaughter Emily/.test(e.text)), 'grandchildren born');
ok(!tl.some((e) => e.year > 2012), 'nothing after his death');
const tlE = lifeEvents(fam, id('Emily'), { thisYear: 2026 });
ok(tlE.some((e) => /Father|Mother/.test(e.text)) === false && tlE.some((e) => /Daughter Olivia/.test(e.text)), 'Emily: children, no parent deaths');
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('all kin tests passed');
// Reminders
import('../site/js/kin.js').then(({ milestones, upcomingBirthdays }) => {
  const m26 = milestones(fam, 2026);
  m26.forEach((x) => console.log(`   [${x.kind}] ${x.text}`));
  const m31 = milestones(fam, 2031);
  ok(m31.some((x) => x.text === 'Walter James Harper would have been 100 (born 1931)'), 'would have been 100');
  ok(milestones(fam, 2004).some((x) => /Walter James Harper and Dorothy Ann Mitchell: 50th wedding anniversary \(married 1954\)/.test(x.text)), '50th anniversary while both living');
  ok(milestones(fam, 2014).some((x) => x.text === '60 years since Walter James Harper and Dorothy Ann Mitchell married (1954)'), 'anniversary after a death');
  ok(milestones(fam, 2021).some((x) => x.text === 'Walter James Harper turns 90') === false, 'no "turns" for someone who has died');
  ok(milestones(fam, 2036).some((x) => x.text === 'Linda Harper turns 80'), 'living person turns 80');
  ok(milestones(fam, 2022).some((x) => x.text === '10 years since Walter James Harper passed away (2012)'), '10 years since passing');
  const bdays = new Map([[id('Emily'), { month: 12, day: 14 }], [id('Noah'), { month: 12, day: 10 }], [id('Walter'), { month: 12, day: 11 }], [id('Lily'), { month: 1, day: 2 }], [id('Ryan'), { month: 2, day: 29 }]]);
  const up = upcomingBirthdays(fam, bdays, new Date(2026, 11, 10));
  ok(up.map((x) => x.id).join() === [id('Noah'), id('Emily')].join(), 'this week: today first, the dead left out, next month left out');
  ok(up[0].inDays === 0 && up[0].turns === 11 && up[1].turns === 42, 'today, and the age they turn');
  ok(upcomingBirthdays(fam, bdays, new Date(2026, 11, 28)).some((x) => x.id === id('Lily') && x.turns === 9), 'a week that runs into the new year');
  ok(upcomingBirthdays(fam, bdays, new Date(2027, 1, 25)).some((x) => x.id === id('Ryan') && x.date.getDate() === 28), '29 February falls on 28 February');
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log('all reminder tests passed');
});
