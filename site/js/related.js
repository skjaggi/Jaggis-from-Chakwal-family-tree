// "How are we related?" (#/related?a=<id>&b=<id>): pick any two people and
// see, in words, how they are related and the chain of people between them.
// Worked out from the tree this visitor can see (site/js/kin.js).
import { store } from './data.js';
import { fullName, shortName } from './model.js';
import { relationBetween, stepWord, yearOf, lifeEvents } from './kin.js';
import { h, clear, initials, field } from './ui.js';
import { personPicker } from './forms.js';

const personHref = (id) => `#/tree/${store.fam.defaultRootId}?p=${id}`;

export function renderRelated(container, query) {
  const fam = store.fam;
  const me = store.claimedId && fam.byId.has(store.claimedId) ? store.claimedId : null;
  let a = fam.byId.has(query?.get('a')) ? query.get('a') : me;
  let b = fam.byId.has(query?.get('b')) ? query.get('b') : null;
  if (a && a === b && b !== me) a = me;

  const result = h('div.related-result', { 'aria-live': 'polite' });
  const pickA = personPicker((p) => { a = p.id; update(); }, { placeholder: 'Type a name' });
  const pickB = personPicker((p) => { b = p.id; update(); }, { placeholder: 'Type a name' });
  const setInput = (wrap, id) => { wrap.querySelector('input').value = id ? fullName(fam.byId.get(id)) : ''; };
  const swap = h('button.btn.small.related-swap', { type: 'button', title: 'Swap the two people', 'aria-label': 'Swap the two people', onclick: () => { [a, b] = [b, a]; update(); } }, '⇅ Swap');
  const useMe = me ? h('button.btn.small', { type: 'button', onclick: () => { a = me; update(); } }, 'Use me') : null;

  function update() {
    setInput(pickA, a);
    setInput(pickB, b);
    const q = new URLSearchParams();
    if (a) q.set('a', a);
    if (b) q.set('b', b);
    history.replaceState(null, '', `#/related${q.size ? `?${q}` : ''}`);
    if (!a || !b) {
      clear(result, h('p.muted', !a && !b ? 'Pick two people to see how they are related.' : 'Now pick the other person.'));
      return;
    }
    const r = relationBetween(fam, a, b);
    if (!r) {
      clear(result, h('div.related-card',
        h('p.related-sentence', `No link found between ${shortName(fam.byId.get(a))} and ${shortName(fam.byId.get(b))}.`),
        h('p.muted', 'They are not joined by any parent, child or marriage in the tree yet. If you know how they are connected, add the missing person or link.')));
      return;
    }
    clear(result, h('div.related-card',
      h('p.related-sentence', r.sentence),
      r.back ? h('p.related-back', r.back) : null,
      r.path.length > 1 ? [h('h3', 'How they connect'), chain(r)] : null,
      r.shared.length ? h('p.muted.small', `Closest shared ${r.shared.length > 1 ? 'ancestors' : 'ancestor'}: ${r.shared.map((id) => shortName(fam.byId.get(id))).join(' and ')}.`) : null,
      h('p.muted.small', 'Worked out from the parents, children and marriages in the tree that you can see. Adopted and step parents count too.')));
  }

  function chain(r) {
    const pron = (id) => ({ male: 'his', female: 'her' }[fam.byId.get(id)?.gender] || 'their');
    return h('ol.related-chain', r.path.map((id, i) => {
      const p = fam.byId.get(id);
      const photo = store.photoUrls.get(id);
      const life = [yearOf(fam.details.get(id)?.birth_date), yearOf(fam.details.get(id)?.death_date)];
      const years = life[0] || life[1] ? `${life[0] || '?'}${life[1] ? `–${life[1]}` : ''}` : '';
      const step = i ? `${pron(r.path[i - 1])} ${stepWord(fam, r.path[i - 1], id)}` : '';
      return h('li', { class: r.shared.includes(id) ? 'shared' : null },
        step ? h('span.related-step', `↓ ${step}`) : null,
        h('a.related-person', { href: personHref(id) },
          photo ? h('img', { src: photo, alt: '' }) : h('span.avatar-sm', initials(p.given_name)),
          h('span', h('strong', fullName(p)), years ? h('span.muted', ` ${years}`) : null),
          r.shared.includes(id) ? h('span.tag.small', 'shared ancestor') : null));
    }));
  }

  clear(container,
    h('h1', 'How are we related?'),
    h('p.muted', 'Pick any two people in the family to see how they are related, and the line of people that joins them.'),
    h('div.related-pick',
      h('div', field('First person', pickA)),
      swap,
      h('div', field('Second person', pickB))),
    useMe ? h('p.related-me', useMe, h('span.muted.small', ' puts your own box as the first person')) : null,
    result);
  update();
}

// The button on a person's card: opens the page with this person filled in
// (and the viewer's own box as the other person, once they have claimed it).
export function relatedButton(id) {
  const me = store.claimedId;
  const href = `#/related?${me && me !== id ? `a=${me}&` : ''}b=${id}`;
  return h('a.btn.small.related-btn', { href, title: 'See how this person is related to you or to anyone else in the tree' },
    h('span', { 'aria-hidden': 'true' }, '🔗 '), me && me !== id ? 'How are we related?' : 'How are they related to…');
}

// The life timeline on a person's card: the main events of their life from the
// years in the tree. Names open that person's card. Hidden with fewer than two events.
export function lifeTimeline(id, onSelect) {
  const events = lifeEvents(store.fam, id);
  if (events.length < 2) return null;
  const icon = { born: '🌱', marriage: '💍', child: '👶', family: '👪', loss: '🕯', died: '🕊' };
  return h('details.timeline-box', { open: true },
    h('summary', h('h3', 'Life timeline')),
    h('ol.timeline', events.map((e) => h('li', { class: `tl-${e.kind}` },
      h('span.tl-year', String(e.year)),
      h('span.tl-dot', { 'aria-hidden': 'true' }, icon[e.kind] || '•'),
      h('span.tl-text',
        e.who ? linkName(e.text, e.who, onSelect) : e.text,
        e.age !== null && e.kind !== 'born' ? h('span.muted', ` · age ${e.age}`) : null)))),
    h('p.muted.small', 'From the years in the tree, so ages may be a year out.'));
}

// "Daughter Linda Harper born" with the name as a link to her card.
function linkName(text, who, onSelect) {
  const name = shortName(store.fam.byId.get(who));
  const i = text.indexOf(name);
  if (i < 0) return text;
  return [text.slice(0, i), h('button.link', { type: 'button', onclick: () => onSelect(who) }, name), text.slice(i + name.length)];
}
