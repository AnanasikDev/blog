// Drawing Lab — helper lines drawn over a view on a 2D canvas: a screen grid for proportions, and
// perspective guides (horizon, ground grid, the model's bounding box with lines running to the
// vanishing points). Drawn in 2D so they look the same in every render mode and in saved images.

import { THREE } from './geo.js';

const C = {
  grid: 'rgba(255, 64, 129, 0.55)', gridStrong: 'rgba(255, 64, 129, 0.85)',
  horizon: 'rgba(255, 140, 0, 0.95)', ground: 'rgba(0, 150, 200, 0.5)',
  x: 'rgba(230, 40, 40, 0.8)', y: 'rgba(30, 170, 60, 0.8)', z: 'rgba(40, 90, 240, 0.8)', box: 'rgba(120, 60, 200, 0.85)',
};

const _v = new THREE.Vector4();

// camera-space projection helpers
function toView(cam, p) { return p.clone().applyMatrix4(cam.matrixWorldInverse); }
function viewToScreen(cam, v, w, h) {
  _v.set(v.x, v.y, v.z, 1).applyMatrix4(cam.projectionMatrix);
  return [(_v.x / _v.w * 0.5 + 0.5) * w, (0.5 - _v.y / _v.w * 0.5) * h];
}

// Clip a world segment to the camera's near side and project it; null if fully behind.
function segment(cam, a, b, w, h) {
  const near = -cam.near * 1.001;
  let va = toView(cam, a), vb = toView(cam, b);
  if (va.z > near && vb.z > near) return null;
  if (va.z > near) va = va.clone().lerp(vb, (va.z - near) / (va.z - vb.z));
  else if (vb.z > near) vb = vb.clone().lerp(va, (vb.z - near) / (vb.z - va.z));
  return [viewToScreen(cam, va, w, h), viewToScreen(cam, vb, w, h)];
}

// Vanishing point of world direction d: [x, y] on screen, or null if it is at infinity.
function vanishing(cam, d, w, h) {
  const v = d.clone().transformDirection(cam.matrixWorldInverse);
  _v.set(v.x, v.y, v.z, 0).applyMatrix4(cam.projectionMatrix);
  if (Math.abs(_v.w) < 1e-6) return null;
  return [(_v.x / _v.w * 0.5 + 0.5) * w, (0.5 - _v.y / _v.w * 0.5) * h];
}

function line(ctx, a, b, color, width, dash) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash || []);
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

// Extend the 2D line through a and b across the whole canvas.
function infinite(ctx, a, b, w, h, color, width) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 1e-6) return;
  const k = (w + h) * 4 / L;
  line(ctx, [a[0] - dx * k, a[1] - dy * k], [a[0] + dx * k, a[1] + dy * k], color, width);
}

function niceStep(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

// opts: { grid, gridN, gridSquare, horizon, groundGrid, box } ; info: { box: Box3, groundY }
export function drawGuides(ctx, w, h, cam, info, opts, dpr = 1) {
  ctx.clearRect(0, 0, w, h);
  const lw = Math.max(1, dpr);
  cam.updateMatrixWorld();
  if (opts.grid) {
    const n = Math.max(2, opts.gridN | 0);
    if (opts.gridSquare) {
      const cell = h / n;
      for (let x = w / 2 % cell; x <= w; x += cell) line(ctx, [x, 0], [x, h], C.grid, lw);
      for (let i = 0; i <= n; i++) line(ctx, [0, i * cell], [w, i * cell], C.grid, lw);
    } else {
      for (let i = 1; i < n; i++) {
        line(ctx, [w * i / n, 0], [w * i / n, h], C.grid, lw);
        line(ctx, [0, h * i / n], [w, h * i / n], C.grid, lw);
      }
    }
    line(ctx, [w / 2, 0], [w / 2, h], C.gridStrong, lw * 1.4);
    line(ctx, [0, h / 2], [w, h / 2], C.gridStrong, lw * 1.4);
  }
  if (!info || !info.box) return;
  const box = info.box;
  if (opts.groundGrid) {
    const size = box.getSize(new THREE.Vector3());
    const R = Math.max(size.x, size.z, size.y * 0.5);
    const step = niceStep(R / 5);
    const cx = Math.round((box.min.x + box.max.x) / 2 / step) * step, cz = Math.round((box.min.z + box.max.z) / 2 / step) * step;
    const n = Math.ceil((R * 1.2) / step);
    const y = info.groundY;
    for (let i = -n; i <= n; i++) {
      const strong = i === 0;
      const col = strong ? C.ground.replace('0.5', '0.9') : C.ground;
      let s = segment(cam, new THREE.Vector3(cx + i * step, y, cz - n * step), new THREE.Vector3(cx + i * step, y, cz + n * step), w, h);
      if (s) line(ctx, s[0], s[1], col, lw);
      s = segment(cam, new THREE.Vector3(cx - n * step, y, cz + i * step), new THREE.Vector3(cx + n * step, y, cz + i * step), w, h);
      if (s) line(ctx, s[0], s[1], col, lw);
    }
  }
  if (opts.horizon) {
    // eye level: the vanishing line of every horizontal direction
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) {
      fwd.normalize();
      const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const a = vanishing(cam, fwd.clone().add(side.clone().multiplyScalar(0.5)), w, h);
      const b = vanishing(cam, fwd.clone().sub(side.clone().multiplyScalar(0.5)), w, h);
      if (a && b) infinite(ctx, a, b, w, h, C.horizon, lw * 1.5);
    }
  }
  if (opts.box) {
    const mn = box.min, mx = box.max;
    const corners = [];
    for (const x of [mn.x, mx.x]) for (const y of [mn.y, mx.y]) for (const z of [mn.z, mx.z]) corners.push(new THREE.Vector3(x, y, z));
    const behind = corners.some((c) => toView(cam, c).z > -cam.near);
    const edges = { x: [], y: [], z: [] };
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const d = i ^ j;
      if (d === 4) edges.x.push([i, j]); else if (d === 2) edges.y.push([i, j]); else if (d === 1) edges.z.push([i, j]);
    }
    const dirs = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
    for (const ax of ['x', 'y', 'z']) {
      const vp = behind ? null : vanishing(cam, dirs[ax], w, h);
      const far = vp && (Math.abs(vp[0] - w / 2) > w * 25 || Math.abs(vp[1] - h / 2) > h * 25);
      for (const [i, j] of edges[ax]) {
        const s = segment(cam, corners[i], corners[j], w, h);
        if (!s) continue;
        line(ctx, s[0], s[1], C.box, lw * 1.5);
        if (vp && !far) {
          const d0 = Math.hypot(s[0][0] - vp[0], s[0][1] - vp[1]), d1 = Math.hypot(s[1][0] - vp[0], s[1][1] - vp[1]);
          line(ctx, d0 < d1 ? s[0] : s[1], vp, C[ax], lw, [6 * dpr, 4 * dpr]);
        }
      }
      if (vp && !far && vp[0] > -20 && vp[0] < w + 20 && vp[1] > -20 && vp[1] < h + 20) {
        ctx.setLineDash([]);
        ctx.fillStyle = C[ax];
        ctx.beginPath();
        ctx.arc(vp[0], vp[1], 4 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.setLineDash([]);
}
