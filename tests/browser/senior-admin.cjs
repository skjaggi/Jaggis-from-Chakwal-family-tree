// Senior Admin (6 Dec 2026): admins lose Book maker, Ask AI, View as and role
// changes; Senior Admins keep them; the site owner makes Senior Admins.
// Writes previews to PREVIEW_DIR when it is set.
const { chromium } = require('playwright'); const fs = require('fs');
const OUT = process.env.PREVIEW_DIR;
const fail = []; const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) fail.push(what); };
(async () => {
  const b = await chromium.launch(); const errors = [];
  for (const [who, vw, vh] of [['admin', 1280, 800], ['senior', 1280, 800], ['admin', 390, 844], ['senior', 390, 844]]) {
    const tag = `${who}-${vw < 500 ? 'phone' : 'desktop'}`;
    const ctx = await b.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: OUT ? 2 : 1 });
    await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', r => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
    await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', r => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
    await ctx.route('**/js/config.js*', r => r.fulfill({ contentType: 'application/javascript', body: "export const config = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', siteTitle: 'Jaggis of Chakwal' };" }));
    await ctx.addInitScript((w) => {
      window.__FAKE_ROLE__ = 'admin'; sessionStorage.setItem('claim-welcome', '1'); sessionStorage.setItem('claim-not-in-tree', '1');
      if (w === 'admin') { window.__FAKE_SENIOR__ = false; window.__FAKE_NAME__ = 'Ravi Jaggi'; } else { window.__FAKE_SITE_OWNER__ = true; window.__FAKE_NAME__ = 'Sunil Jaggi'; }
    }, who);
    const pg = await ctx.newPage();
    pg.on('pageerror', e => errors.push(tag + ': ' + e.message));
    await pg.goto('http://localhost:8765/'); await pg.waitForSelector('#nav a');
    await pg.evaluate(() => {
      const at = new Date().toISOString();
      window.__db.profiles.push(
        { id: 'u-7', email: 'suraj@example.com', display_name: 'Suraj Jaggi', role: 'admin', senior: true, person_id: null, claimed_person_id: null, created_at: at },
        { id: 'u-8', email: 'ravi@example.com', display_name: 'Ravi Jaggi', role: 'admin', senior: false, person_id: null, claimed_person_id: null, created_at: at },
        { id: 'u-9', email: 'neha@example.com', display_name: 'Neha Jaggi', role: 'member', person_id: null, claimed_person_id: null, created_at: at });
    });
    const phone = vw < 500;
    const menu = phone ? '#nav details.sheet' : '#nav details.wide-nav:has(a[data-nav=members])';
    await pg.locator(`${menu} > summary`).click(); await pg.waitForTimeout(250);
    const items = (await pg.locator(phone ? `${menu} .menu-section:last-child` : menu).innerText()).replace(/\s+/g, ' ');
    if (OUT) await pg.screenshot({ path: `${OUT}/menu-${tag}.png` });
    const senior = who === 'senior';
    check(items.includes('Members'), `${tag}: Admin menu has Members`);
    for (const x of ['Book maker', 'Ask AI', 'View as a member']) check(items.includes(x) === senior, `${tag}: ${x} ${senior ? 'shown' : 'hidden'}`);
    await pg.keyboard.press('Escape');
    if (phone) { await ctx.close(); continue; }
    check((await pg.locator('#who').innerText()).includes(senior ? '(Senior Admin)' : '(admin)'), `${tag}: signed-in line says ${senior ? 'Senior Admin' : 'admin'}`);

    await pg.goto('http://localhost:8765/#/members'); await pg.waitForSelector('.members li');
    const row = (name) => pg.locator('.members li', { hasText: name }).locator('select[name=role]');
    check(await pg.locator('.invite-form select[name=role]').count() === (senior ? 1 : 0), `${tag}: invite role choice ${senior ? 'shown' : 'hidden'}`);
    check(await row('Neha Jaggi').isDisabled() === !senior, `${tag}: role list ${senior ? 'open' : 'greyed out'}`);
    check((await pg.locator('.members li', { hasText: 'Suraj Jaggi' }).innerText()).includes('Senior Admin'), `${tag}: Suraj tagged Senior Admin`);
    if (senior) {
      const opts = await row('Ravi Jaggi').locator('option').allInnerTexts();
      check(opts.includes('Senior Admin'), `${tag}: the owner can choose Senior Admin`);
      await row('Ravi Jaggi').selectOption('senior'); await pg.waitForTimeout(500);
      check(await pg.evaluate(() => window.__db.profiles.find((x) => x.id === 'u-8').senior === true), `${tag}: owner made Ravi a Senior Admin`);
      await row('Neha Jaggi').selectOption('admin'); await pg.waitForTimeout(500);
      check(await pg.evaluate(() => window.__db.profiles.find((x) => x.id === 'u-9').role === 'admin'), `${tag}: Senior Admin made Neha an admin`);
    }
    if (OUT) { await pg.locator('.members').scrollIntoViewIfNeeded(); await pg.locator('.members').evaluate((e) => e.closest('section').scrollIntoView()); await pg.screenshot({ path: `${OUT}/members-${tag}.png` }); }

    await pg.goto('http://localhost:8765/#/book'); await pg.waitForSelector('#page h1'); await pg.waitForTimeout(300);
    const book = await pg.locator('#page').innerText();
    check(senior ? !/for the Senior Admins/.test(book) : /for the Senior Admins/.test(book), `${tag}: Book maker ${senior ? 'opens' : 'closed'}`);
    await pg.goto('http://localhost:8765/#/ai'); await pg.waitForSelector('#page h1'); await pg.waitForTimeout(300);
    const ai = await pg.locator('#page').innerText();
    check(senior ? !/for the Senior Admins/.test(ai) : /for the Senior Admins/.test(ai), `${tag}: Ask AI ${senior ? 'opens' : 'closed'}`);
    await pg.goto('http://localhost:8765/#/review'); await pg.waitForSelector('#page h1');
    check((await pg.locator('#page h1').innerText()) === 'Changes waiting for approval', `${tag}: full Review page`);
    if (!senior) {
      await pg.goto('http://localhost:8765/#/book?view=00000000-0000-0000-0000-000000000000'); await pg.waitForTimeout(800);
      check(!/for the Senior Admins/.test(await pg.locator('#page').innerText()), `${tag}: a shared book link is not blocked`);
    }
    await ctx.close();
  }
  await b.close();
  console.log('senior-admin ERRORS:', errors.length ? errors.join('; ') : 'none');
  if (fail.length || errors.length) process.exit(1);
})();
