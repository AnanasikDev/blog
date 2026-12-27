// Drawing Lab — human and furry (anthropomorphic) characters: hands, heads and full figures.
// Everything is built for the left side and mirrored for the right (see Rig in geo.js).

import { THREE, Rig, part, group, ellipsoid, sphere, cone, rbox, hull, both, limb, limbBetween, sweep, curve3 } from '../geo.js';
import { animalHead, animalFoot, SPECIES, headPresets, tailProfile } from './animal.js';

const FINGERS = ['index', 'middle', 'ring', 'pinky'];

// ---- hand ------------------------------------------------------------------------------------------
// Hand frame: wrist at the origin, fingers along +Y, palm facing +Z, thumb toward −X (left hand).
// L = wrist to middle fingertip.

export function buildHand(parent, rig, side, L, opts = {}) {
  const { fingers = 4, thick = 1, fingerLen = 1, pads = false, claws = false, nails = true, grp = `Hand ${side}`, stub = false, randF = 0.6 } = opts;
  const s = side === 'R' ? -1 : 1;
  const MR = ([x, y, z]) => (s > 0 ? [x, y, z] : [x, -y, -z]);
  const P = L * 0.46, W = L * 0.42 * thick, T = L * 0.14 * thick, F = L * 0.54 * fingerLen;
  part(parent, rbox(W, P, T, T * 0.45), { pos: [0, P / 2, 0] });
  part(parent, ellipsoid(L * 0.15 * thick, L * 0.23, L * 0.08 * thick), { pos: [s * -W * 0.33, P * 0.33, T * 0.14], rot: [0, 0, s * 28] }); // thenar
  part(parent, ellipsoid(L * 0.08 * thick, L * 0.19, L * 0.05 * thick), { pos: [s * W * 0.32, P * 0.4, T * 0.12] });  // hypothenar
  if (pads) {
    part(parent, ellipsoid(W * 0.42, P * 0.22, T * 0.3), { pos: [0, P * 0.78, T * 0.42], tone: 2 });
    part(parent, ellipsoid(W * 0.2, P * 0.2, T * 0.25), { pos: [s * W * 0.15, P * 0.3, T * 0.42], tone: 2 });
  }
  if (stub) {
    const f = part(parent, limbBetween([0, 0, 0], [0, -L * 0.45, 0], L * 0.15 * thick, L * 0.18 * thick), {});
    f.scale.set(1.3, 1, 0.8);
  }
  const names = fingers === 3 ? ['index', 'middle', 'ring'] : FINGERS;
  const n = names.length;
  names.forEach((name, i) => {
    const t = n === 1 ? 0 : i / (n - 1);
    const x = (-0.36 + 0.72 * t) * W;
    const lenK = n === 3 ? [0.95, 1, 0.9][i] : [0.92, 1, 0.95, 0.76][i];
    const dy = n === 3 ? [-0.02, 0, -0.03][i] : [-0.02, 0, -0.02, -0.07][i];
    const fan = n === 3 ? [6, 0, -7][i] : [6, 1, -4, -9][i];
    const rr = L * 0.056 * thick * (name === 'pinky' ? 0.86 : 1);
    const len = F * lenK;
    const segs = [len * 0.45, len * 0.3, len * 0.25];
    part(parent, sphere(rr * 1.15, 16, 12), { pos: [s * x, P + dy * L - rr * 0.3, -T * 0.08] });
    let j = rig.joint(parent, `${name}1`, [s * x, P + dy * L, 0], { side, limits: { x: [-25, 90], z: [-15, 15] }, rest: [0, 0, fan], label: `${cap(name)} base ${side}`, group: grp, rand: randF });
    for (let k = 0; k < 3; k++) {
      const r1 = rr * (1 - k * 0.06), r2 = rr * (0.95 - k * 0.07);
      part(j, limbBetween([0, 0, 0], [0, segs[k], 0], r1, r2, { seg: 14, rings: 4 }), {});
      if (pads) part(j, ellipsoid(r1 * 0.8, segs[k] * 0.32, r1 * 0.45), { pos: [0, segs[k] * 0.55, r1 * 0.62], tone: 2 });
      if (k < 2) {
        j = rig.joint(j, `${name}${k + 2}`, [0, segs[k], 0], { side, limits: { x: k === 0 ? [0, 110] : [-5, 85] }, label: `${cap(name)} ${k === 0 ? 'middle' : 'tip'} ${side}`, group: grp, rand: randF });
      } else {
        if (nails && !claws) part(j, rbox(r2 * 1.35, segs[k] * 0.62, r2 * 0.32, r2 * 0.15, 2), { pos: [0, segs[k] * 0.6, -r2 * 0.72], tone: 2 });
        if (claws) part(j, cone(r2 * 0.6, r2 * 2.4, 10), { pos: [0, segs[k] + r2 * 0.6, -r2 * 0.25], rot: [12, 0, 0], tone: 1 });
      }
    }
  });
  // thumb
  const cmc = rig.joint(parent, 'thumb1', [s * -W * 0.3, P * 0.16, T * 0.28], { side, limits: { x: [-20, 55], y: [-20, 20], z: [-25, 30] }, rest: [16, 0, 30], label: `Thumb base ${side}`, group: grp, rand: randF });
  const tw = group(cmc, [0, 0, 0], MR([0, 60, 0]));
  const tr = L * 0.06 * thick;
  const tl = [L * 0.24, L * 0.19, L * 0.16].map((v) => v * fingerLen);
  part(tw, limbBetween([0, 0, 0], [0, tl[0], 0], tr * 1.7, tr * 1.05, { seg: 14, rings: 4 }), {});
  const t2 = rig.joint(tw, 'thumb2', [0, tl[0], 0], { side, limits: { x: [-10, 60] }, label: `Thumb middle ${side}`, group: grp, rand: randF });
  part(t2, limbBetween([0, 0, 0], [0, tl[1], 0], tr, tr * 0.92, { seg: 14, rings: 4 }), {});
  const t3 = rig.joint(t2, 'thumb3', [0, tl[1], 0], { side, limits: { x: [-15, 80] }, label: `Thumb tip ${side}`, group: grp, rand: randF });
  part(t3, limbBetween([0, 0, 0], [0, tl[2], 0], tr * 0.92, tr * 0.8, { seg: 14, rings: 4 }), {});
  if (nails && !claws) part(t3, rbox(tr * 1.3, tl[2] * 0.6, tr * 0.3, tr * 0.12, 2), { pos: [0, tl[2] * 0.6, -tr * 0.72], tone: 2 });
  if (claws) part(t3, cone(tr * 0.5, tr * 2, 10), { pos: [0, tl[2] + tr * 0.5, -tr * 0.2], rot: [12, 0, 0], tone: 1 });
  if (pads) part(t3, ellipsoid(tr * 0.75, tl[2] * 0.35, tr * 0.4), { pos: [0, tl[2] * 0.5, tr * 0.6], tone: 2 });
}

const cap = (w) => w[0].toUpperCase() + w.slice(1);

const curl = (a, b, c, spread = [0, 0, 0, 0]) => Object.fromEntries(FINGERS.flatMap((f, i) => [
  [`${f}1`, [a + i * 3, 0, spread[i]]], [`${f}2`, [b + i * 3, 0, 0]], [`${f}3`, [c, 0, 0]],
]));

export const HAND_PRESETS = {
  flat: {},
  open: { ...curl(-5, 3, 3, [8, 1, -6, -12]), thumb1: [0, 0, 18] },
  relaxed: { ...curl(18, 28, 12), thumb1: [15, 0, 0], thumb2: [10, 0, 0], thumb3: [10, 0, 0] },
  fist: { ...curl(85, 100, 60), thumb1: [45, 0, -15], thumb2: [45, 0, 0], thumb3: [35, 0, 0] },
  point: { ...curl(85, 100, 60), index1: [0, 0, 0], index2: [0, 0, 0], index3: [0, 0, 0], thumb1: [45, 0, -15], thumb2: [40, 0, 0], thumb3: [30, 0, 0] },
  peace: { ...curl(85, 100, 60), index1: [0, 0, 10], index2: [0, 0, 0], index3: [0, 0, 0], middle1: [0, 0, -8], middle2: [0, 0, 0], middle3: [0, 0, 0], thumb1: [45, 0, -15], thumb2: [40, 0, 0], thumb3: [30, 0, 0] },
  ok: { ...curl(12, 10, 5, [0, -3, -6, -12]), index1: [45, 0, 0], index2: [55, 0, 0], index3: [35, 0, 0], thumb1: [40, 0, -10], thumb2: [25, 0, 0], thumb3: [25, 0, 0] },
  claw: { ...curl(10, 85, 70, [6, 1, -4, -9]), thumb1: [30, 0, 5], thumb2: [20, 0, 0], thumb3: [50, 0, 0] },
  grip: { ...curl(55, 70, 40), thumb1: [45, 0, 0], thumb2: [20, 0, 0], thumb3: [20, 0, 0] },
  spread: { ...curl(-15, 0, 0, [15, 3, -10, -18]), thumb1: [-15, 0, 30] },
};

function handModel(r, p, furry = false) {
  const root = group();
  const rig = new Rig();
  const side = p.side;
  const L = 0.19;
  const wrist = rig.joint(root, 'wrist', [0, 0, 0], { limits: { x: [-70, 70], y: [-80, 80], z: [-25, 35] }, label: 'Wrist', group: 'Wrist', rand: 0.5 });
  buildHand(wrist, rig, side, L, furry
    ? { thick: p.thick * 1.25, fingerLen: p.fingerLen * 0.85, fingers: p.fingers, pads: p.pads > 0.5, claws: p.claws > 0.5, stub: true }
    : { thick: p.thick, fingerLen: p.fingerLen, nails: true, stub: true });
  rig.presets = HAND_PRESETS;
  return { root, rig };
}

// ---- human head --------------------------------------------------------------------------------------
// Head frame: centre of the cranium ball at the origin, face +Z, H = crown-to-chin height.
// Loomis-style construction: a ball for the cranium, the brow line through its middle, then the face.

export function humanHead(parent, rig, r, p, H, { grp = 'Head', eyes = true } = {}) {
  const hw = p.headW ?? 1, jw = p.jawW ?? 1, chin = p.chin ?? 1, nose = p.nose ?? 1, brow = p.brow ?? 0.5, ears = p.ears ?? 1, fem = p.fem ?? 0;
  const head = group(parent);
  const X = (v) => v * H * hw;
  // cranium: a ball sitting up and back, so the eyes are set under the brow
  part(head, ellipsoid(0.36 * H * hw, 0.38 * H, 0.44 * H), { pos: [0, 0.06 * H, -0.08 * H] });
  // face block: brow ridge, cheekbones and the upper jaw as planes
  const bz = 0.355 + brow * 0.02 - fem * 0.01;
  part(head, hull(both([
    [X(0.3), 0.02 * H, 0.2 * H], [X(0.13), 0.03 * H, bz * H], [0, 0.0, (bz + 0.005) * H], [X(0.17), 0.12 * H, 0.31 * H],
    [X(0.29), -0.16 * H, 0.16 * H], [X(0.2), -0.2 * H, 0.27 * H],
    [X(0.12), -0.34 * H, 0.3 * H], [0, -0.37 * H, 0.335 * H], [X(0.23), -0.32 * H, 0.1 * H], [X(0.3), -0.08 * H, 0.0],
  ])));
  // eyes and upper lids
  const er = 0.062 * H;
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const pos = [sx * 0.135 * H, -0.085 * H, 0.295 * H];
    if (eyes) {
      const e = rig.joint(head, 'eye', pos, { side, limits: { x: [-25, 25], y: [-35, 35] }, label: `Eye ${side}`, group: grp, rand: 0.6 });
      part(e, sphere(er, 24, 16), {});
      part(e, sphere(er * 0.55, 16, 12), { pos: [0, 0, er * 0.62], tone: 1 });
    } else part(head, sphere(er, 20, 14), { pos });
    part(head, ellipsoid(er * 1.12, er * 0.62, er * 1.02), { pos: [pos[0], pos[1] + er * 0.38, pos[2] + er * 0.06], rot: [-12, 0, 0] });
  }
  // nose: a planar wedge, narrow at the bridge and wide at the wings
  const nz = 0.33 * H, tipZ = nz + 0.125 * H * nose, n1 = 0.85 + nose * 0.15;
  part(head, hull(both([
    [0.022 * H, -0.02 * H, 0.35 * H], [0.03 * H * n1, -0.25 * H, tipZ], [0.028 * H * n1, -0.3 * H, tipZ - 0.03 * H],
    [0.06 * H * n1, -0.31 * H, nz + 0.035 * H], [0.062 * H * n1, -0.26 * H, nz + 0.02 * H], [0.04 * H, -0.33 * H, nz - 0.02 * H], [0.02 * H, -0.02 * H, 0.31 * H],
  ])));
  // mouth line and the inside of the mouth
  part(head, ellipsoid(0.085 * H, 0.008 * H, 0.03 * H), { pos: [0, -0.405 * H, 0.315 * H], tone: 1 });
  part(head, ellipsoid(0.08 * H, 0.06 * H, 0.08 * H), { pos: [0, -0.41 * H, 0.24 * H], tone: 1 });
  // jaw, hinged just in front of the ear
  const J = [0, -0.13 * H, 0.0];
  const rel = ([x, y, z]) => [x - J[0], y - J[1], z - J[2]];
  const jaw = rig.joint(head, 'jaw', J, { limits: { x: [0, 25], y: [-8, 8] }, label: 'Jaw', group: grp, rand: 0.5 });
  const cw = (1 - fem * 0.2) * jw, cy = 0.55 + (chin - 1) * 0.05, lip = 1 + fem * 0.35;
  part(jaw, hull(both([
    [0.28 * H * cw, -0.12 * H, -0.05 * H], [0.255 * H * cw, -0.37 * H, -0.01 * H], [0.2 * H * cw, -0.47 * H, 0.12 * H],
    [0.075 * H * cw, -cy * H, 0.25 * H], [0.045 * H, -(cy - 0.03) * H, 0.305 * H], [0, -(cy + 0.005) * H, 0.28 * H],
    [0.13 * H, -0.41 * H, 0.27 * H], [0, -0.425 * H, (0.305 + 0.012 * lip) * H], [0.06 * H, -0.42 * H, 0.31 * H],
    [0.2 * H, -0.2 * H, 0.12 * H], [0, -0.25 * H, 0.05 * H],
  ]).map(rel)));
  // upper lip: a soft bow over the mouth line
  part(head, ellipsoid(0.085 * H, 0.025 * H * lip, 0.03 * H), { pos: [0, -0.385 * H, 0.32 * H] });
  // ears
  for (const sx of [1, -1]) {
    part(head, ellipsoid(0.035 * H, 0.14 * H * ears, 0.085 * H * ears), { pos: [sx * 0.355 * H * hw, -0.11 * H, -0.05 * H], rot: [-10, sx * 18, sx * -8] });
    part(head, ellipsoid(0.02 * H, 0.08 * H * ears, 0.045 * H * ears), { pos: [sx * 0.375 * H * hw, -0.11 * H, -0.04 * H], rot: [-10, sx * 18, sx * -8], tone: 1 });
  }
  // hair
  const hair = p.hair || 'none';
  if (hair !== 'none') {
    const g = new THREE.SphereGeometry(1, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.56);
    g.scale(0.385 * H * hw, 0.41 * H, 0.47 * H);
    part(head, g, { pos: [0, 0.07 * H, -0.09 * H], rot: [-26, 0, 0], tone: 2 });
    if (hair === 'bun') part(head, sphere(0.13 * H, 24, 16), { pos: [0, 0.3 * H, -0.42 * H], tone: 2 });
    if (hair === 'ponytail') {
      const c = curve3([[0, 0.15 * H, -0.5 * H], [0, 0.05 * H, -0.64 * H], [0, -0.3 * H, -0.64 * H], [0, -0.6 * H, -0.57 * H]]);
      part(head, sweep(c, { radius: (t) => 0.07 * H * (1 - t * 0.6) * (t < 0.1 ? 0.7 + t * 3 : 1), radial: 16, segments: 40 }), { tone: 2 });
    }
  }
  return { head, pivot: [0, -0.25 * H, -0.08 * H] };
}

export const HUMAN_HEAD_PRESETS = {
  ...headPresets(),
  smile: { jaw: [4, 0, 0], head: [0, 8, -6] },
  shout: { jaw: [25, 0, 0], head: [-15, 0, 0], neck: [-10, 0, 0] },
  threeQuarter: { neck: [0, 30, 0], head: [5, 15, 0], eye: [0, -10, 0] },
  profile: { neck: [0, 50, 0], head: [0, 35, 0] },
};
delete HUMAN_HEAD_PRESETS.snarl;
delete HUMAN_HEAD_PRESETS.alert;

// Neck and a bust (top of chest and shoulders) under a head, for the head-only models.
function bust(root, rig, H, fem, build = 0.5) {
  const B = H * (1 + build * 0.15);
  const sw = 0.95 * B * (1 - fem * 0.12);
  // top of the chest and the shoulders, with the trapezius rising up the back of the neck
  part(root, ellipsoid(sw * 0.84, 0.3 * B, 0.3 * B), { pos: [0, -0.73 * H, -0.04 * H] });
  for (const sx of [1, -1]) {
    part(root, ellipsoid(0.17 * B, 0.17 * B, 0.18 * B), { pos: [sx * sw * 0.74, -0.64 * H, -0.05 * H] });
    part(root, limbBetween([sx * 0.06 * H, -0.3 * H, -0.13 * H], [sx * sw * 0.7, -0.57 * H, -0.06 * H], 0.07 * B, 0.1 * B));
    part(root, limbBetween([sx * 0.03 * H, -0.56 * H, 0.15 * H], [sx * sw * 0.64, -0.55 * H, 0.03 * H], 0.035 * B, 0.04 * B)); // collarbone
  }
  const neck = rig.joint(root, 'neck', [0, -0.5 * H, -0.04 * H], { limits: { x: [-35, 45], y: [-55, 55], z: [-25, 25] }, label: 'Neck', group: 'Head', rand: 0.6 });
  const nr = 0.21 * H * (1 - fem * 0.15);
  part(neck, limbBetween([0, -0.08 * H, 0], [0, 0.5 * H, 0.04 * H], nr, nr * 0.9));
  return neck;
}

// The two neck muscles (sternocleidomastoid) from behind the ears to the pit of the neck.
function neckMuscles(headJoint, neckJoint, H, fem) {
  const r = 0.045 * H * (1 - fem * 0.2);
  for (const sx of [1, -1]) {
    const top = new THREE.Vector3(sx * 0.2 * H, -0.02 * H, -0.02 * H);
    headJoint.updateMatrixWorld(true);
    const world = headJoint.localToWorld(top.clone());
    const local = neckJoint.worldToLocal(world);
    part(neckJoint, limbBetween(local.toArray(), [sx * 0.03 * H, -0.05 * H, 0.18 * H], r, r * 1.1));
  }
}

function humanHeadModel(r, p) {
  const root = group();
  const rig = new Rig();
  const H = 0.23;
  const neck = bust(root, rig, H, p.fem);
  const hj = rig.joint(neck, 'head', [0, 0.5 * H, 0.05 * H], { limits: { x: [-30, 30], y: [-40, 40], z: [-25, 25] }, label: 'Head', group: 'Head' });
  const { head, pivot } = humanHead(hj, rig, r, p, H);
  head.position.set(-pivot[0], -pivot[1], -pivot[2]);
  root.updateMatrixWorld(true);
  neckMuscles(hj, neck, H, p.fem);
  rig.presets = HUMAN_HEAD_PRESETS;
  return { root, rig };
}

function furryHeadModel(r, p) {
  const root = group();
  const rig = new Rig();
  const H = 0.26;
  const neck = bust(root, rig, H, p.fem, 0.6);
  const hj = rig.joint(neck, 'head', [0, 0.5 * H, 0.05 * H], { limits: { x: [-30, 30], y: [-40, 40], z: [-25, 25] }, label: 'Head', group: 'Head' });
  const spec = { ...SPECIES[p.species] };
  spec.snout *= p.snout; spec.earSize = (spec.earSize || 1) * p.ears;
  const U = H * 0.42;
  const { head, pivot } = animalHead(hj, rig, r, spec, U, { anthro: true });
  head.position.set(-pivot[0], -pivot[1], -pivot[2]);
  if (p.fluff > 0.5) chestFluff(root, H * 0.9, [0, -0.5 * H, 0.2 * H]);
  rig.presets = headPresets();
  return { root, rig };
}

function chestFluff(parent, S, at) {
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.35;
    const len = S * (0.32 - Math.abs(i - 2) * 0.05), rad = S * 0.09;
    const g = cone(rad, len, 10);
    g.translate(0, len / 2, 0);
    const m = part(parent, g, { pos: [at[0] + Math.sin(a) * S * 0.18, at[1], at[2]] });
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.sin(a) * 0.4, -0.9, 0.35).normalize());
  }
}

// ---- full figure (human or furry) ------------------------------------------------------------------------

export function biped(r, p, { furry = false } = {}) {
  const root = group();
  const rig = new Rig();
  const T = p.height, H = T / p.heads, bd = p.build, fem = p.fem;
  const digi = furry && p.digi > 0.5;
  const hipY = T * 0.52;
  const hips = rig.joint(root, 'hips', [0, hipY, 0], { limits: { x: [-30, 30], y: [-45, 45], z: [-15, 15] }, label: 'Hips (root)', group: 'Torso', rand: 0.3 });
  const pelvRx = T * 0.088 * (1 + 0.15 * fem) * (1 + 0.25 * bd), pelvRz = T * 0.06 * (1 + 0.25 * bd);
  part(hips, ellipsoid(pelvRx, T * 0.06, pelvRz), { pos: [0, T * 0.01, -T * 0.005] });
  for (const sx of [1, -1]) part(hips, ellipsoid(T * 0.048 * (1 + 0.2 * fem), T * 0.055, T * 0.045 * (1 + 0.25 * fem)), { pos: [sx * T * 0.045, -T * 0.012, -T * 0.035] });

  const spine = rig.joint(hips, 'spine', [0, T * 0.05, 0], { limits: { x: [-25, 40], y: [-30, 30], z: [-20, 20] }, label: 'Spine', group: 'Torso', rand: 0.6 });
  part(spine, ellipsoid(T * 0.07 * (1 + 0.3 * bd) * (1 - 0.1 * fem), T * 0.085, T * 0.05 * (1 + 0.55 * bd)), { pos: [0, T * 0.045, -T * 0.002] });
  const chestY = T * 0.65;
  const neckBase = T - 1.2 * H;
  const chest = rig.joint(spine, 'chest', [0, chestY - hipY - T * 0.05, 0], { limits: { x: [-20, 30], y: [-30, 30], z: [-15, 15] }, label: 'Chest', group: 'Torso', rand: 0.6 });
  const span = neckBase - chestY;
  const ribRx = T * 0.084 * (1 - 0.06 * fem) * (1 + 0.25 * bd), ribRz = T * 0.06 * (1 + 0.3 * bd), ribCy = span * 0.45;
  part(chest, ellipsoid(ribRx, span * 0.6, ribRz), { pos: [0, ribCy, -T * 0.004] });
  for (const sx of [1, -1]) {
    if (fem > 0.5) part(chest, ellipsoid(T * 0.035, T * 0.034, T * 0.03).scale(0.6 + fem * 0.6, 0.6 + fem * 0.6, 0.6 + fem * 0.6), { pos: [sx * T * 0.042, ribCy - T * 0.01, ribRz * 0.78], rot: [0, sx * 18, 0] });
    else part(chest, ellipsoid(T * 0.042, T * 0.03, T * 0.02 * (1 + bd)), { pos: [sx * T * 0.042, ribCy + T * 0.025, ribRz * 0.82] });
  }
  const shX = T * 0.112 * (1 - 0.12 * fem) * (1 + 0.08 * bd);
  part(chest, ellipsoid(shX * 0.78, T * 0.028, T * 0.042), { pos: [0, span - T * 0.02, -T * 0.008] });
  if (furry && p.fluff > 0.5) chestFluff(chest, T * 0.2, [0, span * 0.8, ribRz * 0.85]);

  // neck and head
  const neck = rig.joint(chest, 'neck', [0, span, -T * 0.004], { limits: { x: [-35, 45], y: [-50, 50], z: [-25, 25] }, label: 'Neck', group: 'Head', rand: 0.6 });
  const nr = T * 0.031 * (1 + 0.3 * bd) * (1 - 0.15 * fem) * (furry ? 1.2 : 1);
  const nlen = furry ? 0.3 * H : 0.45 * H;
  part(neck, limbBetween([0, -T * 0.02, 0], [0, nlen + 0.05 * H, 0.01 * T], nr, nr * 0.92));
  const hj = rig.joint(neck, 'head', [0, nlen, 0.012 * T], { limits: { x: [-30, 30], y: [-40, 40], z: [-25, 25] }, label: 'Head', group: 'Head', rand: 0.7 });
  let hd;
  if (furry) {
    const spec = { ...SPECIES[p.species] };
    hd = animalHead(hj, rig, r, spec, H * 0.42, { anthro: true, grp: 'Head' });
  } else {
    hd = humanHead(hj, rig, r, { fem, hair: p.hair, jawW: 1 + bd * 0.15 - fem * 0.05, brow: 0.6 - fem * 0.4 }, H, { grp: 'Head' });
  }
  hd.head.position.set(-hd.pivot[0], -hd.pivot[1], -hd.pivot[2]);

  // arms
  const ua = T * 0.186, fa = T * 0.146, hand = T * 0.108;
  const armR = T * 0.027 * (1 + 0.4 * bd) * (1 - 0.12 * fem);
  const shY = T - 1.35 * H;
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const g = `Arm ${side}`;
    const clav = rig.joint(chest, 'clavicle', [sx * T * 0.02, span - 0.06 * H, T * 0.01], { side, limits: { y: [-15, 15], z: [-10, 25] }, label: `Shoulder blade ${side}`, group: g, rand: 0.4 });
    const shPos = [sx * (shX - T * 0.02), shY - (neckBase - 0.06 * H), -T * 0.012];
    part(clav, limbBetween([0, 0, 0], shPos, T * 0.02, T * 0.022));
    const sh = rig.joint(clav, 'shoulder', shPos, { side, limits: { x: [-170, 50], y: [-70, 70], z: [-15, 160] }, label: `Shoulder ${side}`, group: g, rand: 0.45 });
    part(sh, ellipsoid(armR * 1.3, armR * 1.75, armR * 1.35), { pos: [sx * armR * 0.15, -armR * 0.9, 0] });
    part(sh, limb(armR * 1.2, armR * 0.85, ua, { mid: armR * 1.25, midAt: 0.3 }), {});
    const el = rig.joint(sh, 'elbow', [0, -ua, 0], { side, limits: { x: [-145, 0], y: [-80, 80] }, label: `Elbow ${side}`, group: g, rand: 0.6 });
    part(el, limb(armR * 0.9, armR * 0.6, fa, { mid: armR * 1.0, midAt: 0.25 }), {});
    const wr = rig.joint(el, 'wrist', [0, -fa, 0], { side, limits: { x: [-25, 30], z: [-70, 70] }, label: `Wrist ${side}`, group: g, rand: 0.5 });
    const hg = group(wr, [0, -armR * 0.2, 0], sx > 0 ? [0, -90, 180] : [0, 90, -180]);
    buildHand(hg, rig, side, hand, furry
      ? { thick: 1.3, fingerLen: 0.85, fingers: 4, pads: true, claws: true, grp: `Hand ${side}`, randF: 0.35 }
      : { grp: `Hand ${side}`, randF: 0.35 });
  }

  // legs
  const hipX = T * 0.05 * (1 + 0.25 * fem);
  const legR = T * 0.05 * (1 + 0.35 * bd) * (1 + 0.1 * fem);
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const g = `Leg ${side}`;
    if (!digi) {
      const hp = rig.joint(hips, 'hip', [sx * hipX, -T * 0.04, 0], { side, limits: { x: [-110, 35], y: [-40, 40], z: [-20, 45] }, label: `Hip ${side}`, group: g, rand: 0.45 });
      const th = T * 0.195, sh = T * 0.24;
      part(hp, limb(legR, legR * 0.6, th, { mid: legR * 1.08, midAt: 0.22 }), {});
      const kn = rig.joint(hp, 'knee', [0, -th, 0], { side, limits: { x: [0, 145] }, label: `Knee ${side}`, group: g, rand: 0.5 });
      part(kn, sphere(legR * 0.5, 14, 10), { pos: [0, 0, legR * 0.35] });
      part(kn, limb(legR * 0.6, legR * 0.4, sh, { mid: legR * 0.72, midAt: 0.25 }), {});
      const an = rig.joint(kn, 'ankle', [0, -sh, 0], { side, limits: { x: [-25, 45], z: [-15, 15] }, label: `Ankle ${side}`, group: g, rand: 0.5 });
      if (furry) {
        animalFoot(group(an, [0, -T * 0.015, 0]), rig, 'paw', side, T * 0.07, { grp: g });
      } else {
        part(an, ellipsoid(T * 0.025, T * 0.028, T * 0.032), { pos: [0, -T * 0.022, -T * 0.012] });
        part(an, rbox(T * 0.052, T * 0.034, T * 0.11, T * 0.014), { pos: [sx * T * 0.003, -T * 0.028, T * 0.04], rot: [-5, 0, 0] });
        const to = rig.joint(an, 'toes', [sx * T * 0.003, -T * 0.034, T * 0.095], { side, limits: { x: [-40, 25] }, label: `Toes ${side}`, group: g, rand: 0.4 });
        part(to, rbox(T * 0.056, T * 0.022, T * 0.042, T * 0.009), { pos: [0, -T * 0.0, T * 0.018], tone: 0 });
      }
    } else {
      const hp = rig.joint(hips, 'hip', [sx * hipX, -T * 0.04, 0], { side, limits: { x: [-110, 35], y: [-40, 40], z: [-20, 45] }, rest: [-20, 0, 0], label: `Hip ${side}`, group: g, rand: 0.45 });
      const th = T * 0.2, sh = T * 0.21, mt = T * 0.13;
      part(hp, limb(legR * 1.05, legR * 0.6, th, { mid: legR * 1.15, midAt: 0.25 }), {});
      const kn = rig.joint(hp, 'knee', [0, -th, 0], { side, limits: { x: [-35, 100] }, rest: [55, 0, 0], label: `Knee ${side}`, group: g, rand: 0.5 });
      part(kn, limb(legR * 0.62, legR * 0.38, sh, { mid: legR * 0.7, midAt: 0.2 }), {});
      const hk = rig.joint(kn, 'ankle', [0, -sh, 0], { side, limits: { x: [-60, 40], z: [-12, 12] }, rest: [-60, 0, 0], label: `Hock ${side}`, group: g, rand: 0.5 });
      part(hk, limb(legR * 0.4, legR * 0.36, mt), {});
      const fw = group(hk, [0, -mt, 0], [25, 0, 0]);
      animalFoot(fw, rig, 'paw', side, T * 0.075, { grp: g });
    }
  }
  if (furry && p.tail > 0.05) {
    let tp = hips;
    const n = 5, seg = T * 0.1 * p.tail;
    const fluffy = ['fox', 'wolf'].includes(p.species);
    const R = tailProfile(T * (fluffy ? 0.022 : 0.02), fluffy);
    for (let i = 0; i < n; i++) {
      tp = rig.joint(tp, `tail${i + 1}`, i === 0 ? [0, T * 0.015, -pelvRz * 0.9] : [0, -seg, 0], { limits: { x: [-35, 35], y: [-40, 40] }, rest: i === 0 ? [45, 0, 0] : [-8, 0, 0], label: `Tail ${i + 1}`, group: 'Tail', rand: 0.8 });
      part(tp, limb(R(i / n), R((i + 1) / n), seg), {});
    }
  }
  rig.presets = withHands(BODY_PRESETS);
  return { root, rig };
}

export const BODY_PRESETS = {
  stand: { shoulder: [0, 0, 8], elbow: [-10, 0, 0] },
  contrapposto: { hips: [0, 0, -6], spine: [0, 0, 4], chest: [0, 0, 4], 'hip.L': [0, 0, -4], 'hip.R': [-12, 0, 3], 'knee.R': [22, 0, 0], 'ankle.R': [10, 0, 0], shoulder: [0, 0, 9], 'elbow.L': [-18, 0, 0], head: [0, 10, -5] },
  walk: { 'hip.L': [-25, 0, 0], 'knee.L': [10, 0, 0], 'hip.R': [15, 0, 0], 'knee.R': [25, 0, 0], 'ankle.R': [10, 0, 0], 'shoulder.L': [20, 0, 6], 'shoulder.R': [-20, 0, 6], elbow: [-20, 0, 0], spine: [0, 5, 0] },
  run: { 'hip.L': [-60, 0, 0], 'knee.L': [80, 0, 0], 'hip.R': [25, 0, 0], 'knee.R': [70, 0, 0], 'ankle.R': [30, 0, 0], chest: [10, 0, 0], spine: [10, 0, 0], 'shoulder.L': [45, 0, 8], 'shoulder.R': [-50, 0, 8], elbow: [-90, 0, 0] },
  crouch: { hip: [-100, 0, 10], knee: [130, 0, 0], ankle: [-25, 0, 0], spine: [30, 0, 0], chest: [10, 0, 0], shoulder: [-40, 0, 10], elbow: [-60, 0, 0], head: [-20, 0, 0] },
  sitFloor: { hip: [-90, 0, 6], knee: [15, 0, 0], spine: [-10, 0, 0], shoulder: [30, 0, 15], wrist: [0, 0, -50] },
  kneel: { 'hip.L': [-90, 0, 0], 'knee.L': [90, 0, 0], 'hip.R': [0, 0, 0], 'knee.R': [95, 0, 0], 'ankle.R': [40, 0, 0], 'toes.R': [-30, 0, 0], 'elbow.L': [-60, 0, 0], 'shoulder.L': [-20, 0, 10] },
  reach: { 'shoulder.L': [0, 0, 160], 'elbow.L': [-10, 0, 0], 'shoulder.R': [0, 0, 20], chest: [0, 0, -10], spine: [0, 0, -8], head: [-20, 0, 0], 'ankle': [-15, 0, 0] },
  lunge: { 'hip.L': [-80, 0, 0], 'knee.L': [85, 0, 0], 'hip.R': [30, 0, 0], 'knee.R': [10, 0, 0], spine: [15, 0, 0], shoulder: [-30, 0, 10], elbow: [-30, 0, 0] },
  think: { 'shoulder.R': [-40, 30, 10], 'elbow.R': [-140, 0, 0], 'wrist.R': [0, 0, 40], 'shoulder.L': [-20, 0, 10], 'elbow.L': [-95, 0, 0], head: [10, 0, 10], neck: [10, 0, 0] },
  armsUp: { shoulder: [-160, 0, 20], elbow: [-15, 0, 0], chest: [-10, 0, 0], head: [-20, 0, 0] },
  twist: { spine: [0, 25, 0], chest: [0, 25, 0], neck: [0, 25, 0], 'shoulder.L': [-50, 0, 20], 'shoulder.R': [30, 0, 15], 'hip.R': [-10, 0, 0], 'knee.R': [15, 0, 0] },
};

function withHands(presets) {
  const out = {};
  for (const [k, v] of Object.entries(presets)) out[k] = { ...HAND_PRESETS.relaxed, ...v };
  return out;
}

function humanFigure(r, p) { return biped(r, p, { furry: false }); }
function furryFigure(r, p) { return biped(r, p, { furry: true }); }

const sideParam = { key: 'side', label: 'Side', type: 'select', options: ['L', 'R'] };
const FURRY_SPECIES = ['wolf', 'fox', 'cat', 'bear', 'rabbit', 'deer', 'horse', 'goat', 'dragon'];

export const HUMANS = [
  { id: 'human-figure', name: 'Human figure', tags: ['human', 'full body', 'posable'], grounded: true, build: humanFigure,
    params: [{ key: 'heads', label: 'Height in heads', min: 6.5, max: 8.5, step: 0.1, def: 7.5 }, { key: 'height', label: 'Height (m)', min: 1.5, max: 1.95, step: 0.01, def: 1.72 },
      { key: 'build', label: 'Build', min: 0, max: 1, step: 0.01 }, { key: 'fem', label: 'Masc ↔ fem', min: 0, max: 1, step: 0.01 },
      { key: 'hair', label: 'Hair', type: 'select', options: ['none', 'cap', 'bun', 'ponytail'] }] },
  { id: 'human-head', name: 'Human head', tags: ['human', 'head', 'posable'], grounded: false, build: humanHeadModel,
    params: [{ key: 'headW', label: 'Head width', min: 0.9, max: 1.1, step: 0.01, def: 1 }, { key: 'jawW', label: 'Jaw width', min: 0.8, max: 1.2, step: 0.01, def: 1 },
      { key: 'chin', label: 'Chin', min: 0.8, max: 1.25, step: 0.01, def: 1 }, { key: 'nose', label: 'Nose', min: 0.75, max: 1.35, step: 0.01, def: 1 },
      { key: 'brow', label: 'Brow', min: 0, max: 1, step: 0.01 }, { key: 'ears', label: 'Ears', min: 0.85, max: 1.15, step: 0.01, def: 1 },
      { key: 'fem', label: 'Masc ↔ fem', min: 0, max: 1, step: 0.01 }, { key: 'hair', label: 'Hair', type: 'select', options: ['none', 'cap', 'bun', 'ponytail'] }] },
  { id: 'human-hand', name: 'Human hand', tags: ['human', 'hand', 'posable'], grounded: false, build: (r, p) => handModel(r, p, false),
    params: [sideParam, { key: 'fingerLen', label: 'Finger length', min: 0.85, max: 1.15, step: 0.01, def: 1 }, { key: 'thick', label: 'Thickness', min: 0.85, max: 1.2, step: 0.01, def: 1 }] },
  { id: 'furry-figure', name: 'Furry figure', tags: ['furry', 'full body', 'posable'], grounded: true, build: furryFigure,
    params: [{ key: 'species', label: 'Species', type: 'select', options: FURRY_SPECIES }, { key: 'heads', label: 'Height in heads', min: 5, max: 7.5, step: 0.1, def: 6.2 },
      { key: 'height', label: 'Height (m)', min: 1.4, max: 2.1, step: 0.01, def: 1.75 }, { key: 'build', label: 'Build', min: 0, max: 1, step: 0.01 },
      { key: 'fem', label: 'Masc ↔ fem', min: 0, max: 1, step: 0.01 }, { key: 'digi', label: 'Digitigrade legs', min: 0, max: 1, step: 1, def: 1 },
      { key: 'tail', label: 'Tail', min: 0, max: 1.3, step: 0.01, def: 1 }, { key: 'fluff', label: 'Chest fluff', min: 0, max: 1, step: 1 }] },
  { id: 'furry-head', name: 'Furry head', tags: ['furry', 'head', 'posable'], grounded: false, build: furryHeadModel,
    params: [{ key: 'species', label: 'Species', type: 'select', options: FURRY_SPECIES }, { key: 'snout', label: 'Snout', min: 0.75, max: 1.3, step: 0.01, def: 1 },
      { key: 'ears', label: 'Ears', min: 0.8, max: 1.3, step: 0.01, def: 1 }, { key: 'fem', label: 'Masc ↔ fem', min: 0, max: 1, step: 0.01 },
      { key: 'fluff', label: 'Chest fluff', min: 0, max: 1, step: 1 }] },
  { id: 'furry-hand', name: 'Furry hand / paw', tags: ['furry', 'hand', 'paw', 'posable'], grounded: false, build: (r, p) => handModel(r, p, true),
    params: [sideParam, { key: 'fingers', label: 'Fingers', min: 3, max: 4, step: 1, def: 4 }, { key: 'fingerLen', label: 'Finger length', min: 0.8, max: 1.15, step: 0.01, def: 1 },
      { key: 'thick', label: 'Thickness', min: 0.9, max: 1.3, step: 0.01, def: 1 }, { key: 'claws', label: 'Claws', min: 0, max: 1, step: 1, def: 1 },
      { key: 'pads', label: 'Pads', min: 0, max: 1, step: 1, def: 1 }] },
];
