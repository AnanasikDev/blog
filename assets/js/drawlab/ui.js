// Drawing Lab — small form controls used by the side panels (plain DOM, no framework).

import { h, btn } from './util.js';

export function slider({ value, min, max, step, fmt = String, onInput, onChange }) {
  const out = h('span', { class: 'dl-val' }, fmt(value));
  const inp = h('input', { type: 'range', min, max, step, value });
  inp.addEventListener('input', () => { const v = Number(inp.value); out.textContent = fmt(v); onInput && onInput(v); });
  if (onChange) inp.addEventListener('change', () => onChange(Number(inp.value)));
  const wrap = h('span', { class: 'dl-slider' }, inp, out);
  wrap.set = (v) => { inp.value = v; out.textContent = fmt(v); };
  return wrap;
}

export function seg(options, value, onChange, cls = '') {
  const el = h('div', { class: ['dl-seg', cls], role: 'group' });
  const btns = options.map(([v, label, title]) => {
    const b = btn(label, () => { set(v); onChange(v); }, '', { title: title || label });
    b.dataset.v = v;
    return b;
  });
  const set = (v) => btns.forEach((b) => b.classList.toggle('dl-on', b.dataset.v === String(v)));
  el.append(...btns);
  set(value);
  el.set = set;
  return el;
}

export function check(label, value, onChange, title) {
  const inp = h('input', { type: 'checkbox', checked: !!value, onchange: () => onChange(inp.checked) });
  const el = h('label', { class: 'dl-check', title }, inp, h('span', {}, label));
  el.set = (v) => { inp.checked = !!v; };
  return el;
}

export function select(options, value, onChange, title) {
  const el = h('select', { onchange: () => onChange(el.value), title },
    options.map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o))));
  el.value = String(value);
  return el;
}

export const row = (label, ...controls) => h('div', { class: 'dl-row' }, h('span', { class: 'dl-lab' }, label), ...controls);
export const hint = (text) => h('p', { class: 'dl-hint' }, text);
export const pretty = (s) => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, (c) => c.toUpperCase());

// Chips with a remove button, and a field that adds a tag on Enter (suggesting known tags).
let listId = 0;
export function tagEditor(tags, known, onChange) {
  const id = `dl-tags-${++listId}`;
  const box = h('div', { class: 'dl-tagedit' });
  const input = h('input', { type: 'text', class: 'dl-text', placeholder: 'Add a tag…', list: id, enterkeyhint: 'done' });
  const list = h('datalist', { id }, known.map((t) => h('option', { value: t })));
  const add = () => {
    const vals = input.value.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
    input.value = '';
    const next = [...new Set([...tags, ...vals])];
    if (next.length !== tags.length) onChange(next);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } });
  input.addEventListener('change', add);
  box.append(
    ...tags.map((t) => h('span', { class: 'dl-chip dl-chip--tag' }, t,
      h('button', { type: 'button', class: 'dl-x', title: `Remove “${t}”`, onclick: () => onChange(tags.filter((x) => x !== t)) }, '×'))),
    input, list);
  return box;
}

export function fmtBytes(n) {
  if (n == null) return '?';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
