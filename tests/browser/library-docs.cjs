// Documents in the Library (29 Nov 2026), against the fake backend: the admin
// uploads a PDF (it goes in at once, with a picture of its first page), reads it
// on the site and finds it on the tagged person's card; a member uploads photos
// of pages (they become one PDF that waits for approval); the admin approves it.
//   (server running on 8765) [SHOTS_DIR=/some/dir] [DOC_PDF=/path/to/real.pdf] node library-docs.cjs
const { chromium, devices } = require('playwright'); const fs = require('fs'); const path = require('path');
const OUT = (process.env.SHOTS_DIR || require('os').tmpdir()) + '/';
const SITE = 'http://localhost:8765/';
const PDFJS = path.join(__dirname, '.vendor/node_modules/pdfjs-dist/legacy/build/');
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '../../site/data/seed.json'), 'utf8'));
const idOf = (given) => seed.people.find((p) => p.given_name === given).id;
const plaque = path.join(__dirname, '../../site/img/arya-school-plaque-1933.jpg');

async function context(b, { role = 'admin', phone = false } = {}) {
  const ctx = await b.newContext(phone ? devices['iPhone 13'] : { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  await ctx.route('https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/.vendor/d3.esm.js') }));
  await ctx.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fake-supabase.js') }));
  await ctx.route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/*', (r) => r.fulfill({
    contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(PDFJS + path.basename(new URL(r.request().url()).pathname)) }));
  await ctx.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: "export const config = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', siteTitle: 'Jaggis of Chakwal', adminName: 'Sunil' };" }));
  await ctx.route('https://www.google.com/s2/favicons**', (r) => r.fulfill({ status: 404, body: '' }));
  await ctx.route('https://i.ytimg.com/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: fs.readFileSync(plaque) }));
  await ctx.addInitScript(([r]) => { window.__FAKE_ROLE__ = r; window.__FAKE_CLAIMED__ = 1; window.__FAKE_LIBRARY__ = 1; window.__FAKE_NAME__ = r === 'admin' ? 'Sunil Jaggi' : 'Asha'; sessionStorage.setItem('claim-welcome', '1'); }, [role]);
  return ctx;
}
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

// A made-up three-page family story, as a real PDF (unless DOC_PDF names one).
async function samplePdf(b) {
  if (process.env.DOC_PDF) return { name: path.basename(process.env.DOC_PDF).replace(/^[0-9a-f]{8}-/, ''), buffer: fs.readFileSync(process.env.DOC_PDF) };
  const pg = await b.newPage();
  const para = 'The family kept a timber shop near the old bazaar, and the children walked to school past the gurdwara each morning. '.repeat(14);
  await pg.setContent(`<html><head><title>Our family story</title></head><body style="font: 15px Georgia, serif; margin: 48px">
    <h1 style="color:#6b4a22">Our family story</h1><p>${para}</p><p>${para}</p>
    <h2 style="break-before: page">Moving after 1947</h2><p>${para}</p><p>${para}</p>
    <h2 style="break-before: page">New roots</h2><p>${para}</p></body></html>`);
  const buffer = await pg.pdf({ format: 'A4' });
  await pg.close();
  return { name: 'Our_family_story.pdf', buffer };
}

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const pdf = await samplePdf(b);
  const watch = (pg) => { pg.on('pageerror', (e) => errors.push(e.message)); pg.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && console.log('console:', m.text())); };

  // ---- admin, computer
  {
    const ctx = await context(b); const pg = await ctx.newPage(); watch(pg);
    await pg.goto(SITE + '#/library'); await pg.waitForSelector('.lib-card');
    ok(await pg.locator('.lib-head button:has-text("Upload a document")').count() === 1, 'Library has an Upload a document button');
    await pg.click('.lib-head button:has-text("Upload a document")');
    await pg.waitForSelector('dialog .doc-drop');
    await pg.screenshot({ path: OUT + 'docs-upload-empty.png' });
    await pg.setInputFiles('dialog input[type=file]', { name: pdf.name, mimeType: 'application/pdf', buffer: pdf.buffer });
    await pg.waitForSelector('dialog .doc-chosen:not([hidden]) img', { timeout: 20000 });
    ok((await pg.inputValue('dialog input[name=title]')).length > 0, 'title filled in from the PDF');
    ok(/\d+ pages/.test(await pg.textContent('dialog .doc-chosen')), 'pages counted');
    ok(await pg.inputValue('dialog select[name=topic]') === 'Family stories', 'topic starts at Family stories');
    await pg.fill('dialog textarea[name=note]', 'The family story from Chakwal to Haryana, written for the grandchildren.');
    await pg.locator('dialog .lib-form input[placeholder^="Type a name"]').pressSequentially('Kesar Mal', { delay: 30 });
    await pg.locator('dialog .pick-list button:has-text("Kesar Mal")').first().click();
    await pg.waitForSelector('dialog .lib-chip');
    await pg.screenshot({ path: OUT + 'docs-upload-filled.png' });
    await pg.click('dialog button[type=submit]'); await pg.waitForSelector('dialog', { state: 'detached' });
    const row = await pg.evaluate(() => window.__db.library_links.find((l) => l.kind === 'document'));
    ok(row && row.status === 'approved' && row.file_path === `${row.id}/document.pdf` && row.cover_path === `${row.id}/cover.jpg` && row.page_count >= 1, 'admin\'s document saved, approved, with its first-page picture');
    ok(row.person_ids.includes(idOf('Kesar Mal')), 'person tagged');
    await pg.waitForSelector('.lib-doc-card .lib-media:not(.no-thumb) img');
    ok(true, 'card shows the first page');
    await pg.waitForTimeout(300);
    await pg.screenshot({ path: OUT + 'docs-library-desktop.png' });
    await pg.locator('.lib-doc-card').screenshot({ path: OUT + 'docs-card.png' });
    // Read it on the site.
    await pg.click('.lib-doc-card button:has-text("Read it")');
    await pg.waitForSelector('dialog.doc-dialog .doc-page canvas', { timeout: 20000 });
    ok(await pg.locator('dialog .doc-page').count() === row.page_count, 'viewer has every page');
    ok(await pg.locator('dialog button:has-text("Download")').count() >= 1, 'viewer has Download');
    await pg.waitForTimeout(400);
    await pg.screenshot({ path: OUT + 'docs-viewer-desktop.png' });
    await pg.click('dialog .doc-zoom button[aria-label=Bigger]'); await pg.waitForTimeout(500);
    ok((await pg.textContent('dialog .doc-zoom-text')) === '125%', 'zoom in');
    await pg.click('dialog .modal-head button');
    // On the person's card
    await pg.goto(SITE + `#/tree/${idOf('Bhanna Mal')}?p=${idOf('Kesar Mal')}`); await pg.waitForSelector('.lib-person:not([hidden])');
    ok(await pg.locator('.lib-person li:has-text("📄")').count() === 1, 'document shows on the tagged person\'s card');
    await pg.locator('.lib-person').scrollIntoViewIfNeeded(); await pg.waitForTimeout(200);
    await pg.screenshot({ path: OUT + 'docs-person-card.png' });
    await pg.click('.lib-person li button.link');
    await pg.waitForSelector('dialog.doc-dialog .doc-page canvas', { timeout: 20000 });
    ok(true, 'it opens from the person\'s card');
    await ctx.close();
  }

  // ---- member, phone: photos of pages become one PDF and wait for approval
  {
    const ctx = await context(b, { role: 'member', phone: true }); const pg = await ctx.newPage(); watch(pg);
    await pg.goto(SITE + '#/library'); await pg.waitForSelector('.lib-card');
    await pg.screenshot({ path: OUT + 'docs-library-phone.png' });
    await pg.click('.lib-head button:has-text("Upload a document")');
    await pg.setInputFiles('dialog input[type=file]', [
      { name: 'IMG_1202.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(plaque) },
      { name: 'IMG_1201.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(plaque) }]);
    await pg.waitForSelector('dialog .doc-chosen:not([hidden]) img', { timeout: 20000 });
    ok((await pg.textContent('dialog .doc-chosen')).includes('IMG_1201.pdf') && (await pg.textContent('dialog .doc-chosen')).includes('2 pages'), 'two photos make one PDF of 2 pages, in name order');
    await pg.fill('dialog input[name=title]', 'Letter from Dadaji, 1962');
    await pg.screenshot({ path: OUT + 'docs-upload-phone.png' });
    await pg.click('dialog button[type=submit]'); await pg.waitForSelector('dialog', { state: 'detached' });
    const row = await pg.evaluate(() => window.__db.library_links.find((l) => l.kind === 'document'));
    ok(row && row.status === 'pending' && row.file_type === 'pdf' && row.page_count === 2, 'member\'s document waits for approval');
    await pg.waitForSelector('.lib-mine .lib-doc-card');
    ok(true, 'member sees it under their suggestions');
    // The PDF made from the photos opens in the viewer.
    await pg.click('.lib-mine .lib-doc-card button:has-text("Read it")');
    await pg.waitForSelector('dialog.doc-dialog .doc-page canvas', { timeout: 20000 });
    ok(await pg.locator('dialog .doc-page').count() === 2, 'the PDF made from photos opens with 2 pages');
    await pg.waitForTimeout(300);
    await pg.screenshot({ path: OUT + 'docs-viewer-phone.png' });
    await pg.click('dialog .modal-head button');
    // A file that isn't a document
    await pg.click('.lib-head button:has-text("Upload a document")');
    await pg.setInputFiles('dialog input[type=file]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await pg.waitForSelector('dialog .doc-status.form-error');
    ok((await pg.textContent('dialog .doc-status')).includes('Please choose a PDF'), 'other files are refused with a plain message');
    await ctx.close();
  }

  // ---- admin: a waiting document on the Review page
  {
    const ctx = await context(b); const pg = await ctx.newPage(); watch(pg);
    await pg.goto(SITE + '#/library'); await pg.waitForSelector('.lib-card');
    // Put a member's waiting document in (as the phone test made it).
    await pg.evaluate(async () => {
      const id = crypto.randomUUID();
      window.__db.library_links.push({ id, kind: 'document', url: null, title: 'Letter from Dadaji, 1962', topic: 'Family stories', note: null, visibility: 'family',
        file_path: `${id}/document.docx`, cover_path: null, file_name: 'Letter from Dadaji.docx', file_type: 'docx', file_size: 48000, page_count: null,
        person_ids: [], status: 'pending', submitted_by: 'u-9', submitted_at: new Date().toISOString(), added_by_name: 'Cousin Neha' });
    });
    await pg.goto(SITE + '#/review'); await pg.waitForSelector('.lib-review .lib-doc-card');
    await pg.waitForTimeout(300);
    await pg.locator('.lib-review').screenshot({ path: OUT + 'docs-review.png' });
    ok(await pg.locator('.lib-review .lib-doc-card:has-text("Word document")').count() === 1, 'Review page shows the waiting Word document');
    await pg.click('.lib-review .lib-req:has(.lib-doc-card) button:has-text("Approve")'); await pg.waitForTimeout(300);
    ok(await pg.evaluate(() => window.__db.library_links.find((l) => l.kind === 'document').status === 'approved'), 'admin approves the document');
    await ctx.close();
  }
  console.log('library documents ERRORS:', errors.length ? errors.join('\n') : 'none');
  if (errors.length) process.exitCode = 1;
  await b.close();
})();
