// "How are we related?", the life timeline on a person's card and the
// Dashboard's "Dates that don't fit", with the made-up Harper family.
// SHOTS_DIR=dir saves previews; HELP_SHOTS=1 retakes the Help pictures.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok:', m) : fail(m));
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/sample-family.json'), 'utf8'));
const idOf = (given) => seed.people.find((p) => p.given_name.startsWith(given)).id;
const HELP = process.env.HELP_SHOTS ? path.join(__dirname, '../../site/img/help') : null;
const SHOTS = process.env.SHOTS_DIR;
// Sample "Coming up" emails, made by the real email code (supabase/functions/coming-up/content.ts).
require('child_process').execFileSync('node', [path.join(__dirname, '../coming-up.test.mjs'), '/tmp/coming-up-emails'], { stdio: 'ignore' });
const SAMPLE = { weekly: fs.readFileSync('/tmp/coming-up-emails/weekly.html', 'utf8'), monthly: fs.readFileSync('/tmp/coming-up-emails/monthly.html', 'utf8') };
const shot = async (pg, name, opts = {}) => {
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name + '.png'), ...opts });
  if (HELP && !/desktop|pick|form|reminder-email-monthly/.test(name)) await pg.screenshot({ path: path.join(HELP, name + '.jpg'), type: 'jpeg', quality: 78, ...opts });
};
// A copy of the Harpers with three years typed wrong, for the mistake checker.
const bad = structuredClone(seed);
const det = (g) => bad.person_details.find((x) => x.person_id === idOf(g));
det('Olivia').birth_date = '1912';          // before her mother Emily (1984)
det('Walter').death_date = '1952';          // before his children were born
bad.unions.find((u) => [u.partner_a, u.partner_b].includes(idOf('Kevin'))).start_date = '1997'; // Kevin 12, Jessica 11

async function open(b, { phone = true, seedUrl = '/data/sample-family.json', hash = '', extra = {}, now = null } = {}) {
  const dev = phone ? { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } };
  const ctx = await b.newContext({ ...dev, deviceScaleFactor: SHOTS || HELP ? 2 : 1 });
  await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
  await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
  await ctx.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: "export const config = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', siteTitle: 'Jaggis of Chakwal', adminName: 'Sunil' };" }));
  await ctx.route('**/data/sample-family.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(seed) }));
  await ctx.route('**/data/sample-family-mistakes.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(bad) }));
  await ctx.addInitScript((s) => {
    Object.assign(window, { __FAKE_ROLE__: 'member', __FAKE_SEED__: s, __FAKE_ME__: 'Emily', __FAKE_CLAIMED__: 1, __FAKE_NAME__: 'Emily Brooks' });
    try { sessionStorage.setItem('claim-welcome', '1'); sessionStorage.setItem('claim-not-in-tree', '1'); localStorage.setItem('tour-done', '1'); } catch { /* the sandboxed sample email frame */ }
  }, seedUrl);
  await ctx.addInitScript((x) => Object.assign(window, x), extra);
  const pg = await ctx.newPage();
  if (now) await pg.clock.setFixedTime(now);
  pg.on('pageerror', (e) => fail('page error: ' + e.message));
  await pg.goto('http://localhost:8765/' + hash);
  await pg.waitForTimeout(900);
  await pg.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.display = 'none'; for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
  return pg;
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch();

  // Person card: the button and the life timeline (Walter: born to died).
  let pg = await open(b, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Walter')}` });
  await pg.waitForSelector('#panel .timeline');
  const tl = await pg.locator('#panel .timeline li').allTextContents();
  ok(tl[0].includes('1931') && tl[0].includes('Born'), 'timeline starts with the birth');
  ok(tl.some((t) => t.includes('Married Dorothy') && t.includes('age 23')), 'marriage with age');
  ok(tl.at(-1).includes('Died'), 'timeline ends with the death');
  ok(await pg.locator('#panel a.related-btn', { hasText: 'How are we related?' }).count() === 1, 'card has How are we related?');
  await pg.locator('#panel .timeline-box').scrollIntoViewIfNeeded();
  await pg.evaluate(() => { const box = document.querySelector('#panel .timeline-box'); box.scrollIntoView({ block: 'start' }); document.querySelector('#panel').scrollTop -= 60; });
  await pg.waitForTimeout(300);
  await shot(pg, 'life-timeline');
  await pg.locator('#panel a.related-btn').click();
  await pg.waitForSelector('.related-sentence');
  ok((await pg.locator('.related-sentence').textContent()).includes("Walter James Harper is Emily Carter's grandfather"), 'from the card: Walter is Emily\'s grandfather');
  await pg.context().close();

  // The page: Olivia and her great-aunt Susan.
  pg = await open(b, { hash: `#/related?a=${idOf('Olivia')}&b=${idOf('Susan')}` });
  await pg.waitForSelector('.related-sentence');
  ok((await pg.locator('.related-sentence').textContent()) === "Susan Harper is Olivia Brooks's great-aunt.", 'great-aunt');
  ok(await pg.locator('.related-chain li').count() === 5, 'five people in the chain');
  ok(await pg.locator('.related-chain li.shared').count() === 1, 'shared ancestor marked');
  await shot(pg, 'related-pick');
  await pg.evaluate(() => { document.querySelector('.related-card').scrollIntoView({ block: 'start' }); window.scrollBy(0, -150); });
  await pg.waitForTimeout(200);
  await shot(pg, 'related');
  // Pick another person with the search box.
  await pg.locator('.related-pick input').nth(1).fill('Daniel');
  await pg.locator('.related-pick .pick-list button', { hasText: 'Daniel Brooks' }).click();
  ok((await pg.locator('.related-sentence').textContent()).includes("Daniel Brooks is Olivia Brooks's father"), 'picking someone else updates the answer');
  await pg.locator('.related-swap').click();
  ok((await pg.locator('.related-sentence').textContent()).includes("Olivia Brooks is Daniel Brooks's daughter"), 'swap');
  await pg.context().close();

  pg = await open(b, { phone: false, hash: `#/related?a=${idOf('Mason')}&b=${idOf('Noah')}` });
  await pg.waitForSelector('.related-sentence');
  ok((await pg.locator('.related-sentence').textContent()).includes('second cousin'), 'second cousins');
  await shot(pg, 'related-desktop');
  await pg.context().close();

  // Dashboard: no mistakes in the real Harpers, three in the copy.
  pg = await open(b, { hash: '#/dashboard' });
  await pg.waitForSelector('.mistakes-card');
  ok((await pg.locator('.mistakes-card').textContent()).includes('No problems found'), 'clean tree: no problems');
  await pg.context().close();
  pg = await open(b, { seedUrl: '/data/sample-family-mistakes.json', hash: '#/dashboard' });
  await pg.waitForSelector('.mistakes li');
  const items = await pg.locator('.mistakes li').allTextContents();
  items.forEach((t) => console.log('   ', t));
  ok(items.some((t) => t.includes('Olivia Brooks (born 1912) was born before her mother')), 'child born before mother');
  ok(items.some((t) => t.includes('more than a year after her father, Walter James Harper, died in 1952')), 'born after father died');
  ok(items.some((t) => t.includes('Kevin Reed would have been 12 when marrying')), 'married very young');
  await pg.evaluate(() => { document.querySelector('.mistakes-card').scrollIntoView({ block: 'start' }); window.scrollBy(0, -150); });
  await pg.waitForTimeout(200);
  await shot(pg, 'dashboard-mistakes');
  await pg.context().close();

  // Coming up: birthdays this week and this year's round numbers (10 Dec 2026).
  const BD = (g, month, day, by = 'u-9') => ({ person_id: idOf(g), month, day, added_by: by });
  const birthdays = [BD('Emily', 12, 14), BD('Noah', 12, 10), BD('Walter', 12, 11), BD('Lily', 3, 2)];
  const uEmily = seed.unions.find((u) => [u.partner_a, u.partner_b].includes(idOf('Emily'))).id;
  pg = await open(b, { hash: '#/dashboard', extra: { __FAKE_BIRTHDAYS__: birthdays, __FAKE_ANNIVERSARIES__: [{ union_id: uEmily, month: 12, day: 12, added_by: 'u-9' }] }, now: new Date('2026-12-10T10:00:00') });
  await pg.waitForSelector('.coming-card');
  const coming = await pg.locator('.coming-card').innerText();
  console.log(coming.split('\n').map((l) => '    ' + l).join('\n'));
  ok(/Today · Noah Brooks turns 11/.test(coming), 'birthday today, with the age');
  ok(/Monday.*14.*Emily Carter turns 42/.test(coming), 'birthday later this week');
  ok(/Saturday.*12.*Carter: 17th wedding anniversary|Saturday.*12.*Brooks: 17th wedding anniversary/.test(coming), 'wedding anniversary this week, with the years married');
  ok(!coming.includes('Walter') || !/Walter James Harper turns/.test(coming), 'no birthdays for someone who has died');
  ok(coming.includes('Linda Harper turns 70') && /next year \(2027\)/i.test(coming), "this year's milestones, and next year's in December");
  await pg.evaluate(() => { document.querySelector('.coming-card').scrollIntoView({ block: 'start' }); });
  await pg.waitForTimeout(200);
  await shot(pg, 'dashboard-coming-up');
  await pg.context().close();

  // The card: add a birthday, see it, and only members see it.
  pg = await open(b, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Sophia')}`, extra: { __FAKE_BIRTHDAYS__: birthdays } });
  await pg.waitForSelector('#panel .birthday-row');
  ok((await pg.locator('#panel .birthday-row').innerText()).includes('No birthday added'), 'card says no birthday yet');
  await pg.locator('#panel .birthday-row button', { hasText: 'Add birthday' }).click();
  await pg.selectOption('dialog select[name=month]', '2');
  await pg.selectOption('dialog select[name=day]', '30');
  await pg.locator('dialog button[type=submit]').click();
  await pg.waitForTimeout(200);
  ok(await pg.locator('dialog select[name=month]').count() === 1, '30 February is refused');
  await pg.selectOption('dialog select[name=day]', '29');
  await shot(pg, 'birthday-form');
  await pg.locator('dialog button[type=submit]').click();
  await pg.waitForTimeout(500);
  ok((await pg.locator('#panel .birthday-row').innerText()).match(/Birthday: (29 February|February 29)/), 'the birthday shows on the card');
  ok(await pg.locator('#panel .birthday-row button', { hasText: 'Change' }).count() === 1, 'whoever added it can change it');
  await pg.locator('#panel .birthday-row').scrollIntoViewIfNeeded();
  await shot(pg, 'birthday-card');
  await pg.locator('#panel button', { hasText: /^Edit$|^Suggest an edit$/ }).first().click();
  await pg.waitForSelector('dialog select[name=bd_month]');
  ok(await pg.locator('dialog [name^=ann_year_]').count() === 0, 'no wedding lines for someone who is not married');
  await pg.context().close();
  pg = await open(b, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Emily')}`, extra: { __FAKE_BIRTHDAYS__: birthdays, __FAKE_ROLE__: 'anon' } });
  await pg.waitForTimeout(400);
  ok(await pg.locator('#panel .birthday-row').count() === 0, 'visitors see no birthdays');
  await pg.context().close();
  // The Edit form: Birthday, and the wedding anniversary (year, month, day) for each marriage.
  pg = await open(b, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Emily')}`, extra: { __FAKE_BIRTHDAYS__: birthdays }, now: new Date('2026-12-10T10:00:00') });
  await pg.waitForSelector('#panel .birthday-row');
  await pg.locator('#panel button', { hasText: /^Edit$/ }).first().click();
  await pg.waitForSelector('dialog select[name=bd_month]');
  const uDaniel = seed.unions.find((u) => [u.partner_a, u.partner_b].includes(idOf('Emily'))).id;
  ok(await pg.evaluate(() => { const y = document.querySelector('dialog input[name=birth_date]').closest('.row3'); return !!y.querySelector('select[name=bd_month]') && !!document.querySelector('dialog input[name=death_date]').closest('.row3').querySelector('select[name=dd_month]'); }), 'year, month and day on one line for birth and death');
  ok(await pg.locator(`dialog input[name=ann_year_${uDaniel}]`).inputValue() === '2009', 'the marriage year is filled in');
  ok(await pg.locator('dialog select[name=bd_month]').inputValue() === '12', "Emily's birthday is filled in");
  await pg.selectOption(`dialog select[name=ann_${uDaniel}_month]`, '12');
  await pg.locator('dialog button[type=submit]').click();
  await pg.waitForTimeout(200);
  ok(await pg.locator('dialog select[name=bd_month]').count() === 1, 'a month without a day is refused');
  await pg.selectOption(`dialog select[name=ann_${uDaniel}_day]`, '12');
  await pg.locator(`dialog input[name=ann_year_${uDaniel}]`).fill('2008');
  await pg.locator('dialog input[name=birth_date]').scrollIntoViewIfNeeded();
  await pg.evaluate(() => document.querySelector('dialog input[name=birth_date]').closest('fieldset').scrollIntoView({ block: 'start' }));
  await pg.waitForTimeout(150);
  await shot(pg, 'edit-birthday-anniversary');
  await pg.locator('dialog button[type=submit]').click();
  await pg.waitForTimeout(600);
  ok(await pg.evaluate((u) => JSON.stringify(window.__db.anniversaries.map((a) => [a.union_id === u, a.month, a.day])), uDaniel) === '[[true,12,12]]', 'the anniversary is saved');
  ok(await pg.evaluate((u) => window.__db.unions.find((x) => x.id === u).start_date, uDaniel) === '2008', 'the marriage year is saved');
  ok((await pg.locator('#panel').innerText()).match(/m\. (12 December|December 12) 2008/), 'the card shows the anniversary');
  await pg.evaluate(() => { location.hash = '#/dashboard'; });
  await pg.waitForSelector('.coming-card');
  ok(/Saturday.*12.*Emily Carter and Daniel Brooks: 18th wedding anniversary|Saturday.*12.*Daniel Brooks and Emily Carter: 18th wedding anniversary/.test(await pg.locator('.coming-card').innerText()), 'the anniversary shows under Coming up');
  await pg.context().close();
  // On a computer the Edit form has two columns (less scrolling).
  pg = await open(b, { phone: false, hash: `#/tree/${idOf('Walter')}?p=${idOf('Emily')}`, extra: { __FAKE_BIRTHDAYS__: birthdays }, now: new Date('2026-12-10T10:00:00') });
  await pg.waitForSelector('#panel .birthday-row');
  await pg.locator('#panel button', { hasText: /^Edit$/ }).first().click();
  await pg.waitForSelector('dialog .form-cols');
  ok(await pg.evaluate(() => { const [a, c] = document.querySelectorAll('dialog .form-col'); return c.getBoundingClientRect().left > a.getBoundingClientRect().right - 5; }), 'two columns side by side on a computer');
  await pg.waitForTimeout(200);
  await shot(pg, 'edit-person-desktop');
  await pg.context().close();
  // Someone who has died can have a birthday too (family history).
  pg = await open(b, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Walter')}`, extra: { __FAKE_BIRTHDAYS__: birthdays } });
  await pg.waitForSelector('#panel .birthday-row');
  ok((await pg.locator('#panel .birthday-row').innerText()).match(/Birthday: (11 December|December 11)/), 'a birthday shows for someone who has died');
  await pg.locator('#panel button', { hasText: /^Edit$|^Suggest an edit$/ }).first().click();
  await pg.waitForSelector('dialog select[name=dd_month]');
  ok(await pg.locator('dialog [name^=ann_year_]').count() === 1, 'one wedding line for Walter, who was married once');
  await pg.selectOption('dialog select[name=dd_month]', '3');
  await pg.selectOption('dialog select[name=dd_day]', '14');
  await pg.locator('dialog button[type=submit]').click();
  await pg.waitForTimeout(600);
  ok((await pg.locator('#panel .birthday-row').innerText()).match(/Died on: (14 March|March 14)/), 'the day of death is saved and shows on the card');
  await pg.context().close();
  // Reminder emails: from the Coming up card, with a sample, saved; and the Stop link.
  pg = await open(b, { hash: '#/dashboard', extra: { __FAKE_BIRTHDAYS__: birthdays, __FAKE_COMING_UP__: SAMPLE } });
  await pg.locator('.coming-card button', { hasText: 'Get these by email' }).click();
  await pg.waitForSelector('dialog .reminder-opts');
  ok(await pg.locator('dialog input[value=off]').isChecked(), 'reminder emails are off until the member turns them on');
  await pg.locator('dialog input[value=weekly]').check();
  await pg.locator('dialog button', { hasText: 'Show me a sample' }).click();
  await pg.waitForSelector('dialog .email-sample iframe');
  ok((await pg.locator('dialog .email-sample').innerText()).includes('Coming up this week in the Jaggi family'), 'the sample email shows');
  await pg.waitForTimeout(300);
  await shot(pg, 'reminder-emails');
  await pg.locator('dialog button[type=submit]').click();
  await pg.waitForTimeout(300);
  ok(await pg.evaluate(() => window.__db.reminder_emails.map((r) => r.frequency).join()) === 'weekly', 'the weekly choice is saved');
  await pg.waitForSelector('.coming-card .reminder-on');
  ok((await pg.locator('.coming-card .reminder-on').innerText()).includes('You get these by email every Monday'), 'the card says the member is signed up');
  await pg.locator('.coming-card .reminder-on').scrollIntoViewIfNeeded();
  await shot(pg, 'reminder-emails-on');
  await pg.locator('.coming-card button', { hasText: 'Change' }).click();
  await pg.waitForSelector('dialog .reminder-opts');
  ok((await pg.locator('dialog .reminder-on').innerText()).includes('You are signed up'), 'the form says the member is signed up');
  ok(await pg.locator('dialog input[value=weekly]').isChecked(), 'the form opens on the saved choice');
  await pg.keyboard.press('Escape');
  await pg.locator('.coming-card button', { hasText: 'Turn off emails' }).click();
  await pg.waitForSelector('.coming-card button:has-text("Get these by email")');
  ok(await pg.evaluate(() => window.__db.reminder_emails.length) === 0, 'one tap turns the emails off');
  await pg.context().close();
  // The email itself, as a family member gets it.
  pg = await (await b.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: SHOTS || HELP ? 2 : 1 })).newPage();
  await pg.setContent(`<body style="margin:16px">${SAMPLE.weekly}</body>`);
  await shot(pg, 'reminder-email-weekly');
  await pg.setContent(`<body style="margin:16px">${SAMPLE.monthly}</body>`);
  await shot(pg, 'reminder-email-monthly');
  await pg.context().close();
  pg = await open(b, { hash: '#/dashboard', extra: { __FAKE_NO_BIRTHDAYS__: 1 } });
  await pg.waitForSelector('.coming-card');
  ok(!(await pg.locator('.coming-card').innerText()).includes('Birthdays this week'), 'before the database change: no birthdays, the rest still works');
  await pg.context().close();
  await b.close();
})();
