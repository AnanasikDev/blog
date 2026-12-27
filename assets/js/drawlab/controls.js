// Drawing Lab — mouse and touch control of the inspect camera.
//   drag: orbit · right-drag or Shift+drag: pan · wheel: move closer/further
//   Shift+wheel: change the lens while keeping the model the same size (stronger/flatter perspective)
//   touch: one finger orbits, two fingers pinch and pan · click: pick a joint

import { THREE } from './geo.js';
import { DEG, clamp } from './util.js';

export function attachControls(el, { getCam, setCam, getHeight, onClick }) {
  const pts = new Map();
  let start = null, moved = 0, last = null, pinch = null;

  const basis = (cam) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(cam.pitch * DEG, cam.yaw * DEG, (cam.roll || 0) * DEG, 'YXZ'));
    return { right: new THREE.Vector3(1, 0, 0).applyQuaternion(q), up: new THREE.Vector3(0, 1, 0).applyQuaternion(q) };
  };

  function rotate(dx, dy) {
    const c = getCam(); if (!c) return;
    setCam({ ...c, yaw: c.yaw - dx * 0.35, pitch: clamp(c.pitch - dy * 0.35, -89.5, 89.5) });
  }
  function pan(dx, dy) {
    const c = getCam(); if (!c) return;
    const s = 2 * c.dist * Math.tan(c.fov * DEG / 2) / Math.max(1, getHeight());
    const { right, up } = basis(c);
    const t = new THREE.Vector3(...c.target).addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
    setCam({ ...c, target: t.toArray() });
  }
  function dolly(f) {
    const c = getCam(); if (!c) return;
    setCam({ ...c, dist: clamp(c.dist * f, 1e-3, 1e5) });
  }

  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, shift: e.shiftKey }; moved = 0; last = [e.clientX, e.clientY]; }
    if (pts.size === 2) pinch = pinchState();
  });
  el.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2 && pinch) {
      const now = pinchState();
      dolly(pinch.d / Math.max(1, now.d));
      pan(now.cx - pinch.cx, now.cy - pinch.cy);
      pinch = now;
      moved = 99;
      return;
    }
    if (pts.size !== 1 || !last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1];
    last = [e.clientX, e.clientY];
    moved += Math.abs(dx) + Math.abs(dy);
    if (start.button === 2 || start.button === 1 || start.shift || e.shiftKey) pan(dx, dy);
    else rotate(dx, dy);
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0 && start) {
      if (moved < 5 && start.button === 0 && performance.now() - start.t < 500) {
        const r = el.getBoundingClientRect();
        onClick(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      }
      start = null; last = null;
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const d = e.deltaY || e.deltaX;
    const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    if (e.shiftKey || e.altKey) {
      const c = getCam(); if (!c) return;
      const fov = clamp(c.fov * Math.exp(d * k * 0.0012), 1.5, 110);
      setCam({ ...c, fov, dist: c.dist * Math.tan(c.fov * DEG / 2) / Math.tan(fov * DEG / 2) });
    } else dolly(Math.exp(d * k * 0.0012));
  }, { passive: false });

  function pinchState() {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
  }
}

// Change the lens of a camera state while keeping the subject the same size on screen.
export function withLens(cam, fov) {
  return { ...cam, fov, dist: cam.dist * Math.tan(cam.fov * DEG / 2) / Math.tan(fov * DEG / 2) };
}
