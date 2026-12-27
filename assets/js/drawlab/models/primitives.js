// Drawing Lab — primitive studies: single solids, still lifes, box and cylinder studies, intersections.

import { THREE, part, group, box, sphere, ellipsoid, cyl, cone, torus, pyramid, wedge, prism, lathe } from '../geo.js';

export const SHAPES = ['cube', 'box', 'sphere', 'ellipsoid', 'cylinder', 'cone', 'frustum', 'pyramid', 'torus',
  'capsule', 'wedge', 'hex prism', 'tri prism', 'tube', 'octahedron', 'tetrahedron', 'dodecahedron', 'icosahedron'];

// A solid centred on the origin, about w × h × d.
export function shapeGeo(kind, w, h, d) {
  let g;
  switch (kind) {
    case 'cube': g = box(w, w, w); break;
    case 'box': g = box(w, h, d); break;
    case 'sphere': g = sphere(w / 2, 48, 32); break;
    case 'ellipsoid': g = ellipsoid(w / 2, h / 2, d / 2, 48, 32); break;
    case 'cylinder': g = cyl(w / 2, w / 2, h, 48); break;
    case 'cone': g = cone(w / 2, h, 48); break;
    case 'frustum': g = cyl(w * 0.28, w / 2, h, 48); break;
    case 'pyramid': g = pyramid(w, h, d); break;
    case 'torus': g = torus(w / 2 - w * 0.12, w * 0.12, 64, 24); break;
    case 'capsule': g = new THREE.CapsuleGeometry(w / 2, Math.max(0.01, h - w), 12, 32); break;
    case 'wedge': g = wedge(w, h, d); break;
    case 'hex prism': g = prism(6, w / 2, h); break;
    case 'tri prism': g = prism(3, w / 2, h); break;
    case 'tube': {
      const R = w / 2, r = w * 0.32;
      g = lathe([[r, -h / 2], [R, -h / 2], [R, h / 2], [r, h / 2], [r, -h / 2]], 48);
      break;
    }
    case 'octahedron': g = new THREE.OctahedronGeometry(w / 2); break;
    case 'tetrahedron': g = new THREE.TetrahedronGeometry(w / 2); break;
    case 'dodecahedron': g = new THREE.DodecahedronGeometry(w / 2); break;
    case 'icosahedron': g = new THREE.IcosahedronGeometry(w / 2); break;
    default: g = box(w, h, d);
  }
  g.center();
  return g;
}

// Put an object (already rotated) so its lowest point is at y = base.
export function restOn(obj, base = 0) {
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj, true);
  obj.position.y += base - b.min.y;
  return b;
}

const randomShape = (r, list = SHAPES) => r.pick(list);

// Place footprints of radius `rad` in a loose cluster without overlap.
function scatter(r, items, spread) {
  const placed = [];
  for (const it of items) {
    let best = null;
    for (let tries = 0; tries < 60; tries++) {
      const a = r.range(0, Math.PI * 2), d = r.range(0, spread) * Math.sqrt(r.next());
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (placed.every((p) => Math.hypot(p.x - x, p.z - z) > p.rad + it.rad + 0.02)) { best = { x, z }; break; }
      spread *= 1.03;
    }
    best = best || { x: r.range(-spread, spread), z: r.range(-spread, spread) };
    Object.assign(it, best);
    placed.push(it);
  }
  return items;
}

export const PRIMITIVES = [
  {
    id: 'prim-single', name: 'Primitive', tags: ['primitive'], grounded: true,
    params: [
      { key: 'shape', label: 'Shape', type: 'select', options: SHAPES },
      { key: 'w', label: 'Width', min: 0.4, max: 1.6, step: 0.05 },
      { key: 'h', label: 'Height', min: 0.4, max: 2, step: 0.05 },
      { key: 'd', label: 'Depth', min: 0.4, max: 1.6, step: 0.05 },
      { key: 'tilt', label: 'Tilt', min: 0, max: 60, step: 1, def: 0, bias: 0.4 },
    ],
    build(r, p) {
      const root = group();
      const m = part(root, shapeGeo(p.shape, p.w, p.h, p.d), { rot: [p.tilt, r.range(0, 360), p.tilt * r.range(-0.5, 0.5)] });
      restOn(m);
      return { root };
    },
  },
  {
    id: 'prim-still', name: 'Still life', tags: ['primitive', 'collection'], grounded: true,
    params: [
      { key: 'count', label: 'Objects', min: 3, max: 8, step: 1 },
      { key: 'spread', label: 'Spread', min: 0.4, max: 1.2, step: 0.05 },
      { key: 'stack', label: 'Stacking', min: 0, max: 1, step: 0.05 },
    ],
    build(r, p) {
      const root = group();
      const items = [];
      for (let i = 0; i < p.count; i++) {
        const kind = randomShape(r, ['cube', 'box', 'sphere', 'cylinder', 'cone', 'pyramid', 'torus', 'capsule', 'wedge', 'hex prism', 'frustum', 'tube']);
        const w = r.range(0.25, 0.7), h = r.range(0.25, 0.9), d = r.range(0.25, 0.7);
        items.push({ kind, w, h, d, rad: Math.max(w, d) * 0.62 });
      }
      scatter(r, items, p.spread);
      const tops = [];
      for (const it of items) {
        const lying = ['cylinder', 'capsule', 'cone', 'hex prism', 'tube'].includes(it.kind) && r.chance(0.3);
        const m = part(root, shapeGeo(it.kind, it.w, it.h, it.d), { rot: [lying ? 90 : 0, r.range(0, 360), 0] });
        m.position.set(it.x, 0, it.z);
        const b = restOn(m);
        if (['cube', 'box', 'cylinder', 'hex prism', 'frustum', 'tube'].includes(it.kind) && !lying) tops.push({ m, top: b.max.y - b.min.y, it });
      }
      for (const t of tops) {
        if (!r.chance(p.stack)) continue;
        const kind = r.pick(['sphere', 'cube', 'cone', 'pyramid', 'cylinder']);
        const s = Math.min(t.it.w, t.it.d) * r.range(0.45, 0.8);
        const m = part(root, shapeGeo(kind, s, s * r.range(0.8, 1.4), s), { rot: [0, r.range(0, 360), 0] });
        m.position.set(t.it.x, 0, t.it.z);
        restOn(m, t.top);
      }
      return { root };
    },
  },
  {
    id: 'prim-boxes', name: 'Box study', tags: ['primitive', 'box'], grounded: true,
    params: [
      { key: 'count', label: 'Boxes', min: 2, max: 12, step: 1 },
      { key: 'aligned', label: 'Aligned', min: 0, max: 1, step: 0.05 },
      { key: 'stack', label: 'Stacking', min: 0, max: 1, step: 0.05 },
    ],
    build(r, p) {
      const root = group();
      const items = [];
      for (let i = 0; i < p.count; i++) {
        const w = r.range(0.2, 1.1), h = r.range(0.15, 1.2), d = r.range(0.2, 1.1);
        items.push({ w, h, d, rad: Math.hypot(w, d) / 2 });
      }
      scatter(r, items, 0.4 + p.count * 0.12);
      const baseYaw = r.range(0, 90);
      for (const it of items) {
        const yaw = r.chance(p.aligned) ? baseYaw + r.pick([0, 90]) : r.range(0, 360);
        part(root, box(it.w, it.h, it.d), { rot: [0, yaw, 0], pos: [it.x, it.h / 2, it.z] });
        if (r.chance(p.stack * 0.6)) {
          const w = it.w * r.range(0.4, 0.9), d = it.d * r.range(0.4, 0.9), h = r.range(0.1, 0.6);
          const yaw2 = r.chance(p.aligned) ? yaw : yaw + r.range(-45, 45);
          part(root, box(w, h, d), { rot: [0, yaw2, 0], pos: [it.x + r.range(-0.1, 0.1), it.h + h / 2, it.z + r.range(-0.1, 0.1)] });
        }
      }
      return { root };
    },
  },
  {
    id: 'prim-cylinders', name: 'Cylinder study', tags: ['primitive', 'cylinder'], grounded: true,
    params: [
      { key: 'count', label: 'Cylinders', min: 1, max: 7, step: 1 },
      { key: 'lying', label: 'Lying down', min: 0, max: 1, step: 0.05 },
    ],
    build(r, p) {
      const root = group();
      const items = [];
      for (let i = 0; i < p.count; i++) {
        const rad = r.range(0.1, 0.45), len = r.range(0.2, 1.3);
        items.push({ radius: rad, len, rad: Math.max(rad, len / 2) + 0.05 });
      }
      scatter(r, items, 0.3 + p.count * 0.15);
      for (const it of items) {
        const lying = r.chance(p.lying);
        const kind = r.pick(['cylinder', 'cylinder', 'tube', 'frustum']);
        const m = part(root, shapeGeo(kind, it.radius * 2, it.len, it.radius * 2));
        if (lying) m.rotation.set(Math.PI / 2, 0, r.range(0, Math.PI * 2));
        m.position.set(it.x, 0, it.z);
        restOn(m);
      }
      return { root };
    },
  },
  {
    id: 'prim-intersect', name: 'Intersections', tags: ['primitive'], grounded: true,
    params: [
      { key: 'count', label: 'Solids', min: 2, max: 4, step: 1 },
      { key: 'size', label: 'Size spread', min: 0, max: 1, step: 0.05 },
    ],
    build(r, p) {
      const root = group();
      const inner = group(root);
      for (let i = 0; i < p.count; i++) {
        const kind = randomShape(r, ['cube', 'box', 'sphere', 'cylinder', 'cone', 'pyramid', 'torus', 'hex prism', 'capsule', 'octahedron']);
        const s = 1 - p.size * r.range(0, 0.6);
        const w = r.range(0.4, 0.9) * s, h = r.range(0.5, 1.6) * s, d = r.range(0.4, 0.9) * s;
        part(inner, shapeGeo(kind, w, h, d), {
          pos: [r.range(-0.25, 0.25), r.range(-0.2, 0.2), r.range(-0.25, 0.25)],
          rot: [r.range(-70, 70), r.range(0, 360), r.range(-70, 70)],
        });
      }
      restOn(inner);
      return { root };
    },
  },
  {
    id: 'prim-solids', name: 'Solids lineup', tags: ['primitive', 'collection'], grounded: true,
    params: [
      { key: 'count', label: 'Solids', min: 3, max: 8, step: 1 },
      { key: 'gap', label: 'Gap', min: 0.05, max: 0.5, step: 0.01 },
    ],
    build(r, p) {
      const root = group();
      let x = 0;
      const list = SHAPES.slice().sort(() => r.next() - 0.5).slice(0, p.count);
      for (const kind of list) {
        const w = r.range(0.35, 0.6), h = r.range(0.35, 0.9);
        const m = part(root, shapeGeo(kind, w, h, w), { rot: [0, r.range(0, 360), 0] });
        m.position.x = x + w / 2;
        restOn(m);
        x += w + p.gap;
      }
      root.children.forEach((c) => { c.position.x -= x / 2; });
      return { root };
    },
  },
];
