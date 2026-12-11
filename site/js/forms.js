// Forms for suggesting changes: add or edit a person, photo, links.
import { store, submitChange, uploadPendingPhoto, personHistory, canManage } from './data.js';
import { config } from './config.js';
import { fullName, shortName, searchPeople, relationHint, birthYear } from './model.js';
import { h, clear, modal, toast, field, select, confirmDialog } from './ui.js';
import { photoEditor } from './photo-editor.js';
import { thankYou, forgetBlessings } from './blessings.js';
import { claimGate } from './claim-gate.js';
import { datesFields } from './occasions.js';

// "Added and updated by": who added this person and who changed them since,
// filled in from approved changes (not editable). Calls onShown when there is
// something to show.
export function historyList(id, onShown = () => {}) {
  const box = h('div.person-history');
  if (!id || !store.signedIn || store.preview) return box;
  personHistory(id).then((rows) => {
    if (!rows) return;
    const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const what = (r) => {
      if (r.kind === 'add_person') return 'Added';
      if (r.kind === 'set_photo') return 'Photo added';
      if (r.kind === 'remove_photo') return 'Photo removed';
      const fields = (r.summary || '').split(': ')[1];
      return fields ? `Updated (${fields})` : 'Updated';
    };
    const lines = rows.filter((r) => ['add_person', 'edit_person', 'set_photo', 'remove_photo'].includes(r.kind))
      .map((r) => h('li', `${what(r)} by ${r.by_name} on ${day(r.at)}`));
    if (!rows.some((r) => r.kind === 'add_person')) lines.unshift(h('li.muted', 'From the original family tree documents'));
    clear(box, h('h4', 'Added and updated by'), h('ul', lines), h('p.form-note', 'Filled in automatically when changes are approved.'));
    onShown();
  }).catch(() => {});
  return box;
}

// Will this add or edit go live straight away for the signed-in person?
function liveNow(mode, person, relation) {
  if (store.isAdmin) return true;
  if (mode === 'edit') return canManage(person?.id, 'person');
  return relation?.as !== 'parent' && canManage(relation?.of, 'branch');
}

// Gender and Living? are required: an empty "Choose..." shows until one is picked.
const GENDERS = [['', 'Choose...'], ['male', 'Male'], ['female', 'Female'], ['other', 'Other']];
const LIVING = [['', 'Choose...'], ['true', 'Living'], ['false', 'Deceased']];
export const VIS = [['branch', 'Family branch only: signed-in family in this branch'], ['public', 'Public: anyone']];
const KINDS = [['biological', 'Birth'], ['adoptive', 'Adopted'], ['step', 'Step'], ['foster', 'Foster']];
const CONF = [['confirmed', 'Confirmed'], ['uncertain', 'Not certain']];
const STATUSES = [['married', 'Married'], ['divorced', 'Divorced'], ['widowed', 'Widowed'], ['separated', 'Separated'], ['partners', 'Partners']];

const PERSON_FIELDS = ['title', 'given_name', 'surname', 'other_names', 'gender', 'is_living'];
const DETAIL_FIELDS = ['visibility', 'birth_date', 'birth_place', 'death_date', 'death_place', 'profession', 'notes', 'sources', 'uncertainty'];
const LABELS = {
  title: 'Title', given_name: 'First name(s)', surname: 'Last name at birth', other_names: 'Married last name / other names', gender: 'Gender',
  is_living: 'Living', visibility: 'Who can see details', birth_date: 'Birth year', birth_place: 'Birth place',
  death_date: 'Death year', death_place: 'Death place', profession: 'Profession', notes: 'Notes / Story', sources: 'Sources',
  uncertainty: "What's uncertain",
};
export { LABELS };

// A warning under a "Who can see" choice when a living person's details or
// photo are about to be made Public, so the choice is an informed one.
export function publicWarning(visSelect, isLiving, what) {
  const note = h('p.vis-warn', { role: 'status', hidden: true },
    `Public means anyone who opens the tree can see ${what}, including people outside the family. `
    + 'For someone who is living, Family branch only is safer: only signed-in family in their branch see it.');
  const update = () => { note.hidden = !(visSelect.value === 'public' && isLiving()); };
  visSelect.addEventListener('change', update);
  queueMicrotask(update); // after the form exists
  return { note, update };
}

// Returns { applied, result } (result: the new person's id for an add that
// went live), or null if it failed.
export async function send(kind, payload, opts, close) {
  try {
    const { applied, result } = await submitChange(kind, payload, opts);
    close();
    forgetBlessings();
    const thanks = thankYou(kind, payload, opts?.summary || '', applied);
    toast((applied ? 'Saved. It is in the tree now.' : 'Sent for approval. You can follow it under "My changes".') + thanks, 'ok');
    if (applied && thanks) store.emit(); // update the blessings in the top corner
    return { applied, result };
  } catch (e) {
    console.error(e);
    toast(e.message || 'Something went wrong.', 'error');
    return null;
  }
}

function textInput(name, value, attrs = {}) {
  return h('input', { name, type: 'text', value: value ?? '', autocomplete: 'off', ...attrs });
}

function textArea(name, value, rows = 3) {
  return h('textarea', { name, rows, value: value ?? '' });
}

// Children linked to this person and to nobody else: a husband or wife added
// later is offered as their other parent.
export function oneParentChildren(fam, id) {
  return fam.childLinks(id).map((l) => fam.byId.get(l.child_id))
    .filter((c) => c && fam.parentLinks(c.id).length === 1);
}

// mode 'add' needs relation {as: 'child'|'spouse'|'parent'|'sibling', of: personId}.
// onSaved({ applied, result }) runs after a successful save or send.
export async function openPersonForm({ mode, person = null, relation = null, onSaved = null }) {
  // A brother or sister is added as a child of the same parents.
  if (relation?.as === 'sibling') {
    const sib = store.fam.byId.get(relation.of);
    const ps = store.fam.parents(relation.of).map((x) => x.person).filter(Boolean);
    if (!ps.length) {
      toast(`${shortName(sib)} has no parents in the tree yet. Add a parent of ${shortName(sib)} first (a first name is enough), then their brothers and sisters can be added.`, 'error');
      return;
    }
    return openPersonForm({ mode, person, relation: { as: 'child', of: ps[0].id, otherParent: ps[1]?.id || '', siblingOf: sib.id }, onSaved });
  }
  if (!(await claimGate())) return;
  const fam = store.fam;
  const d = person ? fam.details.get(person.id) || {} : {};
  const p = person || {};
  const of = relation ? fam.byId.get(relation.of) : null;
  const livingVal = p.is_living === true ? 'true' : p.is_living === false ? 'false' : '';

  const relBox = [];
  if (relation?.as === 'child') {
    const options = fam.spouses(of.id).map((s) => s.person);
    // Adding a brother or sister: offer their other parent even if no marriage is recorded.
    const other = relation.otherParent ? fam.byId.get(relation.otherParent) : null;
    if (other && !options.some((q) => q.id === other.id)) options.unshift(other);
    const pick = relation.siblingOf ? (other?.id || '') : options[0]?.id;
    relBox.push(
      options.length ? field('Other parent', select('other_parent', [['', 'Not recorded'], ...options.map((q) => [q.id, fullName(q)])], pick)) : null,
      field('Relationship', select('kind', KINDS, 'biological')),
      field('Is this certain?', select('confidence', CONF, 'confirmed')));
  } else if (relation?.as === 'parent') {
    relBox.push(field('Relationship', select('kind', KINDS, 'biological')), field('Is this certain?', select('confidence', CONF, 'confirmed')));
  } else if (relation?.as === 'spouse') {
    relBox.push(field('Status', select('status', STATUSES, 'married')),
      h('div.row2', field('Marriage date', textInput('start_date', '')), field('End date', textInput('end_date', '', { placeholder: 'if divorced or widowed' }))));
    // A husband or wife added after the children (Sunil, 11 Dec 2026): offer
    // the children who have only this one parent, all ticked, so the new
    // husband or wife becomes their parent too. Untick a stepchild.
    const kids = oneParentChildren(fam, of.id);
    if (kids.length) {
      relBox.push(h('div.field.also-children',
        h('span.field-label', 'Also a parent of'),
        h('span.field-hint', `${shortName(of)}'s children who have no other parent in the tree yet. Untick anyone from an earlier marriage (a stepchild).`),
        kids.map((c) => h('label.check', h('input', { type: 'checkbox', name: 'also_child', value: c.id, checked: true }), ' ', fullName(c)))));
    }
  }

  // New details always start as Family branch only (Sunil, Nov 17); people can choose Public.
  const visSelect = select('visibility', VIS, d.visibility || 'branch');
  // "Choose..." (not yet known) counts as living, as everywhere else.
  const detailsWarn = publicWarning(visSelect, () => form?.is_living?.value !== 'false', "this person's birth year, places, work, notes and story");
  // Month and day of birth and death, and wedding dates (members only; edit only).
  const dates = mode === 'edit' ? datesFields(person) : null;
  const birthYearIn = textInput('birth_date', birthYear(d.birth_date), { placeholder: dates ? 'Year' : 'e.g. 1952 or c. 1890', inputmode: 'text', maxlength: 12, 'aria-label': 'Birth year' });
  const deathYearIn = textInput('death_date', birthYear(d.death_date), { placeholder: dates ? 'Year' : 'e.g. 1987', maxlength: 12, 'aria-label': 'Death year' });
  const birthYearF = field('Birth year', birthYearIn);
  const birthPlaceF = field('Birth place', textInput('birth_place', d.birth_place));
  const deathYearF = field('Death year', deathYearIn);
  const deathPlaceF = field('Death place', textInput('death_place', d.death_place));
  const form = h('form.form', { novalidate: true },
    relation ? h('p.form-note', relation.siblingOf
      ? `Adding a brother or sister of ${fullName(fam.byId.get(relation.siblingOf))}, as a child of ${fullName(of)}.`
      : `Adding a ${relation.as} of ${fullName(of)}.`) : null,
    // Two columns on a computer (less scrolling, Sunil 10 Dec 2026); one on a phone.
    h('div.form-cols',
      h('div.form-col',
        h('fieldset', h('legend', 'Name'),
          h('div.row3n', field('Title', textInput('title', p.title, { placeholder: 'e.g. Bakhshi' })),
            field('First name(s) *', textInput('given_name', p.given_name, { required: true })),
            field('Last name at birth', textInput('surname', p.surname ?? (relation?.as === 'child' ? of.surname : '')))),
          h('p.field-hint', 'Last name at birth: for a married woman, her maiden name.'),
          h('div.row2', field('Gender *', select('gender', GENDERS, p.gender && p.gender !== 'unknown' ? p.gender : '')), field('Living? *', select('is_living', LIVING, livingVal))),
          field('Married last name / other names', textInput('other_names', p.other_names),
            'Only if it changed (usually for married women). Nicknames or other spellings can go here too, married last name last: visitors see only that, never her maiden name.')),
        relBox.length ? h('fieldset', h('legend', 'Relationship'), relBox) : null,
        h('fieldset', h('legend', 'Life'),
          dates ? [
            h('div.row2.date-place', dates.birth(birthYearIn), birthPlaceF),
            dates.death ? h('div.row2.date-place', dates.death(deathYearIn), deathPlaceF) : h('div.row2', deathYearF, deathPlaceF),
            dates.married, dates.privacy,
          ] : [h('div.row2', birthYearF, birthPlaceF), h('div.row2', deathYearF, deathPlaceF)])),
      h('div.form-col',
        h('fieldset', h('legend', 'Work and story'),
          field('Profession', textInput('profession', d.profession)),
          field('Notes / Story', textArea('notes', d.notes, 5), 'A memory or story about them, or anything else worth knowing. A story earns 5 blessings.')),
        h('fieldset', h('legend', 'Sources and certainty'),
          field('Sources', textArea('sources', d.sources, 2), 'Where this information came from: a person, a document, a record'),
          mode === 'edit' ? historyList(person?.id) : null,
          field("What's uncertain", textArea('uncertainty', d.uncertainty, 2), 'e.g. "Birth year is approximate"')),
        h('fieldset', h('legend', 'Privacy'),
          field('Who can see dates, places and notes', visSelect, 'The name always shows in the tree. New details start as Family branch only.'),
          detailsWarn.note))),
    h('div.form-actions',
      h('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'),
      h('button.btn.primary', { type: 'submit' }, liveNow(mode, person, relation) ? 'Save' : 'Send for approval')));

  for (const k of ['gender', 'is_living']) form[k].addEventListener('change', () => form[k].classList.remove('missing'));
  form.is_living.addEventListener('change', () => detailsWarn.update());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const val = (k) => (fd.get(k) ?? '').toString().trim();
    if (!val('given_name')) {
      toast('Please enter a first name.', 'error');
      form.given_name.focus();
      return;
    }
    const missing = [['gender', 'Gender'], ['is_living', 'Living or Deceased']].filter(([k]) => !val(k));
    for (const k of ['gender', 'is_living']) form[k].classList.toggle('missing', missing.some(([m]) => m === k));
    if (missing.length) {
      toast(`Please choose ${missing.map(([, w]) => w).join(' and ')}. Both are required.`, 'error');
      form[missing[0][0]].focus();
      return;
    }
    const newPerson = {};
    for (const k of PERSON_FIELDS) newPerson[k] = k === 'is_living' ? (val(k) === '' ? null : val(k) === 'true') : val(k);
    const newDetails = {};
    for (const k of DETAIL_FIELDS) newDetails[k] = val(k);
    // Years only: keep "1952", "c. 1890" or "1930s".
    for (const [k, what] of [['birth_date', 'birth'], ['death_date', 'death']]) {
      if (!newDetails[k]) continue;
      const y = birthYear(newDetails[k]);
      if (!y) {
        toast(`Please enter just the year of ${what}, for example 1952 or c. 1890.`, 'error');
        form[k].focus();
        return;
      }
      newDetails[k] = y;
    }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;

    if (mode === 'add') {
      const link = { as: relation.as, of: relation.of };
      for (const k of ['other_parent', 'kind', 'confidence', 'status', 'start_date', 'end_date']) if (fd.has(k)) link[k] = val(k);
      const name = [newPerson.given_name, newPerson.surname].filter(Boolean).join(' ');
      const r = await send('add_person', { person: newPerson, details: newDetails, link },
        { target: relation.of, summary: `Add ${name} as ${relation.as} of ${shortName(of)}` }, m.close);
      // A new husband or wife: link them to the children left ticked, with
      // the same kind as the children's link to the first parent.
      if (relation.as === 'spouse' && r?.applied && typeof r.result === 'string') {
        const sid = r.result;
        let linked = 0;
        for (const cid of fd.getAll('also_child')) {
          const c = fam.byId.get(cid);
          const first = fam.parentLinks(cid).find((l) => l.parent_id === relation.of);
          if (!c) continue;
          await submitChange('add_link', { type: 'parent_child', parent_id: sid, child_id: cid, kind: first?.kind || 'biological', confidence: first?.confidence || 'confirmed' },
            { target: cid, summary: `Link ${name} as parent of ${shortName(c)}` }).then(() => linked++).catch((e) => console.warn('child link', e));
        }
        if (linked) store.emit();
      }
      if (r) onSaved?.(r);
    } else {
      // Send only what changed.
      const pChanges = {};
      const dChanges = {};
      const norm = (v) => (v === undefined || v === null ? '' : String(v));
      for (const k of PERSON_FIELDS) if (norm(newPerson[k]) !== norm(p[k] ?? (k === 'gender' ? 'unknown' : ''))) pChanges[k] = newPerson[k];
      for (const k of DETAIL_FIELDS) if (norm(newDetails[k]) !== norm(d[k] ?? (k === 'visibility' ? visSelect.options[0].value : ''))) dChanges[k] = newDetails[k];
      // Visibility always travels with detail edits, so the chosen privacy applies.
      if (Object.keys(dChanges).length) dChanges.visibility = newDetails.visibility;
      const changed = [...Object.keys(pChanges), ...Object.keys(dChanges).filter((k) => k !== 'visibility' || norm(d.visibility) !== newDetails.visibility)];
      const datePlan = dates ? dates.plan() : { steps: [] };
      if (datePlan.error) {
        toast(datePlan.error, 'error');
        btn.disabled = false;
        return;
      }
      if (datePlan.steps.length) {
        try {
          await dates.save(datePlan);
        } catch (err) {
          toast(err.message || 'The birthday or anniversary could not be saved.', 'error');
          btn.disabled = false;
          return;
        }
        if (!changed.length) {
          m.close();
          toast('Saved.', 'ok');
          return;
        }
      }
      if (!changed.length) {
        toast('Nothing was changed.');
        btn.disabled = false;
        return;
      }
      const r = await send('edit_person', { person_id: person.id, person: pChanges, details: dChanges },
        { target: person.id, summary: `Edit ${shortName(person)}: ${changed.map((k) => LABELS[k].toLowerCase()).join(', ')}` }, m.close);
      if (r) onSaved?.(r);
    }
    btn.disabled = false;
  });

  const title = mode === 'add' ? (relation.siblingOf ? 'Add brother or sister' : `Add ${relation.as}`) : `Edit ${shortName(person)}`;
  const m = modal(title, form, { guard: true });
  setTimeout(() => form.given_name.focus(), 50);
}

// Add, change or re-center a person's profile photo.
export async function openPhotoForm(person) {
  if (!(await claimGate())) return;
  const current = store.photoUrls.get(person.id);
  const input = h('input', { type: 'file', accept: 'image/*', name: 'photo' });
  const editor = photoEditor();
  const vis = select('visibility', VIS, person.photo_path ? (person.photo_visibility || 'branch') : 'branch');
  let picked = false;
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    try {
      await editor.load(f);
      picked = true;
    } catch {
      toast('That file could not be read as a picture.', 'error');
    }
  });
  if (current) {
    editor.load(current).catch(() => {
      toast('Could not open the current photo for moving. You can still choose a new one.', 'error');
    });
  }
  const form = h('form.form',
    h('p.form-note', current
      ? `Drag the photo to center it, or choose a different one. ${fullName(person)} has one profile photo.`
      : `One profile photo for ${fullName(person)}.`),
    field(current ? 'Choose a different photo' : 'Photo', input),
    h('p.form-note', 'Have a group photo with several relatives? ', h('a', { href: '#/faces', onclick: () => m.close() }, 'Pick each face from it'), '.'),
    editor.el,
    field('Who can see this photo', vis),
    publicWarning(vis, () => person.is_living !== false, 'this photo').note,
    h('div.form-actions',
      h('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'),
      h('button.btn.primary', { type: 'submit' }, canManage(person.id) ? 'Save photo' : 'Send for approval')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!editor.loaded) return toast('Please choose a photo first.', 'error');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Uploading…';
    try {
      const blob = await editor.toBlob();
      const path = await uploadPendingPhoto(blob);
      const what = picked || !current ? 'New photo' : 'Re-centered photo';
      await send('set_photo', { person_id: person.id, path, visibility: vis.value }, { target: person.id, summary: `${what} for ${shortName(person)}` }, m.close);
    } catch (err) {
      toast(err.message || 'Upload failed.', 'error');
    }
    btn.disabled = false;
    btn.textContent = canManage(person.id) ? 'Save photo' : 'Send for approval';
  });
  const m = modal('Profile photo', form, { guard: true });
}

export async function removePhoto(person) {
  if (!(await claimGate())) return;
  if (!(await confirmDialog(`Remove the photo of ${shortName(person)}?${canManage(person.id) ? '' : ' This will be checked before it happens.'}`, 'Remove photo'))) return;
  await send('remove_photo', { person_id: person.id }, { target: person.id, summary: `Remove photo of ${shortName(person)}` }, () => {});
}

// A search box that lets you pick one person.
export function personPicker(onPick, { placeholder = 'Search for a person', exclude = [] } = {}) {
  const input = h('input', { type: 'search', placeholder, autocomplete: 'off' });
  const list = h('ul.pick-list');
  const wrap = h('div.picker', input, list);
  input.addEventListener('input', () => {
    const res = searchPeople(store.fam, input.value, 8).filter((p) => !exclude.includes(p.id));
    list.replaceChildren(...res.map((p) => h('li', h('button', { type: 'button', onclick: (e) => {
      // The picker often sits inside a <label>: once this button is gone, some
      // browsers pass the click on to the label's first button (e.g. a tag's ✕).
      e.preventDefault();
      input.value = fullName(p);
      list.replaceChildren();
      onPick(p);
    } }, h('strong', fullName(p)), h('span.muted', ' ' + relationHint(store.fam, p.id))))));
  });
  return wrap;
}

export async function openLinkForm(person) {
  if (!(await claimGate())) return;
  let other = null;
  const type = select('rel', [['parent', `…is a parent of ${shortName(person)}`], ['child', `…is a child of ${shortName(person)}`], ['spouse', `…is a spouse of ${shortName(person)}`]], 'parent');
  const chosen = h('p.form-note', 'Nobody chosen yet.');
  const kind = select('kind', KINDS, 'biological');
  const conf = select('confidence', CONF, 'confirmed');
  const status = select('status', STATUSES, 'married');
  const pcBox = h('div', field('Relationship', kind), field('Is this certain?', conf));
  const spBox = h('div', { hidden: true }, field('Status', status));
  type.addEventListener('change', () => {
    pcBox.hidden = type.value === 'spouse';
    spBox.hidden = type.value !== 'spouse';
  });
  const form = h('form.form',
    h('p.form-note', 'Connect two people who are both already in the tree, for example to confirm which parent someone had.'),
    field('Person already in the tree', personPicker((p) => {
      other = p;
      chosen.textContent = `Chosen: ${fullName(p)}`;
    }, { exclude: [person.id] })),
    chosen,
    field('Who are they?', type), pcBox, spBox,
    h('div.form-actions',
      h('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'),
      h('button.btn.primary', { type: 'submit' }, store.isAdmin ? 'Save' : 'Send for approval')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!other) return toast('Please choose a person first.', 'error');
    let payload;
    let summary;
    if (type.value === 'spouse') {
      payload = { type: 'union', partner_a: person.id, partner_b: other.id, status: status.value };
      summary = `Link ${shortName(other)} as spouse of ${shortName(person)}`;
    } else {
      const [parent, child] = type.value === 'parent' ? [other, person] : [person, other];
      payload = { type: 'parent_child', parent_id: parent.id, child_id: child.id, kind: kind.value, confidence: conf.value };
      summary = `Link ${shortName(parent)} as parent of ${shortName(child)}`;
    }
    await send('add_link', payload, { target: person.id, summary }, m.close);
  });
  const m = modal('Link to someone in the tree', form, { guard: true });
}

export async function requestRemoveLink(person, kind, link, otherName) {
  if (!(await claimGate())) return;
  const msg = kind === 'union'
    ? `Remove the marriage between ${shortName(person)} and ${otherName}? Both people stay in the tree.`
    : `Remove the parent link between ${shortName(person)} and ${otherName}? Both people stay in the tree.`;
  if (!(await confirmDialog(msg, store.isAdmin ? 'Remove link' : 'Ask to remove'))) return;
  await send('remove_link', { type: kind, id: link.id }, { target: person.id, summary: `Remove link: ${shortName(person)} and ${otherName}` }, () => {});
}

export async function requestDelete(person) {
  if (!(await claimGate())) return;
  const kids = store.fam.childLinks(person.id).length;
  const msg = `Remove ${fullName(person)} from the tree?${kids ? ` Their ${kids} children stay in the tree but will no longer be connected through them.` : ''}`;
  if (!(await confirmDialog(msg, store.isAdmin ? 'Remove person' : 'Ask to remove'))) return;
  await send('delete_person', { person_id: person.id, name: fullName(person) }, { target: person.id, summary: `Remove ${fullName(person)}` }, () => {});
}
