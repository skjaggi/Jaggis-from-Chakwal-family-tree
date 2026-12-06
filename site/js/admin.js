// Screens for the admin (review changes, invites, members) and for members
// (their own submitted changes).
import {
  store, listRequests, approveChange, rejectChange, withdrawRequest, pendingPhotoUrl,
  listInvites, addInvite, removeMember, restoreMember, listRemoved, sendInviteEmail, listProfiles, updateProfile, personLabel,
  memberName, undoChange, revokeClaim, listSeniorIds, setSeniorAdmin,
} from './data.js';
import { config } from './config.js';
import { fullName } from './model.js';
import { h, clear, toast, formatWhen, field, select, confirmDialog } from './ui.js';
import { LABELS, personPicker } from './forms.js';
import { downloadGedcom } from './gedcom.js';
import { sendButtons } from './invite.js';
import { reminderSection } from './reminders.js';
import { completenessSection } from './completeness.js';
import { libraryReviewSection } from './library.js';

const KIND_TITLE = {
  add_person: 'Add a person', edit_person: 'Edit details', add_link: 'Add a relationship',
  remove_link: 'Remove a relationship', set_photo: 'New photo', remove_photo: 'Remove a photo', delete_person: 'Remove a person',
  claim_person: 'This is me',
};

function valueText(k, v) {
  if (k === 'is_living') return v === true ? 'Living' : v === false ? 'Deceased' : 'Not sure';
  if (k === 'visibility') return v === 'public' ? 'Public' : 'Family branch only';
  return v === null || v === undefined || v === '' ? '(empty)' : String(v);
}

export function describe(req, emailOf) {
  const fam = store.fam;
  const p = req.payload || {};
  const rows = [];
  const add = (label, value) => rows.push(h('div.dl-row', h('dt', label), h('dd', value)));
  if (req.kind === 'add_person') {
    const l = p.link || {};
    add('Relationship', `${l.as} of ${personLabel(l.of)}${l.other_parent ? ` and ${personLabel(l.other_parent)}` : ''}${l.kind && l.kind !== 'biological' ? ` (${l.kind})` : ''}${l.confidence === 'uncertain' ? ' (not certain)' : ''}${l.status && l.status !== 'married' ? ` (${l.status})` : ''}`);
    for (const [k, v] of Object.entries(p.person || {})) if (v !== '' && v !== null && !(k === 'gender' && v === 'unknown')) add(LABELS[k] || k, valueText(k, v));
    for (const [k, v] of Object.entries(p.details || {})) if (v !== '' && v !== null) add(LABELS[k] || k, valueText(k, v));
  } else if (req.kind === 'edit_person') {
    const cur = fam.byId.get(p.person_id) || {};
    const curD = fam.details.get(p.person_id) || {};
    for (const [k, v] of Object.entries(p.person || {})) add(LABELS[k] || k, h('span', h('s.muted', valueText(k, cur[k])), ' → ', h('strong', valueText(k, v))));
    for (const [k, v] of Object.entries(p.details || {})) {
      if (k === 'visibility' && curD.visibility === v) continue;
      add(LABELS[k] || k, h('span', h('s.muted', valueText(k, curD[k])), ' → ', h('strong', valueText(k, v))));
    }
  } else if (req.kind === 'add_link') {
    if (p.type === 'union') add('Marriage', `${personLabel(p.partner_a)} and ${personLabel(p.partner_b)} (${p.status})`);
    else add('Parent link', `${personLabel(p.parent_id)} is ${p.kind && p.kind !== 'biological' ? p.kind + ' ' : ''}parent of ${personLabel(p.child_id)}${p.confidence === 'uncertain' ? ' (not certain)' : ''}`);
  } else if (req.kind === 'set_photo') {
    add('Person', personLabel(p.person_id));
    add('Who can see it', valueText('visibility', p.visibility));
    const img = h('img.review-photo', { alt: 'Submitted photo' });
    pendingPhotoUrl(p.path).then((u) => u && (img.src = u));
    rows.push(img);
  } else if (req.kind === 'remove_photo') {
    add('Person', personLabel(p.person_id));
    const url = store.photoUrls.get(p.person_id);
    if (url) rows.push(h('img.review-photo', { src: url, alt: 'Photo to be removed' }));
  } else if (req.kind === 'delete_person') {
    add('Person', p.name || personLabel(p.person_id));
  } else if (req.kind === 'remove_link') {
    add('Link', req.summary || '');
  } else if (req.kind === 'claim_person') {
    add('Says they are', personLabel(req.target_person_id));
    add('If approved', 'They can add and edit their own family below this box, and their changes appear right away. They also approve suggestions for it.');
  }
  return h('div',
    h('p.muted.small', `${emailOf(req.submitted_by)} · ${formatWhen(req.submitted_at)}`),
    h('dl.details', rows));
}

export async function renderReview(container) {
  const admin = store.isAdmin;
  const title = admin ? 'Changes waiting for approval' : store.claimedId ? 'Suggestions for your part of the tree' : 'Waiting for you to confirm';
  clear(container, h('h1', title), h('p.muted', 'Loading…'));
  let pending;
  let recent = [];
  let emails = new Map();
  try {
    pending = await listRequests({ status: 'pending' });
    // Owners review other people's suggestions; their own wait for the admin.
    if (!admin) pending = pending.filter((r) => r.submitted_by !== store.session.user.id);
    if (admin) {
      recent = await listRequests({ status: null });
      emails = new Map((await listProfiles()).map((u) => [u.id, u.display_name || u.email]));
    } else {
      const ids = [...new Set(pending.map((r) => r.submitted_by))];
      emails = new Map(await Promise.all(ids.map(async (id) => [id, await memberName(id)])));
    }
  } catch (e) {
    return clear(container, h('h1', title), h('p.notice', e.message));
  }
  const emailOf = (id) => emails.get(id) || 'Unknown member';
  const library = await libraryReviewSection(() => renderReview(container), emailOf).catch(() => null);

  const card = (req) => {
    const note = h('input', { type: 'text', placeholder: 'Note to the member (optional)' });
    const buttons = h('div.form-actions',
      h('button.btn.danger', { type: 'button', onclick: async () => {
        buttons.querySelectorAll('button').forEach((b) => (b.disabled = true));
        try {
          await rejectChange(req, note.value || null);
          toast('Declined.');
          renderReview(container);
        } catch (e) {
          toast(e.message, 'error');
          buttons.querySelectorAll('button').forEach((b) => (b.disabled = false));
        }
      } }, 'Decline'),
      h('button.btn.primary', { type: 'button', onclick: async () => {
        buttons.querySelectorAll('button').forEach((b) => (b.disabled = true));
        try {
          await approveChange(req, note.value || null);
          toast('Approved and added to the tree.', 'ok');
          renderReview(container);
        } catch (e) {
          toast(e.message, 'error');
          buttons.querySelectorAll('button').forEach((b) => (b.disabled = false));
        }
      } }, 'Approve'));
    return h('article.req-card',
      h('h3', KIND_TITLE[req.kind] || req.kind, req.summary ? h('span.muted', ` · ${req.summary}`) : null),
      describe(req, emailOf), note, buttons);
  };

  // The admin can undo an approved edit, addition or claim.
  const undoBtn = (r) => (r.status === 'approved' && ['edit_person', 'add_person', 'claim_person'].includes(r.kind)
    ? h('button.btn.small', { type: 'button', onclick: async () => {
      const what = r.kind === 'add_person' ? 'This removes the person who was added.' : r.kind === 'claim_person' ? 'They will no longer look after this part of the tree.' : 'The details go back to how they were before.';
      if (!(await confirmDialog(`Undo "${r.summary || KIND_TITLE[r.kind]}"? ${what}`, 'Undo'))) return;
      try {
        await undoChange(r);
        toast('Undone.', 'ok');
        renderReview(container);
      } catch (e) {
        toast(e.message, 'error');
      }
    } }, 'Undo') : null);

  clear(container,
    h('h1', title),
    admin ? null : h('p.muted', 'You look after this part of the tree, so you can approve or decline what other family members suggest for it. Anything you decline can still be suggested again.'),
    pending.length ? pending.map(card) : h('p.empty', library ? 'No changes to the tree waiting.' : 'Nothing waiting. 🎉'),
    library,
    admin ? [h('h2', 'Recent decisions'),
      recent.length ? h('ul.history', recent.slice(0, 40).map((r) =>
        h('li', h('span.tag' + (r.status === 'approved' ? '.ok' : '.warn'), r.status), ' ', r.summary || KIND_TITLE[r.kind],
          h('span.muted', ` · ${emailOf(r.submitted_by)} · ${formatWhen(r.reviewed_at)}`), ' ', undoBtn(r),
          r.review_note ? h('div.muted.small', `Note: ${r.review_note}`) : null)))
        : h('p.muted', 'None yet.')] : null);
}

export async function renderMine(container) {
  clear(container, h('h1', 'My changes'), h('p.muted', 'Loading…'));
  let pending;
  let done;
  try {
    [pending, done] = await Promise.all([listRequests({ status: 'pending', mine: true }), listRequests({ status: null, mine: true })]);
  } catch (e) {
    return clear(container, h('h1', 'My changes'), h('p.notice', e.message));
  }
  const item = (r) => h('li',
    h('span.tag' + (r.status === 'approved' ? '.ok' : r.status === 'rejected' ? '.warn' : ''), r.status === 'rejected' ? 'declined' : r.status),
    ' ', r.summary || KIND_TITLE[r.kind], h('span.muted', ` · ${formatWhen(r.submitted_at)}`),
    r.review_note ? h('div.muted.small', `Admin's note: ${r.review_note}`) : null,
    r.status === 'pending' ? h('details.pending-detail', h('summary', 'See what you changed'), describe(r, () => 'You')) : null,
    r.status === 'pending' ? h('button.btn.small.ghost', { type: 'button', onclick: async () => {
      if (!(await confirmDialog('Withdraw this change?', 'Withdraw'))) return;
      try {
        await withdrawRequest(r);
        renderMine(container);
      } catch (e) {
        toast(e.message, 'error');
      }
    } }, 'Withdraw') : null);
  clear(container,
    h('h1', 'My changes'),
    h('p.muted', `Your changes are not visible in the tree until the admin approves them. Until then you can see them here, and on the person's card.`),
    h('h2', 'Waiting'), pending.length ? h('ul.history', pending.map(item)) : h('p.muted', 'Nothing waiting.'),
    h('h2', 'Decided'), done.length ? h('ul.history', done.map(item)) : h('p.muted', 'Nothing yet.'));
}

export async function renderAdmin(container) {
  clear(container, h('h1', 'Family members and invites'), h('p.muted', 'Loading…'));
  let invites;
  let profiles;
  let removed;
  let seniors;
  try {
    [invites, profiles, removed, seniors] = await Promise.all([listInvites(), listProfiles(), listRemoved().catch(() => []), listSeniorIds().catch(() => null)]);
    const gone = new Set(removed.map((r) => r.email));
    profiles = profiles.filter((u) => !gone.has(u.email));
  } catch (e) {
    return clear(container, h('h1', 'Family members and invites'), h('p.notice', e.message));
  }
  const names = new Map(profiles.map((u) => [u.id, u.display_name || u.email]));

  let chosen = null;
  const chosenLabel = h('span.muted.small', 'Not linked yet');
  const form = h('form.form.invite-form',
    h('div.row2',
      field('Email *', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'off' })),
      field('Name', h('input', { name: 'display_name', type: 'text' }))),
    field('Who are they in the tree?', personPicker((p) => {
      chosen = p;
      chosenLabel.textContent = `Linked to ${fullName(p)}`;
    }), 'Linking decides which branch details and photos they can see.'),
    chosenLabel,
    // Only Senior Admins can invite someone as an admin.
    store.isSenior
      ? field('Role', select('role', [['member', 'Member: suggests changes'], ['admin', 'Admin: changes the whole tree and approves changes']], 'member'))
      : h('input', { type: 'hidden', name: 'role', value: 'member' }),
    h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Add invite')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!email.includes('@')) return toast('Please enter an email address.', 'error');
    try {
      await addInvite({ email, display_name: form.display_name.value.trim(), person_id: chosen?.id, role: form.role.value });
      try {
        toast(`Invite added. ${await sendInviteEmail(email.toLowerCase())}`, 'ok');
      } catch (mailErr) {
        toast(`Invite added, but the email didn't go out (${mailErr.message}). Use the Email or WhatsApp button next to ${email}.`, 'error');
      }
      renderAdmin(container);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  const memberRow = (u) => {
    const label = h('span', u.person_id ? personLabel(u.person_id) : h('em.muted', 'not linked'));
    const picker = personPicker(async (p) => {
      try {
        await updateProfile(u.id, { person_id: p.id });
        toast(`${u.email} is now linked to ${fullName(p)}.`, 'ok');
        renderAdmin(container);
      } catch (err) {
        toast(err.message, 'error');
      }
    }, { placeholder: 'Change who they are' });
    // Roles: only Senior Admins make or remove admins; only the site owner
    // makes or removes Senior Admins. The database checks this too.
    const isSeniorRow = u.role === 'admin' && !!seniors?.has(u.id);
    const current = isSeniorRow ? 'senior' : u.role;
    const roles = [['member', 'Member'], ['admin', 'Admin']];
    if (isSeniorRow || (seniors && store.isOwner)) roles.push(['senior', 'Senior Admin']);
    const roleSel = select('role', roles, current);
    roleSel.setAttribute('aria-label', `Role of ${u.display_name || u.email}`);
    roleSel.disabled = u.id === store.session.user.id || !store.isSenior || (isSeniorRow && !store.isOwner);
    roleSel.title = !store.isSenior ? 'Only a Senior Admin can change roles'
      : isSeniorRow && !store.isOwner ? 'Only the site owner can change a Senior Admin' : '';
    roleSel.addEventListener('change', async () => {
      const want = roleSel.value;
      try {
        if (want === 'senior') await setSeniorAdmin(u.id, true);
        else {
          if (isSeniorRow) await setSeniorAdmin(u.id, false);
          if (want !== u.role) await updateProfile(u.id, { role: want });
        }
        toast('Role updated.', 'ok');
        renderAdmin(container);
      } catch (err) {
        toast(err.message, 'error');
        roleSel.value = current;
      }
    });
    const roleTag = isSeniorRow ? h('span.tag.ok', 'Senior Admin') : u.role === 'admin' ? h('span.tag', 'Admin') : null;
    return h('li.member', h('div', h('strong', u.display_name || u.email), roleTag ? ' ' : null, roleTag, h('div.muted.small', u.email), u.claimed_person_id ? h('div.small', h('span.tag.ok', 'Branch admin'), ` of ${personLabel(u.claimed_person_id)}`) : null), h('div', 'In tree: ', label), picker, roleSel);
  };

  // Branch admins: who has claimed which box, how many people that covers,
  // who invited them, and a way to take it away.
  const fam = store.fam;
  const branchSize = (id) => {
    const seen = new Set([id]);
    const stack = [id];
    while (stack.length) {
      for (const { person: c } of fam.children(stack.pop())) if (!seen.has(c.id)) { seen.add(c.id); stack.push(c.id); }
    }
    for (const x of [...seen]) for (const { person: sp } of fam.spouses(x)) seen.add(sp.id);
    return seen.size;
  };
  const inviterOf = new Map(invites.map((i) => [i.email, i.invited_by]));
  const keepers = profiles.filter((u) => u.claimed_person_id)
    .sort((a, b) => (fam.byId.get(a.claimed_person_id)?.generation ?? 99) - (fam.byId.get(b.claimed_person_id)?.generation ?? 99));
  const branchAdmins = h('section', h('h2', `Branch admins (${keepers.length})`),
    h('p.muted', 'Family members who claimed their own box with "This is me". Each one can change their own family below that box straight away and approve suggestions for it. Removing someone here takes that away; their account and past changes stay.'),
    keepers.length ? h('table.dash-table.branch-admins',
      h('thead', h('tr', h('th', 'Branch admin'), h('th', 'Their box'), h('th', 'People in their branch'), h('th', 'Invited by'), h('th', ''))),
      h('tbody', keepers.map((u) => h('tr',
        h('td', h('strong', u.display_name || u.email), h('div.muted.small', u.email)),
        h('td', h('a', { href: `#/tree/${u.claimed_person_id}?p=${u.claimed_person_id}` }, personLabel(u.claimed_person_id))),
        h('td', fam.byId.has(u.claimed_person_id) ? String(branchSize(u.claimed_person_id)) : '—'),
        h('td', names.get(inviterOf.get(u.email)) || h('span.muted', 'the admin')),
        h('td', h('button.btn.small.ghost.danger', { type: 'button', onclick: async () => {
          if (!(await confirmDialog(`Remove ${u.display_name || u.email} as branch admin of ${personLabel(u.claimed_person_id)}? Their changes will need approval again.`, 'Remove'))) return;
          try {
            await revokeClaim(u.id);
            toast('Removed as branch admin.', 'ok');
            renderAdmin(container);
          } catch (err) {
            toast(err.message, 'error');
          }
        } }, 'Remove as branch admin')))))) : h('p.muted', 'Nobody has claimed a box yet.'));

  clear(container,
    h('h1', 'Family members and invites'),
    branchAdmins,
    completenessSection(invites, profiles, removed || []),
    h('section', h('h2', 'Invite someone'),
      h('p.muted', 'Only invited emails can sign in. After you add them here, the site emails them an invitation; the WhatsApp and Copy buttons are there if you would rather send it yourself. Family members can also invite relatives from Invite in the menu; you will see who invited whom below. Removing someone also stops them from signing in, and can be undone.'),
      form),
    reminderSection(invites, profiles),
    h('section', h('h2', `Invites (${invites.length})`),
      invites.length ? h('ul.history', invites.map((i) => h('li',
        h('strong', i.email), i.display_name ? ` (${i.display_name})` : '',
        h('span.muted', ` · ${i.person_id ? personLabel(i.person_id) : 'not linked'} · ${i.role} · ${i.accepted_at ? 'signed in ' + formatWhen(i.accepted_at) : 'not signed in yet'}${i.invited_by && i.invited_by !== store.session.user.id && names.get(i.invited_by) ? ` · invited by ${names.get(i.invited_by)}` : ''}`),
        i.accepted_at ? null : sendButtons(i),
        h('button.btn.small.ghost', { type: 'button', onclick: async () => {
          if (!(await confirmDialog(`Remove ${i.display_name || i.email}? They won't be able to sign in any more, and if they are signed in now they are signed out within the hour. Changes they already made stay in the tree. You can undo this under Removed below.`, 'Remove'))) return;
          try {
            await removeMember(i.email);
            toast(`Removed ${i.display_name || i.email}. They can no longer sign in.`, 'ok');
          } catch (e) { toast(e.message, 'error'); }
          renderAdmin(container);
        } }, 'Remove')))) : h('p.muted', 'No invites yet.')),
    removed.length ? h('section', h('h2', `Removed (${removed.length})`),
      h('p.muted', "These people can't sign in. Restore gives them their invite and login back, and their box if nobody else has claimed it."),
      h('ul.history', removed.map((r) => h('li',
        h('strong', r.email), r.snapshot?.invite?.display_name ? ` (${r.snapshot.invite.display_name})` : '',
        h('span.muted', ` · removed ${formatWhen(r.removed_at)}`),
        h('button.btn.small.ghost', { type: 'button', onclick: async () => {
          try {
            const res = await restoreMember(r.email);
            toast(`Restored ${r.email}.${r.snapshot?.profile?.claimed_person_id && !res?.boxBack ? ' Their box was claimed by someone else meanwhile, so they need to claim again.' : ''}`, 'ok');
          } catch (e) { toast(e.message, 'error'); }
          renderAdmin(container);
        } }, 'Restore'))))) : null,
    h('section', h('h2', `Members who have signed in (${profiles.length})`),
      h('p.muted', store.isSenior
        ? `Admins change the whole tree straight away, remove people, approve everything on Review and manage members. Senior Admins can also make or remove admins and use the Book maker, Ask AI and View as a member.${store.isOwner ? ' Only you, as the site owner, can make someone a Senior Admin.' : ''}`
        : 'Only a Senior Admin can make someone an admin or take it away.'),
      h('ul.members', profiles.map(memberRow))),
    h('section', h('h2', 'Export'),
      h('p.muted', 'Download the whole tree as a PDF family book, or as a GEDCOM file for genealogy programs.'),
      h('a.btn', { href: '#/export' }, 'Open Export')));
}
