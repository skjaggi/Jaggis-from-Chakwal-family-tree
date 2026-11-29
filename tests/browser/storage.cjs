// The site owner's Storage page: only the owner gets it in My account; an admin
// who is not the owner gets no menu item and no numbers, even typing #/storage.
// Saves preview pictures when SHOTS_DIR is set.
const { chromium, devices } = require('playwright'); const fs = require('fs');
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const ok = (m) => console.log('ok:', m);
const SHOTS = process.env.SHOTS_DIR; const MB = 1024 * 1024;
const NEAR_FULL = { checked_at: new Date().toISOString(), db_bytes: 381 * MB, db_limit: 500 * MB, files_bytes: 951 * MB, files_count: 2210, files_limit: 1024 * MB,
  buckets: [{ bucket: 'library-photos', files: 600, bytes: 700 * MB }, { bucket: 'photos-branch', files: 1610, bytes: 251 * MB }], biggest: [] };
(async () => {
  const b = await chromium.launch(); const errors = [];
  const open = async (dev, init) => {
    const ctx = await b.newContext({ ...dev });
    await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
    await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
    await ctx.addInitScript((o) => {
      Object.assign(window, { __FAKE_ROLE__: 'admin', __FAKE_CLAIMED__: 1 }, o.vars);
      try { sessionStorage.setItem('claim-welcome', '1'); if (o.dark) localStorage.setItem('theme', 'dark'); } catch {}
    }, init);
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => errors.push(e.message));
    return { ctx, pg };
  };
  const desk = { viewport: { width: 1280, height: SHOTS ? 1500 : 900 }, deviceScaleFactor: SHOTS ? 2 : 1 };

  // An admin who is not the owner.
  { const { ctx, pg } = await open(desk, { vars: {} });
    await pg.goto('http://localhost:8765/#/tree'); await pg.waitForSelector('nav');
    if (await pg.locator('[data-nav="storage"]').count()) fail('an admin who is not the owner sees Storage in the menu'); else ok('admins who are not the owner get no Storage item');
    await pg.goto('http://localhost:8765/#/storage'); await pg.waitForSelector('#page h1');
    const t = await pg.textContent('#page');
    if (/%/.test(t) || !/only for the owner/.test(t)) fail('an admin who is not the owner sees the numbers'); else ok('typing the address shows no numbers to an admin');
    await ctx.close(); }

  // The owner, light and dark, desktop and phone; then a nearly full site.
  for (const [name, dev, extra] of [['desktop', desk, {}], ['desktop-dark', desk, { dark: true }], ['phone', { ...devices['iPhone 13'], ...(SHOTS ? { viewport: { width: 390, height: 2300 } } : { deviceScaleFactor: 1 }) }, {}], ['nearly-full', desk, { vars: { __FAKE_STORAGE__: NEAR_FULL } }]]) {
    const { ctx, pg } = await open(dev, { ...extra, vars: { __FAKE_SITE_OWNER__: 1, ...(extra.vars || {}) } });
    await pg.goto('http://localhost:8765/#/tree'); await pg.waitForSelector('nav');
    if (!(await pg.locator('[data-nav="storage"]').count())) fail(`${name}: the owner has no Storage item`);
    await pg.goto('http://localhost:8765/#/storage'); await pg.waitForSelector('.meter');
    const states = await pg.$$eval('.meter', (m) => m.map((x) => x.className));
    if (name === 'nearly-full') {
      if (!states.some((c) => /full/.test(c)) || !states.some((c) => /warn/.test(c))) fail('nearly full: no yellow and red meters'); else ok('meters turn yellow at 70% and red at 90%');
    } else if (!states.filter((c) => /\bok\b/.test(c)).length) fail(`${name}: meters not green`);
    else ok(`${name}: the owner sees the Storage page`);
    if (name === 'desktop') {
      await pg.click('text=Email me these numbers now'); await pg.waitForSelector('#toast:has-text("me@example.com")', { timeout: 3000 }).then(() => ok('the owner can email the numbers'), () => fail('no email confirmation'));
    }
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await pg.evaluate(() => { document.querySelector('#toast')?.remove(); for (const d of document.querySelectorAll('.storage-more')) d.open = true; scrollTo(0, 0); document.querySelector('#page')?.scrollTo?.(0, 0); }); await pg.waitForTimeout(300); await pg.screenshot({ path: `${SHOTS}/storage-${name}.png` }); }
    await ctx.close();
  }
  if (errors.length) fail(errors.join('\n'));
  await b.close();
})();
