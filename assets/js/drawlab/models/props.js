// Drawing Lab — props: furniture, vessels, a posable desk lamp, books, a car, stairs, small buildings.

import { THREE, Rig, part, group, box, rbox, cyl, sphere, torus, lathe, extrude, gable, limbBetween, sweep, curve3 } from '../geo.js';
import { restOn } from './primitives.js';

function chair(r, p) {
  const root = group();
  const seatH = 0.45, w = p.width, d = w * r.range(0.9, 1.1), t = 0.04;
  const style = p.style;
  if (style === 'stool') {
    part(root, cyl(w / 2, w / 2, t, 40), { pos: [0, seatH * 1.4, 0] });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      part(root, limbBetween([Math.cos(a) * w * 0.3, seatH * 1.4, Math.sin(a) * w * 0.3], [Math.cos(a) * w * 0.48, 0.015, Math.sin(a) * w * 0.48], 0.02, 0.016));
    }
    part(root, torus(w * 0.36, 0.012, 40, 8), { pos: [0, seatH * 0.55, 0], rot: [90, 0, 0] });
    return { root };
  }
  part(root, style === 'modern' ? rbox(w, t * 1.5, d, 0.02) : box(w, t, d), { pos: [0, seatH, 0] });
  const lx = w / 2 - 0.03, lz = d / 2 - 0.03;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    if (style === 'modern') part(root, limbBetween([sx * lx * 0.9, seatH, sz * lz * 0.9], [sx * lx * 1.05, 0.01, sz * lz * 1.05], 0.016, 0.012));
    else part(root, box(0.04, seatH, 0.04), { pos: [sx * lx, seatH / 2, sz * lz] });
  }
  const bh = p.back;
  if (style === 'modern') {
    part(root, rbox(w, bh * 0.55, 0.035, 0.015), { pos: [0, seatH + bh * 0.6, -d / 2 + 0.03], rot: [-8, 0, 0] });
    for (const sx of [1, -1]) part(root, box(0.03, bh * 0.4, 0.03), { pos: [sx * lx, seatH + bh * 0.2, -lz] });
  } else {
    for (const sx of [1, -1]) part(root, box(0.04, bh, 0.04), { pos: [sx * lx, seatH + bh / 2, -lz] });
    part(root, box(w, 0.08, 0.025), { pos: [0, seatH + bh - 0.05, -lz] });
    const slats = r.int(2, 4);
    for (let i = 0; i < slats; i++) {
      const x = -lx + (2 * lx) * (i + 1) / (slats + 1);
      part(root, box(0.03, bh - 0.1, 0.02), { pos: [x, seatH + (bh - 0.1) / 2, -lz] });
    }
    for (const y of [0.12]) {
      part(root, box(w - 0.06, 0.025, 0.02), { pos: [0, y, lz] });
      part(root, box(w - 0.06, 0.025, 0.02), { pos: [0, y, -lz] });
    }
  }
  if (p.arms > 0.5) {
    for (const sx of [1, -1]) {
      part(root, box(0.05, 0.03, d * 0.9), { pos: [sx * (w / 2 + 0.02), seatH + 0.22, 0] });
      part(root, box(0.03, 0.22, 0.03), { pos: [sx * (w / 2 + 0.02), seatH + 0.11, lz * 0.8] });
    }
  }
  return { root };
}

function table(r, p) {
  const root = group();
  const h = 0.74, t = 0.04;
  if (p.round > 0.5) {
    const R = p.width / 2;
    part(root, cyl(R, R, t, 64), { pos: [0, h - t / 2, 0] });
    part(root, cyl(0.04, 0.05, h - t, 24), { pos: [0, (h - t) / 2, 0] });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      part(root, limbBetween([0, 0.1, 0], [Math.cos(a) * R * 0.6, 0.02, Math.sin(a) * R * 0.6], 0.03, 0.02));
    }
  } else {
    const w = p.width, d = w * r.range(0.5, 0.8);
    part(root, box(w, t, d), { pos: [0, h - t / 2, 0] });
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) part(root, box(0.05, h - t, 0.05), { pos: [sx * (w / 2 - 0.06), (h - t) / 2, sz * (d / 2 - 0.06)] });
    part(root, box(w - 0.12, 0.08, 0.02), { pos: [0, h - t - 0.04, d / 2 - 0.06] });
    part(root, box(w - 0.12, 0.08, 0.02), { pos: [0, h - t - 0.04, -d / 2 + 0.06] });
  }
  if (p.items > 0.5) {
    const top = h;
    part(root, mugGeo(r, 0.045, 0.1), { pos: [r.range(-0.2, 0.2), top, r.range(-0.1, 0.1)], rot: [0, r.range(0, 360), 0] });
    const bh = r.range(0.03, 0.06);
    part(root, box(0.22, bh, 0.3), { pos: [r.range(-0.3, 0.3), top + bh / 2, r.range(-0.1, 0.1)], rot: [0, r.range(0, 90), 0] });
  }
  return { root };
}

function mugGeo(r, R, H) {
  const t = R * 0.12;
  const g = lathe([[0, 0], [R * 0.95, 0], [R, R * 0.15], [R * 1.02, H], [R * 1.02 - t, H], [R - t, t * 1.5], [0, t * 1.5]], 48);
  const handle = new THREE.TorusGeometry(H * 0.28, t * 0.9, 12, 24, Math.PI);
  handle.rotateZ(-Math.PI / 2);
  handle.translate(R * 1.0, H * 0.52, 0);
  return mergeGeos([g, handle]);
}

export function mergeGeos(list) {
  // concatenate non-indexed copies so different geometry types can be joined
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    if (!g.attributes.normal) g.computeVertexNormals();
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

function vessel(r, p) {
  const root = group();
  const H = p.height, base = r.range(0.25, 0.45) * H * 0.5, belly = p.belly * H * 0.5, neck = p.neck * H * 0.25;
  const bellyAt = r.range(0.25, 0.6), neckAt = r.range(0.75, 0.9), lip = neck * r.range(1, 1.6);
  const prof = [[0, 0], [base, 0], [base * 1.05, H * 0.03]];
  const n = 14;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    let rad;
    if (t < bellyAt) rad = base + (belly - base) * Math.sin((t / bellyAt) * Math.PI / 2);
    else if (t < neckAt) { const u = (t - bellyAt) / (neckAt - bellyAt); rad = neck + (belly - neck) * (0.5 + 0.5 * Math.cos(u * Math.PI)); }
    else { const u = (t - neckAt) / (1 - neckAt); rad = neck + (lip - neck) * u * u; }
    prof.push([rad, H * (0.03 + 0.97 * t)]);
  }
  const th = Math.max(0.004, neck * 0.15);
  prof.push([lip - th, H], [neck - th, H * neckAt], [neck * 0.2, H * 0.92]);
  part(root, lathe(prof, 56));
  return { root };
}

function mug(r, p) {
  const root = group();
  part(root, mugGeo(r, p.radius, p.height));
  return { root };
}

function lamp(r, p) {
  const root = group();
  const rig = new Rig();
  part(root, cyl(0.09, 0.1, 0.025, 40), { pos: [0, 0.0125, 0] });
  const turn = rig.joint(root, 'base', [0, 0.025, 0], { limits: { y: [-180, 180] }, label: 'Base turn', group: 'Lamp' });
  part(turn, cyl(0.02, 0.025, 0.04, 20), { pos: [0, 0.02, 0] });
  const a1 = rig.joint(turn, 'lower', [0, 0.045, 0], { limits: { x: [-70, 70] }, label: 'Lower arm', group: 'Lamp' });
  part(a1, sphere(0.022), {});
  const L1 = p.arm, L2 = p.arm * r.range(0.85, 1.05);
  for (const sx of [1, -1]) part(a1, box(0.008, L1, 0.012), { pos: [sx * 0.012, L1 / 2, 0] });
  const a2 = rig.joint(a1, 'upper', [0, L1, 0], { limits: { x: [-150, 10] }, rest: [-80, 0, 0], label: 'Upper arm', group: 'Lamp' });
  part(a2, sphere(0.018), {});
  for (const sx of [1, -1]) part(a2, box(0.008, L2, 0.012), { pos: [sx * 0.01, L2 / 2, 0] });
  const hd = rig.joint(a2, 'head', [0, L2, 0], { limits: { x: [-100, 60], z: [-40, 40] }, rest: [-60, 0, 0], label: 'Head', group: 'Lamp' });
  part(hd, sphere(0.02), {});
  const shade = p.shade;
  part(hd, lathe([[0.012, 0], [0.025, 0.01], [shade * 0.45, shade * 0.55], [shade * 0.5, shade], [shade * 0.47, shade], [0.01, 0.02]], 40), { pos: [0, 0.01, 0] });
  // spring
  const sp = curve3(Array.from({ length: 40 }, (_, i) => [0.022 + 0.006 * Math.cos(i * 1.2), L1 * 0.15 + i * L1 * 0.012, 0.006 * Math.sin(i * 1.2)]));
  part(a1, sweep(sp, { radius: () => 0.0018, radial: 6, segments: 160 }));
  rig.presets = {
    upright: { lower: [-10, 0, 0], upper: [20, 0, 0], head: [-10, 0, 0] },
    reading: { lower: [20, 0, 0], upper: [-10, 0, 0], head: [-30, 0, 0] },
    folded: { lower: [50, 0, 0], upper: [-60, 0, 0], head: [30, 0, 0] },
    curious: { base: [0, 40, 0], lower: [-30, 0, 0], upper: [-40, 0, 0], head: [-20, 0, 25] },
  };
  return { root, rig };
}

function books(r, p) {
  const root = group();
  let y = 0;
  for (let i = 0; i < p.stack; i++) {
    const w = r.range(0.15, 0.26), d = r.range(0.2, 0.32), t = r.range(0.02, 0.06);
    part(root, rbox(w, t, d, 0.004, 2), { pos: [r.range(-0.02, 0.02), y + t / 2, r.range(-0.02, 0.02)], rot: [0, r.range(-15, 15), 0] });
    y += t;
  }
  let x = 0.25;
  for (let i = 0; i < p.standing; i++) {
    const w = r.range(0.15, 0.24), h = r.range(0.2, 0.3), t = r.range(0.02, 0.05);
    const lean = i === p.standing - 1 ? r.range(0, 25) : 0;
    const m = part(root, rbox(t, h, w, 0.004, 2), { rot: [0, 0, -lean] });
    m.position.set(x + t / 2, 0, 0);
    restOn(m);
    x += t + 0.003 + lean * 0.004;
  }
  return { root };
}

function car(r, p) {
  const root = group();
  const L = p.length, W = L * 0.42, Hb = L * 0.14, wr = L * 0.083, clear = L * 0.06;
  const by = clear + Hb / 2 + wr * 0.4;
  part(root, rbox(W, Hb, L, Hb * 0.3, 3), { pos: [0, by, 0] });
  const cabL = L * p.cabin, cabH = L * 0.115, cz = -L * 0.06;
  const top = cabL * 0.55;
  const cab = extrude([[-cabL / 2, 0], [cabL / 2, 0], [top / 2, cabH], [-top / 2 - cabL * 0.06, cabH]], W * 0.84, 0.02);
  cab.rotateY(-Math.PI / 2);
  part(root, cab, { pos: [0, by + Hb / 2 - 0.02, cz] });
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    part(root, cyl(wr, wr, W * 0.2, 32), { pos: [sx * (W / 2 - W * 0.08), wr, sz * L * 0.32], rot: [0, 0, 90], tone: 1 });
    part(root, cyl(wr * 0.55, wr * 0.55, W * 0.21, 24), { pos: [sx * (W / 2 - W * 0.08), wr, sz * L * 0.32], rot: [0, 0, 90], tone: 2 });
  }
  for (const sx of [1, -1]) part(root, sphere(Hb * 0.18, 16, 12), { pos: [sx * W * 0.33, by + Hb * 0.1, L / 2 - 0.02], scale: [1, 0.7, 0.5], tone: 2 });
  return { root };
}

function stairs(r, p) {
  const root = group();
  const n = p.steps, rise = 0.17, run = 0.28, w = p.width;
  if (p.kind === 'spiral') {
    const R = w;
    part(root, cyl(0.08, 0.08, n * rise + 1, 24), { pos: [0, (n * rise + 1) / 2, 0] });
    for (let i = 0; i < n; i++) {
      const a = i * 22;
      const step = part(root, box(R, 0.05, 0.32), { pos: [0, (i + 1) * rise, 0], rot: [0, a, 0] });
      step.geometry.translate(R / 2, 0, 0);
      const post = part(root, cyl(0.015, 0.015, 0.9, 8), { pos: [0, (i + 1) * rise + 0.45, 0], rot: [0, a, 0] });
      post.geometry.translate(R - 0.05, 0, 0);
    }
    return { root };
  }
  const turn = p.kind === 'L';
  const half = turn ? Math.ceil(n / 2) : n;
  for (let i = 0; i < half; i++) part(root, box(w, rise * (i + 1), run), { pos: [0, rise * (i + 1) / 2, i * run] });
  if (turn) {
    const top = rise * half, z0 = half * run + w / 2 - run / 2;
    part(root, box(w, top, w), { pos: [0, top / 2, z0] });
    for (let i = 0; i < n - half; i++) {
      const h = top + rise * (i + 1);
      part(root, box(run, h, w), { pos: [-w / 2 - run / 2 - i * run, h / 2, z0] });
    }
  }
  if (p.rail > 0.5) {
    for (let i = 0; i < half; i += 2) part(root, cyl(0.015, 0.015, 0.9, 8), { pos: [w / 2 - 0.04, rise * (i + 1) + 0.45, i * run] });
    const a = [w / 2 - 0.04, rise + 0.9, 0], b = [w / 2 - 0.04, rise * half + 0.9, (half - 1) * run];
    part(root, limbBetween(a, b, 0.02, 0.02));
  }
  return { root };
}

export function house(r, p, root = group()) {
  const w = p.width, d = p.depth, h = p.floors * 2.8;
  part(root, box(w, h, d), { pos: [0, h / 2, 0] });
  const roofH = p.roof * Math.min(w, d) * 0.5;
  if (roofH > 0.3) {
    // ridge along the longer side
    if (w >= d) part(root, gable(w + 0.4, roofH, d + 0.5), { pos: [0, h, 0] });
    else part(root, gable(d + 0.4, roofH, w + 0.5), { pos: [0, h, 0], rot: [0, 90, 0] });
    if (r.chance(0.6)) part(root, box(0.5, roofH + 0.8, 0.5), { pos: [w * 0.25, h + (roofH + 0.8) / 2, d * 0.1] });
  } else {
    part(root, box(w + 0.2, 0.25, d + 0.2), { pos: [0, h + 0.125, 0] });
  }
  part(root, box(1, 2.1, 0.12), { pos: [r.range(-w * 0.25, w * 0.25), 1.05, d / 2], tone: 1 });
  for (let f = 0; f < p.floors; f++) {
    const cols = Math.max(1, Math.floor(w / 2.2));
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + (w / cols) * (c + 0.5);
      if (f === 0 && Math.abs(x) < 1) continue;
      for (const [z, ry] of [[d / 2, 0], [-d / 2, 0]]) part(root, box(0.9, 1.2, 0.1), { pos: [x, f * 2.8 + 1.5, z], rot: [0, ry, 0], tone: 1 });
    }
  }
  return { root };
}

function colonnade(r, p) {
  const root = group();
  const n = p.columns, gap = p.gap, H = p.height;
  const rad = H * 0.07;
  const len = (n - 1) * gap;
  part(root, box(len + gap, 0.3, gap * 1.4), { pos: [0, 0.15, 0] });
  part(root, box(len + gap * 0.9, 0.2, gap * 1.2), { pos: [0, 0.4, 0] });
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + i * gap;
    for (const z of p.double > 0.5 ? [gap * 0.4, -gap * 0.4] : [0]) {
      part(root, cyl(rad * 0.85, rad, H, 32), { pos: [x, 0.5 + H / 2, z] });
      part(root, box(rad * 2.6, rad * 0.6, rad * 2.6), { pos: [x, 0.5 + H + rad * 0.3, z] });
    }
  }
  part(root, box(len + gap, H * 0.12, gap * 1.2), { pos: [0, 0.5 + H + rad * 0.6 + H * 0.06, 0] });
  if (p.pediment > 0.5) part(root, gable(gap * 1.2, H * 0.25, len + gap), { pos: [0, 0.5 + H + rad * 0.6 + H * 0.12, 0], rot: [0, 90, 0] });
  return { root };
}

export const PROPS = [
  { id: 'prop-chair', name: 'Chair', tags: ['prop', 'furniture'], grounded: true, build: chair,
    params: [{ key: 'style', label: 'Style', type: 'select', options: ['wood', 'modern', 'stool'] },
      { key: 'width', label: 'Width', min: 0.38, max: 0.55, step: 0.01 }, { key: 'back', label: 'Back height', min: 0.3, max: 0.6, step: 0.01 },
      { key: 'arms', label: 'Armrests', min: 0, max: 1, step: 1 }] },
  { id: 'prop-table', name: 'Table', tags: ['prop', 'furniture'], grounded: true, build: table,
    params: [{ key: 'width', label: 'Width', min: 0.8, max: 1.8, step: 0.05 }, { key: 'round', label: 'Round', min: 0, max: 1, step: 1 },
      { key: 'items', label: 'Things on top', min: 0, max: 1, step: 1 }] },
  { id: 'prop-mug', name: 'Mug', tags: ['prop', 'vessel'], grounded: true, build: mug,
    params: [{ key: 'radius', label: 'Radius', min: 0.035, max: 0.06, step: 0.001 }, { key: 'height', label: 'Height', min: 0.07, max: 0.13, step: 0.001 }] },
  { id: 'prop-vessel', name: 'Vase / bottle', tags: ['prop', 'vessel', 'curve'], grounded: true, build: vessel,
    params: [{ key: 'height', label: 'Height', min: 0.2, max: 0.6, step: 0.01 }, { key: 'belly', label: 'Belly', min: 0.25, max: 0.7, step: 0.01 },
      { key: 'neck', label: 'Neck', min: 0.1, max: 0.9, step: 0.01 }] },
  { id: 'prop-lamp', name: 'Desk lamp', tags: ['prop', 'posable'], grounded: true, build: lamp,
    params: [{ key: 'arm', label: 'Arm length', min: 0.25, max: 0.45, step: 0.01 }, { key: 'shade', label: 'Shade', min: 0.1, max: 0.2, step: 0.005 }] },
  { id: 'prop-books', name: 'Books', tags: ['prop', 'box'], grounded: true, build: books,
    params: [{ key: 'stack', label: 'Stacked', min: 1, max: 7, step: 1 }, { key: 'standing', label: 'Standing', min: 0, max: 8, step: 1 }] },
  { id: 'prop-car', name: 'Car', tags: ['prop', 'vehicle'], grounded: true, build: car,
    params: [{ key: 'length', label: 'Length', min: 3.5, max: 5, step: 0.05 }, { key: 'cabin', label: 'Cabin', min: 0.4, max: 0.65, step: 0.01 }] },
  { id: 'prop-stairs', name: 'Stairs', tags: ['prop', 'architecture'], grounded: true, build: stairs,
    params: [{ key: 'kind', label: 'Kind', type: 'select', options: ['straight', 'L', 'spiral'] }, { key: 'steps', label: 'Steps', min: 5, max: 16, step: 1 },
      { key: 'width', label: 'Width', min: 0.8, max: 1.6, step: 0.05 }, { key: 'rail', label: 'Railing', min: 0, max: 1, step: 1 }] },
  { id: 'prop-house', name: 'House', tags: ['architecture', 'city'], grounded: true, build: (r, p) => house(r, p),
    params: [{ key: 'width', label: 'Width', min: 5, max: 12, step: 0.1 }, { key: 'depth', label: 'Depth', min: 5, max: 10, step: 0.1 },
      { key: 'floors', label: 'Floors', min: 1, max: 3, step: 1 }, { key: 'roof', label: 'Roof pitch', min: 0, max: 1, step: 0.05 }] },
  { id: 'prop-colonnade', name: 'Colonnade', tags: ['architecture'], grounded: true, build: colonnade,
    params: [{ key: 'columns', label: 'Columns', min: 3, max: 9, step: 1 }, { key: 'gap', label: 'Spacing', min: 1.5, max: 3, step: 0.05 },
      { key: 'height', label: 'Height', min: 3, max: 7, step: 0.1 }, { key: 'double', label: 'Two rows', min: 0, max: 1, step: 1 },
      { key: 'pediment', label: 'Pediment', min: 0, max: 1, step: 1 }] },
];

