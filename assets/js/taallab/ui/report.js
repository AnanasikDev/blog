// Taallab — under every exercise item: where it comes from, how it was checked, and "Meld fout".
// Reporting hides the item at once, everywhere, until it is restored (Meer → Controle).

import { h, btn, icon, sheet, toast } from './dom.js';
import { L, LH } from './i18n.js';
import { CHECK } from '../core/items.js';
import { ref } from '../core/refs.js';

// item: { key, kind, text, expected?, src: [{ name, url? }], check, refs?: [refId] }
// onHidden(): called after the item was reported (move on to the next one).
export function itemFooter(app, item, { onHidden } = {}) {
  const c = CHECK[item.check] || CHECK.one;
  const srcs = (item.src || []).map((s, i) => [i ? ' · ' : '', s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name) : s.name]);
  const refs = (item.refs || []).map((id) => ref(id, app.lang())).filter(Boolean)
    .map((r) => [' · ', h('a', { href: r.url, target: '_blank', rel: 'noopener', title: r.label, class: 'tl-ref' }, r.short)]);
  return h('div', { class: 'tl-itemfoot' },
    h('small', { class: ['tl-status', `tl-status--${item.check || 'one'}`], title: app.lang() === 'en' ? c.en : c.nl },
      srcs.length ? [L('Bron: ', 'Source: '), srcs] : null, refs, ' · ', app.lang() === 'en' ? c.en : c.nl),
    btn([icon('flag', 14), LH(' Meld fout', ' Report error')], () => reportSheet(app, item, onHidden), 'tl-btn--tiny tl-btn--quiet tl-report-btn',
      { title: L('Klopt er iets niet? Dit item wordt meteen verborgen.', 'Something wrong? This item is hidden at once.') }));
}

export function reportSheet(app, item, onHidden) {
  const note = h('textarea', { class: 'tl-in', rows: 3, placeholder: L('Wat klopt er niet? (mag leeg blijven)', 'What is wrong? (may stay empty)'), lang: 'nl' });
  const s = sheet(app.root, {
    title: L('Fout melden', 'Report an error'),
    body: h('div', { class: 'tl-stack' },
      h('p', {}, h('strong', { lang: 'nl' }, item.text), item.expected ? h('span', { class: 'tl-muted' }, ` → ${item.expected}`) : null),
      h('p', { class: 'tl-muted' }, L('Het item verdwijnt meteen uit alle oefeningen. Onder Meer → Controle kun je het terugzetten of exporteren voor een moedertaalspreker.',
        'The item disappears from all exercises at once. Under More → Check you can restore it or export it for a native speaker.')),
      note,
      h('div', { class: 'tl-row' },
        btn(LH('Melden en verbergen', 'Report and hide'), async () => {
          await app.reports.add(item, note.value.trim());
          s.close();
          toast(app.root, L('Gemeld en verborgen.', 'Reported and hidden.'), { action: async () => { await app.reports.restore(item.key); }, label: L('Ongedaan maken', 'Undo') });
          onHidden && onHidden();
        }, 'tl-btn--primary'),
        btn(LH('Annuleren', 'Cancel'), () => s.close(), 'tl-btn--quiet'))),
  });
}
