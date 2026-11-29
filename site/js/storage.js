// Storage (site owner only). Since 29 Nov 2026 the owner has one Owner dashboard
// for both of his sites, on the family product (app.sjaggi.com/owner.html); it
// reads this site's numbers through owner_storage_report_by_key. This page just
// points there. The daily 80% email from this site (storage-alert) still runs.
import { store } from './data.js';
import { h, clear } from './ui.js';

export const OWNER_DASHBOARD = 'https://app.sjaggi.com/owner.html';

export function renderStorage(page) {
  if (!store.isOwner) {
    clear(page, h('h1', 'Storage'), h('p', 'This page is only for the owner of the site.'));
    return;
  }
  clear(page, h('div.storage-page',
    h('h1', 'Storage and limits'),
    h('p', 'This site\'s storage numbers are now on your Owner dashboard, next to the family product\'s.'),
    h('p.muted', 'Sign in there with the email you use for app.sjaggi.com.'),
    h('a.btn.primary', { href: OWNER_DASHBOARD, target: '_blank', rel: 'noopener' }, '🔒 Open the Owner dashboard')));
}
