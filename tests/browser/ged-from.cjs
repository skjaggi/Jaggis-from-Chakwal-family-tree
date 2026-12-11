// "Family file from here": a GEDCOM file of one person and everyone below
// them, from the person card and the Export page, with the made-up Harpers.
// SHOTS_DIR=dir saves previews; HELP_SHOTS=1 retakes the Help picture.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok:', m) : fail(m));
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/sample-family.json'), 'utf8'));
const idOf = (given) => seed.people.find((p) => p.given_name.startsWith(given)).id;
const HELP = process.env.HELP_SHOTS ? path.join(__dirname, '../../site/img/help') : null;
const SHOTS = process.env.SHOTS_DIR;
const shot = async (pg, name, opts = {}) => {
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name + '.png'), ...opts });
  if (HELP && name === 'ged-from') await pg.screenshot({ path: path.join(HELP, name + '.jpg'), type: 'jpeg', quality: 78, ...opts });
};

async function open(b, { phone = true, hash = '' } = {}) {
  const dev = phone ? { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } };
  const ctx = await b.newContext({ ...dev, deviceScaleFactor: SHOTS || HELP ? 2 : 1, acceptDownloads: true });
  await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
  await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
  await ctx.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: "export const config = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', siteTitle: 'Jaggis of Chakwal', adminName: 'Sunil' };" }));
  await ctx.route('**/data/sample-family.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(seed) }));
  await ctx.addInitScript(() => {
    Object.assign(window, { __FAKE_ROLE__: 'member', __FAKE_SEED__: '/data/sample-family.json', __FAKE_ME__: 'Emily', __FAKE_CLAIMED__: 1, __FAKE_NAME__: 'Emily Brooks' });
    sessionStorage.setItem('claim-welcome', '1'); sessionStorage.setItem('claim-not-in-tree', '1'); localStorage.setItem('tour-done', '1');
  });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => fail('page error: ' + e.message));
  await pg.goto('http://localhost:8765/' + hash);
  await pg.waitForTimeout(900);
  await pg.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.display = 'none'; for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
  return pg;
}

const names = (ged) => [...ged.matchAll(/^1 NAME (.*)$/gm)].map((m) => m[1].replace(/\//g, '').trim()).sort();
const save = async (pg) => {
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.locator('.ged-card button', { hasText: 'Download .ged file' }).click()]);
  return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), 'utf8') };
};

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch();

  // The person card button opens the Export page with that person picked.
  let pg = await open(b, { hash: `#/tree/${idOf('Walter')}?p=${idOf('Linda')}` });
  const btn = pg.locator('#panel a.ged-from-btn');
  ok(await btn.count() === 1, 'Linda\'s card has "Family file from here"');
  await btn.scrollIntoViewIfNeeded();
  await shot(pg, 'ged-from-card');
  await btn.click();
  await pg.waitForSelector('.ged-card');
  ok(await pg.locator('#ged-from').inputValue() === idOf('Linda'), 'Export page opens with Linda picked');
  ok(await pg.locator('.ged-card input[value=from]').isChecked(), '"One person and everyone below them" is chosen');
  ok(/^9 people: Linda/.test(await pg.locator('.ged-count').textContent()), 'count says 9 people from Linda');
  await pg.locator('.ged-card').scrollIntoViewIfNeeded();
  await shot(pg, 'ged-from');
  let f = await save(pg);
  const want = ['Linda Harper', 'Robert Carter', 'Emily Carter', 'Ryan Carter', 'Daniel Brooks', 'Olivia Brooks', 'Noah Brooks', 'Megan Foster', 'Lily Carter'].sort();
  ok(JSON.stringify(names(f.text)) === JSON.stringify(want), `file has Linda, her descendants and their spouses (got ${names(f.text).join(', ')})`);
  ok(!names(f.text).some((n) => /Walter|Dorothy|Susan/.test(n)), 'her parents and sister are left out');
  ok(/-from-Linda-Harper-\d{4}-\d{2}-\d{2}\.ged$/.test(f.name), `file name names the person (${f.name})`);
  const linda = f.text.split(/\r\n0 /).find((r) => r.includes('NAME Linda'));
  ok(!/FAMC/.test(linda), 'Linda has no parents family in the file');
  ok((f.text.match(/ FAM\r\n/g) || []).length === 3, 'three families: Linda+Robert, Emily+Daniel, Ryan+Megan');
  ok(/0 TRLR/.test(f.text), 'file ends properly');

  // Whole tree still works.
  await pg.locator('.ged-card input[value=whole]').check();
  ok(await pg.locator('.ged-from-box').isHidden(), 'picker hides for the whole tree');
  f = await save(pg);
  ok(names(f.text).length === seed.people.length, `whole tree has everyone (${names(f.text).length})`);
  ok(!/-from-/.test(f.name), 'whole tree file name has no person');

  // Desktop preview of the Export page, opened from the menu.
  pg = await open(b, { phone: false, hash: '#/export' });
  ok(await pg.locator('.ged-card input[value=whole]').isChecked(), 'from the menu, whole tree is chosen');
  await pg.locator('.ged-card input[value=from]').check();
  await pg.locator('#ged-from').selectOption(idOf('Susan'));
  ok(/^6 people: Susan/.test(await pg.locator('.ged-count').textContent()), 'Susan: 6 people');
  await shot(pg, 'ged-from-desktop');
  await b.close();
})();
