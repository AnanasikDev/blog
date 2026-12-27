// Drawing Lab — small shared helpers: seeded randomness and DOM building (no framework).

// ---- seeded random numbers --------------------------------------------------------------------
// The same seed always builds the same model, pose and shot, so a shot can be stored as a few numbers.

export function rng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    sign: () => (next() < 0.5 ? -1 : 1),
    // roughly bell-shaped in [lo, hi]
    bell: (lo, hi) => lo + (hi - lo) * (next() + next() + next()) / 3,
    // a child generator, so adding a random call in one place doesn't reshuffle everything after it
    fork: () => rng(Math.floor(next() * 4294967296)),
  };
  return r;
}

export const newSeed = () => Math.floor(Math.random() * 999999) + 1;

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const DEG = Math.PI / 180;

// 35 mm-equivalent focal length <-> vertical field of view (24 mm frame height).
export const focalToFov = (f) => 2 * Math.atan(12 / f) / DEG;
export const fovToFocal = (fov) => 12 / Math.tan(fov * DEG / 2);

// ---- DOM ----------------------------------------------------------------------------------------

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export const btn = (label, onclick, cls = '', extra = {}) =>
  h('button', { type: 'button', class: ['dl-btn', ...[].concat(cls)], onclick, ...extra }, label);

export function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function mmss(sec) {
  if (!isFinite(sec)) return '∞';
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
