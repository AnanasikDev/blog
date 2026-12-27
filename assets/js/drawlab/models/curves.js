// Drawing Lab — curves: tubes, twisting ribbons, springs, knots and a snake.

import { THREE, part, group, sweep, curve3, ellipsoid, cone } from '../geo.js';
import { restOn } from './primitives.js';

function randomPath(r, n, size) {
  const pts = [];
  let p = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    pts.push(p);
    p = [p[0] + r.range(-size, size), p[1] + r.range(-size * 0.8, size * 0.8), p[2] + r.range(-size, size)];
  }
  return pts;
}

function tube(r, p) {
  const root = group();
  const c = curve3(randomPath(r, p.points, 0.45));
  const base = p.radius;
  const vary = p.taper;
  part(root, sweep(c, { segments: 200, radial: 28, radius: (t) => base * (1 - vary * t) * (0.85 + 0.15 * Math.sin(t * 9)) }));
  restOn(root.children[0]);
  return { root };
}

function ribbon(r, p) {
  const root = group();
  const c = curve3(randomPath(r, p.points, 0.5));
  const th = 0.06;
  const profile = [[-1, -th], [1, -th], [1, th], [-1, th]];
  const turns = p.twist;
  part(root, sweep(c, { segments: 260, profile, radius: (t) => p.width * (0.7 + 0.3 * Math.sin(t * Math.PI)), twist: (t) => t * turns * Math.PI * 2 }));
  restOn(root.children[0]);
  return { root };
}

function spring(r, p) {
  const root = group();
  const pts = [];
  const n = Math.round(p.turns * 24);
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * p.turns * Math.PI * 2;
    const R = p.radius * (1 - p.cone * t);
    pts.push([Math.cos(a) * R, t * p.height, Math.sin(a) * R]);
  }
  part(root, sweep(curve3(pts), { segments: n * 6, radial: 18, radius: () => p.wire }));
  restOn(root.children[0]);
  return { root };
}

function knot(r, p) {
  const root = group();
  const g = new THREE.TorusKnotGeometry(0.4, p.thick, 300, 28, p.p, p.q);
  part(root, g, { rot: [r.range(0, 360), r.range(0, 360), 0] });
  restOn(root.children[0]);
  return { root };
}

function snake(r, p) {
  const root = group();
  const L = p.length, n = 9;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const lift = t > 0.78 ? (t - 0.78) * L * p.raise * 1.6 : 0;
    pts.push([Math.sin(t * Math.PI * p.waves) * L * 0.12, 0.03 + lift, t * L * 0.8]);
  }
  const c = curve3(pts);
  const R = L * 0.025;
  part(root, sweep(c, { segments: 220, radial: 20, radius: (t) => R * Math.min(1, 0.15 + t * 3) * (t > 0.9 ? 0.85 : 1) }));
  const end = c.getPointAt(1), tan = c.getTangentAt(1);
  const head = group(root, [end.x, end.y, end.z]);
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
  part(head, ellipsoid(R * 1.25, R * 0.8, R * 2), { pos: [0, 0, R * 1.2] });
  for (const sx of [1, -1]) part(head, ellipsoid(R * 0.25, R * 0.25, R * 0.25), { pos: [sx * R * 0.85, R * 0.35, R * 1.7] });
  if (p.tongue > 0.5) part(head, cone(R * 0.08, R * 1.4, 8), { pos: [0, -R * 0.2, R * 3.6], rot: [90, 0, 0] });
  restOn(root);
  return { root };
}

export const CURVES = [
  { id: 'curve-tube', name: 'Tube', tags: ['curve'], grounded: true, build: tube,
    params: [{ key: 'points', label: 'Bends', min: 4, max: 9, step: 1 }, { key: 'radius', label: 'Thickness', min: 0.03, max: 0.14, step: 0.005 },
      { key: 'taper', label: 'Taper', min: 0, max: 0.8, step: 0.05 }] },
  { id: 'curve-ribbon', name: 'Ribbon', tags: ['curve'], grounded: true, build: ribbon,
    params: [{ key: 'points', label: 'Bends', min: 3, max: 7, step: 1 }, { key: 'width', label: 'Width', min: 0.06, max: 0.22, step: 0.005 },
      { key: 'twist', label: 'Twists', min: 0, max: 3, step: 0.05 }] },
  { id: 'curve-spring', name: 'Spring', tags: ['curve'], grounded: true, build: spring,
    params: [{ key: 'turns', label: 'Turns', min: 2, max: 10, step: 0.25 }, { key: 'radius', label: 'Radius', min: 0.15, max: 0.5, step: 0.01 },
      { key: 'height', label: 'Height', min: 0.3, max: 1.5, step: 0.01 }, { key: 'wire', label: 'Wire', min: 0.01, max: 0.06, step: 0.002 },
      { key: 'cone', label: 'Cone', min: 0, max: 0.8, step: 0.05, bias: 0.4 }] },
  { id: 'curve-knot', name: 'Knot', tags: ['curve'], grounded: true, build: knot,
    params: [{ key: 'p', label: 'Winds (p)', min: 2, max: 5, step: 1 }, { key: 'q', label: 'Loops (q)', min: 3, max: 7, step: 1 },
      { key: 'thick', label: 'Thickness', min: 0.06, max: 0.16, step: 0.005 }] },
  { id: 'curve-snake', name: 'Snake', tags: ['curve', 'animal'], grounded: true, build: snake,
    params: [{ key: 'length', label: 'Length', min: 1, max: 2.5, step: 0.05 }, { key: 'waves', label: 'Waves', min: 1, max: 4, step: 0.1 },
      { key: 'raise', label: 'Head raised', min: 0, max: 1, step: 0.05 }, { key: 'tongue', label: 'Tongue', min: 0, max: 1, step: 1 }] },
];
