// Drawing Lab — simple cities: blocks of boxes with streets, a long street, a village, a skyline.
// City models list their street centre lines, so the shot generator can also stand in the street.

import { part, group, box, cyl, cone, gable, prism } from '../geo.js';
import { house } from './props.js';

function building(r, root, x, z, w, d, h, style) {
  if (style === 'tower' && Math.min(w, d) > 10) {
    const R = Math.min(w, d) * 0.45;
    part(root, cyl(R, R, h, 40), { pos: [x, h / 2, z] });
    part(root, cyl(R * 0.7, R * 0.7, h * 0.08, 32), { pos: [x, h * 1.04, z] });
    return;
  }
  if (style === 'house' && h < 14) {
    const hh = Math.max(3, h * 0.6);
    part(root, box(w, hh, d), { pos: [x, hh / 2, z] });
    if (w >= d) part(root, gable(w + 0.4, Math.min(w, d) * 0.35, d + 0.4), { pos: [x, hh, z] });
    else part(root, gable(d + 0.4, Math.min(w, d) * 0.35, w + 0.4), { pos: [x, hh, z], rot: [0, 90, 0] });
    return;
  }
  if (style === 'setback') {
    let y = 0, ww = w, dd = d;
    const tiers = r.int(2, 4);
    for (let i = 0; i < tiers; i++) {
      const th = (h / tiers) * (i === 0 ? 1.4 : 0.8);
      part(root, box(ww, th, dd), { pos: [x, y + th / 2, z] });
      y += th; ww *= r.range(0.6, 0.85); dd *= r.range(0.6, 0.85);
    }
    if (r.chance(0.4)) part(root, cyl(0.25, 0.25, h * 0.15, 8), { pos: [x, y + h * 0.075, z] });
    return;
  }
  part(root, box(w, h, d), { pos: [x, h / 2, z] });
  part(root, box(w + 0.3, 0.6, d + 0.3), { pos: [x, h + 0.3, z], tone: 2 });
  const units = r.int(0, 3);
  for (let i = 0; i < units; i++) {
    const uw = r.range(1.5, 4), ud = r.range(1.5, 4), uh = r.range(1, 3);
    part(root, box(uw, uh, ud), { pos: [x + r.range(-w / 2 + uw, w / 2 - uw) * 0.8, h + 0.6 + uh / 2, z + r.range(-d / 2 + ud, d / 2 - ud) * 0.8] });
  }
}

function dashes(root, a, b, y, along) {
  // centre-line dashes from a to b along X (along = 'x') or Z
  const len = b - a;
  const n = Math.floor(len / 6);
  for (let i = 0; i < n; i++) {
    const c = a + (i + 0.5) * (len / n);
    part(root, box(along === 'x' ? 2.5 : 0.2, 0.02, along === 'x' ? 0.2 : 2.5), { pos: along === 'x' ? [c, y, 0] : [0, y, c], tone: 2 });
  }
}

function cityGrid(r, p) {
  const root = group();
  const nx = p.blocks, nz = Math.max(1, p.blocks + r.int(-1, 1));
  const B = p.block, S = p.street;
  const W = nx * B + (nx + 1) * S, D = nz * B + (nz + 1) * S;
  part(root, box(W, 0.1, D), { pos: [0, -0.05, 0], tone: 1 });
  const streets = [];
  for (let i = 0; i <= nx; i++) {
    const x = -W / 2 + i * (B + S) + S / 2;
    streets.push({ a: [x, -D / 2], b: [x, D / 2] });
    const lane = group(root, [x, 0, 0]);
    dashes(lane, -D / 2 + S, D / 2 - S, 0.01, 'z');
  }
  for (let j = 0; j <= nz; j++) {
    const z = -D / 2 + j * (B + S) + S / 2;
    streets.push({ a: [-W / 2, z], b: [W / 2, z] });
    const lane = group(root, [0, 0, z]);
    dashes(lane, -W / 2 + S, W / 2 - S, 0.01, 'x');
  }
  const maxR = Math.hypot(W, D) / 2;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const cx = -W / 2 + S + i * (B + S) + B / 2, cz = -D / 2 + S + j * (B + S) + B / 2;
    part(root, box(B, 0.15, B), { pos: [cx, 0.075, cz], tone: 2 });
    const centre = 1 - Math.hypot(cx, cz) / maxR;
    const split = r.int(1, 3);
    const inner = B - 3;
    const lots = [];
    if (split === 1) lots.push([cx, cz, inner, inner]);
    else if (split === 2) {
      const along = r.chance(0.5);
      for (const s of [-1, 1]) lots.push(along ? [cx + s * inner / 4, cz, inner / 2 - 0.5, inner] : [cx, cz + s * inner / 4, inner, inner / 2 - 0.5]);
    } else for (const sx of [-1, 1]) for (const sz of [-1, 1]) lots.push([cx + sx * inner / 4, cz + sz * inner / 4, inner / 2 - 0.5, inner / 2 - 0.5]);
    for (const [x, z, w, d] of lots) {
      if (r.chance(0.08)) continue; // a little square
      const h = Math.max(4, p.height * (0.25 + 0.75 * centre) * r.range(0.35, 1.2));
      const style = r.pick(h > 25 ? ['plain', 'setback', 'setback', 'tower'] : ['plain', 'plain', 'house', 'setback']);
      building(r, root, x, z, w * r.range(0.75, 1), d * r.range(0.75, 1), h, style);
    }
  }
  return { root, streets };
}

function longStreet(r, p) {
  const root = group();
  const L = p.length, S = p.street, side = 3;
  part(root, box(S + 60, 0.1, L + 20), { pos: [0, -0.05, 0], tone: 1 });
  for (const sx of [1, -1]) part(root, box(side, 0.15, L), { pos: [sx * (S / 2 + side / 2), 0.075, 0], tone: 2 });
  dashes(root, -L / 2, L / 2, 0.01, 'z');
  for (const sx of [1, -1]) {
    let z = -L / 2;
    while (z < L / 2 - 4) {
      const w = r.range(6, 16), d = r.range(8, 16);
      const h = r.range(p.height * 0.3, p.height);
      const style = r.pick(['plain', 'plain', 'setback', 'house']);
      const x = sx * (S / 2 + side + d / 2);
      building(r, root, x, z + w / 2, d, w, h, style);
      z += w + (r.chance(0.2) ? r.range(2, 6) : 0.2);
    }
  }
  // lamp posts
  for (let z = -L / 2 + 8; z < L / 2; z += 16) for (const sx of [1, -1]) {
    part(root, cyl(0.08, 0.1, 5, 8), { pos: [sx * (S / 2 + 0.6), 2.5, z] });
    part(root, box(0.3, 0.2, 0.6), { pos: [sx * (S / 2 + 0.6), 5, z] });
  }
  return { root, streets: [{ a: [0, -L / 2], b: [0, L / 2] }] };
}

function village(r, p) {
  const root = group();
  const R = p.size;
  part(root, cyl(R * 1.3, R * 1.3, 0.1, 64), { pos: [0, -0.05, 0], tone: 2 });
  const placed = [];
  for (let i = 0; i < p.houses; i++) {
    for (let t = 0; t < 50; t++) {
      const a = r.range(0, Math.PI * 2), d = Math.sqrt(r.next()) * R;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const w = r.range(5, 10), dd = r.range(5, 8);
      if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < (q.s + Math.max(w, dd)) * 0.75)) continue;
      placed.push({ x, z, s: Math.max(w, dd) });
      const g = group(root, [x, 0, z], [0, r.pick([0, 90, 180, 270]) + r.range(-12, 12), 0]);
      house(r, { width: w, depth: dd, floors: r.int(1, 2), roof: r.range(0.5, 1) }, g);
      break;
    }
  }
  for (let i = 0; i < p.trees; i++) {
    const a = r.range(0, Math.PI * 2), d = Math.sqrt(r.next()) * R * 1.2;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < q.s * 0.8)) continue;
    const h = r.range(4, 9);
    part(root, cyl(0.15, 0.22, h * 0.4, 8), { pos: [x, h * 0.2, z] });
    if (r.chance(0.5)) part(root, cone(h * 0.22, h * 0.75, 12), { pos: [x, h * 0.62, z] });
    else part(root, prism(8, h * 0.2, h * 0.45), { pos: [x, h * 0.35, z] });
  }
  return { root };
}

function skyline(r, p) {
  const root = group();
  const n = p.towers;
  const placed = [];
  part(root, box(p.spread * 2.6, 0.2, p.spread * 2.6), { pos: [0, -0.1, 0], tone: 1 });
  for (let i = 0; i < n; i++) {
    let x = 0, z = 0, w = 0, d = 0;
    for (let t = 0; t < 60; t++) {
      x = r.range(-p.spread, p.spread); z = r.range(-p.spread, p.spread);
      w = r.range(8, 20); d = r.range(8, 20);
      if (!placed.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 + 2 && Math.abs(q.z - z) < (q.d + d) / 2 + 2)) break;
    }
    placed.push({ x, z, w, d });
    const centre = 1 - Math.hypot(x, z) / (p.spread * 1.5);
    const h = Math.max(15, p.height * centre * r.range(0.5, 1.15));
    building(r, root, x, z, w, d, h, r.pick(['plain', 'setback', 'setback', 'tower']));
  }
  return { root };
}

export const CITY = [
  { id: 'city-grid', name: 'City blocks', tags: ['city'], grounded: true, build: cityGrid,
    params: [{ key: 'blocks', label: 'Blocks across', min: 1, max: 4, step: 1 }, { key: 'block', label: 'Block size', min: 25, max: 50, step: 1 },
      { key: 'street', label: 'Street width', min: 8, max: 16, step: 0.5 }, { key: 'height', label: 'Max height', min: 15, max: 90, step: 1 }] },
  { id: 'city-street', name: 'Street', tags: ['city'], grounded: true, build: longStreet,
    params: [{ key: 'length', label: 'Length', min: 60, max: 200, step: 5 }, { key: 'street', label: 'Street width', min: 7, max: 16, step: 0.5 },
      { key: 'height', label: 'Max height', min: 8, max: 40, step: 1 }] },
  { id: 'city-village', name: 'Village', tags: ['city', 'architecture'], grounded: true, build: village,
    params: [{ key: 'size', label: 'Size', min: 15, max: 40, step: 1 }, { key: 'houses', label: 'Houses', min: 3, max: 14, step: 1 },
      { key: 'trees', label: 'Trees', min: 0, max: 30, step: 1 }] },
  { id: 'city-skyline', name: 'Skyline', tags: ['city'], grounded: true, build: skyline,
    params: [{ key: 'towers', label: 'Towers', min: 4, max: 16, step: 1 }, { key: 'spread', label: 'Spread', min: 20, max: 60, step: 1 },
      { key: 'height', label: 'Max height', min: 40, max: 200, step: 5 }] },
];
