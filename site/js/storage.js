// Storage page (site owner only, 29 Nov 2026): how full the free Supabase
// plan is, so the owner knows before the site runs out of space. The numbers
// come from public.owner_storage_report(), which refuses everyone but the
// owner, admins included. One card per site, so the family product can be
// added later beside this one.
import { store, storageReport, emailStorageNow } from './data.js';
import { h, clear, toast, formatWhen } from './ui.js';

const WARN = 70;
const FULL = 90;
const USAGE_URL = 'https://supabase.com/dashboard/org/_/usage';
const BUCKETS = {
  'photos-public': 'Photos shown to everyone',
  'photos-branch': 'Photos for the family branch',
  'photos-pending': 'Photos waiting for review',
  'library-photos': 'Family Album photos',
  'library-docs': 'Library documents',
};

export const size = (b) => {
  b = Number(b) || 0;
  if (b >= 1024 ** 3) return `${+(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${+(b / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
};

function level(percent) {
  if (percent >= FULL) return { cls: 'full', icon: '⛔', word: 'Nearly full' };
  if (percent >= WARN) return { cls: 'warn', icon: '⚠️', word: 'Getting full' };
  return { cls: 'ok', icon: '✓', word: 'Plenty of room' };
}

function meter(label, used, limit, note) {
  const percent = Math.round((Number(used) / Number(limit)) * 100);
  const l = level(percent);
  return h(`div.meter.${l.cls}`,
    h('div.meter-top', h('span.meter-label', label), h('span.meter-state', `${l.icon} ${l.word}`)),
    h('div.meter-value', `${percent}%`, h('span.meter-of', ` ${size(used)} of ${size(limit)}`)),
    h('div.meter-bar', { role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.min(percent, 100)) },
      h('span', { style: `width:${Math.min(percent, 100)}%` })),
    note ? h('p.meter-note', note) : null);
}

function siteCard(r) {
  const buckets = (r.buckets || []).map((b) => h('tr',
    h('td', BUCKETS[b.bucket] || b.bucket), h('td.num', String(b.files)), h('td.num', size(b.bytes))));
  const biggest = (r.biggest || []).map((f) => h('tr',
    h('td.file', h('span.file-name', f.name.split('/').pop()), h('span.muted', ` ${BUCKETS[f.bucket] || f.bucket}`)),
    h('td.num', size(f.bytes)), h('td.num.muted', f.created_at ? new Date(f.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')));
  return h('section.site-card',
    h('h2', 'Family tree site'),
    h('p.muted', 'familytree.sjaggi.com, on the free Supabase plan. ', `Checked ${formatWhen(r.checked_at)}.`),
    h('div.meters',
      meter('Photos and files', r.files_bytes, r.files_limit, `${r.files_count} files`),
      meter('Database', r.db_bytes, r.db_limit, 'People, stories, links and the change history'),
      h('div.meter.unknown',
        h('div.meter-top', h('span.meter-label', 'Downloads this month')),
        h('div.meter-value', 'Free plan: 5 GB'),
        h('p.meter-note', 'Supabase keeps this number itself. ',
          h('a', { href: USAGE_URL, target: '_blank', rel: 'noopener' }, 'See it on Supabase\'s Usage page')))),
    buckets.length ? h('details.storage-more', { open: true },
      h('summary', 'Space by kind of file'),
      h('table.storage-table', h('thead', h('tr', h('th', 'Kind'), h('th.num', 'Files'), h('th.num', 'Space'))), h('tbody', buckets))) : null,
    biggest.length ? h('details.storage-more',
      h('summary', `The ${biggest.length} biggest files`),
      h('table.storage-table', h('thead', h('tr', h('th', 'File'), h('th.num', 'Size'), h('th.num', 'Added'))), h('tbody', biggest))) : null);
}

export async function renderStorage(page) {
  if (!store.isOwner) {
    clear(page, h('h1', 'Storage'), h('p', 'This page is only for the owner of the site.'));
    return;
  }
  clear(page, h('h1', 'Storage and limits'), h('p.muted', 'Loading…'));
  let r;
  try { r = await storageReport(); } catch (e) {
    clear(page, h('h1', 'Storage and limits'), h('p', `The numbers could not be loaded: ${e.message}`));
    return;
  }
  const send = h('button.btn', { type: 'button', onclick: async () => {
    send.disabled = true;
    try { toast(await emailStorageNow(), 'ok'); } catch (e) { toast(e.message, 'error'); }
    send.disabled = false;
  } }, '✉ Email me these numbers now');
  clear(page, h('div.storage-page',
    h('h1', 'Storage and limits'),
    h('p.owner-note', '🔒 Only you can see this page. Admins and family members cannot open it.'),
    siteCard(r),
    h('section.site-card.later',
      h('h2', 'Family product'),
      h('p.muted', 'app.sjaggi.com will be added here later.')),
    h('section.storage-alerts',
      h('h2', 'Warnings'),
      h('p', `A meter turns yellow at ${WARN}% and red at ${FULL}%. You also get an email the first time in a month that a site passes 80%.`),
      send)));
}
