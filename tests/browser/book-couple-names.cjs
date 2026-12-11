// Book generation pages: the names under the small couple photos must never be
// hidden behind a photo frame, in every photo tree style. SHOTS_DIR=dir saves before/after pictures of a generation page.
const { chromium } = require('playwright'); const fs = require('fs');
const OUT = process.env.SHOTS_DIR ? process.env.SHOTS_DIR + '/' : null;
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok  ', m) : fail(m));
const seed = JSON.parse(fs.readFileSync(__dirname + '/../../site/data/seed.json'));
const sample = ['p1.jpg', 'p3.jpg', 'p2.jpg', 'p4.jpg']; let n = 0;
for (const p of [...seed.people].sort((a, b) => (a.generation ?? 99) - (b.generation ?? 99))) { if (!p.photo_path) p.photo_path = `img/test/${sample[n++ % 4]}`; }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: OUT ? 2 : 1 });
  await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
  await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
  await ctx.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: "export const config = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', siteTitle: 'Jaggis of Chakwal', adminName: 'Sunil' };" }));
  await ctx.route('**/data/seed.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(seed) }));
  await ctx.route('**/img/test/*', (r) => r.fulfill({ contentType: 'image/jpeg', body: fs.readFileSync(__dirname + '/book-photos/' + r.request().url().split('/').pop()) }));
  await ctx.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await ctx.addInitScript(() => { window.__FAKE_ROLE__ = 'admin'; window.__FAKE_CLAIMED__ = 1; window.__FAKE_NAME__ = 'Sunil Jaggi'; window.print = () => {}; try { for (const k of ['blessings-intro', 'blessingsIntro', 'founder-thanks']) localStorage.setItem(k, '1'); } catch {} });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => fail(e.message));
  await pg.goto('http://localhost:8765/#/book'); await pg.waitForTimeout(1500); await pg.keyboard.press('Escape');
  await pg.click('button:has-text("Build the book")'); await pg.waitForSelector('.bk-page .bp'); await pg.waitForTimeout(2500);
  const gens = await pg.$$eval('.bk-page[data-key^="gen:"]', (els) => els.filter((e) => e.querySelector('.pt-couple')).map((e) => e.dataset.key));
  ok(gens.length > 0, `generation pages with couples: ${gens.join(', ')}`);
  const styles = await pg.$$eval(`.bk-page[data-key="${gens[0]}"] select.bk-mini-sel option`, (os) => os.map((o) => o.value));
  ok(styles.length >= 6, `photo tree styles: ${styles.join(', ')}`);
  // Is any part of each couple name covered by something else (a photo frame)?
  const hidden = (key) => pg.evaluate((key) => {
    const bad = [];
    for (const n of document.querySelectorAll(`.bk-page[data-key="${key}"] .pt-couple .pt-name`)) {
      n.scrollIntoView({ block: 'center' });
      const r = document.createRange(); r.selectNodeContents(n);
      for (const rect of r.getClientRects()) {
        for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const fy of [0.3, 0.5, 0.7]) {
          const el = document.elementFromPoint(rect.left + rect.width * fx, rect.top + rect.height * fy);
          if (el && !n.contains(el)) { bad.push(n.textContent); break; }
        }
      }
    }
    return [...new Set(bad)];
  }, key);
  const shot = async (key, name) => {
    await pg.evaluate((key) => { window.scrollTo(0, 0); const c = document.querySelector(`.bk-page[data-key="${key}"] .bk-doc`).cloneNode(true); c.style.transform = 'none'; const box = document.createElement('div'); box.id = 'shot'; box.style.cssText = 'padding:20px;background:#e9ece6;position:absolute;left:0;top:0;z-index:9999;zoom:0.5'; box.append(c); document.body.append(box); }, key);
    await pg.locator('#shot').screenshot({ path: `${OUT}${name}.png` });
    await pg.evaluate(() => document.getElementById('shot').remove());
  };
  for (const key of gens) for (const s of styles) {
    await pg.selectOption(`.bk-page[data-key="${key}"] select.bk-mini-sel`, s); await pg.waitForTimeout(250);
    const bad = await hidden(key);
    ok(!bad.length, `${key} ${s}: couple names can be read${bad.length ? ' (hidden: ' + bad.join(', ') + ')' : ''}`);
    if (OUT && key === gens[gens.length - 1]) await shot(key, `${s}`);
  }
  await b.close();
})();
