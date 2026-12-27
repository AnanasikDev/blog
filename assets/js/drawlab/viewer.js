// Drawing Lab — the 3D side: one scene seen through two views (the fixed shot and the free inspect
// view), each with its own render mode: shaded (simple light and hard shadows), silhouette (black
// object on white) or depth (near = white, far = black, scaled to the model's own depth range).
// Each view has its own WebGL canvas and redraws only when something changed.

import { THREE } from './geo.js';
import { DEG, h } from './util.js';
import { drawGuides } from './guides.js';

export const MODES = ['shaded', 'silhouette', 'depth'];
const BG = { shaded: 0xd4d6da, silhouette: 0xffffff, depth: 0x000000 };
const TONES = [0xece8e1, 0x8e8a85, 0xf8f6f2];

const depthMaterial = () => new THREE.ShaderMaterial({
  uniforms: { uNear: { value: 1 }, uFar: { value: 10 } },
  vertexShader: `
    #include <common>
    #include <skinning_pars_vertex>
    varying float vDepth;
    void main() {
      #include <skinbase_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      #include <project_vertex>
      vDepth = -mvPosition.z;
    }`,
  fragmentShader: `
    uniform float uNear, uFar;
    varying float vDepth;
    void main() {
      float t = clamp((vDepth - uNear) / max(uFar - uNear, 1e-6), 0.0, 1.0);
      gl_FragColor = vec4(vec3(1.0 - t), 1.0);
    }`,
});

// Camera state, stored in shots: target [x,y,z], yaw/pitch/roll in degrees, dist, fov (vertical, degrees).
export function applyCam(camera, s, aspect, box) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(s.pitch * DEG, s.yaw * DEG, (s.roll || 0) * DEG, 'YXZ'));
  camera.quaternion.copy(q);
  camera.position.set(s.target[0], s.target[1], s.target[2]).add(new THREE.Vector3(0, 0, s.dist).applyQuaternion(q));
  camera.fov = s.fov;
  camera.aspect = aspect;
  if (box && !box.isEmpty()) {
    const size = box.getSize(new THREE.Vector3()).length();
    const d = box.distanceToPoint(camera.position);
    camera.near = Math.max(size * 0.0004, d * 0.5);
    camera.far = camera.position.distanceTo(box.getCenter(new THREE.Vector3())) + size * 4;
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

class View {
  constructor(el, name) {
    this.name = name;
    this.el = el;
    this.canvas = h('canvas', { class: 'dl-gl' });
    this.overlay = h('canvas', { class: 'dl-ov' });
    el.append(this.canvas, this.overlay);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
    this.mode = 'shaded';
    this.cam = null;
    this.w = 300; this.h = 300; this.dpr = 1;
  }

  resize(w, hgt) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, Math.round(w)); this.h = Math.max(1, Math.round(hgt));
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.overlay.width = Math.round(this.w * this.dpr);
    this.overlay.height = Math.round(this.h * this.dpr);
    this.el.style.width = `${this.w}px`;
    this.el.style.height = `${this.h}px`;
  }
}

export class Viewer {
  constructor(shotEl, inspectEl) {
    this.scene = new THREE.Scene();
    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 0.7);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sun, this.sun.target);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.toneMats = TONES.map((c) => new THREE.MeshLambertMaterial({ color: c }));
    this.highlightMat = new THREE.MeshLambertMaterial({ color: 0xf0a24a });
    // imported (skinned) models: the picked bone is shown as a dot drawn over the model
    this.marker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xf0a24a, depthTest: false, transparent: true, opacity: 0.9 }));
    this.marker.renderOrder = 1000;
    this.marker.visible = false;
    this.scene.add(this.marker);
    this.silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    this.depthMat = depthMaterial();

    this.views = { shot: new View(shotEl, 'shot'), inspect: new View(inspectEl, 'inspect') };
    this.look = { flat: false, ground: true, fill: 0.7, az: 40, el: 50 };
    this.guides = { grid: false, gridN: 4, gridSquare: false, horizon: false, groundGrid: false, box: false, on: 'both' };
    this.model = null;   // { root, rig, streets, entry }
    this.info = null;    // { box, center, radius, points, groundY, grounded }
    this.highlight = null;
    this.dirty = new Set();
    this.raf = 0;
  }

  // ---- model ------------------------------------------------------------------------------------

  setModel(result, entry) {
    if (this.model) {
      this.holder.remove(this.model.root);
      this.model.root.traverse((o) => { if (o.isMesh && !o.userData.shared) o.geometry.dispose(); });
    }
    this.model = { ...result, entry };
    this.highlight = null;
    result.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.material = this.toneMats[o.userData.tone || 0];
    });
    this.holder.add(result.root);
    this.refresh();
  }

  // Re-measure after a pose change: ground the model, sample points, fit the light and ground.
  refresh() {
    const m = this.model;
    if (!m) return;
    const grounded = m.entry.grounded !== false;
    m.root.position.y = 0;
    m.root.updateMatrixWorld(true);
    const { points: pts, minY } = samplePoints(m.root, 4000);
    if (grounded && pts.length) {
      m.root.position.y = -minY;
      m.root.updateMatrixWorld(true);
      for (const p of pts) p.y -= minY;
    }
    const box = new THREE.Box3().setFromPoints(pts);
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(1e-3, box.getSize(new THREE.Vector3()).length() / 2);
    this.info = { box, center, radius, points: pts, groundY: grounded ? 0 : box.min.y, grounded, streets: m.streets };
    this.ground.scale.setScalar(radius * 40);
    this.ground.position.set(center.x, 0, center.z);
    this.updateLight();
    this.requestRender();
  }

  setLook(look) {
    const flatChanged = look.flat !== undefined && look.flat !== this.look.flat;
    Object.assign(this.look, look);
    if (flatChanged) for (const m of [...this.toneMats, this.highlightMat]) { m.flatShading = this.look.flat; m.needsUpdate = true; }
    this.updateLight();
    this.requestRender();
  }

  updateLight() {
    const { az, el, fill } = this.look;
    this.hemi.intensity = fill;
    const info = this.info;
    if (!info) return;
    const dir = new THREE.Vector3(Math.cos(el * DEG) * Math.sin(az * DEG), Math.sin(el * DEG), Math.cos(el * DEG) * Math.cos(az * DEG));
    const R = info.radius;
    this.sun.position.copy(info.center).addScaledVector(dir, R * 4);
    this.sun.target.position.copy(info.center);
    const sc = this.sun.shadow.camera;
    sc.left = -R * 1.15; sc.right = R * 1.15; sc.top = R * 1.15; sc.bottom = -R * 1.15;
    sc.near = R * 0.5; sc.far = R * 8;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = R * 0.003;
  }

  setGuides(g) { Object.assign(this.guides, g); this.requestRender(); }

  setMode(view, mode) { this.views[view].mode = mode; this.requestRender(view); }

  setCam(view, cam) { this.views[view].cam = cam; this.requestRender(view); }

  setHighlight(joint) { this.highlight = joint; this.requestRender('inspect'); }

  // ---- rendering -----------------------------------------------------------------------------------

  requestRender(which) {
    for (const k of which ? [which] : ['shot', 'inspect']) this.dirty.add(k);
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const list = [...this.dirty];
      this.dirty.clear();
      for (const k of list) this.render(this.views[k]);
    });
  }

  guidesFor(view) { return this.guides.on === 'both' || this.guides.on === view.name; }

  // Draw a view into its own canvas (or, with `size`, at another resolution for saving).
  render(view, size) {
    if (!view.cam || !this.info) return;
    const w = size ? size.w : view.w, hgt = size ? size.h : view.h;
    applyCam(view.camera, view.cam, w / hgt, this.info.box);
    const mode = view.mode;
    const r = view.renderer;
    r.setClearColor(BG[mode], 1);
    this.ground.visible = mode === 'shaded' && this.info.grounded && this.look.ground;
    this.scene.overrideMaterial = mode === 'silhouette' ? this.silhouetteMat : mode === 'depth' ? this.depthMat : null;
    if (mode === 'depth') this.fitDepth(view.camera);
    const swapped = [];
    if (mode === 'shaded' && view.name === 'inspect' && this.highlight) {
      for (const c of this.highlight.obj.children) if (c.isMesh) { swapped.push([c, c.material]); c.material = this.highlightMat; }
      if (!swapped.length) {
        this.highlight.obj.getWorldPosition(this.marker.position);
        this.marker.scale.setScalar(this.info.radius * 0.022);
        this.marker.visible = true;
      }
    }
    r.render(this.scene, view.camera);
    this.marker.visible = false;
    for (const [c, m] of swapped) c.material = m;
    this.scene.overrideMaterial = null;
    if (!size) {
      const ctx = view.overlay.getContext('2d');
      if (this.guidesFor(view)) drawGuides(ctx, view.overlay.width, view.overlay.height, view.camera, this.info, this.guides, view.dpr);
      else ctx.clearRect(0, 0, view.overlay.width, view.overlay.height);
    }
  }

  fitDepth(camera) {
    const m = camera.matrixWorldInverse;
    let lo = Infinity, hi = 0;
    const v = new THREE.Vector3();
    for (const p of this.info.points) {
      const z = -v.copy(p).applyMatrix4(m).z;
      if (z <= camera.near) continue;
      lo = Math.min(lo, z); hi = Math.max(hi, z);
    }
    if (!isFinite(lo)) { lo = camera.near; hi = camera.far; }
    const pad = (hi - lo) * 0.04;
    this.depthMat.uniforms.uNear.value = Math.max(camera.near, lo - pad);
    this.depthMat.uniforms.uFar.value = hi + pad;
  }

  // A picture of a view at w × h pixels (with its guides if they are on), as a 2D canvas.
  snapshot(viewName, w, hgt, withGuides = true) {
    const view = this.views[viewName];
    const r = view.renderer;
    const old = new THREE.Vector2();
    r.getSize(old);
    const oldDpr = r.getPixelRatio();
    r.setPixelRatio(1);
    r.setSize(w, hgt, false);
    this.render(view, { w, h: hgt });
    const out = h('canvas', { width: w, height: hgt });
    const ctx = out.getContext('2d');
    ctx.drawImage(r.domElement, 0, 0);
    if (withGuides && this.guidesFor(view)) {
      const ov = h('canvas', { width: w, height: hgt });
      drawGuides(ov.getContext('2d'), w, hgt, view.camera, this.info, this.guides, Math.max(1, w / 900));
      ctx.drawImage(ov, 0, 0);
    }
    r.setPixelRatio(oldDpr);
    r.setSize(old.x, old.y, false);
    this.render(view);
    return out;
  }

  // ---- picking ---------------------------------------------------------------------------------------

  pickJoint(viewName, nx, ny) {
    const rig = this.model && this.model.rig;
    if (!rig) return null;
    const view = this.views[viewName];
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), view.camera);
    const hits = ray.intersectObject(this.model.root, true);
    if (!hits.length) return null;
    for (let o = hits[0].object; o; o = o.parent) if (o.userData.joint) return o.userData.joint;
    // skinned models: the bone whose segment (from its joint to its child's) passes nearest the hit
    const hit = hits[0].point;
    const named = rig.joints.filter((j) => j.role !== false);
    const list = named.length ? named : rig.joints;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), seg = new THREE.Line3(), q = new THREE.Vector3();
    let best = null, bd = Infinity;
    for (const j of list) {
      j.obj.getWorldPosition(a);
      const kids = j.obj.children.filter((c) => c.isBone);
      let d = a.distanceTo(hit);
      for (const c of kids) {
        c.getWorldPosition(b);
        seg.set(a, b);
        d = Math.min(d, seg.closestPointToPoint(hit, true, q).distanceTo(hit));
      }
      if (d < bd) { bd = d; best = j; }
    }
    return best;
  }
}

// World-space points spread over the model's surfaces (used for framing and depth range), and the
// exact lowest point (used to stand the model on the ground).
export function samplePoints(root, max) {
  const meshes = [];
  let total = 0;
  root.traverse((o) => { if (o.isMesh && o.visible) { meshes.push(o); total += o.geometry.attributes.position.count; } });
  const stride = Math.max(1, Math.ceil(total / max));
  const fine = total > 300000 ? 3 : 1;
  const out = [];
  const v = new THREE.Vector3();
  let minY = Infinity;
  for (const m of meshes) {
    const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i += fine) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      if (v.y < minY) minY = v.y;
      if (i % stride < fine) out.push(v.clone());
    }
  }
  return { points: out, minY };
}
