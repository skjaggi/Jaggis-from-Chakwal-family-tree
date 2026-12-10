// Everything that talks to Supabase (or, in preview mode, reads the seed file).
import { config } from './config.js';
import { buildFamily, fullName } from './model.js';

const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm';

export const store = {
  preview: !(config.supabaseUrl && config.supabaseAnonKey),
  sb: null,
  session: null,
  profile: null,
  fam: null,
  photoUrls: new Map(),
  // Birthdays, day and month only (loadBirthdays): signed-in members only.
  birthdays: new Map(),
  birthdaysReady: false,
  // Wedding anniversaries, day and month only, by union id (loadAnniversaries).
  anniversaries: new Map(),
  anniversariesReady: false,
  // Day and month of death, by person (loadDeathDays).
  deathDays: new Map(),
  deathDaysReady: false,
  listeners: new Set(),
  onChange(fn) {
    this.listeners.add(fn);
  },
  emit() {
    for (const fn of this.listeners) fn();
  },
  get signedIn() {
    return !!this.session;
  },
  get isAdmin() {
    return this.profile?.role === 'admin';
  },
  // "View as" (admin only, see view-as.js): while the admin looks at the site
  // as another member, profile/session/fam belong to that member and the real
  // ones wait in `real`. Nothing can be saved or sent in that mode.
  viewAs: null,
  real: null,
  // The site owner (one step above the admins): only they see the Storage
  // page. The database decides (public.is_site_owner); hidden in "View as".
  siteOwner: false,
  get isOwner() {
    return this.siteOwner && !this.viewAs;
  },
  get isRealAdmin() {
    return (this.viewAs ? this.real.profile : this.profile)?.role === 'admin';
  },
  // Senior Admins (one step above Admin, 6 Dec 2026): only they make or
  // remove admins and use the Book maker, Ask AI and "View as". The database
  // decides (public.is_senior_admin); before that SQL is run every admin
  // counts as a Senior Admin, as before.
  seniorAdmin: false,
  get isSenior() {
    return this.seniorAdmin && !this.viewAs && this.isAdmin;
  },
  get isRealSenior() {
    return this.seniorAdmin && this.isRealAdmin;
  },
  // The box this account has claimed as "This is me" (approved), if any.
  get claimedId() {
    return this.profile?.claimed_person_id || null;
  },
  // People this account looks after: id -> true when only their details and
  // photo can be changed (deceased ancestors).
  managed: new Map(),
};

// Can the signed-in person change this person straight away? scope 'person'
// for details and photo, 'branch' for adding children and spouses. The
// database has the final say (for example when two owners overlap).
export function canManage(id, scope = 'person') {
  if (store.isAdmin) return true;
  if (!store.managed.has(id)) return false;
  return scope === 'person' || !store.managed.get(id);
}

export function predictManage(kind, payload) {
  // Claiming the box your invitation was linked to takes effect at once.
  if (kind === 'claim_person') return payload.person_id === store.profile?.person_id;
  if (['edit_person', 'set_photo', 'remove_photo'].includes(kind)) return canManage(payload.person_id, 'person');
  const l = payload.link;
  if (kind === 'add_person' && l?.as === 'child') return canManage(l.of, 'branch') && (!l.other_parent || canManage(l.other_parent, 'branch'));
  if (kind === 'add_person' && l?.as === 'spouse') return canManage(l.of, 'branch') && store.fam?.parentLinks(l.of).length > 0;
  return false;
}

export async function init() {
  if (store.preview) {
    await loadData();
    return;
  }
  const { createClient } = await import(SUPABASE_ESM);
  store.sb = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true },
  });
  const { data } = await store.sb.auth.getSession();
  store.session = data.session;
  await loadProfile();
  store.sb.auth.onAuthStateChange((event, session) => {
    const current = store.viewAs ? store.real.session : store.session;
    const changed = (session?.user?.id || null) !== (current?.user?.id || null);
    if (store.viewAs && !changed) { store.real.session = session; return; }
    if (store.viewAs) restoreRealViewer();
    store.session = session;
    if (!changed) return;
    // Supabase holds its sign-in lock while this callback runs, so database
    // calls made here would wait on it forever. Do the work just afterwards.
    setTimeout(async () => {
      await loadProfile();
      await loadData();
      store.emit();
    }, 0);
  });
  await loadData();
}

export async function refreshProfile() {
  await loadProfile();
  store.emit();
}

async function loadProfile() {
  store.profile = null;
  store.siteOwner = false;
  store.seniorAdmin = false;
  if (!store.session) return;
  const { data, error } = await store.sb.from('profiles').select('*').eq('id', store.session.user.id).maybeSingle();
  if (error) console.warn('profile', error);
  store.profile = data;
  if (data) {
    // Before the owner SQL is run this function does not exist: no owner then.
    try {
      const { data: owner } = await store.sb.rpc('is_site_owner');
      store.siteOwner = owner === true;
    } catch { /* not the owner */ }
    if (data.role === 'admin') {
      const { data: senior, error: seniorErr } = await store.sb.rpc('is_senior_admin');
      // No such function yet (SQL not run): every admin is senior, as before.
      store.seniorAdmin = seniorErr ? /is_senior_admin|PGRST202|404/.test(`${seniorErr.code} ${seniorErr.message}`) : senior === true;
    }
  }
  await loadManaged();
}

async function loadManaged() {
  store.managed = new Map();
  if (!store.claimedId || store.isAdmin) return;
  const { data, error } = await store.sb.rpc('my_managed_people');
  if (error) return console.warn('managed', error);
  for (const r of data || []) store.managed.set(r.person_id, !!r.edit_only);
}

async function selectAll(table, columns = '*') {
  // Supabase returns at most 1000 rows per request; page through.
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await store.sb.from(table).select(columns).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// Marriage dates/notes and adoption labels are not readable directly: the
// database hands out only the ones this viewer may see, through a function.
// Rows it leaves out keep their public columns (who, status) and look like an
// ordinary marriage or child line.
const PUBLIC_PEOPLE_COLUMNS = 'id,title,given_name,gender,generation,birth_order,is_living,photo_path,photo_visibility,created_at,updated_at';

async function withPrivate(table, columns, fn, defaults = {}) {
  const [rows, extra] = await Promise.all([
    selectAll(table, columns).catch(() => null),
    store.sb.rpc(fn).then(({ data, error }) => (error ? null : data)),
  ]);
  // Older database without the functions: read the whole table as before.
  if (!rows || !extra) return selectAll(table);
  const byId = new Map(extra.map((r) => [r.id, r]));
  return rows.map((r) => ({ ...r, ...defaults, ...byId.get(r.id) }));
}

export async function loadData() {
  let people, details, parentChild, unions;
  if (store.preview) {
    const seed = await (await fetch('data/seed.json')).json();
    people = seed.people;
    // Preview mode shows only what a signed-out visitor would see.
    details = seed.person_details.filter((d) => d.visibility === 'public');
    parentChild = seed.parent_child;
    unions = seed.unions;
  } else {
    [people, details, parentChild, unions] = await Promise.all([
      // Visitors get married women's married names only, never maiden names.
      store.signedIn ? selectAll('people') : withPrivate('people', PUBLIC_PEOPLE_COLUMNS, 'public_names'),
      selectAll('person_details'),
      withPrivate('parent_child', 'id,parent_id,child_id,confidence', 'parent_link_details', { kind: 'biological' }),
      withPrivate('unions', 'id,partner_a,partner_b,status,sort_order', 'union_details'),
    ]);
  }
  for (const p of people) p._order = p.birth_order ?? 1e6;
  store.raw = { people, details, parentChild, unions };
  store.fam = buildFamily({ people, details, parentChild, unions });
  await Promise.all([loadPhotoUrls(people), loadBirthdays(), loadAnniversaries(), loadDeathDays()]);
  // Reloaded while viewing as a member: show only what they would see.
  if (store.viewAs) store.viewAs.reapply();
}

// Leave "View as" and put the admin's own profile, session and data back.
export function restoreRealViewer() {
  if (!store.viewAs) return;
  Object.assign(store, store.real);
  store.viewAs = null;
  store.real = null;
  try { sessionStorage.removeItem('view-as'); } catch { /* ignore */ }
}

async function loadPhotoUrls(people) {
  store.photoUrls = new Map();
  // Historical pictures that ship with the site (e.g. "img/arya-school-plaque-1933.jpg")
  // are public and are served from the site itself rather than from storage.
  for (const p of people) {
    if (p.photo_path?.startsWith('img/')) store.photoUrls.set(p.id, p.photo_path);
  }
  if (store.preview) return;
  const branch = [];
  for (const p of people) {
    if (!p.photo_path || p.photo_path.startsWith('img/')) continue;
    if (p.photo_visibility === 'public') {
      store.photoUrls.set(p.id, store.sb.storage.from('photos-public').getPublicUrl(p.photo_path).data.publicUrl);
    } else if (store.signedIn) {
      branch.push(p);
    }
  }
  if (branch.length) {
    const { data } = await store.sb.storage.from('photos-branch').createSignedUrls(branch.map((p) => p.photo_path), PHOTO_LINK_HOURS * 3600);
    (data || []).forEach((r, i) => {
      if (r?.signedUrl && !r.error) store.photoUrls.set(branch[i].id, r.signedUrl);
    });
  }
  photoLinksAt = Date.now();
}

// Birthdays (day and month only, no year): signed-in family members only.
// store.birthdaysReady is false until the database has the birthdays table
// (supabase/updates/2026-12-10-birthdays-and-reminder-emails.sql), so the site hides them till then.
export async function loadBirthdays() {
  store.birthdays = new Map();
  store.birthdaysReady = false;
  if (store.preview || !store.signedIn || !store.profile) return;
  let data, error;
  try { ({ data, error } = await store.sb.from('birthdays').select('person_id,month,day,added_by')); } catch (e) { error = e; }
  if (error) { console.warn('birthdays', error.message); return; }
  for (const r of data || []) store.birthdays.set(r.person_id, r);
  store.birthdaysReady = true;
}
export async function saveBirthday(personId, month, day) {
  const had = store.birthdays.get(personId);
  const q = had
    ? store.sb.from('birthdays').update({ month, day }).eq('person_id', personId).select('person_id')
    : store.sb.from('birthdays').insert({ person_id: personId, month, day, added_by: store.session?.user?.id }).select('person_id');
  const { data, error } = await q;
  if (error) throw error;
  if (!data?.length) throw new Error('Only whoever added this birthday, the branch admin for this person, or the admin can change it.');
  await loadBirthdays();
}
export async function removeBirthday(personId) {
  const { data, error } = await store.sb.from('birthdays').delete().eq('person_id', personId).select('person_id');
  if (error) throw error;
  if (!data?.length) throw new Error('Only whoever added this birthday, the branch admin for this person, or the admin can remove it.');
  await loadBirthdays();
}

// Wedding anniversaries (day and month of a marriage; the year is the marriage
// year in the tree): signed-in family members only. Hidden until the database
// has the table (supabase/updates/2026-12-10-anniversaries.sql).
export async function loadAnniversaries() {
  store.anniversaries = new Map();
  store.anniversariesReady = false;
  if (store.preview || !store.signedIn || !store.profile) return;
  let data, error;
  try { ({ data, error } = await store.sb.from('anniversaries').select('union_id,month,day,added_by')); } catch (e) { error = e; }
  if (error) { console.warn('anniversaries', error.message); return; }
  for (const r of data || []) store.anniversaries.set(r.union_id, r);
  store.anniversariesReady = true;
}
export async function saveAnniversary(unionId, month, day) {
  const had = store.anniversaries.get(unionId);
  const q = had
    ? store.sb.from('anniversaries').update({ month, day }).eq('union_id', unionId).select('union_id')
    : store.sb.from('anniversaries').insert({ union_id: unionId, month, day, added_by: store.session?.user?.id }).select('union_id');
  const { data, error } = await q;
  if (error) throw error;
  if (!data?.length) throw new Error('Only whoever added this anniversary, the branch admin for the couple, or the admin can change it.');
}
export async function removeAnniversary(unionId) {
  const { data, error } = await store.sb.from('anniversaries').delete().eq('union_id', unionId).select('union_id');
  if (error) throw error;
  if (!data?.length) throw new Error('Only whoever added this anniversary, the branch admin for the couple, or the admin can remove it.');
}
// The admin, or a branch admin of either partner, fills in or corrects the marriage year.
export async function setMarriageYear(unionId, year) {
  const { error } = await store.sb.rpc('set_marriage_year', { u: unionId, yr: year || '' });
  if (error) throw new Error(error.message);
}

// Day and month of death (the year is the death year in the tree): signed-in
// family members only, same rules as birthdays. Hidden until the database has
// the table (supabase/updates/2026-12-10-death-days.sql).
export async function loadDeathDays() {
  store.deathDays = new Map();
  store.deathDaysReady = false;
  if (store.preview || !store.signedIn || !store.profile) return;
  let data, error;
  try { ({ data, error } = await store.sb.from('death_days').select('person_id,month,day,added_by')); } catch (e) { error = e; }
  if (error) { console.warn('death_days', error.message); return; }
  for (const r of data || []) store.deathDays.set(r.person_id, r);
  store.deathDaysReady = true;
}
export async function saveDeathDay(personId, month, day) {
  const q = store.deathDays.get(personId)
    ? store.sb.from('death_days').update({ month, day }).eq('person_id', personId).select('person_id')
    : store.sb.from('death_days').insert({ person_id: personId, month, day, added_by: store.session?.user?.id }).select('person_id');
  const { data, error } = await q;
  if (error) throw error;
  if (!data?.length) throw new Error('Only whoever added this date, the branch admin for this person, or the admin can change it.');
}
export async function removeDeathDay(personId) {
  const { data, error } = await store.sb.from('death_days').delete().eq('person_id', personId).select('person_id');
  if (error) throw error;
  if (!data?.length) throw new Error('Only whoever added this date, the branch admin for this person, or the admin can remove it.');
}

// "Family branch only" photos are shown through private links that stop
// working after PHOTO_LINK_HOURS. A page left open longer than that (for
// example the book maker, open overnight) would show broken photos, so the
// links are made again before they run out, when the page comes back into
// view, and straight away if a photo fails to load. Photos already on the
// screen are switched to the new link in place.
const PHOTO_LINK_HOURS = 6;
const PHOTO_LINK_RENEW_MS = 4 * 3600 * 1000;
let photoLinksAt = 0;
let renewing = null;
const renewHooks = new Set();
// Other parts of the site (the book maker's own photos) renew their links too.
export function onPhotoLinksRenew(fn) { renewHooks.add(fn); }
export function photoLinksAge() { return Date.now() - photoLinksAt; }

export function renewPhotoLinks({ force = false } = {}) {
  if (store.preview || !store.raw) return Promise.resolve(false);
  if (!force && photoLinksAge() < PHOTO_LINK_RENEW_MS) return Promise.resolve(false);
  renewing ||= (async () => {
    const swap = new Map(); // old link -> new link
    const real = store.real?.photoUrls || store.photoUrls;
    const signedIn = !!(store.real?.session || store.session);
    const branch = signedIn ? store.raw.people.filter((p) => p.photo_path && !p.photo_path.startsWith('img/') && p.photo_visibility !== 'public') : [];
    if (branch.length) {
      const { data, error } = await store.sb.storage.from('photos-branch').createSignedUrls(branch.map((p) => p.photo_path), PHOTO_LINK_HOURS * 3600);
      if (error) throw error;
      (data || []).forEach((r, i) => {
        if (!r?.signedUrl || r.error) return;
        const id = branch[i].id;
        for (const m of new Set([real, store.photoUrls])) {
          if (m !== real && !m.has(id)) continue; // "View as": only what that member may see
          const old = m.get(id);
          if (old && old !== r.signedUrl) swap.set(old, r.signedUrl);
          m.set(id, r.signedUrl);
        }
      });
    }
    photoLinksAt = Date.now();
    for (const fn of renewHooks) await Promise.resolve(fn(swap)).catch((e) => console.warn('renew photo links', e));
    swapImageLinks(swap);
    return true;
  })().catch((e) => { console.warn('renew photo links', e); return false; }).finally(() => { renewing = null; });
  return renewing;
}

// Point every photo on the screen that still uses an old link at its new one.
export function swapImageLinks(swap) {
  if (!swap.size || typeof document === 'undefined') return;
  for (const img of document.querySelectorAll('img')) {
    const now = swap.get(img.getAttribute('src'));
    if (now) img.setAttribute('src', now);
  }
}

if (typeof window !== 'undefined') {
  setInterval(() => renewPhotoLinks(), 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') renewPhotoLinks(); });
  // A private photo that fails to load has most likely run out: renew now.
  document.addEventListener('error', (e) => {
    const t = e.target;
    // At most once a minute, so a photo that is really missing does not loop.
    if (t?.tagName === 'IMG' && /\/storage\/v1\/object\/sign\//.test(t.src || '') && photoLinksAge() > 60 * 1000) renewPhotoLinks({ force: true });
  }, true);
}

// ------------------------------------------------------------------ auth

export async function sendLoginLink(email) {
  const redirect = location.origin + location.pathname;
  const { error } = await store.sb.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: redirect, shouldCreateUser: true },
  });
  if (error) throw friendlyAuthError(error);
}

export async function verifyCode(email, token) {
  const { error } = await store.sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: token.trim(), type: 'email' });
  if (error) throw friendlyAuthError(error);
}

function friendlyAuthError(error) {
  const msg = error.message || String(error);
  if (/database error|not been invited/i.test(msg)) {
    return new Error(`This email hasn't been invited yet. Ask the admin, or a relative who is already signed in, to invite you.`);
  }
  if (/rate limit|security purposes/i.test(msg)) {
    return new Error('Too many sign-in emails were sent. Please wait a minute and try again.');
  }
  return new Error(msg);
}

export async function signOut() {
  restoreRealViewer();
  await store.sb.auth.signOut();
}

// ------------------------------------------------------------------ changes

// Members' changes wait for approval. The admin's own changes apply at once
// (they still go through the same path, so there is a record of them).
export async function submitChange(kind, payload, { target = null, summary = '' } = {}) {
  const { data, error } = await store.sb
    .from('change_requests')
    .insert({ kind, payload, target_person_id: target, summary, submitted_by: store.session.user.id })
    .select()
    .single();
  if (error) throw error;
  if (store.isAdmin) {
    const result = await approveChange(data, 'Made by admin');
    return { applied: true, result };
  }
  // Owners' changes to their own part of the tree go live straight away.
  // The list of people they look after can be out of date (a spouse added a
  // minute ago), so refresh it once before deciding.
  if (!predictManage(kind, payload) && store.claimedId) await loadManaged();
  if (predictManage(kind, payload)) {
    try {
      const result = await approveChange(data, 'Made by branch owner');
      if (kind === 'add_person' || kind === 'claim_person') await loadManaged();
      return { applied: true, result };
    } catch (e) {
      console.warn('stays waiting for approval:', e.message);
    }
  }
  store.emit(); // redraw so the member sees their change waiting on the card
  return { applied: false, request: data };
}

export async function approveChange(req, note = null) {
  let extra = {};
  // The photo file this change replaces or removes, to tidy up afterwards.
  const old = ['set_photo', 'remove_photo'].includes(req.kind) ? store.fam?.byId.get(req.payload.person_id) : null;
  const oldPath = old?.photo_path;
  const oldBucket = old?.photo_visibility === 'public' ? 'photos-public' : 'photos-branch';
  if (req.kind === 'set_photo') extra = { final_path: await movePendingPhoto(req) };
  const { data, error } = await store.sb.rpc('approve_change_request', { request_id: req.id, note, extra });
  if (error) {
    if (extra.final_path) {
      const bucket = req.payload.visibility === 'public' ? 'photos-public' : 'photos-branch';
      await store.sb.storage.from(bucket).remove([extra.final_path]).catch(() => {});
    }
    throw error;
  }
  if (req.kind === 'set_photo') {
    await store.sb.storage.from('photos-pending').remove([req.payload.path]);
  }
  if (oldPath && !oldPath.startsWith('img/') && oldPath !== extra.final_path) {
    await store.sb.storage.from(oldBucket).remove([oldPath]).catch(() => {});
  }
  await loadData();
  store.emit();
  return data;
}

export async function rejectChange(req, note = null) {
  const { error } = await store.sb.rpc('reject_change_request', { request_id: req.id, note });
  if (error) throw error;
  if (req.kind === 'set_photo') await store.sb.storage.from('photos-pending').remove([req.payload.path]);
}

async function movePendingPhoto(req) {
  const { person_id, path, visibility } = req.payload;
  const { data: blob, error } = await store.sb.storage.from('photos-pending').download(path);
  if (error) throw new Error('Could not read the uploaded photo: ' + error.message);
  const bucket = visibility === 'public' ? 'photos-public' : 'photos-branch';
  const finalPath = `${person_id}/${Date.now()}.jpg`;
  const up = await store.sb.storage.from(bucket).upload(finalPath, blob, { contentType: 'image/jpeg', upsert: true });
  if (up.error) throw new Error('Could not save the photo: ' + up.error.message);
  return finalPath;
}

export async function uploadPendingPhoto(blob) {
  const path = `${store.session.user.id}/${crypto.randomUUID()}.jpg`;
  const { error } = await store.sb.storage.from('photos-pending').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  return path;
}

export async function pendingPhotoUrl(path) {
  const { data } = await store.sb.storage.from('photos-pending').createSignedUrl(path, 3600);
  return data?.signedUrl;
}

export async function listRequests({ status = 'pending', mine = false } = {}) {
  let q = store.sb.from('change_requests').select('*').order('submitted_at', { ascending: status === 'pending' }).limit(200);
  if (status) q = q.eq('status', status);
  else q = q.neq('status', 'pending');
  if (mine) q = q.eq('submitted_by', store.session.user.id);
  const { data, error } = await q;
  if (error) throw error;
  // Viewing as a member: the admin can read every request, so keep only the
  // ones the database would show that member.
  if (store.viewAs && !store.isAdmin) return data.filter((r) => r.submitted_by === store.session.user.id || (r.status === 'pending' && store.viewAs.canReview(r)));
  return data;
}

export async function withdrawRequest(req) {
  const { error } = await store.sb.from('change_requests').delete().eq('id', req.id);
  if (error) throw error;
  if (req.kind === 'set_photo') await store.sb.storage.from('photos-pending').remove([req.payload.path]);
}

export async function pendingCount() {
  if (!store.signedIn || store.preview) return 0;
  if (store.viewAs && !store.isAdmin) return (await listRequests({ status: 'pending' })).filter((r) => r.submitted_by !== store.session.user.id).length;
  let q = store.sb.from('change_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  // Owners review other people's suggestions, not their own.
  if (!store.isAdmin) q = q.neq('submitted_by', store.session.user.id);
  const { count } = await q;
  // The admin also approves links suggested for the family Library.
  let links = 0;
  if (store.isAdmin) {
    const r = await store.sb.from('library_links').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    links = r.error ? 0 : r.count || 0;
  }
  return (count || 0) + links;
}

// "This is me": ask the admin to confirm that this box is the signed-in person.
export async function claimPerson(person, summary) {
  return submitChange('claim_person', { person_id: person.id }, { target: person.id, summary });
}

export async function personClaimedBy(id) {
  const { data, error } = await store.sb.rpc('person_claimed_by', { p: id });
  if (error) return null;
  return data;
}

export async function revokeClaim(userId) {
  const { error } = await store.sb.rpc('revoke_claim', { u: userId });
  if (error) throw error;
}

export async function memberName(id) {
  const { data } = await store.sb.rpc('member_name', { u: id });
  return data || 'A family member';
}

export async function undoChange(req) {
  const { error } = await store.sb.rpc('undo_change_request', { request_id: req.id });
  if (error) throw error;
  await loadData();
  store.emit();
}

// ------------------------------------------------------------------ admin

export async function listProfiles() {
  const { data, error } = await store.sb.from('profiles').select('*').order('created_at');
  if (error) throw error;
  return data;
}

// Accounts that are Senior Admins, or null before the Senior Admin SQL is run.
export async function listSeniorIds() {
  const { data, error } = await store.sb.rpc('senior_admin_ids');
  if (error) return null;
  return new Set((data || []).map((r) => (typeof r === 'string' ? r : r.senior_admin_ids)));
}

// Site owner only: make someone a Senior Admin (also an admin) or take it away.
export async function setSeniorAdmin(id, make) {
  const { error } = await store.sb.rpc('set_senior_admin', { u: id, make });
  if (error) throw error;
}

export async function updateProfile(id, fields) {
  const { error } = await store.sb.from('profiles').update(fields).eq('id', id);
  if (error) throw error;
}

export async function listInvites() {
  const { data, error } = await store.sb.from('invites').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function addInvite({ email, display_name, person_id, role }) {
  const { error } = await store.sb.from('invites').upsert({
    email: email.trim().toLowerCase(),
    display_name: display_name || null,
    person_id: person_id || null,
    role: role || 'member',
    invited_by: store.session.user.id,
  });
  if (error) throw error;
}

// Any signed-in member can invite a relative (as a member). Works at once.
export async function inviteRelative({ email, display_name, person_id }) {
  const { error } = await store.sb.rpc('invite_relative', { email, display_name: display_name || null, person_id: person_id || null });
  if (error) throw error;
}

// Asks the server to send the invitation email (through the site's own email
// sender). Returns a short message to show.
export async function sendInviteEmail(email) {
  const { data, error } = await store.sb.functions.invoke('send-invite', { body: { email } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* keep the generic message */ }
    throw new Error(msg);
  }
  return data?.sent ? `Invitation email sent to ${email}.` : (data?.message || 'No email was sent.');
}

// Who added this person and who updated them since (approved changes only).
// Returns null if the database doesn't have this yet.
export async function personHistory(id) {
  const { data, error } = await store.sb.rpc('person_history', { p: id });
  if (error) return null;
  return data;
}

export async function listMyInvites() {
  const { data, error } = await store.sb.from('invites').select('*').eq('invited_by', store.session.user.id).order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

// Admin only: removing someone also blocks their login (it isn't deleted, so
// it can be restored). Both go through the remove-member edge function.
export async function removeMember(email) {
  const { data, error } = await store.sb.functions.invoke('remove-member', { body: { email, action: 'remove' } });
  if (error) throw new Error(await functionError(error));
  return data;
}

export async function restoreMember(email) {
  const { data, error } = await store.sb.functions.invoke('remove-member', { body: { email, action: 'restore' } });
  if (error) throw new Error(await functionError(error));
  return data;
}

export async function listRemoved() {
  const { data, error } = await store.sb.from('removed_members').select('*').order('removed_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function functionError(error) {
  try { return (await error.context?.json())?.error || error.message; } catch { return error.message; }
}

export function personLabel(id) {
  const p = store.fam?.byId.get(id);
  return p ? fullName(p) : 'someone no longer in the tree';
}

// ------------------------------------------------------------------ open questions

export async function listQuestions() {
  const { data, error } = await store.sb.from('research_questions').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function addQuestion({ question, person_id, next_step }) {
  const { error } = await store.sb.from('research_questions').insert({
    question, person_id: person_id || null, next_step: next_step || null, created_by: store.session.user.id,
  });
  if (error) throw error;
}

export async function updateQuestion(id, fields) {
  const { error } = await store.sb.from('research_questions').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function deleteQuestion(id) {
  const { error } = await store.sb.from('research_questions').delete().eq('id', id);
  if (error) throw error;
}

// ---------------------------------------------------------------- not duplicates
// Pairs an admin has said are two different people, so the Dashboard stops listing them.
export async function listNotDuplicates() {
  const { data, error } = await store.sb.from('not_duplicates').select('person_a, person_b');
  if (error) throw error;
  return data;
}

export async function markNotDuplicate(a, b) {
  const [person_a, person_b] = a < b ? [a, b] : [b, a];
  const { error } = await store.sb.from('not_duplicates').insert({ person_a, person_b, marked_by: store.session.user.id });
  if (error) throw error;
}

// ---------------------------------------------------------------- visits
// Signed-in members' page and person views, for the admin's Visits report.
// Quietly does nothing if it fails (for example before the table exists).
let lastView = { key: '', at: 0 };
export function logView(view, personId) {
  if (!store.signedIn || store.preview || !store.sb || store.viewAs) return;
  const key = `${view}|${personId || ''}`;
  const now = Date.now();
  if (key === lastView.key && now - lastView.at < 60000) return;
  lastView = { key, at: now };
  store.sb.from('page_views').insert({ view: String(view).slice(0, 40), person_id: personId || null })
    .then(({ error }) => { if (error) console.debug('visit not recorded', error.message); }, () => {});
}

export async function listViews(days = 90) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await store.sb.from('page_views').select('user_id, viewed_at, view, person_id')
      .gte('viewed_at', since).order('viewed_at', { ascending: false }).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000 || rows.length >= 20000) return rows;
  }
}

// Admin only: anonymous public-visitor statistics from GoatCounter, fetched
// through the visitor-stats server function (which holds the API token).
export async function visitorStats(days = 30) {
  const { data, error } = await store.sb.functions.invoke('visitor-stats', { body: { days } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* keep the generic message */ }
    throw new Error(msg);
  }
  return data;
}

// Admin only: email this week's summary to the admin now (the same email
// that goes out every Monday).
export async function sendWeeklySummary() {
  const { data, error } = await store.sb.functions.invoke('weekly-summary', { body: {} });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* keep the generic message */ }
    throw new Error(msg === 'not_configured' ? 'The email sender is not set up yet: save GMAIL_APP_PASSWORD in Supabase → Edge Functions → Secrets.' : msg);
  }
  return `Summary sent to ${(data?.to || []).join(', ')}.`;
}
