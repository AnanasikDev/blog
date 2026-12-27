// Drawing Lab — the shot generator: a random but drawable camera for the current model.
// It picks a direction, height, lens and how much of the frame the model fills, then moves and
// zooms the camera until every point of the model is inside the frame, optionally off-centre.
// City models can also get a street-level camera standing in one of their streets.

import { THREE } from './geo.js';
import { applyCam } from './viewer.js';
import { DEG, focalToFov } from './util.js';

const tmp = new THREE.PerspectiveCamera();

function extents(cam, info, aspect) {
  applyCam(tmp, cam, aspect, info.box);
  const v = new THREE.Vector3();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, behind = false;
  const view = tmp.matrixWorldInverse;
  for (const p of info.points) {
    v.copy(p).applyMatrix4(view);
    if (v.z > -tmp.near) { behind = true; break; }
    v.applyMatrix4(tmp.projectionMatrix);
    if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x;
    if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y;
  }
  return { behind, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, sx: (x1 - x0) / 2, sy: (y1 - y0) / 2, x0, x1, y0, y1 };
}

function shiftTarget(cam, aspect, nx, ny) {
  // move the camera sideways by (nx, ny) in NDC units measured at the target distance
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(cam.pitch * DEG, cam.yaw * DEG, (cam.roll || 0) * DEG, 'YXZ'));
  const halfH = cam.dist * Math.tan(cam.fov * DEG / 2), halfW = halfH * aspect;
  const t = new THREE.Vector3(...cam.target)
    .addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(q), nx * halfW)
    .addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), ny * halfH);
  return { ...cam, target: t.toArray() };
}

// Fit the model to `fill` (largest half-extent in NDC) and centre it.
export function fit(cam, info, aspect, fill) {
  let c = { ...cam };
  for (let i = 0; i < 24; i++) {
    const e = extents(c, info, aspect);
    if (e.behind) { c.dist *= 1.4; continue; }
    c = shiftTarget(c, aspect, e.cx, e.cy);
    const s = Math.max(e.sx, e.sy) / fill;
    c.dist *= Math.pow(s, 0.9);
    if (Math.abs(s - 1) < 0.004 && Math.abs(e.cx) < 0.004 && Math.abs(e.cy) < 0.004) break;
  }
  return c;
}

const inFrame = (e, m = 0.985) => !e.behind && e.x0 > -m && e.x1 < m && e.y0 > -m && e.y1 < m;

// opts: elevMin, elevMax, focalMin, focalMax, fillMin, fillMax, offCenter, rollMax, randLight, street
export function generateShot(info, opts, r, aspect) {
  const light = { az: 0, el: 50 };
  let cam;
  const focal = Math.exp(r.range(Math.log(opts.focalMin), Math.log(Math.max(opts.focalMin, opts.focalMax))));
  if (info.streets && info.streets.length && r.chance(opts.street)) {
    cam = streetCam(info, r, focal);
  } else {
    const elev = r.range(opts.elevMin, opts.elevMax);
    cam = {
      target: info.center.toArray(), yaw: r.range(-180, 180), pitch: -elev, roll: r.range(-opts.rollMax, opts.rollMax),
      fov: focalToFov(focal), dist: info.radius * 3,
    };
    const fill = r.range(opts.fillMin, Math.max(opts.fillMin, opts.fillMax));
    cam = fit(cam, info, aspect, fill);
    // off-centre placement, keeping the whole model in frame
    const e = extents(cam, info, aspect);
    let ox = r.range(-1, 1) * opts.offCenter * Math.max(0, 0.97 - e.sx);
    let oy = r.range(-1, 1) * opts.offCenter * Math.max(0, 0.97 - e.sy);
    for (let k = 0; k < 6; k++) {
      const moved = shiftTarget(cam, aspect, -ox, -oy);
      if (inFrame(extents(moved, info, aspect))) { cam = moved; break; }
      ox /= 2; oy /= 2;
    }
    for (let k = 0; k < 20 && !inFrame(extents(cam, info, aspect)); k++) cam.dist *= 1.08;
  }
  light.az = opts.randLight ? cam.yaw + r.range(-115, 115) : opts.lightAz;
  light.el = opts.randLight ? r.range(22, 72) : opts.lightEl;
  return { cam: roundCam(cam), light: { az: Math.round(light.az), el: Math.round(light.el) } };
}

function streetCam(info, r, focal) {
  const s = r.pick(info.streets);
  const t = r.range(0.15, 0.85);
  const x = s.a[0] + (s.b[0] - s.a[0]) * t, z = s.a[1] + (s.b[1] - s.a[1]) * t;
  const elevated = r.chance(0.35);
  const y = elevated ? r.range(8, Math.max(12, info.box.max.y * 0.6)) : r.range(1.4, 1.8);
  const along = Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]) / DEG + (r.chance(0.5) ? 180 : 0);
  const dir = along + r.range(-40, 40);
  // the camera looks along -Z rotated by yaw, so yaw = direction of travel + 180
  const yaw = dir + 180;
  const pitch = elevated ? r.range(-35, -8) : r.range(-6, 18);
  const dist = 10;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * DEG, yaw * DEG, 0, 'YXZ'));
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const target = new THREE.Vector3(x, y, z).addScaledVector(fwd, dist);
  return { target: target.toArray(), yaw, pitch, roll: 0, fov: focalToFov(Math.min(focal, 35)), dist };
}

const r3 = (v) => Math.round(v * 1e4) / 1e4;
function roundCam(c) {
  return { target: c.target.map(r3), yaw: r3(((c.yaw % 360) + 540) % 360 - 180), pitch: r3(c.pitch), roll: r3(c.roll || 0), fov: r3(c.fov), dist: r3(c.dist) };
}
