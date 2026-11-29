// The site owner's Storage link: only the owner gets "Owner dashboard" in My account
// (it opens the Owner dashboard on app.sjaggi.com); an admin who is not the owner
// gets no menu item and nothing at #/storage.
const { chromium } = require('playwright'); const fs = require('fs');
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const ok = (m) => console.log('ok:', m);
(async () => {
  const b = await chromium.launch(); const errors = [];
  for (const owner of [false, true]) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
    await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
    await ctx.addInitScript((o) => { Object.assign(window, { __FAKE_ROLE__: 'admin', __FAKE_CLAIMED__: 1, __FAKE_SITE_OWNER__: o }); try { sessionStorage.setItem('claim-welcome', '1'); } catch {} }, owner ? 1 : 0);
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => errors.push(e.message));
    await pg.goto('http://localhost:8765/#/tree'); await pg.waitForSelector('nav');
    const link = pg.locator('[data-nav="storage"]');
    if (owner) {
      if (!(await link.count()) || !/app\.sjaggi\.com\/owner\.html/.test(await link.first().getAttribute('href'))) fail('the owner has no Owner dashboard link'); else ok('the owner gets the Owner dashboard link');
      await pg.goto('http://localhost:8765/#/storage'); await pg.waitForSelector('.storage-page a.btn');
      ok('#/storage points the owner to the Owner dashboard');
    } else {
      if (await link.count()) fail('an admin who is not the owner sees the link'); else ok('admins who are not the owner get no link');
      await pg.goto('http://localhost:8765/#/storage'); await pg.waitForSelector('#page h1');
      if (!/only for the owner/.test(await pg.textContent('#page'))) fail('an admin sees the storage page'); else ok('#/storage shows nothing to an admin');
    }
    await ctx.close();
  }
  if (errors.length) fail(errors.join('\n'));
  await b.close();
})();
