// Taallab — tiny DOM helpers (no framework), shared widgets: toast, sheet, menu.

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

// append(el, a, b, [c, d], null) — arrays are flattened, null/undefined/false skipped
export function append(el, ...kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) append(el, ...k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export const btn = (label, onclick, cls = '', extra = {}) =>
  h('button', { type: 'button', class: ['tl-btn', ...[].concat(cls)], onclick, ...extra }, label);

// clear(el).append(...) skips null/false children like h() does (the DOM's own append would print "null")
export const clear = (el) => { el.replaceChildren(); return { el, append: (...kids) => append(el, kids) }; };

export function debounce(fn, ms = 250) {
  let t = 0;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function download(name, data, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}

const p2 = (n) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

export function ago(t, lang = 'nl') {
  if (!t) return lang === 'nl' ? 'nooit' : 'never';
  const d = Math.floor((Date.now() - t) / 86400000);
  if (d <= 0) return lang === 'nl' ? 'vandaag' : 'today';
  if (d === 1) return lang === 'nl' ? 'gisteren' : 'yesterday';
  return lang === 'nl' ? `${d} dagen geleden` : `${d} days ago`;
}

// ---- icons (inline SVG, stroke = currentColor) ---------------------------------------------------------------

const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.3-4.3',
  speaker: 'M4 9v6h4l5 4V5L8 9H4zm12.5-1.5a5 5 0 0 1 0 9M19 5a8.5 8.5 0 0 1 0 14',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5 10 17l9-10',
  x: 'M6 6l12 12M18 6 6 18',
  flag: 'M6 21V4m0 0h11l-2 4 2 4H6',
  timer: 'M12 8v5l3 2M9 2h6M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  prev: 'M17 6 9 12l8 6M7 6v12',
  next: 'M7 6l8 6-8 6M17 6v12',
  repeat: 'M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 1 0 1 6',
  star: 'M12 4l2.4 5 5.6.6-4.2 3.8 1.2 5.5L12 16.2 7 18.9l1.2-5.5L4 9.6l5.6-.6z',
  book: 'M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4zm0 13a3 3 0 0 1 3-3h9',
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  cards: 'M7 4h12v14H7zM4 7v13h12',
  read: 'M4 5h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zm16 0h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h7z',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  menu: 'M4 7h16M4 12h16M4 17h16',
  download: 'M12 4v11m-5-5 5 5 5-5M5 20h14',
  upload: 'M12 20V9m-5 5 5-5 5 5M5 4h14',
  info: 'M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
};

export function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'tl-ico');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', PATHS[name] || '');
  p.setAttribute('fill', name === 'play' || name === 'star' ? 'currentColor' : 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  svg.append(p);
  return svg;
}

// ---- toast: a short message, optionally with one action (undo) ------------------------------------------------

let toastBox = null;
export function toast(root, text, { action = null, label = '', ms = 5000, error = false } = {}) {
  if (!toastBox || !toastBox.isConnected) {
    toastBox = h('div', { class: 'tl-toasts', role: 'status', 'aria-live': 'polite' });
    root.append(toastBox);
  }
  const el = h('div', { class: ['tl-toast', error && 'tl-toast--err'] }, h('span', {}, text));
  if (action) el.append(btn(label, () => { action(); el.remove(); }, 'tl-btn--small'));
  toastBox.append(el);
  setTimeout(() => el.remove(), ms);
  return el;
}

// ---- sheet: a dialog that is a side panel on wide screens, a bottom sheet on phones ----------------------------

export function sheet(root, { title, body, onClose, wide = false, cls = '' }) {
  const prev = document.activeElement;
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose && onClose();
    if (prev && prev.isConnected) prev.focus?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const panel = h('div', { class: ['tl-sheet', wide && 'tl-sheet--wide', cls], role: 'dialog', 'aria-modal': 'true', 'aria-label': typeof title === 'string' ? title : '' },
    h('div', { class: 'tl-sheet-head' }, h('h3', { class: 'tl-sheet-title' }, title), h('button', { type: 'button', class: 'tl-x', 'aria-label': 'Sluiten', onclick: close }, icon('x'))),
    h('div', { class: 'tl-sheet-body' }, body));
  const wrap = h('div', { class: 'tl-sheet-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, panel);
  root.append(wrap);
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => (panel.querySelector('[autofocus], input, textarea, select, button:not(.tl-x)') || panel).focus?.(), 30);
  return { close, panel, body: panel.querySelector('.tl-sheet-body') };
}

// confirm() that fits the app; resolves true/false
export function ask(root, title, text, { ok = 'OK', cancel = 'Annuleren', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet(root, {
      title,
      body: h('div', { class: 'tl-ask' }, h('p', {}, text),
        h('div', { class: 'tl-row tl-row--end' },
          btn(cancel, () => { done = true; s.close(); resolve(false); }),
          btn(ok, () => { done = true; s.close(); resolve(true); }, danger ? 'tl-btn--danger' : 'tl-btn--primary'))),
      onClose: () => { if (!done) resolve(false); },
    });
  });
}
