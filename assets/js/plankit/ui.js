// PlanKit — shared widgets: popup menu, priority picker, cells, time input, category bars.

import { h } from './dom.js';
import { PRIORITIES, STATUSES, prioColor, parseTime, fmtTime, fmtDelta, summarize, topCategory, statusLabel } from './model.js';

// ---- popup menu (one at a time) ---------------------------------------------------------------

let open = null;

export function closePopup() {
  if (!open) return;
  open.cleanup();
  open.el.remove();
  open = null;
}

export function popup(anchor, items) {
  closePopup();
  const el = h('div', { class: 'pk-pop', role: 'menu' }, items);
  const r = anchor.getBoundingClientRect();
  el.style.left = `${Math.min(r.left, window.innerWidth - 200)}px`;
  el.style.top = `${r.bottom + 4}px`;
  (anchor.closest('.pk') || document.body).append(el);
  const away = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePopup(); };
  const key = (e) => { if (e.key === 'Escape') { closePopup(); anchor.focus(); } };
  const scrolled = () => closePopup();
  setTimeout(() => {
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scrolled, true);
  });
  open = { el, cleanup() { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); window.removeEventListener('scroll', scrolled, true); } };
  el.querySelector('button')?.focus();
}

// ---- cells ------------------------------------------------------------------------------------

// A task title that wraps onto as many lines as it needs. Single line of text: Enter leaves it.
export const fitHeight = (el) => {
  if (!el.offsetParent) return; // hidden: measure when shown
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
};
export function titleField(t, onInput) {
  const el = h('textarea', { class: 'pk-in pk-title-in', rows: 1, placeholder: 'Task', 'aria-label': 'Task', spellcheck: false });
  el.value = t.text;
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
  el.addEventListener('input', () => {
    if (/\n/.test(el.value)) el.value = el.value.replace(/\s*\n\s*/g, ' ');
    t.text = el.value;
    fitHeight(el);
    onInput();
  });
  return el;
}
// Call after the fields are in the page (and when the width changes).
export const fitAll = (root) => root.querySelectorAll('textarea.pk-title-in, textarea.pk-fit').forEach(fitHeight);

export const dot = (color, cls = 'pk-dot') => h('i', { class: [cls, !color && 'pk-dot--none'], style: color ? `--p:${color}` : null });

export function prioPicker(t, onChange) {
  const b = h('button', { type: 'button', class: 'pk-prio' });
  const paint = () => {
    const p = PRIORITIES.find((x) => x.id === t.prio);
    b.replaceChildren(dot(p?.color));
    b.title = `Priority: ${p ? p.label : 'none'}`;
    b.setAttribute('aria-label', b.title);
  };
  b.addEventListener('click', () => popup(b, [...PRIORITIES, { id: '', label: 'None' }].map((p) =>
    h('button', { type: 'button', class: ['pk-pop-i', p.id === t.prio && 'pk-on'], onclick: () => { t.prio = p.id; paint(); closePopup(); b.focus(); onChange(); } },
      dot(p.color), p.label))));
  paint();
  return b;
}

export function catSelect(t, cats, onChange, cls = '') {
  const opts = [['', '—'], ...cats.map((c) => [c.id, c.name])];
  if (t.cat && !cats.some((c) => c.id === t.cat)) opts.push([t.cat, `${t.cat} (removed)`]);
  const s = h('select', { class: ['pk-in', 'pk-cat', cls], 'aria-label': 'Category', title: 'Category' }, opts.map(([v, l]) => h('option', { value: v }, l)));
  s.value = t.cat;
  const paint = () => s.style.setProperty('--c', cats.find((c) => c.id === t.cat)?.color || 'transparent');
  s.addEventListener('change', () => { t.cat = s.value; paint(); onChange(); });
  paint();
  return s;
}

export function statusCell(t, onChange) {
  const s = h('select', { class: 'pk-in pk-status-sel', 'aria-label': 'Status', title: 'Status' }, STATUSES.map((x) => h('option', { value: x.id }, x.label)));
  s.value = t.status;
  const pct = h('input', { type: 'number', class: 'pk-in pk-pct', min: '0', max: '100', step: '5', 'aria-label': 'Percent done', title: 'Percent done' });
  pct.value = String(t.pct || 0);
  const sync = () => { pct.hidden = t.status !== 'partial'; s.dataset.st = t.status; };
  s.addEventListener('change', () => {
    t.status = s.value;
    if (t.status === 'partial' && !t.pct) { t.pct = 50; pct.value = '50'; }
    sync();
    onChange('status');
  });
  pct.addEventListener('change', () => {
    const v = Math.round(Number(pct.value));
    if (!Number.isFinite(v) || v < 0 || v > 100) { pct.value = String(t.pct); return; }
    t.pct = v;
    onChange('pct');
  });
  sync();
  const wrap = h('span', { class: 'pk-status-cell' }, s, pct);
  wrap.refresh = () => { s.value = t.status; pct.value = String(t.pct || 0); sync(); };
  return wrap;
}

// Text input for minutes; commits valid values on change, reverts invalid ones on blur.
export function timeInput(get, set, label, cls = '') {
  const i = h('input', { type: 'text', class: ['pk-in', 'pk-time', cls], placeholder: '–', 'aria-label': label, title: `${label}: 90, 45m, 1h 30m, 1.5h or 1:30`, autocomplete: 'off', spellcheck: false });
  const show = () => { i.value = fmtTime(get()); i.classList.remove('pk-bad'); };
  i.addEventListener('input', () => i.classList.toggle('pk-bad', Number.isNaN(parseTime(i.value))));
  i.addEventListener('change', () => { const v = parseTime(i.value); if (!Number.isNaN(v)) { set(v); show(); } });
  i.addEventListener('blur', () => { if (i.classList.contains('pk-bad')) show(); });
  show();
  i.refresh = () => { if (document.activeElement !== i) show(); };
  return i;
}

export function devCell(d, est) {
  const el = h('span', { class: 'pk-dev' }, fmtDelta(d));
  if (d != null && d !== 0) el.classList.add(d > Math.max(5, est * 0.1) ? 'pk-over' : d < 0 ? 'pk-under' : 'pk-near');
  return el;
}

// ---- category bars and overview --------------------------------------------------------------

const catInfo = (cats, id) => cats.find((c) => c.id === id) || { id, name: id ? `${id} (removed)` : 'No category', color: '#8a8f9c' };

function bar(sum, key, cats, scale, max) {
  const segs = [...sum.cats].filter(([, c]) => c[key] > 0).sort((a, b) => b[1][key] - a[1][key]).map(([id, c]) => {
    const info = catInfo(cats, id);
    return h('i', { class: 'pk-bseg', style: `width:${(c[key] / scale) * 100}%;--c:${info.color}`, title: `${info.name}: ${fmtTime(c[key])}` });
  });
  const track = h('span', { class: 'pk-bar' }, segs);
  if (max) track.append(h('i', { class: 'pk-cap', style: `left:${(max / scale) * 100}%`, title: `Maximum: ${fmtTime(max)}` }));
  return track;
}

// Planned vs spent per category, against a maximum. Works for a day or a week.
export function overview(tasks, cats, max, now = Date.now()) {
  const s = summarize(tasks, now);
  if (!s.count) return h('div', { class: 'pk-ov pk-ov--empty' }, 'Nothing planned.');
  const scale = Math.max(max, s.est, s.spent) || 1;
  const top = topCategory(s);
  const statuses = STATUSES.filter((x) => s.status[x.id]).map((x) => `${s.status[x.id]} ${statusLabel(x.id).toLowerCase()}`).join(' · ');
  const legend = [...s.cats].filter(([, c]) => c.est || c.spent).sort((a, b) => (b[1].spent || b[1].est) - (a[1].spent || a[1].est)).map(([id, c]) => {
    const info = catInfo(cats, id);
    return h('span', { class: 'pk-leg' }, dot(info.color), `${info.name} `,
      h('b', null, fmtTime(c.spent, '0m')), c.est ? ` / ${fmtTime(c.est)}` : '');
  });
  return h('div', { class: 'pk-ov' },
    h('div', { class: 'pk-ov-stats' },
      stat('Planned', fmtTime(s.est, '0m')),
      stat('Spent', `${fmtTime(s.spent, '0m')} of ${fmtTime(max)}`, s.spent > max ? 'pk-over' : ''),
      stat('Deviation', s.hasDev ? fmtDelta(s.dev) : '–', s.dev > 0 ? 'pk-over' : s.dev < 0 ? 'pk-under' : ''),
      stat('Free', fmtTime(Math.max(0, max - Math.max(s.est, s.spent)), '0m')),
      top ? stat('Mostly', `${catInfo(cats, top.id).name} ${Math.round(top.share * 100)}%`) : null),
    h('div', { class: 'pk-ov-bars' },
      h('span', { class: 'pk-ov-l' }, 'Planned'), bar(s, 'est', cats, scale, max),
      h('span', { class: 'pk-ov-l' }, 'Spent'), bar(s, 'spent', cats, scale, max)),
    h('div', { class: 'pk-ov-legend' }, legend),
    h('div', { class: 'pk-ov-status' }, statuses));
}

const stat = (label, value, cls = '') => h('span', { class: 'pk-stat' }, h('span', { class: 'pk-stat-l' }, label), h('b', { class: cls }, value));
