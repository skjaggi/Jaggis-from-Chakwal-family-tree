// Three helpers worked out from the tree alone (no network, no page), using
// only the details this visitor can already see:
//   relationBetween(): "How are we related?" for any two people, with the path
//   dateChecks():      years that cannot be right (the Dashboard's mistake checker)
//   lifeEvents():      a person's life timeline (on their card)
// The tree records years only, so every check allows for a year either way.
import { shortName } from './model.js';

export const yearOf = (v) => {
  const m = String(v || '').match(/\d{4}/);
  return m ? Number(m[0]) : null;
};

const genderWord = (fam, id, m, f, n) => {
  const s = fam.byId.get(id)?.gender;
  return s === 'male' ? m : s === 'female' ? f : n;
};
const possessive = (name) => `${name}'s`;
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

// Every ancestor of `start` with how many generations up it is and the child
// it was reached from (so the line can be walked back down).
function ancestors(fam, start) {
  const dist = new Map([[start, 0]]);
  const via = new Map();
  const queue = [start];
  while (queue.length) {
    const id = queue.shift();
    for (const { person: p } of fam.parents(id)) {
      if (p && !dist.has(p.id)) { dist.set(p.id, dist.get(id) + 1); via.set(p.id, id); queue.push(p.id); }
    }
  }
  return { dist, via };
}

// The line from `from` up to `top` (inclusive), using `via`.
function lineUp(via, from, top) {
  const out = [top];
  let cur = top;
  while (cur !== from) { cur = via.get(cur); out.unshift(cur); }
  return out;
}

// How `b` is related to `a` by blood: { word, path, shared } or null.
// word is from a's side: "granddaughter" means b is a's granddaughter.
function blood(fam, a, b) {
  if (a === b) return null;
  const A = ancestors(fam, a);
  const B = ancestors(fam, b);
  let best = null;
  for (const [id, x] of A.dist) {
    if (!B.dist.has(id)) continue;
    const y = B.dist.get(id);
    if (!best || x + y < best.x + best.y) best = { id, x, y };
  }
  if (!best) return null;
  const { x, y } = best;
  const g = (m, f, n) => genderWord(fam, b, m, f, n);
  const greats = (n) => 'great-'.repeat(Math.max(0, n));
  let word;
  if (x === 0) word = y === 1 ? g('son', 'daughter', 'child') : `${greats(y - 2)}grand${g('son', 'daughter', 'child')}`;
  else if (y === 0) word = x === 1 ? g('father', 'mother', 'parent') : `${greats(x - 2)}grand${g('father', 'mother', 'parent')}`;
  else if (x === 1 && y === 1) {
    const pa = new Set(fam.parents(a).map((q) => q.person?.id));
    const pb = fam.parents(b).map((q) => q.person?.id);
    const shared = pb.filter((id) => pa.has(id)).length;
    const half = shared === 1 && pa.size >= 2 && pb.length >= 2;
    word = `${half ? 'half-' : ''}${g('brother', 'sister', 'brother or sister')}`;
  } else if (x === 1) word = `${greats(y - 2)}${g('nephew', 'niece', 'nephew or niece')}`;
  else if (y === 1) word = `${greats(x - 2)}${g('uncle', 'aunt', 'uncle or aunt')}`;
  else {
    const degree = Math.min(x, y) - 1;
    const removed = Math.abs(x - y);
    word = `${ORD[degree - 1] || `${degree}th`} cousin${removed ? ` ${removed === 1 ? 'once' : removed === 2 ? 'twice' : `${removed} times`} removed` : ''}`;
  }
  const up = lineUp(A.via, a, best.id);
  const down = lineUp(B.via, b, best.id).reverse();
  // The shared ancestor's partner, if both are ancestors of both people.
  const partner = fam.spouses(best.id).map((s) => s.person?.id).find((id) => id && A.dist.has(id) && B.dist.has(id));
  return { word, path: [...up, ...down.slice(1)], shared: x && y ? [best.id, partner].filter(Boolean) : [] };
}

const isChild = (w) => ['son', 'daughter', 'child'].includes(w);
const isSibling = (w) => /^(half-)?(brother|sister|brother or sister)$/.test(w);
const isParent = (w) => ['father', 'mother', 'parent'].includes(w);

// Shortest chain of people between a and b over parent, child and spouse
// links (for relations no word fits, such as the parents of a son-in-law).
function anyPath(fam, a, b) {
  const prev = new Map([[a, null]]);
  const queue = [a];
  while (queue.length) {
    const id = queue.shift();
    if (id === b) break;
    const next = [...fam.parents(id), ...fam.children(id), ...fam.spouses(id)].map((x) => x.person?.id).filter(Boolean);
    for (const n of next) if (!prev.has(n)) { prev.set(n, id); queue.push(n); }
  }
  if (!prev.has(b)) return null;
  const out = [];
  for (let cur = b; cur; cur = prev.get(cur)) out.unshift(cur);
  return out;
}

// What `to` is to `from` for one step of a path: "daughter", "husband"...
export function stepWord(fam, from, to) {
  if (fam.parents(from).some((x) => x.person?.id === to)) return genderWord(fam, to, 'father', 'mother', 'parent');
  if (fam.children(from).some((x) => x.person?.id === to)) return genderWord(fam, to, 'son', 'daughter', 'child');
  if (fam.spouses(from).some((x) => x.person?.id === to)) return genderWord(fam, to, 'husband', 'wife', 'spouse');
  return '';
}

// "How are we related?": how b is related to a.
// Returns { word, sentence, back, path, shared, kind } or null when no link is found.
// kind: 'self' | 'blood' | 'marriage' | 'distant'.
export function relationBetween(fam, a, b) {
  if (!fam.byId.has(a) || !fam.byId.has(b)) return null;
  if (a === b) return { word: 'same person', sentence: 'You picked the same person twice.', back: '', path: [a], shared: [], kind: 'self' };
  const r = relate(fam, a, b);
  if (!r) return null;
  const other = r.kind === 'distant' ? null : relate(fam, b, a);
  return { ...r, back: other && other.kind !== 'distant' ? other.sentence : '' };
}

function relate(fam, a, b) {
  const name = (id) => shortName(fam.byId.get(id));
  const make = (word, path, shared = [], kind = 'blood') => ({ word, path, shared, kind, sentence: `${name(b)} is ${possessive(name(a))} ${word}.` });

  const direct = blood(fam, a, b);
  if (direct) return make(direct.word, direct.path, direct.shared);

  // Married to each other.
  if (fam.spouses(a).some((s) => s.person?.id === b)) {
    return make(genderWord(fam, b, 'husband', 'wife', 'spouse'), [a, b], [], 'marriage');
  }
  // b is the husband or wife of one of a's blood relatives.
  let found = null;
  for (const { person: s } of fam.spouses(b)) {
    const r = s && blood(fam, a, s.id);
    if (r && (!found || r.path.length < found.r.path.length)) found = { r, s };
  }
  if (found) {
    const { r, s } = found;
    const g = genderWord(fam, b, 'husband', 'wife', 'spouse');
    const special = isChild(r.word) ? genderWord(fam, b, 'son-in-law', 'daughter-in-law', 'child-in-law')
      : isSibling(r.word) ? genderWord(fam, b, 'brother-in-law', 'sister-in-law', 'brother- or sister-in-law') : '';
    const word = special || `${g} of ${possessive(name(a))} ${r.word}`;
    const sentence = special ? `${name(b)} is ${possessive(name(a))} ${word}.` : `${name(b)} is the ${g} of ${possessive(name(a))} ${r.word}, ${name(s.id)}.`;
    return { ...make(word, [...r.path, b], r.shared, 'marriage'), sentence };
  }
  // b is a blood relative of a's husband or wife.
  found = null;
  for (const { person: s } of fam.spouses(a)) {
    const r = s && blood(fam, s.id, b);
    if (r && (!found || r.path.length < found.r.path.length)) found = { r, s };
  }
  if (found) {
    const { r, s } = found;
    const sp = genderWord(fam, s.id, 'husband', 'wife', 'spouse');
    const special = isParent(r.word) ? genderWord(fam, b, 'father-in-law', 'mother-in-law', 'parent-in-law')
      : isChild(r.word) ? genderWord(fam, b, 'stepson', 'stepdaughter', 'stepchild')
        : isSibling(r.word) ? genderWord(fam, b, 'brother-in-law', 'sister-in-law', 'brother- or sister-in-law') : '';
    const word = special || `${sp}'s ${r.word}`;
    const sentence = special ? `${name(b)} is ${possessive(name(a))} ${word}.` : `${name(b)} is ${possessive(name(a))} ${sp}'s ${r.word} (${possessive(name(s.id))} ${r.word}).`;
    return { ...make(word, [a, ...r.path], r.shared, 'marriage'), sentence };
  }
  const path = anyPath(fam, a, b);
  if (!path) return null;
  return {
    word: 'related by marriage', path, shared: [], kind: 'distant',
    sentence: `${name(b)} and ${name(a)} are connected through marriage. The path below shows how.`,
  };
}

// ------------------------------------------------------------ mistake checker
// Years in the tree that cannot all be right. Each finding names the people it
// is about, says what does not fit, and how sure it is ('error' or 'check').
// Allows a year either way, as only years are recorded.
export function dateChecks(fam, { thisYear = new Date().getFullYear() } = {}) {
  const out = [];
  const det = (id) => fam.details.get(id);
  const born = (id) => yearOf(det(id)?.birth_date);
  const died = (id) => yearOf(det(id)?.death_date);
  const name = (id) => shortName(fam.byId.get(id));
  const add = (level, people, text) => out.push({ level, people, text });

  for (const p of fam.byId.values()) {
    const b = born(p.id);
    const d = died(p.id);
    if (b && d && d < b) add('error', [p.id], `${name(p.id)} died (${d}) before being born (${b}).`);
    if (b && d && d - b > 110) add('check', [p.id], `${name(p.id)} would have lived to ${d - b} (born ${b}, died ${d}).`);
    if (b && !d && p.is_living === true && thisYear - b > 105) add('check', [p.id], `${name(p.id)} is marked as living but would now be ${thisYear - b} (born ${b}).`);
    if (b && b > thisYear) add('error', [p.id], `${name(p.id)} has a birth year in the future (${b}).`);

    for (const { person: par, link } of fam.parents(p.id)) {
      if (!par || !b) continue;
      const pb = born(par.id);
      const pd = died(par.id);
      const birthLink = !link.kind || link.kind === 'biological';
      if (pb) {
        const age = b - pb;
        if (age <= 0) add('error', [p.id, par.id], `${name(p.id)} (born ${b}) was born ${age === 0 ? 'the same year as' : 'before'} ${genderWord(fam, p.id, 'his', 'her', 'their')} ${genderWord(fam, par.id, 'father', 'mother', 'parent')}, ${name(par.id)} (born ${pb}).`);
        else if (age < 13) add('check', [p.id, par.id], `${name(par.id)} would have been ${age} when ${name(p.id)} was born (${pb} and ${b}).`);
        else if (birthLink && par.gender === 'female' && age > 55) add('check', [p.id, par.id], `${name(par.id)} would have been ${age} when ${name(p.id)} was born (${pb} and ${b}).`);
        else if (birthLink && age > 80) add('check', [p.id, par.id], `${name(par.id)} would have been ${age} when ${name(p.id)} was born (${pb} and ${b}).`);
      }
      if (pd && birthLink) {
        if (par.gender === 'female' && b > pd) add('error', [p.id, par.id], `${name(p.id)} was born in ${b}, after ${genderWord(fam, p.id, 'his', 'her', 'their')} mother, ${name(par.id)}, died in ${pd}.`);
        else if (par.gender !== 'female' && b > pd + 1) add('error', [p.id, par.id], `${name(p.id)} was born in ${b}, more than a year after ${genderWord(fam, p.id, 'his', 'her', 'their')} father, ${name(par.id)}, died in ${pd}.`);
      }
    }
  }

  const seenUnion = new Set();
  for (const p of fam.byId.values()) {
    for (const u of fam.unionsOf(p.id)) {
      const key = u.id || `${u.partner_a}|${u.partner_b}`;
      if (seenUnion.has(key)) continue;
      seenUnion.add(key);
      const m = yearOf(u.start_date);
      if (!m) continue;
      for (const id of [u.partner_a, u.partner_b]) {
        const other = id === u.partner_a ? u.partner_b : u.partner_a;
        const b = born(id);
        const d = died(id);
        if (b && m < b) add('error', [id, other], `${name(id)} married ${name(other)} in ${m}, before being born (${b}).`);
        else if (b && m - b < 16) add('check', [id, other], `${name(id)} would have been ${m - b} when marrying ${name(other)} in ${m}.`);
        if (d && m > d) add('error', [id, other], `${name(id)} married ${name(other)} in ${m}, after dying in ${d}.`);
      }
    }
  }
  // Errors first, then by the first person's name.
  return out.sort((x, y) => (x.level === y.level ? 0 : x.level === 'error' ? -1 : 1) || x.text.localeCompare(y.text));
}

// ------------------------------------------------------------ life timeline
// The main events of a person's life, from the years in the tree: their birth,
// marriages, children and grandchildren born, close family who died, and their
// death. Events of others are kept only while this person was alive.
// Returns [{ year, text, age, kind, who }] in order (who = the other person).
export function lifeEvents(fam, id, { thisYear = new Date().getFullYear() } = {}) {
  const p = fam.byId.get(id);
  if (!p) return [];
  const det = (x) => fam.details.get(x);
  const b = yearOf(det(id)?.birth_date);
  const d = yearOf(det(id)?.death_date);
  const end = d ?? (p.is_living === false ? null : thisYear);
  const during = (y) => y && (!b || y >= b) && (!end || y <= end);
  const out = [];
  const add = (year, text, kind, who = null) => out.push({ year, text, kind, who, age: b && year >= b ? year - b : null });
  const name = (x) => shortName(fam.byId.get(x));
  const place = (v) => (v ? ` in ${v}` : '');

  if (b) add(b, `Born${place(det(id)?.birth_place)}`, 'born');

  for (const { person: q } of fam.parents(id)) {
    if (!q) continue;
    const qd = yearOf(det(q.id)?.death_date);
    if (during(qd)) add(qd, `${genderWord(fam, q.id, 'Father', 'Mother', 'Parent')} ${name(q.id)} died`, 'loss', q.id);
  }
  for (const s of fam.siblings(id)) {
    const sb = yearOf(det(s.id)?.birth_date);
    const sd = yearOf(det(s.id)?.death_date);
    if (b && sb && sb > b && during(sb)) add(sb, `${genderWord(fam, s.id, 'Brother', 'Sister', 'Brother or sister')} ${name(s.id)} born`, 'family', s.id);
    if (during(sd)) add(sd, `${genderWord(fam, s.id, 'Brother', 'Sister', 'Brother or sister')} ${name(s.id)} died`, 'loss', s.id);
  }
  for (const { person: s, union: u } of fam.spouses(id)) {
    if (!s) continue;
    const m = yearOf(u.start_date);
    if (m) add(m, `Married ${name(s.id)}`, 'marriage', s.id);
    const e = yearOf(u.end_date);
    if (e && u.status === 'divorced') add(e, `Divorced from ${name(s.id)}`, 'marriage', s.id);
    const sd = yearOf(det(s.id)?.death_date);
    if (during(sd)) add(sd, `${genderWord(fam, s.id, 'Husband', 'Wife', 'Spouse')} ${name(s.id)} died`, 'loss', s.id);
  }
  for (const { person: c } of fam.children(id)) {
    if (!c) continue;
    const cb = yearOf(det(c.id)?.birth_date);
    const cd = yearOf(det(c.id)?.death_date);
    if (cb) add(cb, `${genderWord(fam, c.id, 'Son', 'Daughter', 'Child')} ${name(c.id)} born`, 'child', c.id);
    if (during(cd)) add(cd, `${genderWord(fam, c.id, 'Son', 'Daughter', 'Child')} ${name(c.id)} died`, 'loss', c.id);
    for (const { person: g } of fam.children(c.id)) {
      const gb = g && yearOf(det(g.id)?.birth_date);
      if (during(gb)) add(gb, `${genderWord(fam, g.id, 'Grandson', 'Granddaughter', 'Grandchild')} ${name(g.id)} born`, 'family', g.id);
    }
  }
  if (d) add(d, `Died${place(det(id)?.death_place)}`, 'died');
  const order = { born: 0, marriage: 1, child: 2, family: 3, loss: 4, died: 5 };
  return out.sort((x, y) => x.year - y.year || order[x.kind] - order[y.kind]);
}

// ------------------------------------------------------------ reminders
// Round-number years from the birth, death and marriage years in the tree:
// "turns 90", "would have been 100", "50th wedding anniversary".
const LIVING_AGES = new Set([18, 21, 25, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90, 95]);
const ANNIVERSARIES = new Set([10, 20, 25, 30, 40, 50, 60, 65, 70, 75]);
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
export function milestones(fam, year) {
  const out = [];
  const det = (id) => fam.details.get(id);
  const name = (id) => shortName(fam.byId.get(id));
  for (const p of fam.byId.values()) {
    const b = yearOf(det(p.id)?.birth_date);
    const d = yearOf(det(p.id)?.death_date);
    if (b && b <= year) {
      const n = year - b;
      if (p.is_living === true && !d && (LIVING_AGES.has(n) || n >= 100)) out.push({ kind: 'birthday', people: [p.id], n, text: `${name(p.id)} turns ${n}` });
      else if ((p.is_living === false || d) && n >= 100 && n % 25 === 0) out.push({ kind: 'remember', people: [p.id], n, text: `${name(p.id)} would have been ${n} (born ${b})` });
    }
    if (d && d < year) {
      const n = year - d;
      if (n === 10 || (n >= 25 && n % 25 === 0)) out.push({ kind: 'remember', people: [p.id], n, text: `${n} years since ${name(p.id)} passed away (${d})` });
    }
  }
  const seen = new Set();
  for (const p of fam.byId.values()) {
    for (const u of fam.unionsOf(p.id)) {
      const key = u.id || `${u.partner_a}|${u.partner_b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const m = yearOf(u.start_date);
      if (!m || ['divorced', 'separated'].includes(u.status)) continue;
      const n = year - m;
      if (!ANNIVERSARIES.has(n)) continue;
      const both = [u.partner_a, u.partner_b];
      const together = both.every((id) => { const dd = yearOf(det(id)?.death_date); return dd ? dd > year : fam.byId.get(id)?.is_living === true; });
      out.push({ kind: 'anniversary', people: both, n,
        text: together ? `${name(both[0])} and ${name(both[1])}: ${ordinal(n)} wedding anniversary (married ${m})`
          : `${n} years since ${name(both[0])} and ${name(both[1])} married (${m})` });
    }
  }
  const order = { birthday: 0, anniversary: 1, remember: 2 };
  return out.sort((x, y) => order[x.kind] - order[y.kind] || y.n - x.n || x.text.localeCompare(y.text));
}

// Birthdays (day and month, from the members-only birthdays table) in the
// next `days` days, today first. Living people only. 29 February falls on
// 28 February in other years. Returns [{ id, date, inDays, turns }].
export function upcomingBirthdays(fam, birthdays, today = new Date(), days = 7) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const out = [];
  for (const [id, bd] of birthdays) {
    const p = fam.byId.get(id);
    if (!p || p.is_living === false || yearOf(fam.details.get(id)?.death_date)) continue;
    for (const y of [start.getFullYear(), start.getFullYear() + 1]) {
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      const day = bd.month === 2 && bd.day === 29 && !leap ? 28 : bd.day;
      const date = new Date(y, bd.month - 1, day);
      const inDays = Math.round((date - start) / 864e5);
      if (inDays < 0) continue;
      if (inDays < days) {
        const b = yearOf(fam.details.get(id)?.birth_date);
        out.push({ id, date, inDays, turns: b ? y - b : null });
      }
      break;
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays || shortName(fam.byId.get(a.id)).localeCompare(shortName(fam.byId.get(b.id))));
}

// Wedding anniversaries (day and month, members-only table) in the next `days`
// days, for couples who are both living and still together. years = how many
// years married, when the marriage year is known.
export function upcomingAnniversaries(fam, anniversaries, today = new Date(), days = 7) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const unions = new Map();
  for (const p of fam.byId.values()) for (const u of fam.unionsOf(p.id)) if (u.id) unions.set(u.id, u);
  const alive = (id) => { const p = fam.byId.get(id); return p && p.is_living !== false && !yearOf(fam.details.get(id)?.death_date); };
  const out = [];
  for (const [uid, an] of anniversaries) {
    const u = unions.get(uid);
    if (!u || ['divorced', 'separated', 'widowed'].includes(u.status) || !alive(u.partner_a) || !alive(u.partner_b)) continue;
    for (const y of [start.getFullYear(), start.getFullYear() + 1]) {
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      const date = new Date(y, an.month - 1, an.month === 2 && an.day === 29 && !leap ? 28 : an.day);
      const inDays = Math.round((date - start) / 864e5);
      if (inDays < 0) continue;
      const m = yearOf(u.start_date);
      if (inDays < days) out.push({ union: u, people: [u.partner_a, u.partner_b], date, inDays, years: m && y > m ? y - m : null });
      break;
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays);
}
