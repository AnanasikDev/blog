// Taallab — interface language. The interface is simple Dutch with small English hints; the switch shows English.
//   L('Woorden', 'Words')    → text in the current language
//   LH('Woorden', 'Words')   → Dutch with a small English hint below (NL mode, hints on), or English

import { h } from './dom.js';

const state = { lang: 'nl', hints: true };

export function setLang(lang, hints = state.hints) {
  state.lang = lang === 'en' ? 'en' : 'nl';
  state.hints = !!hints;
  document.documentElement.dataset.tlLang = state.lang;
}

export const lang = () => state.lang;
export const L = (nl, en) => (state.lang === 'en' ? en ?? nl : nl);
export const LO = (o) => (o ? (state.lang === 'en' ? o.en ?? o.nl : o.nl) : '');

export function LH(nl, en, cls = '') {
  if (state.lang === 'en') return h('span', { class: cls }, en);
  if (!state.hints || !en || en === nl) return h('span', { class: cls }, nl);
  return h('span', { class: ['tl-lh', cls] }, h('span', {}, nl), h('small', { class: 'tl-hint', lang: 'en' }, en));
}
