// Documents in the family Library (29 Nov 2026): a family member uploads a PDF
// (a family story, a history, a letter), a Word file, or photos of the pages,
// which the browser turns into one PDF. Like a link, it waits for the admin's
// approval; the admin's own go in at once. The file is kept in the private
// bucket library-docs, so only signed-in family members can open it. Each PDF
// gets a picture of its first page for its Library card, and opens right on the
// site, page by page (pdf.js), with a Download button.
import { store } from './data.js';
import { fullName, shortName } from './model.js';
import { h, clear, toast, modal, field, select } from './ui.js';
import { personPicker } from './forms.js';
import { allTopics, forgetLibrary, LIBRARY_BLESSINGS } from './library.js';
import { forgetBlessings } from './blessings.js';

export const DOC_BUCKET = 'library-docs';
export const DOC_MAX = 25 * 1024 * 1024;
export const DOC_TOPIC = 'Family stories';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.worker.min.mjs';
const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
};

let pdfjsLib = null;
async function pdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(PDFJS);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  }
  return pdfjsLib;
}

export const isWord = (link) => link.file_type === 'doc' || link.file_type === 'docx';

export function sizeText(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// "PDF · 3 pages · 126 KB"
export function docFacts(link) {
  return [isWord(link) ? 'Word document' : 'PDF',
    link.page_count ? `${link.page_count} page${link.page_count === 1 ? '' : 's'}` : null,
    sizeText(link.file_size)].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- storage

const urls = new Map();
// A short-lived address for a file in the private bucket. download: the file
// name to save it under (the browser then saves it instead of showing it).
export async function libraryDocUrl(path, download = null) {
  if (!path || !store.sb) return null;
  const key = `${path}|${download || ''}`;
  const hit = urls.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data } = await store.sb.storage.from(DOC_BUCKET).createSignedUrl(path, 3600, download ? { download } : undefined);
  if (!data?.signedUrl) return null;
  urls.set(key, { url: data.signedUrl, until: Date.now() + 50 * 60_000 });
  return data.signedUrl;
}

export async function removeDocFiles(link) {
  const paths = [link.file_path, link.cover_path].filter(Boolean);
  if (paths.length) await store.sb.storage.from(DOC_BUCKET).remove(paths).catch(() => {});
}

export async function downloadDoc(link) {
  const url = await libraryDocUrl(link.file_path, link.file_name || `${link.title}.${link.file_type}`);
  if (!url) return toast('The document could not be opened. Please try again.', 'error');
  const a = h('a', { href: url, download: link.file_name || '', rel: 'noopener' });
  document.body.append(a);
  a.click();
  a.remove();
}

// ---------------------------------------------------------------- reading files

const extOf = (name) => (String(name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
const isImage = (f) => /^image\//.test(f.type) || ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(extOf(f.name));

async function renderPage(pdf, n, width) {
  const page = await pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / base.width });
  const c = h('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}

const toJpeg = (canvas, q = 0.82) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('picture'))), 'image/jpeg', q));

async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function scaled(img, max) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// One PDF from photos of pages: one page per photo, A4 wide. The photos are
// JPEGs, which a PDF can hold as they are, so nothing else is needed.
export function imagesToPdf(pages) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, ...body) => { offsets[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  push(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + 3 * i;
    const W = 595.28;
    const H = +(W * p.h / p.w).toFixed(2);
    const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n`, draw, '\nendstream');
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`, p.bytes, '\nendstream');
  });
  const count = 3 + 3 * pages.length;
  const xref = len;
  push(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: MIME.pdf });
}

const tidyTitle = (name) => String(name).replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
const tooBig = (bytes) => `This file is ${sizeText(bytes)}. The Library takes files up to 25 MB. Tip: save the PDF again at a smaller size (in Word: Save as PDF, "Minimum size").`;

// Reads what the member chose and gets it ready to upload:
// { blob, type, fileName, pages, cover (JPEG blob or null), title }
export async function readChosen(files) {
  files = [...files];
  if (!files.length) return null;
  const imgs = files.filter(isImage);
  if (imgs.length === files.length) {
    // Photos of the pages, in the order of their file names (IMG_1201, IMG_1202…).
    imgs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (imgs.length > 200) throw new Error('Please choose up to 200 photos of pages.');
    const pages = [];
    let cover = null;
    for (const f of imgs) {
      let img;
      try { img = await loadImage(f); } catch { throw new Error(`"${f.name}" could not be read as a photo.`); }
      const c = scaled(img, 2000);
      const jpeg = await toJpeg(c, 0.85);
      pages.push({ bytes: new Uint8Array(await jpeg.arrayBuffer()), w: c.width, h: c.height });
      if (!cover) cover = await toJpeg(scaled(img, 640));
    }
    const blob = imagesToPdf(pages);
    if (blob.size > DOC_MAX) throw new Error(`These photos make a PDF of ${sizeText(blob.size)}. The Library takes up to 25 MB: please choose fewer photos and upload the rest as a second part.`);
    return { blob, type: 'pdf', fileName: `${imgs[0].name.replace(/\.[a-z0-9]+$/i, '') || 'Pages'}.pdf`, pages: pages.length, cover, title: '' };
  }
  if (files.length > 1) throw new Error('Please choose one PDF or Word file, or several photos of pages (photos only).');
  const f = files[0];
  const ext = extOf(f.name);
  const type = f.type === MIME.pdf || ext === 'pdf' ? 'pdf' : ext === 'docx' || f.type === MIME.docx ? 'docx' : ext === 'doc' || f.type === MIME.doc ? 'doc' : null;
  if (!type) throw new Error('Please choose a PDF, a Word file (.docx or .doc), or photos of the pages.');
  if (f.size > DOC_MAX) throw new Error(tooBig(f.size));
  if (type !== 'pdf') return { blob: f, type, fileName: f.name, pages: null, cover: null, title: tidyTitle(f.name) };
  let pdf;
  try {
    const lib = await pdfjs();
    pdf = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
  } catch (e) {
    if (/password/i.test(e?.name || e?.message || '')) throw new Error('This PDF is locked with a password. Please save a copy without the password and choose that.');
    throw new Error('This PDF could not be opened. Please check the file, or save it again as PDF.');
  }
  let cover = null;
  try { cover = await toJpeg(await renderPage(pdf, 1, 640)); } catch { /* the card shows a document icon instead */ }
  let title = '';
  try { title = String((await pdf.getMetadata())?.info?.Title || '').trim(); } catch { /* no title inside */ }
  // Some programs write their own name, or the file name, as the title.
  if (!title || /^(untitled|microsoft word|document\d*)\b/i.test(title) || title.length > 200) title = tidyTitle(f.name);
  const pages = pdf.numPages;
  pdf.destroy();
  return { blob: f, type: 'pdf', fileName: f.name, pages, cover, title };
}

// ---------------------------------------------------------------- upload

async function saveDocument({ ready, title, topic, note, person_ids }) {
  const id = crypto.randomUUID();
  const file_path = `${id}/document.${ready.type}`;
  const cover_path = ready.cover ? `${id}/cover.jpg` : null;
  const row = {
    id, kind: 'document', url: null, title, topic, note: note || null, visibility: 'family',
    file_path, cover_path, file_name: String(ready.fileName).slice(0, 200), file_type: ready.type, file_size: ready.blob.size,
    page_count: ready.pages || null, person_ids,
    added_by_name: store.profile?.display_name || null,
    status: store.isAdmin ? 'approved' : 'pending', submitted_by: store.session.user.id,
  };
  const { error } = await store.sb.from('library_links').insert(row);
  if (error) {
    if (/file_path|file_type|cover_path|kind_ok|column/i.test(error.message)) throw new Error('The Library is not ready for documents yet. Please ask the admin.');
    throw error;
  }
  const up = await store.sb.storage.from(DOC_BUCKET).upload(file_path, ready.blob, { contentType: MIME[ready.type] });
  if (up.error) {
    await store.sb.from('library_links').delete().eq('id', id);
    throw new Error('Could not upload the document: ' + up.error.message);
  }
  // Without its first-page picture the card shows a document icon, so carry on if this fails.
  if (ready.cover) await store.sb.storage.from(DOC_BUCKET).upload(cover_path, ready.cover, { contentType: 'image/jpeg' }).catch(() => {});
  forgetLibrary();
  forgetBlessings();
  return row;
}

// "Upload a document": choose the file, then a title, topic, a few words and
// the people it is about. prefill can carry person_ids (from a person's card).
export function openDocUpload({ prefill = {}, onDone = () => {} } = {}) {
  if (!store.signedIn || store.preview) return toast('Please sign in first. Only family members can add documents.', 'error');
  const admin = store.isAdmin;
  let ready = null;
  const input = h('input', { type: 'file', name: 'document', hidden: true, multiple: true,
    accept: '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*' });
  const chooseBtn = h('button.btn.big.primary', { type: 'button', onclick: () => input.click() }, 'Choose a file');
  const status = h('p.doc-status', { role: 'status' });
  const chosen = h('div.doc-chosen', { hidden: true });
  const drop = h('div.doc-drop',
    h('span.doc-drop-icon', { 'aria-hidden': 'true' }, '📄'),
    h('p', h('strong', 'A PDF, a Word file, or photos of the pages')),
    h('p.muted.small', 'Photos of a printed story: choose all the pages at once, in order, and they become one PDF. Up to 25 MB.'),
    chooseBtn, input);

  const title = h('input', { name: 'title', type: 'text', required: true, maxlength: 200, placeholder: 'e.g. From Chakwal to Haryana: our family story' });
  const topics = allTopics();
  if (!topics.includes(DOC_TOPIC)) topics.splice(-1, 0, DOC_TOPIC);
  const topic = select('topic', topics.map((t) => [t, t]), DOC_TOPIC);
  const note = h('textarea', { name: 'note', rows: 3, maxlength: 2000, placeholder: 'What is it about, who wrote it, and when? (optional)' });
  let people = [...(prefill.person_ids || [])].filter((id) => store.fam.byId.has(id));
  const chips = h('div.lib-chips');
  const drawChips = () => clear(chips, people.length ? people.map((id) => h('span.lib-chip',
    shortName(store.fam.byId.get(id)),
    h('button', { type: 'button', 'aria-label': `Remove ${shortName(store.fam.byId.get(id))}`, onclick: (e) => { e.preventDefault(); people = people.filter((x) => x !== id); drawChips(); } }, '✕')))
    : h('span.muted.small', 'Nobody tagged yet (optional).'));
  drawChips();
  const picker = personPicker((p) => {
    if (!people.includes(p.id)) people.push(p.id);
    drawChips();
    picker.querySelector('input').value = '';
  }, { placeholder: 'Type a name to tag someone' });
  const send = h('button.btn.primary', { type: 'submit', disabled: true }, admin ? 'Add to the Library' : 'Send for approval');

  const showChosen = () => {
    const thumb = ready.cover ? h('img', { src: URL.createObjectURL(ready.cover), alt: 'First page' }) : h('span.doc-chosen-icon', { 'aria-hidden': 'true' }, '📄');
    clear(chosen, h('div.doc-chosen-thumb', thumb),
      h('div.doc-chosen-text',
        h('strong', ready.fileName),
        h('span.muted.small', docFacts({ file_type: ready.type, page_count: ready.pages, file_size: ready.blob.size })),
        ready.type !== 'pdf' ? h('span.small', 'Word files can be downloaded from the Library, but not read on the site. A PDF is best.') : null,
        h('button.btn.small.ghost', { type: 'button', onclick: () => input.click() }, 'Choose another')));
    chosen.hidden = false;
    drop.hidden = true;
  };
  input.addEventListener('change', async () => {
    if (!input.files.length) return;
    status.className = 'doc-status';
    status.textContent = 'Reading the document…';
    send.disabled = true;
    try {
      const r = await readChosen(input.files);
      if (!r) return;
      ready = r;
      if (!title.value.trim() && r.title) title.value = r.title;
      showChosen();
      status.textContent = '';
      send.disabled = false;
      title.focus();
    } catch (e) {
      status.className = 'doc-status form-error';
      status.textContent = e.message;
    } finally { input.value = ''; }
  });

  const form = h('form.form.lib-form.doc-form',
    h('p.form-note', admin
      ? 'Add a family story, history or letter. It goes into the Library straight away.'
      : `Share a family story, history or letter. The admin checks it before it appears. Once approved you earn +${LIBRARY_BLESSINGS} blessings.`),
    drop, chosen, status,
    field('Title *', title),
    field('Topic', topic),
    field('A few words about it', note),
    field('People in the tree it is about', h('div', chips, picker), 'It also shows on their cards in the tree.'),
    h('p.form-note', 'Only signed-in family members can open documents in the Library.'),
    h('div.form-actions',
      h('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'),
      send));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ready) return toast('Please choose the document first.', 'error');
    if (!title.value.trim()) return toast('Please give it a title.', 'error');
    send.disabled = true;
    status.className = 'doc-status';
    status.textContent = ready.blob.size > 3 * 1024 * 1024 ? 'Uploading… a big file can take a minute.' : 'Uploading…';
    try {
      const row = await saveDocument({ ready, title: title.value.trim(), topic: topic.value, note: note.value.trim(), person_ids: people });
      m.close();
      toast(admin ? 'Added to the Library.' : `Sent. It appears in the Library once the admin approves it, and you'll get +${LIBRARY_BLESSINGS} blessings.`, 'ok');
      onDone(row);
    } catch (err) {
      status.className = 'doc-status form-error';
      status.textContent = err.message;
      toast(err.message, 'error');
      send.disabled = false;
    }
  });
  const m = modal(admin ? 'Add a document to the Library' : 'Upload a document for the Library', form, { guard: true });
  return m;
}

// ---------------------------------------------------------------- reading on the site

// The document, page by page, right on the site, with Download and "Open in a
// new tab" (the phone's or computer's own PDF reader). Pages are drawn as they
// scroll into view, so a long document opens quickly.
export function openDocViewer(link, { onPerson = null } = {}) {
  const people = (link.person_ids || []).map((id) => store.fam.byId.get(id)).filter(Boolean);
  const pagesBox = h('div.doc-pages', h('p.muted.doc-loading', 'Opening the document…'));
  let zoom = 1;
  let pdf = null;
  let observer = null;
  const zoomText = h('span.doc-zoom-text', '100%');
  const zoomOut = h('button.btn.small', { type: 'button', 'aria-label': 'Smaller', onclick: () => setZoom(zoom - 0.25) }, '−');
  const zoomIn = h('button.btn.small', { type: 'button', 'aria-label': 'Bigger', onclick: () => setZoom(zoom + 0.25) }, '+');
  const newTab = h('button.btn.small.ghost', { type: 'button', onclick: async () => {
    const u = await libraryDocUrl(link.file_path);
    if (u) open(u, '_blank', 'noopener'); else toast('The document could not be opened.', 'error');
  } }, 'Open in a new tab ↗');
  const tools = h('div.doc-tools',
    h('button.btn.small.primary', { type: 'button', onclick: () => downloadDoc(link) }, '⬇ Download'),
    isWord(link) ? null : newTab,
    isWord(link) ? null : h('span.doc-zoom', zoomOut, zoomText, zoomIn));
  const added = new Date(link.submitted_at || Date.now()).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const info = h('div.doc-info',
    h('p.lib-tags', h('span.tag.lib-topic', link.topic), h('span.tag', 'Document'),
      link.status === 'pending' ? h('span.tag.warn', 'Waiting for approval') : null),
    h('p.muted.small', `${docFacts(link)} · added by ${link.added_by_name || 'a family member'} on ${added}`),
    link.note ? h('p.doc-note', link.note) : null,
    people.length ? h('p.lib-people', h('span.muted', 'About: '), people.map((p, i) => [i ? ', ' : '',
      h('button.link', { type: 'button', onclick: () => { m.close(); onPerson?.(p.id); } }, fullName(p))])) : null,
    tools);

  const drawPage = async (slot) => {
    if (!pdf || slot.dataset.drawn === String(zoom)) return;
    slot.dataset.drawn = String(zoom);
    const n = +slot.dataset.page;
    const width = Math.min(2400, Math.round(slot.clientWidth * Math.min(devicePixelRatio || 1, 2)));
    try {
      const c = await renderPage(pdf, n, width);
      c.setAttribute('aria-label', `Page ${n}`);
      if (slot.dataset.drawn === String(zoom)) slot.replaceChildren(c);
    } catch { slot.replaceChildren(h('p.form-error', `Page ${n} could not be shown.`)); }
  };
  const layout = async () => {
    observer?.disconnect();
    const slots = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const vp = (await pdf.getPage(n)).getViewport({ scale: 1 });
      slots.push(h('div.doc-page', { 'data-page': n, style: `aspect-ratio: ${vp.width} / ${vp.height}; width: ${zoom * 100}%` }));
    }
    clear(pagesBox, slots);
    observer = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && drawPage(e.target)), { root: pagesBox, rootMargin: '600px 0px' });
    slots.forEach((s) => observer.observe(s));
  };
  const setZoom = (z) => {
    zoom = Math.max(0.5, Math.min(3, z));
    zoomText.textContent = `${Math.round(zoom * 100)}%`;
    for (const s of pagesBox.querySelectorAll('.doc-page')) { s.style.width = `${zoom * 100}%`; delete s.dataset.drawn; }
    // Draw the pages in view again, sharp at the new size.
    observer?.disconnect();
    for (const s of pagesBox.querySelectorAll('.doc-page')) observer?.observe(s);
  };

  if (isWord(link)) {
    clear(pagesBox, h('div.doc-word',
      h('span.doc-chosen-icon', { 'aria-hidden': 'true' }, '📄'),
      h('p', h('strong', link.file_name || 'Word document')),
      h('p.muted', 'Word documents can\'t be shown on the site. Download it to read it in Word, Pages or Google Docs.'),
      h('button.btn.primary', { type: 'button', onclick: () => downloadDoc(link) }, '⬇ Download')));
  } else {
    (async () => {
      const u = await libraryDocUrl(link.file_path);
      if (!u) throw new Error('no url');
      const bytes = new Uint8Array(await (await fetch(u)).arrayBuffer());
      const lib = await pdfjs();
      pdf = await lib.getDocument({ data: bytes }).promise;
      await layout();
    })().catch(() => clear(pagesBox, h('p.form-error', 'The document could not be opened here. Try Download, or Open in a new tab.')));
  }

  const m = modal(link.title, h('div.doc-viewer', info, pagesBox), { wide: true, onClose: () => { observer?.disconnect(); pdf?.destroy(); } });
  m.dialog.classList.add('doc-dialog');
  return m;
}
