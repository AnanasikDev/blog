// Drawing Lab — geometry building blocks for the model generators, and the joint/rig helper.
//
// Models are plain three.js object trees. Every visible part is a Mesh; posable models also carry a
// Rig: named joints (Groups) that the parts hang from, with rotation limits and pose presets.
// Units are metres, Y is up and a model faces +Z (so its own left side is +X).

import * as THREE from '../vendor/three/three.module.js';
import { RoundedBoxGeometry } from '../vendor/three/addons/RoundedBoxGeometry.js';
import { DEG } from './util.js';

export { THREE };

// The viewer swaps in real materials per render mode; generators only say which tone a part has.
// 0 clay, 1 darker (roads, soles), 2 lighter (pavements, accents).
const PLACEHOLDER = new THREE.MeshLambertMaterial({ color: 0xdddddd });

export function mesh(geo, tone = 0) {
  const m = new THREE.Mesh(geo, PLACEHOLDER);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.tone = tone;
  return m;
}

// Add a part under `parent`. pos [x,y,z], rot [x,y,z] in degrees, scale number or [x,y,z].
export function part(parent, geo, { pos, rot, scale, tone = 0, name } = {}) {
  const m = mesh(geo, tone);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
  if (scale !== undefined) Array.isArray(scale) ? m.scale.set(scale[0], scale[1], scale[2]) : m.scale.setScalar(scale);
  if (name) m.name = name;
  parent.add(m);
  return m;
}

export function group(parent, pos, rot) {
  const g = new THREE.Group();
  if (pos) g.position.set(pos[0], pos[1], pos[2]);
  if (rot) g.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
  if (parent) parent.add(g);
  return g;
}

// ---- primitive geometries -----------------------------------------------------------------------

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const rbox = (w, h, d, r, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
export const cyl = (rt, rb, h, seg = 32) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const cone = (r, h, seg = 32) => new THREE.ConeGeometry(r, h, seg);
export const sphere = (r, ws = 32, hs = 20) => new THREE.SphereGeometry(r, ws, hs);
export const torus = (R, r, seg = 48, tube = 18) => new THREE.TorusGeometry(R, r, tube, seg);

export function ellipsoid(rx, ry, rz, ws = 32, hs = 20) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  g.scale(rx, ry, rz);
  return g;
}

// Square pyramid, base on y = 0.
export function pyramid(w, h, d = w) {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.scale(w, h, d);
  g.translate(0, h / 2, 0);
  return g;
}

// Extrude a 2D outline (points in the XY plane) along Z by `depth`, centred on z = 0.
export function extrude(points2d, depth, bevel = 0) {
  const shape = new THREE.Shape(points2d.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 16,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

// Triangular prism lying along X: a ridge roof w wide (X), d deep (Z), h high; base on y = 0.
export function gable(w, h, d) {
  const g = extrude([[-d / 2, 0], [d / 2, 0], [0, h]], w);
  g.rotateY(Math.PI / 2);
  return g;
}

// Wedge: right-angled ramp, w along X, rising from front (+Z, height 0) to back (−Z, height h).
export function wedge(w, h, d) {
  const g = extrude([[-d / 2, 0], [d / 2, 0], [-d / 2, h]], w);
  g.rotateY(-Math.PI / 2);
  return g;
}

// Regular n-sided prism, base on y = 0.
export function prism(n, r, h) {
  const g = new THREE.CylinderGeometry(r, r, h, n, 1);
  g.translate(0, h / 2, 0);
  return g;
}

// Surface of revolution from [radius, y] pairs listed bottom to top.
export function lathe(profile, seg = 40) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
}

// A limb: a capsule hanging from the origin down −Y, radius r1 at the top and r2 at the bottom,
// optionally bulging to `mid` at `midAt` (0..1) of its length. Rounded ends.
export function limb(r1, r2, len, { mid = null, midAt = 0.35, seg = 24, rings = 10 } = {}) {
  const pts = [];
  const radiusAt = (t) => {
    if (mid === null) return r1 + (r2 - r1) * t;
    if (t < midAt) { const u = t / midAt; return r1 + (mid - r1) * Math.sin(u * Math.PI / 2); }
    const u = (t - midAt) / (1 - midAt);
    return mid + (r2 - mid) * (1 - Math.cos(u * Math.PI / 2));
  };
  // bottom cap (pole to equator), body, top cap (equator to pole); listed bottom to top
  for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * Math.PI / 2; pts.push([r2 * Math.cos(a), -len + r2 * Math.sin(a)]); }
  for (let i = rings - 1; i >= 1; i--) { const t = i / rings; pts.push([radiusAt(t), -len * t]); }
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; pts.push([r1 * Math.cos(a), r1 * Math.sin(a)]); }
  return lathe(pts, seg);
}

// Rotate a geometry made along −Y (like limb) so it runs from `from` to `to`.
export function alignDown(geo, from, to) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const dir = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  geo.applyQuaternion(q);
  geo.translate(a.x, a.y, a.z);
  return geo;
}

// Capsule-like limb between two points.
export const limbBetween = (from, to, r1, r2, opts) => {
  const len = new THREE.Vector3(...to).distanceTo(new THREE.Vector3(...from));
  return alignDown(limb(r1, r2, len, opts), from, to);
};

// ---- planar blocks ---------------------------------------------------------------------------------
// Convex hull of a few points ([x,y,z] arrays), flat-shaded: for faceted forms such as a planar
// nose or jaw (the "Asaro head" way of seeing a face as planes). Brute force, fine for ~20 points.

export function hull(points) {
  const P = points.map((p) => new THREE.Vector3(...p));
  const c = P.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(P.length);
  const pos = [];
  const n = P.length;
  const eps = 1e-7 * Math.max(1e-6, P.reduce((m, p) => Math.max(m, p.distanceTo(c)), 0)) ** 2;
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    nn.crossVectors(ab.subVectors(P[j], P[i]), ac.subVectors(P[k], P[i]));
    if (nn.lengthSq() < eps * eps) continue;
    let pos1 = false, neg = false;
    for (let m = 0; m < n && !(pos1 && neg); m++) {
      if (m === i || m === j || m === k) continue;
      const d = nn.dot(ab.subVectors(P[m], P[i]));
      if (d > eps) pos1 = true; else if (d < -eps) neg = true;
    }
    if (pos1 && neg) continue;
    // orient outward: away from the centroid
    const out = nn.dot(ab.subVectors(c, P[i])) < 0;
    const tri = out ? [P[i], P[j], P[k]] : [P[i], P[k], P[j]];
    for (const v of tri) pos.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Mirror a list of left-side points (+X) to both sides.
export const both = (pts) => pts.flatMap(([x, y, z]) => (Math.abs(x) < 1e-9 ? [[0, y, z]] : [[x, y, z], [-x, y, z]]));

// ---- swept shapes ---------------------------------------------------------------------------------
// Sweep a cross-section along a curve. With no `profile` the cross-section is a smooth circle of
// radius(t); with `profile` ([[x,y]...], convex, counter-clockwise) it is that polygon with sharp
// edges, scaled by radius(t) and twisted by twist(t) radians.

export function sweep(curve, { segments = 80, radial = 16, radius = () => 0.1, profile = null, twist = () => 0, caps = true } = {}) {
  const frames = curve.computeFrenetFrames(segments, false);
  const P = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
  const pos = [], idx = [];
  const ringPoint = (i, x, y) => {
    const t = i / segments;
    curve.getPointAt(t, P);
    const r = radius(t), tw = twist(t), c = Math.cos(tw), s = Math.sin(tw);
    const px = (x * c - y * s) * r, py = (x * s + y * c) * r;
    N.copy(frames.normals[i]).multiplyScalar(px);
    B.copy(frames.binormals[i]).multiplyScalar(py);
    return [P.x + N.x + B.x, P.y + N.y + B.y, P.z + N.z + B.z];
  };
  const section = profile || Array.from({ length: radial }, (_, k) => {
    const a = (k / radial) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
  });
  const n = section.length;
  if (!profile) {
    for (let i = 0; i <= segments; i++) for (let k = 0; k < n; k++) pos.push(...ringPoint(i, ...section[k]));
    for (let i = 0; i < segments; i++) for (let k = 0; k < n; k++) {
      const a = i * n + k, b = i * n + (k + 1) % n, c = (i + 1) * n + k, d = (i + 1) * n + (k + 1) % n;
      idx.push(a, c, b, b, c, d);
    }
  } else {
    // separate vertex strips per polygon edge, so the edges stay crisp
    for (let k = 0; k < n; k++) {
      const base = pos.length / 3;
      for (let i = 0; i <= segments; i++) {
        pos.push(...ringPoint(i, ...section[k]));
        pos.push(...ringPoint(i, ...section[(k + 1) % n]));
      }
      for (let i = 0; i < segments; i++) {
        const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  if (caps) {
    for (const [i, flip] of [[0, true], [segments, false]]) {
      const base = pos.length / 3;
      curve.getPointAt(i / segments, P);
      pos.push(P.x, P.y, P.z);
      for (let k = 0; k < n; k++) pos.push(...ringPoint(i, ...section[k]));
      for (let k = 0; k < n; k++) {
        const a = base + 1 + k, b = base + 1 + (k + 1) % n;
        if (flip) idx.push(base, b, a); else idx.push(base, a, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export const curve3 = (points, closed = false) =>
  new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'centripetal');

// ---- rig ---------------------------------------------------------------------------------------------
// Joints are Groups. Angles are Euler degrees [x, y, z] on top of the joint's rest rotation.
// Left/right pairs are named `name.L` / `name.R`; limits, rest angles and presets are written for the
// left side and mirrored for the right one (y and z flip sign).

const mirror = ([x = 0, y = 0, z = 0]) => [x, -y, -z];
const mirrorRange = ([a, b]) => [-b, -a];

export class Rig {
  constructor() {
    this.joints = [];
    this.byName = new Map();
    this.presets = {};      // name -> { jointName | baseName | 'base.L' : [x,y,z] (left convention) }
  }

  // side: 'L' | 'R' | undefined. limits {x:[min,max], y, z} in degrees (left convention).
  joint(parent, name, pos, { side, limits = {}, rest = [0, 0, 0], label, group: grp, rand = 1 } = {}) {
    const g = new THREE.Group();
    const full = side ? `${name}.${side}` : name;
    g.name = full;
    g.position.set(pos[0], pos[1], pos[2]);
    const r = side === 'R' ? mirror(rest) : rest;
    g.quaternion.setFromEuler(new THREE.Euler(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ'));
    parent.add(g);
    const lim = { x: limits.x || [0, 0], y: limits.y || [0, 0], z: limits.z || [0, 0] };
    if (side === 'R') { lim.y = mirrorRange(lim.y); lim.z = mirrorRange(lim.z); }
    const j = {
      name: full, base: name, side, obj: g, limits: lim, rand,
      label: label || full, group: grp || 'Body',
      restQuat: g.quaternion.clone(), angles: [0, 0, 0],
    };
    g.userData.joint = j;
    this.joints.push(j);
    this.byName.set(full, j);
    return g;
  }

  set(name, angles) {
    const j = this.byName.get(name);
    if (!j) return;
    j.angles = [0, 1, 2].map((i) => {
      const [lo, hi] = j.limits['xyz'[i]];
      return Math.min(hi, Math.max(lo, angles[i] || 0));
    });
    const e = new THREE.Quaternion().setFromEuler(new THREE.Euler(j.angles[0] * DEG, j.angles[1] * DEG, j.angles[2] * DEG, 'XYZ'));
    // Imported skeletons: the angles turn the bone about the model's own axes (X: its left, Y: up,
    // Z: forward) as they were in the rest pose, whatever the bone's local axes are.
    if (j.frame) j.obj.quaternion.copy(j.restQuat).multiply(j.frameInv).multiply(e).multiply(j.frame);
    else j.obj.quaternion.copy(j.restQuat).multiply(e);
    if (this.after && !this.batch) this.after();
  }

  reset() { this.each(() => { for (const j of this.joints) this.set(j.name, [0, 0, 0]); }); }

  // Run several set() calls, then the after-pose hook once (used by rigs whose IK feet follow the legs).
  each(fn) {
    this.batch = true;
    try { fn(); } finally { this.batch = false; }
    if (this.after) this.after();
  }

  pose() {
    const out = {};
    for (const j of this.joints) if (j.angles.some((a) => a !== 0)) out[j.name] = j.angles.slice();
    return out;
  }

  apply(pose) {
    this.each(() => {
      for (const j of this.joints) this.set(j.name, [0, 0, 0]);
      for (const [n, a] of Object.entries(pose || {})) this.set(n, a);
    });
  }

  // Expand a preset (left-convention keys, bare names meaning both sides) into concrete angles.
  expand(preset) {
    const out = {};
    for (const [key, a] of Object.entries(preset)) {
      if (this.byName.has(key)) {
        const j = this.byName.get(key);
        out[key] = j.side === 'R' ? mirror(a) : a;
      } else {
        for (const s of ['L', 'R']) if (this.byName.has(`${key}.${s}`)) out[`${key}.${s}`] = s === 'R' ? mirror(a) : a;
      }
    }
    return out;
  }

  // mode 'rest' | 'preset' | 'random'; amount 0..1 scales randomness.
  generate(r, mode, amount = 0.5) {
    if (this.gen) return this.gen(r, mode, amount);
    const names = Object.keys(this.presets);
    let base = {};
    if (mode === 'preset' && names.length) base = this.expand(this.presets[r.pick(names)]);
    const pose = {};
    for (const j of this.joints) {
      const b = base[j.name] || [0, 0, 0];
      pose[j.name] = [0, 1, 2].map((i) => {
        const [lo, hi] = j.limits['xyz'[i]];
        if (mode === 'rest') return 0;
        if (mode === 'random') {
          // a value somewhere in the range, pulled toward neutral when amount is small
          const v = r.range(lo, hi);
          return v * amount * j.rand;
        }
        const jitter = (hi - lo) * 0.12 * amount * j.rand;
        return b[i] + r.range(-jitter, jitter);
      });
    }
    return pose;
  }
}
