// Reminders (Sunil, 10 Dec 2026): the Dashboard's "Coming up" card, with
// birthdays this week (day and month, members only) and the round-number
// years of this year (from the birth, death and marriage years in the tree),
// and the Birthday line on a person's card.
import { store, canManage, saveBirthday, removeBirthday, saveAnniversary, removeAnniversary, setMarriageYear, loadData, loadBirthdays, loadAnniversaries, loadDeathDays, saveDeathDay, removeDeathDay } from './data.js';
import { shortName } from './model.js';
import { milestones, upcomingBirthdays, upcomingAnniversaries } from './kin.js';
import { h, clear, toast, modal, field, confirmDialog } from './ui.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ordinalWord = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
export const dayMonth = (bd) => new Date(2000, bd.month - 1, bd.day).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const personHref = (id) => `#/tree/${store.fam.defaultRootId}?p=${id}`;
const link = (id) => h('a', { href: personHref(id) }, shortName(store.fam.byId.get(id)));

// Names in a sentence become links ("Linda Harper turns 70").
function linked(text, ids) {
  let parts = [text];
  for (const id of ids) {
    const name = shortName(store.fam.byId.get(id));
    parts = parts.flatMap((p) => {
      if (typeof p !== 'string' || !p.includes(name)) return [p];
      const i = p.indexOf(name);
      return [p.slice(0, i), link(id), p.slice(i + name.length)];
    });
  }
  return parts;
}

export function comingUpCard(today = new Date()) {
  const fam = store.fam;
  const year = today.getFullYear();
  const showBirthdays = store.signedIn && store.birthdaysReady;
  const soonBirthdays = showBirthdays ? upcomingBirthdays(fam, store.birthdays, today).map((x) => ({ ...x, kind: 'birthday' })) : [];
  const soonAnniversaries = showBirthdays && store.anniversariesReady ? upcomingAnniversaries(fam, store.anniversaries, today).map((x) => ({ ...x, kind: 'anniversary' })) : [];
  const soon = [...soonBirthdays, ...soonAnniversaries].sort((a, b) => a.inDays - b.inDays);
  const thisYear = milestones(fam, year);
  // From November, next year's round numbers too, so nobody is caught out.
  const nextYear = today.getMonth() >= 10 ? milestones(fam, year + 1) : [];
  const icon = { birthday: '🎉', anniversary: '💍', remember: '🕯' };
  const list = (items) => h('ul.coming-list', items.map((x) => h('li', h('span.coming-icon', { 'aria-hidden': 'true' }, icon[x.kind]), h('span', linked(x.text, x.people)))));
  const when = (x) => (x.inDays === 0 ? 'Today' : x.inDays === 1 ? 'Tomorrow' : x.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }));
  return h('section.dash-card.coming-card', { id: 'coming-up' },
    h('h2', 'Coming up'),
    showBirthdays ? [
      h('h3', store.anniversariesReady ? '🎂 Birthdays and anniversaries this week' : '🎂 Birthdays this week'),
      soon.length ? h('ul.coming-list', soon.map((x) => h('li', { class: x.inDays === 0 ? 'today' : null },
        h('span.coming-icon', { 'aria-hidden': 'true' }, x.kind === 'anniversary' ? '💍' : x.inDays === 0 ? '🎂' : '🎈'),
        x.kind === 'anniversary'
          ? h('span', h('strong', when(x)), ' · ', link(x.people[0]), ' and ', link(x.people[1]), x.years ? `: ${ordinalWord(x.years)} wedding anniversary` : ': wedding anniversary')
          : h('span', h('strong', when(x)), ' · ', link(x.id), x.turns ? ` turns ${x.turns}` : ''))))
        : h('p.muted.small', store.birthdays.size || store.anniversaries.size ? 'Nothing in the next 7 days.' : 'No birthdays or anniversaries added yet. Tap Edit on someone\'s card and add them under "Birthday and anniversary" (day and month).'),
    ] : null,
    h('h3', `🗓 This year (${year})`),
    thisYear.length ? list(thisYear) : h('p.muted.small', 'No round-number birthdays or anniversaries this year from the years in the tree.'),
    nextYear.length ? [h('h3', `Next year (${year + 1})`), list(nextYear)] : null,
    showBirthdays && !store.preview && !store.viewAs ? reminderStatus() : null,
    h('p.muted.small', showBirthdays
      ? 'Birthdays and anniversaries use the day and month added on each card, and only family members who are signed in see them. The yearly milestones come from the birth, death and marriage years in the tree.'
      : 'Worked out from the birth, death and marriage years in the tree.'));
}

// The Birthday line on a person's card, with Add / Change for members.
export function birthdayRow(p) {
  if (!store.signedIn || !store.birthdaysReady) return null;
  const bd = store.birthdays.get(p.id);
  const mine = bd && bd.added_by === store.session?.user?.id;
  const canChange = !bd || store.isAdmin || mine || canManage(p.id, 'person');
  const readOnly = store.preview || store.viewAs;
  const box = h('div.birthday-row');
  clear(box,
    h('span', h('span', { 'aria-hidden': 'true' }, '🎂 '), bd ? [h('strong', 'Birthday: '), dayMonth(bd)] : h('span.muted', 'No birthday added'),
      store.deathDays.get(p.id) ? [h('br'), h('span', { 'aria-hidden': 'true' }, '🕯 '), h('strong', 'Died on: '), dayMonth(store.deathDays.get(p.id))] : null),
    !readOnly && canChange ? h('button.btn.small.ghost', { type: 'button', onclick: () => openBirthdayForm(p) }, bd ? 'Change' : 'Add birthday') : null);
  return box;
}

export function openBirthdayForm(p) {
  const bd = store.birthdays.get(p.id);
  const month = h('select', { name: 'month' }, h('option', { value: '' }, 'Month'), MONTHS.map((m, i) => h('option', { value: String(i + 1), selected: bd?.month === i + 1 }, m)));
  const day = h('select', { name: 'day' }, h('option', { value: '' }, 'Day'), Array.from({ length: 31 }, (_, i) => h('option', { value: String(i + 1), selected: bd?.day === i + 1 }, String(i + 1))));
  const form = h('form.form',
    h('p.form-note', `The day and month ${shortName(p)} celebrates, without a year. Only family members who are signed in see it, never visitors. It shows on the Dashboard in the week of the birthday.`),
    h('div.row2', field('Month', month), field('Day', day)),
    h('div.form-actions',
      bd ? h('button.btn.ghost.danger', { type: 'button', onclick: async () => {
        if (!(await confirmDialog(`Remove ${shortName(p)}'s birthday?`, 'Remove'))) return;
        try { await removeBirthday(p.id); m.close(); toast('Birthday removed.', 'ok'); store.emit(); } catch (e) { toast(e.message, 'error'); }
      } }, 'Remove') : null,
      h('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'),
      h('button.btn.primary', { type: 'submit' }, 'Save')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mo = Number(month.value);
    const d = Number(day.value);
    if (!mo || !d) return toast('Please pick the month and the day.', 'error');
    if (d > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]) return toast(`${MONTHS[mo - 1]} has no day ${d}.`, 'error');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await saveBirthday(p.id, mo, d);
      m.close();
      toast(`Saved: ${shortName(p)}'s birthday is ${dayMonth({ month: mo, day: d })}.`, 'ok');
      store.emit();
    } catch (err) {
      toast(err.message || 'Something went wrong.', 'error');
      btn.disabled = false;
    }
  });
  const m = modal(`🎂 ${shortName(p)}'s birthday`, form);
}

// ---------------------------------------------------------------- reminder emails
// My account › Reminder emails: a "Coming up" email every Monday or on the 1st
// of each month, off unless the member turns it on. Sent by the coming-up
// function; "Show me a sample" asks it for the email as it would look today.
export async function myReminderChoice() {
  const uid = store.session?.user?.id;
  if (!uid) return { ready: false, frequency: 'off' };
  try {
    const { data, error } = await store.sb.from('reminder_emails').select('frequency').eq('user_id', uid);
    if (error) return { ready: false, frequency: 'off' };
    return { ready: true, frequency: data?.[0]?.frequency || 'off' };
  } catch { return { ready: false, frequency: 'off' }; }
}

const choiceWords = { weekly: 'every Monday', monthly: 'on the 1st of each month' };

// On the Coming up card: "Get these by email" when off; when on, says so plainly
// with Change and a one-tap "Turn off emails", so nobody wonders how to stop them.
function reminderStatus() {
  const box = h('div.reminder-status', { 'aria-live': 'polite' });
  const fill = async () => {
    const now = await myReminderChoice();
    if (!box.isConnected && box.dataset.filled) return;
    box.dataset.filled = '1';
    if (!now.ready || now.frequency === 'off') {
      clear(box, h('p', h('button.btn.small', { type: 'button', onclick: () => openReminderEmails() }, '📧 Get these by email')));
      return;
    }
    clear(box, h('p.reminder-on',
      h('span', '✅ ', h('strong', `You get these by email ${choiceWords[now.frequency]}.`)),
      h('span.reminder-on-actions',
        h('button.btn.small', { type: 'button', onclick: () => openReminderEmails() }, 'Change'),
        h('button.btn.small', { type: 'button', onclick: async (e) => {
          e.target.disabled = true;
          try { await setReminderChoice('off'); toast('Done. No more reminder emails.', 'ok'); }
          catch (err) { toast(err.message || 'Something went wrong.', 'error'); e.target.disabled = false; }
        } }, '🔕 Turn off emails'))));
  };
  document.addEventListener('reminders-changed', () => { if (box.isConnected) fill(); });
  fill();
  return box;
}

async function setReminderChoice(frequency) {
  const uid = store.session.user.id;
  const { data: had } = await store.sb.from('reminder_emails').select('frequency').eq('user_id', uid);
  if (frequency === 'off') {
    const { error } = await store.sb.from('reminder_emails').delete().eq('user_id', uid);
    if (error) throw error;
  } else if (had?.length) {
    const { error } = await store.sb.from('reminder_emails').update({ frequency }).eq('user_id', uid);
    if (error) throw error;
  } else {
    const { error } = await store.sb.from('reminder_emails').insert({ user_id: uid, frequency });
    if (error) throw error;
  }
  document.dispatchEvent(new Event('reminders-changed'));
}

export async function openReminderEmails() {
  const now = await myReminderChoice();
  if (!now.ready) return toast('Reminder emails are not switched on for this site yet.', 'error');
  const email = store.session?.user?.email || 'your email';
  const opt = (value, title, text) => h('label.reminder-opt',
    h('input', { type: 'radio', name: 'frequency', value, checked: now.frequency === value }),
    h('span', h('strong', title), h('span.muted.small', text)));
  const sampleBox = h('div.email-sample', { hidden: true });
  const form = h('form.form',
    now.frequency !== 'off' ? h('p.reminder-on', '✅ ', h('strong', `You are signed up: emails go to ${email} ${choiceWords[now.frequency]}.`), ' To stop them, choose "No emails" and tap Save.') : null,
    h('p.form-note', `Get "Coming up" by email at ${email}: family birthdays, and this year's round-number birthdays and anniversaries, so you never miss one.`),
    h('fieldset.reminder-opts', h('legend', 'How often?'),
      opt('weekly', 'Every Monday', 'Birthdays in the coming week. The first Monday of the month also lists this year\'s milestones.'),
      opt('monthly', 'On the 1st of each month', 'All birthdays that month, and this year\'s milestones.'),
      opt('off', now.frequency === 'off' ? 'No emails' : 'No emails (turn them off)', 'You can still see everything on the Dashboard.')),
    h('p.muted.small', 'If there is nothing coming up, no email is sent. Every email has a "Stop these emails" link.'),
    h('div.form-actions',
      h('button.btn', { type: 'button', onclick: async (e) => {
        const kind = form.elements.frequency.value === 'monthly' ? 'monthly' : 'weekly';
        e.target.disabled = true;
        try {
          const { data, error } = await store.sb.functions.invoke('coming-up', { body: { preview: kind } });
          if (error || !data?.html) throw new Error(data?.error || 'Could not make a sample right now.');
          clear(sampleBox, h('p.small', h('strong', 'Subject: '), data.subject, data.empty ? h('span.muted', ' (nothing coming up right now, so this one would not be sent)') : null),
            h('iframe', { title: 'Sample email', sandbox: '', srcdoc: data.html }));
          sampleBox.hidden = false;
        } catch (err) { toast(err.message, 'error'); }
        e.target.disabled = false;
      } }, 'Show me a sample'),
      h('button.btn.primary', { type: 'submit' }, 'Save')),
    sampleBox);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const choice = form.elements.frequency.value || 'off';
    try {
      await setReminderChoice(choice);
      m.close();
      toast(choice === 'off' ? 'Done. No reminder emails.' : choice === 'weekly' ? 'Done. You will get "Coming up" every Monday morning.' : 'Done. You will get "Coming up" on the 1st of each month.', 'ok');
    } catch (err) { toast(err.message || 'Something went wrong.', 'error'); }
  });
  const m = modal('📧 Reminder emails', form, { wide: true });
}

// "Stop these emails" in a reminder email opens the site with ?stop-reminders=<token>.
export async function stopRemindersFromLink() {
  const params = new URLSearchParams(location.search);
  const token = params.get('stop-reminders');
  if (!token) return;
  params.delete('stop-reminders');
  history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  try {
    const { data, error } = await store.sb.functions.invoke('coming-up', { body: { stop: token } });
    if (error) throw error;
    toast(data?.stopped ? 'Done. You will not get "Coming up" emails any more. You can turn them on again under My account.' : 'These emails were already stopped.', 'ok');
  } catch { toast('Sorry, that did not work. Please try again, or turn them off under My account › Reminder emails.', 'error'); }
}

// ---------------------------------------------------------------- Edit form
// In a person's Edit form (Sunil, 10 Dec 2026): the month and day of birth and
// of death right beside the Birth year and Death year (the years stay in the
// tree; month and day are for signed-in family members only), and for each
// marriage the wedding anniversary: year married, month and day. Living or
// not, they are family history. Saved straight away with the form (they do
// not wait for approval).
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function monthDay(prefix, now, disabled) {
  const month = h('select', { name: `${prefix}_month`, disabled, 'aria-label': 'Month' }, h('option', { value: '' }, 'Month'), MONTHS.map((m, i) => h('option', { value: String(i + 1), selected: now?.month === i + 1 }, m.slice(0, 3))));
  const day = h('select', { name: `${prefix}_day`, disabled, 'aria-label': 'Day' }, h('option', { value: '' }, 'Day'), Array.from({ length: 31 }, (_, i) => h('option', { value: String(i + 1), selected: now?.day === i + 1 }, String(i + 1))));
  return { month, day };
}
// Couples that were married (not "partners"), for the anniversary lines.
const MARRIED = ['married', 'widowed', 'divorced', 'separated'];

export function datesFields(p) {
  if (!p?.id || !store.signedIn || !store.birthdaysReady || store.preview || store.viewAs) return null;
  const me = store.session?.user?.id;
  const mayChange = (row) => !row || store.isAdmin || row.added_by === me || canManage(p.id, 'person');
  const bd = store.birthdays.get(p.id);
  const bdCan = mayChange(bd);
  const b = monthDay('bd', bd, !bdCan);
  const dd = store.deathDaysReady ? store.deathDays.get(p.id) : null;
  const ddCan = mayChange(dd);
  const dth = store.deathDaysReady ? monthDay('dd', dd, !ddCan) : null;
  const marriages = store.anniversariesReady ? store.fam.spouses(p.id).filter(({ union: u }) => u.id && MARRIED.includes(u.status)) : [];
  const ann = marriages.map(({ person: q, union: u }) => {
    const an = store.anniversaries.get(u.id);
    const yearCan = store.isAdmin || canManage(u.partner_a, 'person') || canManage(u.partner_b, 'person');
    const anCan = !an || store.isAdmin || an.added_by === me || yearCan;
    const year = h('input', { type: 'text', name: `ann_year_${u.id}`, value: u.start_date || '', inputmode: 'numeric', maxlength: 4, placeholder: 'Year', disabled: !yearCan, 'aria-label': 'Year married' });
    const md = monthDay(`ann_${u.id}`, an, !anCan);
    const el = field(`Married to ${q ? shortName(q) : 'spouse'}: wedding date`, h('div.row3.dates-row', year, md.month, md.day),
      yearCan ? null : 'Only the admin or the couple\'s branch admin can change the year.');
    return { u, q, an, year, md, yearCan, anCan, el };
  });
  const note = 'Month and day (optional)';
  // Year, month and day on one line, like the wedding date.
  const lock = 'Only whoever added the month and day, the branch admin or the admin can change them.';
  const birth = (yearInput) => field('Birth date', h('div.row3.dates-row', yearInput, b.month, b.day), bdCan ? null : lock);
  const death = dth ? (yearInput) => field('Death date', h('div.row3.dates-row', yearInput, dth.month, dth.day), ddCan ? null : lock) : null;
  const married = ann.length ? h('div.dates-married', ann.map((a) => a.el)) : null;
  const privacy = h('p.field-hint.dates-privacy', `Fill in what you know; leave the rest empty. ${note}: only family members who are signed in see the month and day, never visitors. Birthdays and anniversaries show on the Dashboard under Coming up.`);

  const pick = (m, d) => (m.value || d.value ? { month: Number(m.value), day: Number(d.value) } : null);
  const check = (v, what) => {
    if (!v) return null;
    if (!v.month || !v.day) return `Please pick both the month and the day of ${what}, or leave both empty.`;
    if (v.day > DAYS_IN[v.month - 1]) return `${MONTHS[v.month - 1]} has no day ${v.day}.`;
    return null;
  };
  const same = (a, v) => (!a && !v) || (a && v && a.month === v.month && a.day === v.day);
  // What would change, or an error to show.
  function plan() {
    const steps = [];
    let yearChanged = false;
    const v = pick(b.month, b.day);
    const err = bdCan && check(v, `${shortName(p)}'s birth`);
    if (err) return { error: err };
    if (bdCan && !same(bd, v)) steps.push(v ? () => saveBirthday(p.id, v.month, v.day) : () => removeBirthday(p.id));
    if (dth) {
      const w = pick(dth.month, dth.day);
      const e = ddCan && check(w, `${shortName(p)}'s death`);
      if (e) return { error: e };
      if (ddCan && !same(dd, w)) steps.push(w ? () => saveDeathDay(p.id, w.month, w.day) : () => removeDeathDay(p.id));
    }
    for (const a of ann) {
      const y = a.year.value.trim();
      if (a.yearCan && y !== (a.u.start_date || '')) {
        if (y && !/^\d{4}$/.test(y)) return { error: 'Please write the year they married as four digits, for example 1956.' };
        steps.push(() => setMarriageYear(a.u.id, y));
        yearChanged = true;
      }
      const w = pick(a.md.month, a.md.day);
      const e2 = a.anCan && check(w, `the wedding with ${a.q ? shortName(a.q) : 'the spouse'}`);
      if (e2) return { error: e2 };
      if (a.anCan && !same(a.an, w)) steps.push(w ? () => saveAnniversary(a.u.id, w.month, w.day) : () => removeAnniversary(a.u.id));
    }
    return { steps, yearChanged };
  }
  async function save({ steps, yearChanged }) {
    for (const s of steps) await s();
    if (yearChanged) await loadData();
    else await Promise.all([loadBirthdays(), loadAnniversaries(), loadDeathDays()]);
    store.emit();
  }
  return { birth, death, married, privacy, plan, save };
}
