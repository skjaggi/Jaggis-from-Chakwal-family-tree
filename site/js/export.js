// Export page: a printable family book (saved as PDF from the print dialog)
// and the GEDCOM file for genealogy programs. Both contain only what the
// person exporting is allowed to see.
import { store } from './data.js';
import { config } from './config.js';
import { family } from './family.js';
import { fullName, shortName, lifeLine, KIND_LABEL } from './model.js';
import { h, clear, initials } from './ui.js';
import { downloadGedcom, peopleFrom } from './gedcom.js';
import { branchesOf } from './branches.js';

function placeLine(d) {
  const parts = [];
  if (d?.birth_place) parts.push(`born in ${d.birth_place}`);
  if (d?.death_place) parts.push(`died in ${d.death_place}`);
  return parts.join(' · ');
}

// The tree as an indented chart: each person, their spouse(s), then children.
function treeChart(fam, rootId) {
  const seen = new Set();
  const node = (id) => {
    if (seen.has(id)) return null;
    seen.add(id);
    const p = fam.byId.get(id);
    const d = fam.details.get(id);
    const spouses = fam.spouses(id).map((s) => fullName(s.person)).join(', ');
    const kids = fam.children(id).filter(({ person: c }) => fam.primaryParentLink?.(c.id)?.parent_id === id || !fam.primaryParentLink);
    const br = branchesOf(fam).of.get(id);
    return h('li', { 'data-branch': br?.slot ?? null },
      h('span.bk-name', fullName(p)),
      lifeLine(p, d) ? h('span.bk-years', ` ${lifeLine(p, d)}`) : null,
      spouses ? h('span.bk-spouse', ` ⚭ ${spouses}`) : null,
      kids.length ? h('ul', kids.map(({ person: c }) => node(c.id))) : null);
  };
  return h('ul.bk-tree', node(rootId));
}

function directory(fam) {
  const people = [...fam.byId.values()].sort((a, b) => (a.generation ?? 99) - (b.generation ?? 99)
    || (a.surname || '').localeCompare(b.surname || '') || (a.given_name || '').localeCompare(b.given_name || ''));
  const byGen = new Map();
  for (const p of people) (byGen.get(p.generation ?? '?') || byGen.set(p.generation ?? '?', []).get(p.generation ?? '?')).push(p);
  return [...byGen.entries()].map(([gen, list]) => h('section.bk-gen',
    h('h3', gen === '?' ? 'Generation not known' : `Generation ${gen}`),
    h('div.bk-people', list.map((p) => {
      const d = fam.details.get(p.id);
      const photo = store.photoUrls.get(p.id);
      const parents = fam.parents(p.id).map(({ person: q, link }) => `${fullName(q)}${KIND_LABEL[link.kind] ? ` (${KIND_LABEL[link.kind]})` : ''}${link.confidence === 'uncertain' ? ' (not confirmed)' : ''}`);
      const spouses = fam.spouses(p.id).map(({ person: q, union: u }) => `${fullName(q)}${u.status && u.status !== 'married' ? ` (${u.status})` : ''}`);
      const children = fam.children(p.id).map(({ person: c }) => fullName(c, { title: false }));
      const rows = [
        ['Parents', parents.join(' and ')], ['Spouse', spouses.join(', ')], ['Children', children.join(', ')],
        ['Places', placeLine(d)], ['Profession', d?.profession], ['Notes / Story', d?.notes], ['Uncertain', d?.uncertainty],
      ].filter(([, v]) => v);
      return h('article.bk-person',
        photo ? h('img.bk-photo', { src: photo, alt: '' }) : h('div.bk-initials', initials(p.given_name)),
        h('div',
          h('div.bk-pname', fullName(p), lifeLine(p, d) ? h('span.bk-years', `  ${lifeLine(p, d)}`) : null),
          h('dl', rows.map(([k, v]) => [h('dt', k), h('dd', v)]))));
    }))));
}

const COPYRIGHT = family.copyright;
const qnMark = () => h('img.bk-qn', { src: family.companyMark.src, alt: family.companyMark.alt });

// Logo and copyright on every printed page. The running header and footer are
// fixed in print (so the browser repeats them on each page), and the book sits
// in a table whose empty thead/tfoot keep the same space free on every page.
function book(fam, rootId) {
  const root = fam.byId.get(rootId);
  const title = config.siteTitle || 'Family tree';
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return h('div.book',
    h('div.bk-run-head',
      h('img.bk-run-logo', { src: family.logo.small, alt: '' }),
      h('span.bk-run-title', title, h('span', ' · The family book'))),
    h('div.bk-run-foot', qnMark(), h('span', COPYRIGHT)),
    h('section.bk-cover',
      h('img.bk-cover-logo', { src: family.logo.large, alt: family.logo.alt }),
      h('h1', title),
      h('p.bk-sub', `The descendants of ${fullName(root)}`),
      h('p.bk-meta', `${fam.byId.size} people · printed ${today}`),
      h('p.bk-meta', store.signedIn ? 'Includes the private details the person who printed it is allowed to see. Please share with care.' : 'Public details only.'),
      h('p.bk-cover-foot', qnMark(), h('span', COPYRIGHT))),
    h('table.bk-pages',
      h('thead', h('tr', h('td', h('div.bk-head-space')))),
      h('tfoot', h('tr', h('td', h('div.bk-foot-space')))),
      h('tbody', h('tr', h('td',
        h('section.bk-section', h('h2', 'The family tree'), treeChart(fam, rootId)),
        h('section.bk-section.bk-dir', h('h2', 'Everyone in the tree'), directory(fam)))))));
}

// The GEDCOM card: the whole tree, or one person and everyone below them
// (Sunil, 11 Dec 2026: "download from Harbans Lal Jaggi and below").
// #/export?from=<id> (the person card's button) opens it on that person.
function gedcomCard(fam) {
  const from = new URLSearchParams(location.hash.split('?')[1] || '').get('from');
  const start = from && fam.byId.has(from) ? from : null;
  const people = [...fam.byId.values()].sort((a, b) => shortName(a).localeCompare(shortName(b)));
  const label = (p) => {
    const years = lifeLine(p, fam.details.get(p.id));
    const parent = fam.byId.get(fam.primaryParentLink(p.id)?.parent_id);
    return `${shortName(p)}${years ? ` (${years})` : ''}${parent ? `, child of ${parent.given_name}` : ''}`;
  };
  const pick = h('select', { id: 'ged-from', 'aria-label': 'Start the file from' },
    people.map((p) => h('option', { value: p.id, selected: p.id === (start || fam.defaultRootId) }, label(p))));
  const inLaws = h('input', { type: 'checkbox' });
  const count = h('p.muted.small.ged-count');
  const whole = h('input', { type: 'radio', name: 'ged-which', value: 'whole', checked: !start });
  const part = h('input', { type: 'radio', name: 'ged-which', value: 'from', checked: !!start });
  const partBox = h('div.ged-from-box',
    h('label.ged-pick', h('span', 'Start from'), pick),
    h('label.check', inLaws, h('span', 'Also include the parents of husbands and wives')));
  const update = () => {
    partBox.hidden = !part.checked;
    const n = part.checked ? peopleFrom(fam, pick.value, { inLaws: inLaws.checked }).size : fam.byId.size;
    const who = part.checked ? `${shortName(fam.byId.get(pick.value))}, everyone below them and their husbands and wives` : 'everyone in the tree';
    count.textContent = `${n} ${n === 1 ? 'person' : 'people'}: ${who}.`;
  };
  for (const el of [whole, part, pick, inLaws]) el.addEventListener('change', update);
  update();
  const download = () => downloadGedcom(part.checked ? { fromId: pick.value, inLaws: inLaws.checked } : {});
  return h('section.dash-card.ged-card',
    h('h2', 'GEDCOM (.ged), for genealogy programs'),
    h('p', 'The standard file that family history programs and sites can import, such as Ancestry, FamilySearch, MyHeritage, Gramps and RootsMagic. It is not meant to be opened directly.'),
    h('fieldset.ged-which', { 'aria-label': 'Who goes in the file' },
      h('label.check', whole, h('span', 'The whole tree')),
      h('label.check', part, h('span', 'One person and everyone below them'))),
    partBox,
    count,
    h('button.btn', { type: 'button', onclick: download }, 'Download .ged file'));
}

export function renderExport(container) {
  const fam = store.fam;
  const rootId = fam.defaultRootId;
  const preview = h('div.book-preview');
  const makePdf = () => {
    clear(preview, book(fam, rootId));
    document.body.classList.add('printing');
    // Wait for photos so they appear in the PDF.
    const imgs = [...preview.querySelectorAll('img')];
    Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; }))))
      .then(() => setTimeout(() => window.print(), 100));
  };
  window.addEventListener('afterprint', () => document.body.classList.remove('printing'), { once: true });
  clear(container,
    h('h1', 'Export the family tree'),
    h('div.export-choices',
      h('section.dash-card',
        h('h2', 'PDF, to print or share'),
        h('p', 'A family book: a cover page, the whole tree as an indented chart, and a page for everyone with their years, places and photo.'),
        h('p.muted.small', 'When the print window opens, choose "Save as PDF" as the printer (on iPhone: Share → Print → pinch out on the preview → Share → Save to Files).'),
        h('button.btn.primary', { type: 'button', onclick: makePdf }, 'Make the PDF')),
      gedcomCard(fam)),
    h('p.muted.small', store.signedIn ? 'Both include the private details you are allowed to see.' : 'Both include public details only. Family members who sign in also get the details of their branch.'),
    preview);
}
