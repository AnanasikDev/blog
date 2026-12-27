// Drawing Lab — animals: heads of several species (also used for furry characters), paws and hooves,
// and four-legged bodies with a full skeleton.

import { THREE, Rig, part, group, ellipsoid, sphere, cone, cyl, limb, limbBetween, sweep, curve3, hull, both } from '../geo.js';

// Species shapes. snout = muzzle length and sw = width (in cranium radii), taper = tip/base width,
// drop = how far the muzzle angles down, front = 0 eyes on the sides .. 1 eyes facing forward.
export const SPECIES = {
  wolf: { skull: 1.15, snout: 0.95, sw: 0.72, taper: 0.62, drop: 0.08, ear: 'point', earSize: 0.95, earW: 0.5, front: 0.6, cheek: 0.5, brow: 0.6 },
  fox: { skull: 1.1, snout: 1.05, sw: 0.58, taper: 0.45, drop: 0.05, ear: 'point', earSize: 1.3, earW: 0.55, front: 0.6, cheek: 0.9, brow: 0.3 },
  cat: { snout: 0.3, sw: 0.82, taper: 0.9, drop: 0.12, ear: 'point', earSize: 0.75, earW: 0.6, front: 0.9, cheek: 0.6, brow: 0.3 },
  bear: { skull: 1.05, snout: 0.65, sw: 0.75, taper: 0.75, drop: 0.12, ear: 'round', earSize: 0.55, front: 0.75, cheek: 0.2, brow: 0.5, crown: 1.1 },
  horse: { skull: 1.2, snout: 1.8, sw: 0.78, taper: 0.88, drop: 0.55, ear: 'point', earSize: 0.85, earW: 0.36, front: 0.05, cheek: 0, brow: 0.2, crown: 0.85 },
  deer: { skull: 1.15, snout: 1.2, sw: 0.55, taper: 0.62, drop: 0.35, ear: 'leaf', earSize: 1.1, front: 0.12, cheek: 0, brow: 0.1, horns: 'antlers' },
  rabbit: { snout: 0.4, sw: 0.8, taper: 0.85, drop: 0.15, ear: 'long', earSize: 2.2, front: 0.12, cheek: 0.45, brow: 0 },
  goat: { skull: 1.1, snout: 1.0, sw: 0.5, taper: 0.72, drop: 0.35, ear: 'leaf', earSize: 0.85, front: 0.18, cheek: 0, brow: 0.2, horns: 'curl' },
  dragon: { skull: 1.2, snout: 1.3, sw: 0.66, taper: 0.7, drop: 0.05, ear: 'none', front: 0.45, cheek: 0, brow: 1, horns: 'back' },
};
export const SPECIES_NAMES = Object.keys(SPECIES);

const v3 = (a) => new THREE.Vector3(...a);

// Build an animal head into `parent`. Head frame: cranium centre at the origin, face +Z, U = cranium
// radius. Returns { head, pivot } where pivot is where a neck should attach (head frame coordinates).
export function animalHead(parent, rig, r, spec, U, { anthro = false, eyes = true, grp = 'Head' } = {}) {
  const s = { crown: 1, skull: 1, horns: 'none', ...spec };
  if (anthro) {
    s.snout *= 0.72; s.drop *= 0.5; s.front = Math.max(s.front, 0.72);
    s.cheek = Math.min(1.2, s.cheek + 0.45); s.brow = Math.max(s.brow, 0.4);
  }
  const head = group(parent);
  part(head, ellipsoid(U * 0.92 * s.crown, U * (anthro ? 0.95 : 0.82), U * (anthro ? 1 : s.skull)), {});
  // back of the skull / occiput
  part(head, ellipsoid(U * 0.7, U * 0.6, U * 0.55), { pos: [0, -U * 0.15, -U * 0.45] });

  // muzzle: a planar block from the skull to the nose, then the lower jaw under it
  const sw = s.sw, tp = s.taper;
  const tipZ = U * ((anthro ? 1 : s.skull) * 0.85 + s.snout), dropY = -U * (0.14 + s.drop * s.snout);
  const bw = U * 0.55 * sw, tw = U * 0.36 * sw * tp;
  const th = U * (0.15 + 0.1 * tp) * Math.min(1.2, sw + 0.3);
  part(head, hull(both([
    [bw * 0.75, U * 0.02, U * 0.68], [bw, -U * 0.27, U * 0.62], [bw * 0.8, -U * 0.48, U * 0.5],
    [tw * 0.8, dropY + th, tipZ - U * 0.08], [tw, dropY, tipZ], [tw * 0.8, dropY - th * 0.6, tipZ - U * 0.06],
    [0, dropY + th * 1.06, tipZ - U * 0.1],
  ])));
  part(head, ellipsoid(tw * 0.78, th * 0.5, U * 0.09), { pos: [0, dropY + th * 0.55, tipZ - U * 0.02], tone: 1 });
  for (const sx of [1, -1]) part(head, ellipsoid(U * 0.32, U * 0.3, U * 0.36), { pos: [sx * U * 0.45, -U * 0.35, U * 0.4] });
  part(head, ellipsoid(bw * 0.6, th * 0.55, (tipZ - U * 0.4) / 2), { pos: [0, dropY * 0.6 - th * 0.5, (U * 0.4 + tipZ) / 2], tone: 1 });
  const jp = [0, -U * 0.48, U * 0.3];
  const jaw = rig.joint(head, 'jaw', jp, { limits: { x: [0, 35], y: [-6, 6] }, label: 'Jaw', group: grp });
  part(jaw, hull(both([
    [bw * 0.7, U * 0.05, -U * 0.05], [bw * 0.6, -U * 0.14, 0], [bw * 0.5, U * 0.02, U * 0.25],
    [tw * 0.72, dropY - th * 0.45 - jp[1], tipZ * 0.95 - jp[2]], [tw * 0.6, dropY - th * 1.05 - jp[1], tipZ * 0.9 - jp[2]],
  ])));
  part(jaw, ellipsoid(U * 0.22, U * 0.2, U * 0.3), { pos: [0, -U * 0.02, U * 0.05] });
  // eyes
  const f = s.front;
  const ex = U * (0.62 - 0.27 * f), ez = U * (0.42 + 0.33 * f), ey = U * (anthro ? 0.02 : 0.08);
  const er = U * (anthro ? 0.24 : 0.16);
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const pos = [sx * ex, ey, ez];
    if (eyes) {
      const e = rig.joint(head, 'eye', pos, { side, limits: { x: [-25, 25], y: [-30, 30] }, rest: [0, (1 - f) * 55, 0], label: `Eye ${side}`, group: grp, rand: 0.6 });
      part(e, sphere(er, 24, 16), {});
      part(e, sphere(er * 0.55, 16, 12), { pos: [0, 0, er * 0.62], tone: 1 });
    } else part(head, sphere(er, 20, 14), { pos });
    if (s.brow > 0) part(head, ellipsoid(er * 1.25, er * 0.45 * (0.6 + s.brow * 0.6), er * 0.9), { pos: [sx * ex * 0.95, ey + er * 0.95, ez - er * 0.25], rot: [0, sx * 20, sx * -8 * s.brow] });
  }

  // cheek ruff / fluff
  if (s.cheek > 0.05) {
    const n = anthro ? 3 : 2;
    for (const sx of [1, -1]) for (let i = 0; i < n; i++) {
      const len = U * (0.3 + 0.25 * s.cheek) * (1 - i * 0.15), rad = U * 0.13 * (0.7 + s.cheek * 0.4);
      const g = cone(rad, len, 12);
      g.translate(0, len / 2, 0);
      const t = part(head, g, { pos: [sx * U * 0.7, -U * (0.2 + i * 0.18), U * (0.15 - i * 0.12)] });
      t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v3([sx * 0.8, -0.35 - i * 0.25, -0.5]).normalize());
    }
  }

  // ears
  const ES = s.earSize;
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    if (s.ear === 'none') break;
    const base = {
      point: [0.5, 0.62, -0.12], round: [0.62, 0.55, -0.15], leaf: [0.62, 0.45, -0.25], long: [0.38, 0.72, -0.2],
    }[s.ear].map((v, i) => (i === 0 ? sx : 1) * v * U);
    const restZ = { point: -16, round: -35, leaf: -62, long: -8 }[s.ear];
    const ear = rig.joint(head, 'ear', base, { side, limits: { x: [-40, 35], y: [-30, 30], z: [-35, 35] }, rest: [-12, 0, restZ], label: `Ear ${side}`, group: grp, rand: 0.8 });
    if (s.ear === 'point') {
      const h = ES * U * 0.85, w = s.earW * U * 0.55 * Math.sqrt(ES);
      const g = cone(w, h, 16); g.translate(0, h / 2, 0); g.scale(1, 1, 0.42);
      part(ear, g, {});
      const gi = cone(w * 0.6, h * 0.7, 12); gi.translate(0, h * 0.35, 0); gi.scale(1, 1, 0.3);
      part(ear, gi, { pos: [0, h * 0.05, w * 0.22], tone: 1 });
    } else if (s.ear === 'round') {
      part(ear, ellipsoid(U * 0.3 * ES, U * 0.28 * ES, U * 0.1), { pos: [0, U * 0.15 * ES, 0] });
      part(ear, ellipsoid(U * 0.18 * ES, U * 0.16 * ES, U * 0.05), { pos: [0, U * 0.15 * ES, U * 0.07], tone: 1 });
    } else {
      const len = ES * U * (s.ear === 'long' ? 0.55 : 0.42), w = U * (s.ear === 'long' ? 0.22 : 0.2);
      part(ear, ellipsoid(w, len, U * 0.07), { pos: [0, len * 0.92, 0] });
      part(ear, ellipsoid(w * 0.6, len * 0.75, U * 0.04), { pos: [0, len * 0.92, U * 0.05], tone: 1 });
    }
  }

  // horns
  for (const sx of [1, -1]) {
    if (s.horns === 'none') break;
    if (s.horns === 'curl') {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12, a = t * Math.PI * 1.5;
        pts.push([sx * (U * 0.4 + t * U * 0.5), U * 0.6 + Math.sin(a) * U * 0.6, -U * 0.1 - (1 - Math.cos(a)) * U * 0.6]);
      }
      part(head, sweep(curve3(pts), { radius: (t) => U * 0.2 * (1 - t * 0.85), radial: 14, segments: 80 }));
    } else if (s.horns === 'back') {
      const pts = [[sx * U * 0.4, U * 0.6, -U * 0.1], [sx * U * 0.55, U * 0.95, -U * 0.7], [sx * U * 0.6, U * 1.1, -U * 1.5]];
      part(head, sweep(curve3(pts), { radius: (t) => U * 0.17 * (1 - t * 0.9), radial: 12, segments: 40 }));
    } else if (s.horns === 'antlers') {
      const main = [[sx * U * 0.35, U * 0.7, -U * 0.1], [sx * U * 0.8, U * 1.4, -U * 0.4], [sx * U * 1.0, U * 2.3, -U * 0.2], [sx * U * 0.9, U * 3, U * 0.3]];
      const c = curve3(main);
      part(head, sweep(c, { radius: (t) => U * 0.1 * (1 - t * 0.7), radial: 10, segments: 50 }));
      for (const t of [0.3, 0.55, 0.8]) {
        const p = c.getPointAt(t);
        const q = [p.x + sx * U * 0.15, p.y + U * 0.6, p.z + U * 0.45];
        part(head, sweep(curve3([[p.x, p.y, p.z], [(p.x + q[0]) / 2, (p.y + q[1]) / 2 - U * 0.05, (p.z + q[2]) / 2], q]), { radius: (u) => U * 0.07 * (1 - u * 0.8), radial: 8, segments: 16 }));
      }
    }
  }
  return { head, pivot: [0, -U * 0.55, -U * 0.55] };
}

// A paw or hoof whose leg comes down from the origin; toes point +Z, sole at y ≈ −size*0.32.
export function animalFoot(parent, rig, kind, side, size, { grp = 'Leg', dew = false, claws = true, prefix = '' } = {}) {
  const S = size;
  const sx = side === 'R' ? -1 : 1;
  if (kind === 'hoof') {
    part(parent, ellipsoid(S * 0.28, S * 0.3, S * 0.3), { pos: [0, -S * 0.05, 0] });
    part(parent, cyl(S * 0.3, S * 0.38, S * 0.32, 24), { pos: [0, -S * 0.28, S * 0.08], rot: [-12, 0, 0], tone: 1 });
    return;
  }
  const big = kind === 'bear' ? 1.25 : 1;
  part(parent, ellipsoid(S * 0.42 * big, S * 0.26, S * 0.45 * big), { pos: [0, -S * 0.12, S * 0.18] });
  part(parent, ellipsoid(S * 0.3 * big, S * 0.1, S * 0.24 * big), { pos: [0, -S * 0.3, S * 0.12], tone: 2 });
  const xs = [-0.3, -0.1, 0.1, 0.3];
  xs.forEach((x, i) => {
    const toe = rig.joint(parent, `${prefix}toe${i + 1}`, [x * S * 1.15 * big * sx, -S * 0.14, S * (0.42 + (i === 1 || i === 2 ? 0.07 : 0)) * big], {
      side, limits: { x: [-30, 55], z: [-12, 12] }, label: `Toe ${i + 1} ${side || ''}`.trim(), group: grp, rand: 0.5,
    });
    part(toe, ellipsoid(S * 0.13 * big, S * 0.13, S * 0.17 * big), { pos: [0, -S * 0.04, S * 0.1] });
    part(toe, ellipsoid(S * 0.09 * big, S * 0.05, S * 0.09 * big), { pos: [0, -S * 0.16, S * 0.12], tone: 2 });
    if (claws) part(toe, cone(S * 0.04, S * 0.16, 8), { pos: [0, -S * 0.08, S * 0.3], rot: [110, 0, 0], tone: 1 });
  });
  if (dew) part(parent, cone(S * 0.05, S * 0.14, 8), { pos: [-sx * S * 0.33, S * 0.1, S * 0.12], rot: [120, 0, 0], tone: 1 });
}

// Tail thickness along its length (t = 0 at the root): bushy tails swell in the middle.
export function tailProfile(r, bushy) {
  return bushy ? (t) => r * (0.7 + 1.1 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.7)) : (t) => r * (1 - 0.6 * t);
}

// ---- four-legged body ------------------------------------------------------------------------------

export const BODIES = {
  wolf: { len: 0.85, leg: 0.62, girth: 0.17, neck: 0.24, neckUp: 35, head: 0.115, tail: 0.5, tailR: 0.035, foot: 'paw', heavy: 0 },
  fox: { len: 0.6, leg: 0.42, girth: 0.11, neck: 0.16, neckUp: 35, head: 0.085, tail: 0.42, tailR: 0.032, foot: 'paw', heavy: 0 },
  cat: { len: 0.48, leg: 0.36, girth: 0.09, neck: 0.1, neckUp: 40, head: 0.062, tail: 0.5, tailR: 0.02, foot: 'paw', heavy: 0 },
  bear: { len: 1.4, leg: 0.75, girth: 0.36, neck: 0.3, neckUp: 15, head: 0.18, tail: 0.1, tailR: 0.05, foot: 'bear', heavy: 1 },
  horse: { len: 1.5, leg: 1.35, girth: 0.32, neck: 0.7, neckUp: 50, head: 0.17, tail: 0.6, tailR: 0.08, foot: 'hoof', heavy: 0.4 },
  deer: { len: 1.0, leg: 1.0, girth: 0.2, neck: 0.42, neckUp: 50, head: 0.12, tail: 0.12, tailR: 0.05, foot: 'hoof', heavy: 0 },
  goat: { len: 0.85, leg: 0.65, girth: 0.2, neck: 0.28, neckUp: 40, head: 0.11, tail: 0.1, tailR: 0.04, foot: 'hoof', heavy: 0.2 },
};

function quadruped(r, p) {
  const sp = p.species;
  const b = BODIES[sp], hs = { ...SPECIES[sp] };
  const L = b.len * p.size, G = b.girth * p.size * (0.85 + p.bulk * 0.35), LEG = b.leg * p.size * p.legs;
  const root = group();
  const rig = new Rig();
  // root = pelvis, model faces +Z; legs hang so the feet reach the ground roughly (grounding fixes the rest)
  const hips = rig.joint(root, 'hips', [0, LEG, -L * 0.45], { limits: { x: [-45, 25], y: [-20, 20], z: [-12, 12] }, label: 'Hips (root)', group: 'Body', rand: 0.4 });
  part(hips, ellipsoid(G * 0.85, G * 0.9, G * 1.05), { pos: [0, G * 0.1, 0] });
  const spine = rig.joint(hips, 'spine', [0, G * 0.1, G * 0.4], { limits: { x: [-20, 20], y: [-25, 25], z: [-10, 10] }, label: 'Spine', group: 'Body', rand: 0.6 });
  part(spine, ellipsoid(G * 0.88, G * 0.92, L * 0.38), { pos: [0, -G * 0.05, L * 0.25] });
  const chest = rig.joint(spine, 'chest', [0, 0, L * 0.5], { limits: { x: [-20, 20], y: [-25, 25], z: [-10, 10] }, label: 'Chest', group: 'Body', rand: 0.6 });
  part(chest, ellipsoid(G * 1.0, G * 1.12, G * 1.2), { pos: [0, -G * 0.05, G * 0.1] });
  // neck chain
  const NL = b.neck * p.size;
  const n1 = rig.joint(chest, 'neck', [0, G * 0.45, G * 0.75], { limits: { x: [-35, 60], y: [-55, 55], z: [-20, 20] }, rest: [90 - b.neckUp, 0, 0], label: 'Neck', group: 'Neck & head' });
  const U0 = b.head * p.size * p.headSize;
  const nb = G * 0.55, nt = Math.min(nb * 0.85, U0 * 0.75);
  part(n1, limb(nb, (nb + nt) / 2, NL * 0.55), { rot: [180, 0, 0] });
  const n2 = rig.joint(n1, 'neck2', [0, NL * 0.55, 0], { limits: { x: [-35, 50], y: [-40, 40], z: [-15, 15] }, label: 'Upper neck', group: 'Neck & head' });
  part(n2, limb((nb + nt) / 2, nt, NL * 0.5), { rot: [180, 0, 0] });
  const U = U0;
  const hj = rig.joint(n2, 'head', [0, NL * 0.5, 0], { limits: { x: [-40, 50], y: [-35, 35], z: [-30, 30] }, rest: [b.neckUp - 90 + 10, 0, 0], label: 'Head', group: 'Neck & head' });
  const { head, pivot } = animalHead(hj, rig, r, hs, U, { grp: 'Neck & head' });
  head.position.set(-pivot[0], -pivot[1], -pivot[2]);
  // tail
  let tp = hips;
  const TL = b.tail * p.size, nT = TL > 0.2 * p.size ? 5 : 2;
  for (let i = 0; i < nT; i++) {
    const seg = TL / nT;
    const rest = i === 0 ? [30 + p.tailUp * 100, 0, 0] : [10, 0, 0];
    tp = rig.joint(tp, `tail${i + 1}`, i === 0 ? [0, G * 0.35, -G * 0.9] : [0, -seg, 0], { limits: { x: [-35, 35], y: [-40, 40] }, rest, label: `Tail ${i + 1}`, group: 'Tail', rand: 0.8 });
    const R = tailProfile(b.tailR * p.size, sp === 'fox' || sp === 'wolf');
    part(tp, limb(R(i / nT), R((i + 1) / nT), seg), {});
  }
  // legs
  const legR = G * 0.32 * (1 + b.heavy * 0.4);
  const footS = legR * (b.foot === 'hoof' ? 1.5 : 2.2);
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const gF = `Front leg ${side}`;
    const sh = rig.joint(chest, 'shoulder', [sx * G * 0.62, G * 0.05, G * 0.35], { side, limits: { x: [-60, 50], y: [-10, 10], z: [-10, 25] }, rest: [25, 0, 0], label: `Shoulder ${side}`, group: gF });
    const up = LEG * 0.42;
    part(sh, limb(legR * 1.35, legR * 0.95, up, { mid: legR * 1.4, midAt: 0.25 }), {});
    const el = rig.joint(sh, 'elbow', [0, -up, 0], { side, limits: { x: [-100, 15] }, rest: [-30, 0, 0], label: `Elbow ${side}`, group: gF });
    const lo = LEG * 0.4;
    part(el, limb(legR * 0.9, legR * 0.65, lo), {});
    const wr = rig.joint(el, 'wrist', [0, -lo, 0], { side, limits: { x: [-10, 120], z: [-8, 8] }, rest: [-8, 0, 0], label: `Wrist ${side}`, group: gF });
    const mc = LEG * 0.18;
    part(wr, limb(legR * 0.65, legR * 0.6, mc), {});
    const pw = group(wr, [0, -mc, 0]);
    pw.rotation.x = 13 * Math.PI / 180;
    animalFoot(pw, rig, b.foot, side, footS, { grp: gF, dew: true, prefix: 'f' });

    const gH = `Hind leg ${side}`;
    const hp = rig.joint(hips, 'hip', [sx * G * 0.55, -G * 0.05, -G * 0.05], { side, limits: { x: [-75, 45], y: [-10, 10], z: [-10, 25] }, rest: [-28, 0, 0], label: `Hip ${side}`, group: gH });
    const th = LEG * 0.42;
    part(hp, limb(legR * 1.6, legR * 0.9, th, { mid: legR * 1.65, midAt: 0.25 }), {});
    const kn = rig.joint(hp, 'knee', [0, -th, 0], { side, limits: { x: [-35, 75] }, rest: [58, 0, 0], label: `Knee ${side}`, group: gH });
    const sh2 = LEG * 0.4;
    part(kn, limb(legR * 0.85, legR * 0.55, sh2, { mid: legR * 0.95, midAt: 0.2 }), {});
    const hk = rig.joint(kn, 'hock', [0, -sh2, 0], { side, limits: { x: [-70, 35] }, rest: [-45, 0, 0], label: `Hock ${side}`, group: gH });
    const mt = LEG * 0.28;
    part(hk, limb(legR * 0.6, legR * 0.55, mt), {});
    const fw = group(hk, [0, -mt, 0]);
    fw.rotation.x = 15 * Math.PI / 180;
    animalFoot(fw, rig, b.foot, side, footS, { grp: gH, prefix: 'h' });
  }
  rig.presets = {
    stand: {},
    walk: { 'shoulder.L': [-25, 0, 0], 'elbow.L': [-15, 0, 0], 'shoulder.R': [20, 0, 0], 'wrist.R': [60, 0, 0], 'hip.L': [20, 0, 0], 'hock.L': [10, 0, 0], 'hip.R': [-20, 0, 0], 'knee.R': [15, 0, 0], neck: [10, 0, 0] },
    trot: { 'shoulder.L': [-35, 0, 0], 'shoulder.R': [25, 0, 0], 'wrist.R': [80, 0, 0], 'hip.R': [-35, 0, 0], 'knee.R': [25, 0, 0], 'hip.L': [25, 0, 0], 'hock.L': [15, 0, 0], 'tail1': [15, 0, 0] },
    gallop: { 'shoulder': [-45, 0, 0], 'wrist': [30, 0, 0], 'hip': [30, 0, 0], 'hock': [20, 0, 0], spine: [-8, 0, 0], neck: [20, 0, 0], tail1: [20, 0, 0] },
    sit: { hips: [-35, 0, 0], shoulder: [35, 0, 0], neck: [30, 0, 0], head: [-10, 0, 0], hip: [-12, 0, 0], knee: [75, 0, 0], hock: [-70, 0, 0], tail1: [-30, 0, 0] },
    lie: { shoulder: [-50, 0, 0], elbow: [-35, 0, 0], wrist: [85, 0, 0], hip: [-70, 0, 0], knee: [70, 0, 0], hock: [-65, 0, 0], neck: [15, 0, 0], head: [-10, 0, 0] },
    playBow: { hips: [15, 0, 0], shoulder: [-50, 0, 0], elbow: [-90, 0, 0], wrist: [90, 0, 0], neck: [-20, 0, 0], head: [10, 0, 0], tail1: [30, 0, 0] },
    lookBack: { spine: [0, 15, 0], chest: [0, 15, 0], neck: [0, 50, 0], neck2: [0, 30, 0], head: [0, 20, 10] },
    alert: { neck: [-25, 0, 0], head: [10, 0, 0], ear: [-20, 0, 0], tail1: [25, 0, 0] },
  };
  return { root, rig };
}

function animalHeadModel(r, p) {
  const root = group();
  const rig = new Rig();
  const U = 0.1;
  const neck = rig.joint(root, 'neck', [0, 0, 0], { limits: { x: [-30, 40], y: [-50, 50], z: [-25, 25] }, label: 'Neck', group: 'Head' });
  const nl = U * 1.3;
  part(neck, limbBetween([0, 0, 0], [0, nl * 0.7, nl * 0.7], U * 0.72, U * 0.6), {});
  const hj = rig.joint(neck, 'head', [0, nl * 0.7, nl * 0.7], { limits: { x: [-35, 35], y: [-35, 35], z: [-30, 30] }, label: 'Head', group: 'Head' });
  const spec = { ...SPECIES[p.species], snout: SPECIES[p.species].snout * p.snout, earSize: (SPECIES[p.species].earSize || 1) * p.ears };
  const { head, pivot } = animalHead(hj, rig, r, spec, U, { anthro: false });
  head.position.set(-pivot[0], -pivot[1], -pivot[2]);
  rig.presets = headPresets();
  return { root, rig };
}

export function headPresets() {
  return {
    neutral: {},
    lookUp: { neck: [-20, 0, 0], head: [-20, 0, 0] },
    lookDown: { neck: [20, 0, 0], head: [20, 0, 0] },
    turn: { neck: [0, 35, 0], head: [0, 20, 0], eye: [0, 15, 0] },
    tilt: { head: [0, 0, 22], neck: [0, 10, 5] },
    snarl: { jaw: [25, 0, 0], ear: [20, 0, 0] },
    open: { jaw: [30, 0, 0], head: [-10, 0, 0] },
    alert: { ear: [-25, 0, 0], head: [-5, 0, 0] },
  };
}

function pawModel(r, p) {
  const root = group();
  const rig = new Rig();
  const S = p.size;
  const leg = rig.joint(root, 'wrist', [0, S * 0.75, 0], { limits: { x: [-20, 100], z: [-10, 10] }, label: 'Wrist', group: 'Paw' });
  part(leg, limbBetween([0, 0, 0], [0, S * 1.5, -S * 0.15], S * 0.3, S * 0.38), {});
  const pw = group(leg, [0, -S * 0.42, 0]);
  animalFoot(pw, rig, p.kind, 'L', S, { grp: 'Paw', dew: p.dew > 0.5, claws: p.claws > 0.5 });
  rig.presets = {
    flat: {},
    grip: { toe1: [40, 0, 0], toe2: [45, 0, 0], toe3: [45, 0, 0], toe4: [40, 0, 0] },
    spread: { toe1: [-15, 0, 10], toe2: [-15, 0, 4], toe3: [-15, 0, -4], toe4: [-15, 0, -10] },
    raised: { wrist: [80, 0, 0], toe1: [20, 0, 0], toe2: [20, 0, 0], toe3: [20, 0, 0], toe4: [20, 0, 0] },
  };
  return { root, rig };
}

const speciesParam = (list) => ({ key: 'species', label: 'Species', type: 'select', options: list });

export const ANIMALS = [
  { id: 'animal-body', name: 'Animal body', tags: ['animal', 'full body', 'posable'], grounded: true, build: quadruped,
    params: [speciesParam(Object.keys(BODIES)), { key: 'size', label: 'Size', min: 0.8, max: 1.2, step: 0.01, def: 1 },
      { key: 'legs', label: 'Leg length', min: 0.8, max: 1.2, step: 0.01, def: 1 }, { key: 'bulk', label: 'Bulk', min: 0, max: 1, step: 0.01 },
      { key: 'headSize', label: 'Head size', min: 0.85, max: 1.2, step: 0.01, def: 1 }, { key: 'tailUp', label: 'Tail carriage', min: 0, max: 1, step: 0.01 }] },
  { id: 'animal-head', name: 'Animal head', tags: ['animal', 'head', 'posable'], grounded: false, build: animalHeadModel,
    params: [speciesParam(SPECIES_NAMES), { key: 'snout', label: 'Snout', min: 0.8, max: 1.2, step: 0.01, def: 1 },
      { key: 'ears', label: 'Ears', min: 0.8, max: 1.25, step: 0.01, def: 1 }] },
  { id: 'animal-paw', name: 'Paw / hoof', tags: ['animal', 'paw', 'posable'], grounded: true, build: pawModel,
    params: [{ key: 'kind', label: 'Kind', type: 'select', options: ['paw', 'bear', 'hoof'] }, { key: 'size', label: 'Size', min: 0.05, max: 0.12, step: 0.005 },
      { key: 'claws', label: 'Claws', min: 0, max: 1, step: 1 }, { key: 'dew', label: 'Dewclaw', min: 0, max: 1, step: 1 }] },
];
