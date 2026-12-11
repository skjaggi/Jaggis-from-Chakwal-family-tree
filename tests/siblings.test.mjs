// Brothers and sisters are drawn oldest on the left (site/js/model.js).
// Run: node tests/siblings.test.mjs
import { buildFamily, birthSortKey, orderSiblings } from '../site/js/model.js';
let failed = 0;
const ok = (cond, what) => { if (cond) console.log('ok:', what); else { failed++; console.error('FAIL', what); } };

ok(birthSortKey('1961') === 19610000, 'a year alone');
ok(birthSortKey('1961-03-12') === 19610312, 'an ISO date');
ok(birthSortKey('12 Mar 1961') === 19610312 && birthSortKey('March 12, 1961') === 19610312, 'written dates');
ok(birthSortKey('c. 1890') === 18900000 && birthSortKey('1930s') === 19300000, 'about and decades');
ok(birthSortKey('') === null && birthSortKey('unknown') === null, 'no year');

const person = (id, order) => ({ id, given_name: id, surname: 'X', _order: order });
const names = (list) => list.map((p) => (p.person || p).id).join(',');
// Entered youngest first, as in the imported Harbans Lal family.
const people = [person('P', 0), person('Sunil', 1), person('Gurjeet', 2), person('Harjeet', 3)];
const details = new Map([
  ['Sunil', { person_id: 'Sunil', birth_date: '1961' }],
  ['Harjeet', { person_id: 'Harjeet', birth_date: '1957' }],
]);
ok(names(orderSiblings(people.slice(1), details)) === 'Harjeet,Gurjeet,Sunil', 'oldest first; a child with no year keeps its place');
ok(names(orderSiblings(people.slice(1), new Map())) === 'Sunil,Gurjeet,Harjeet', 'no years at all: the order they were entered in');

const parentChild = people.slice(1).map((c) => ({ parent_id: 'P', child_id: c.id, kind: 'biological', confidence: 'confirmed' }));
const fam = buildFamily({ people, details: [...details.values()], parentChild, unions: [] });
ok(names(fam.children('P')) === 'Harjeet,Gurjeet,Sunil', 'children(): oldest first');
ok(names(fam.treeChildren('P')) === 'Harjeet,Gurjeet,Sunil', 'treeChildren() (tree and book): oldest first');

// An older child added later moves to the left.
const later = buildFamily({
  people: [...people, person('Eldest', 1e6)],
  details: [...details.values(), { person_id: 'Eldest', birth_date: '1950' }],
  parentChild: [...parentChild, { parent_id: 'P', child_id: 'Eldest', kind: 'biological', confidence: 'confirmed' }],
  unions: [],
});
ok(names(later.treeChildren('P')) === 'Eldest,Gurjeet,Harjeet,Sunil', 'an older child added later goes to the left (Gurjeet, no year, keeps second place)');

if (failed) { console.error(`${failed} failed`); process.exit(1); }
