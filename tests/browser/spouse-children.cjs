// A husband or wife added after the children (Sunil, 11 Dec 2026): the Add
// spouse form offers "Also a parent of" with those children ticked, and the
// Dashboard lists children linked to one parent although that parent is married.
// SHOTS_DIR=dir saves previews; HELP_SHOTS=1 retakes the Help pictures.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok:', m) : fail(m));
const base = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/sample-family.json'), 'utf8'));
const idOf = (given) => base.people.find((p) => p.given_name.startsWith(given)).id;
const HELP = process.env.HELP_SHOTS ? path.join(__dirname, '../../site/img/help') : null;
const SHOTS = process.env.SHOTS_DIR;
const shot = async (pg, name, opts = {}) => {
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name + '.png'), ...opts });
  if (HELP && !/desktop/.test(name)) await pg.screenshot({ path: path.join(HELP, name + '.jpg'), type: 'jpeg', quality: 78, ...opts });
};
// Version A: Megan Foster was never added; Lily is linked to Ryan only.
const noMegan = structuredClone(base);
noMegan.people = noMegan.people.filter((p) => p.id !== idOf('Megan'));
noMegan.person_details = noMegan.person_details.filter((d) => d.person_id !== idOf('Megan'));
noMegan.parent_child = noMegan.parent_child.filter((l) => l.parent_id !== idOf('Megan'));
noMegan.unions = noMegan.unions.filter((u) => ![u.partner_a, u.partner_b].includes(idOf('Megan')));
// Version B: Megan is Ryan's wife but not linked to Lily; Daniel not linked to Olivia and Noah.
const gaps = structuredClone(base);
gaps.parent_child = gaps.parent_child.filter((l) => !(l.parent_id === idOf('Megan') || l.parent_id === idOf('Daniel')));

async function open(b, seed, { phone = true, hash = '' } = {}) {
  const dev = phone ? { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } };
  const ctx = await b.newContext({ ...dev, deviceScaleFactor: SHOTS || HELP ? 2 : 1 });
  await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
  await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
  await ctx.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: "export const config = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', siteTitle: 'Jaggis of Chakwal', adminName: 'Sunil' };" }));
  await ctx.route('**/data/test-family.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(seed) }));
  await ctx.addInitScript(() => {
    Object.assign(window, { __FAKE_ROLE__: 'owner', __FAKE_SEED__: '/data/test-family.json', __FAKE_ME__: 'Ryan', __FAKE_CLAIMED__: 1, __FAKE_NAME__: 'Ryan Carter' });
    sessionStorage.setItem('claim-welcome', '1'); sessionStorage.setItem('claim-not-in-tree', '1'); localStorage.setItem('tour-done', '1');
  });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => fail('page error: ' + e.message));
  await pg.goto('http://localhost:8765/' + hash);
  await pg.waitForTimeout(900);
  await pg.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.display = 'none'; for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
  return pg;
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch();

  // 1. Add spouse to Ryan, whose daughter Lily has no other parent yet.
  let pg = await open(b, noMegan, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Ryan')}` });
  await pg.click('#panel .add-row button:has-text("Spouse")');
  await pg.waitForSelector('dialog .also-children');
  const boxes = pg.locator('dialog input[name=also_child]');
  ok(await boxes.count() === 1 && await boxes.first().isChecked(), 'Add spouse offers Lily, ticked');
  ok(/Lily Carter/.test(await pg.locator('dialog .also-children').textContent()), 'the child is named');
  await pg.fill('dialog input[name=given_name]', 'Megan');
  await pg.fill('dialog input[name=surname]', 'Foster');
  await pg.selectOption('dialog select[name=gender]', 'female');
  await pg.selectOption('dialog select[name=is_living]', 'true');
  await pg.locator('dialog .also-children').scrollIntoViewIfNeeded();
  await shot(pg, 'spouse-also-parent');
  await pg.click('dialog button[type=submit]');
  await pg.waitForFunction(() => window.__db.change_requests.some((r) => r.kind === 'add_link' && r.payload.type === 'parent_child'), null, { timeout: 5000 });
  const link = await pg.evaluate(() => window.__db.change_requests.find((r) => r.kind === 'add_link' && r.payload.type === 'parent_child').payload);
  const megan = await pg.evaluate(() => window.__db.people.find((p) => p.given_name === 'Megan').id);
  ok(link.parent_id === megan && link.child_id === idOf('Lily'), 'the new wife is linked as Lily\'s parent');

  // 1b. Unticked: no link.
  pg = await open(b, noMegan, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Ryan')}` });
  await pg.click('#panel .add-row button:has-text("Spouse")');
  await pg.waitForSelector('dialog .also-children');
  await pg.locator('dialog input[name=also_child]').uncheck();
  await pg.fill('dialog input[name=given_name]', 'Step');
  await pg.selectOption('dialog select[name=gender]', 'female');
  await pg.selectOption('dialog select[name=is_living]', 'true');
  await pg.click('dialog button[type=submit]');
  await pg.waitForFunction(() => window.__db.change_requests.some((r) => r.kind === 'add_person'), null, { timeout: 5000 });
  await pg.waitForTimeout(400);
  ok(!(await pg.evaluate(() => window.__db.change_requests.some((r) => r.kind === 'add_link' && r.payload.type === 'parent_child'))), 'an unticked child (a stepchild) is not linked');

  // 1c. Someone whose children already have two parents: nothing offered.
  pg = await open(b, base, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Walter')}` });
  await pg.click('#panel .add-row button:has-text("Spouse")');
  await pg.waitForSelector('dialog form');
  ok(await pg.locator('dialog .also-children').count() === 0, 'children with both parents are not offered');

  // 2. Dashboard: the gaps are listed, with a button to link each.
  pg = await open(b, gaps, { hash: '#/dashboard' });
  const row = pg.locator('.row-toggle[data-key=one-parent]');
  ok(await row.count() === 1, 'Dashboard has the one-parent row');
  const n = await pg.locator('tr', { has: row }).locator('td.num').textContent();
  ok(n.trim() === '3', `3 children listed (Lily, Olivia, Noah), got ${n.trim()}`);
  await row.click();
  await pg.locator('ul.one-parent').scrollIntoViewIfNeeded();
  await shot(pg, 'dashboard-one-parent');
  const btn = pg.locator('ul.one-parent li', { hasText: 'Lily' }).locator('button', { hasText: 'Add Megan Foster as parent' });
  ok(await btn.count() === 1, 'Lily has "Add Megan Foster as parent"');
  await btn.click();
  await pg.waitForTimeout(700);
  // On this site a branch admin's links go to the admin for approval.
  ok(await pg.evaluate(([m, l]) => window.__db.change_requests.some((r) => r.kind === 'add_link' && r.payload.parent_id === m && r.payload.child_id === l), [idOf('Megan'), idOf('Lily')]), 'the link is sent');

  // Harpers as they are: nothing to fix.
  pg = await open(b, base, { phone: false, hash: '#/dashboard' });
  const n3 = await pg.locator('tr', { has: pg.locator('td', { hasText: 'Only one parent linked' }) }).locator('td.num').textContent();
  ok(n3.trim() === '0', 'the full Harper family has none');
  await b.close();
})();
