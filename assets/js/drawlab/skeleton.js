// Drawing Lab — skeletons of imported models: which bone is what, and natural poses for them.
//
// Bone names differ between tools (Mixamo "mixamorigLeftForeArm", Blender "forearm.L", Unreal
// "lowerarm_l", or just "arm_joint_L_2"), so the body parts are found mostly from the shape of the bone
// tree: the trunk runs from the pelvis to the head, legs are branches that reach the ground (or are named
// so), arms are side branches higher up, a tail is a centred branch pointing away from the head. Along a
// limb the long segments are the upper and lower halves; short ones before them are a collarbone, the
// ones after are the hand or foot. Names only break ties and tell left from right.
//
// Poses are written per body part (aim the upper arm, bend the knee, turn the spine), in the model's own
// axes, and turned into rotations of the actual bones, so one pose library fits every skeleton.
// Animation clips stored in the file are sampled too: they are ready-made natural poses.

import { THREE, Rig } from './geo.js';
import { DEG } from './util.js';

const { Vector3: V3, Quaternion: Q } = THREE;
const UP = new V3(0, 1, 0), DOWN = new V3(0, -1, 0), FWD = new V3(0, 0, 1), BACK = new V3(0, 0, -1);
const LEFT = new V3(1, 0, 0), RIGHT = new V3(-1, 0, 0);

// ---- names -----------------------------------------------------------------------------------------

export function nameTokens(name) {
  const out = [];
  const parts = String(name || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/);
  for (const p of parts) {
    if (!p) continue;
    const m = /^(left|right)([a-z]{3,})$/.exec(p) || /^([a-z]{3,}?)(left|right)$/.exec(p);
    if (m) out.push(m[1], m[2]); else out.push(p);
  }
  return out;
}

const anyOf = (toks, words) => toks.some((t) => words.includes(t));
function sideOfTokens(toks) {
  for (const t of toks) {
    if (t === 'l' || t === 'left' || t === 'lft') return 'L';
    if (t === 'r' || t === 'right' || t === 'rgt') return 'R';
  }
  return null;
}
const W_END = ['end', 'nub', 'tip', 'top', 'null', 'target', 'pole', 'ik', 'ctrl', 'control', 'helper', 'socket', 'attach', 'dummy', 'twist', 'roll', 'goal'];
const W_LEG = ['leg', 'legs', 'thigh', 'upleg', 'upperleg', 'calf', 'shin', 'lowerleg', 'knee', 'foot', 'feet', 'toe', 'toes', 'ankle', 'hoof', 'femur', 'tibia', 'heel', 'hind', 'hock'];
const W_ARM = ['arm', 'arms', 'hand', 'hands', 'clavicle', 'shoulder', 'forearm', 'lowerarm', 'upperarm', 'elbow', 'wrist', 'finger', 'fingers', 'thumb', 'index', 'middle', 'ring', 'pinky', 'little', 'palm', 'humerus', 'collar', 'scapula'];
const W_OTHER = ['ear', 'ears', 'wing', 'wings', 'horn', 'horns', 'hair', 'skirt', 'cape', 'cloth', 'coat', 'breast', 'jiggle', 'weapon', 'sword', 'prop', 'eye', 'eyes', 'eyelid', 'brow', 'cheek', 'lip', 'tongue', 'teeth', 'bag', 'belt', 'strap'];
const W_GIRDLE = ['clavicle', 'shoulder', 'collar', 'scapula'];
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const stripDup = (n) => String(n || '').replace(/\.\d{3}$/, '');

// ---- small vector helpers ----------------------------------------------------------------------------

const perp = (v, d) => v.clone().addScaledVector(d, -v.dot(d));
const rot = (axis, deg) => new Q().setFromAxisAngle(axis, (deg || 0) * DEG);
const eul = (a) => new Q().setFromEuler(new THREE.Euler((a[0] || 0) * DEG, (a[1] || 0) * DEG, (a[2] || 0) * DEG, 'XYZ'));

// The axis that bends a segment pointing along `d` toward `toward` (rotating by +angle about it).
function bendAxis(d, toward) {
  let t = perp(toward, d);
  if (t.lengthSq() < 1e-8) t = perp(UP.clone(), d);
  if (t.lengthSq() < 1e-8) t = perp(FWD.clone(), d);
  return new V3().crossVectors(d, t.normalize()).normalize();
}

// The axis that closes the joint between a parent segment (pd) and this one (d): the bend direction comes
// from the rest pose when it is clearly bent the anatomical way, otherwise from `def`.
function flexAxis(pd, d, def) {
  let t = pd ? perp(pd.clone().negate(), d) : new V3();
  const dd = perp(def.clone(), d);
  if (t.length() < 0.2 || (dd.length() > 0.2 && t.clone().normalize().dot(dd.clone().normalize()) < -0.3)) t = dd;
  return bendAxis(d, t);
}

// Rotation taking restDir to target, then turned about the target so that restFront ends up facing frontTarget.
function aim(restDir, target, restFront, frontTarget) {
  const q1 = new Q().setFromUnitVectors(restDir, target);
  const a = perp(restFront.clone().applyQuaternion(q1), target);
  const b = perp(frontTarget.clone(), target);
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return q1;
  a.normalize(); b.normalize();
  const ang = Math.atan2(new V3().crossVectors(a, b).dot(target), a.dot(b));
  return new Q().setFromAxisAngle(target, ang).multiply(q1);
}

// ---- analysis ----------------------------------------------------------------------------------------

// Find the body parts. `root` should have no parent transform of its own (positions are taken in its frame).
// Returns null when there are no bones; kind is 'biped' | 'quadruped' | 'hand' | 'generic'.
export function analyzeSkeleton(root, kindHint = 'auto') {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const bones = [];
  root.traverse((o) => { if (o.isBone) bones.push(o); });
  if (!bones.length) return null;

  const P = new Map();
  for (const b of bones) P.set(b, new V3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(inv));
  const box = new THREE.Box3();
  root.traverse((o) => { if (o.isMesh) box.expandByObject(o); });
  box.applyMatrix4(inv);
  for (const b of bones) box.expandByPoint(P.get(b));
  const size = box.getSize(new V3());
  const H = size.y || 1, S = Math.max(size.x, size.y, size.z) || 1;
  const eps = S * 2e-3;
  const tok = new Map(bones.map((b) => [b, nameTokens(b.name)]));
  const isEndish = (b) => anyOf(tok.get(b), W_END);

  // bone children, looking through non-bone nodes and skipping zero-length duplicate leaves (FBX)
  const boneKids = (o, out = []) => {
    for (const c of o.children) { if (c.isBone) out.push(c); else boneKids(c, out); }
    return out;
  };
  const kids = new Map();
  for (const b of bones) {
    kids.set(b, boneKids(b).filter((c) => !(boneKids(c).length === 0 && P.get(c).distanceTo(P.get(b)) < eps)));
  }
  const parentOf = new Map();
  for (const b of bones) for (const c of kids.get(b)) parentOf.set(c, b);
  const descCache = new Map();
  const desc = (b) => {
    if (descCache.has(b)) return descCache.get(b);
    const out = [b];
    for (const c of kids.get(b)) out.push(...desc(c));
    descCache.set(b, out);
    return out;
  };
  const roots = bones.filter((b) => !parentOf.has(b));
  const top = roots.reduce((a, b) => (desc(b).length > desc(a).length ? b : a));
  const all = desc(top);

  const xs = all.map((b) => P.get(b).x).sort((a, b) => a - b);
  const cx = xs[xs.length >> 1];
  const centred = (b) => Math.abs(P.get(b).x - cx) < S * 0.04;

  const A = { kind: 'generic', bones, P, tip: new Map(), H, S, box, followers: [], top };
  const chainTip = (b, next) => { if (next) A.tip.set(b, P.get(next).clone()); };

  // hand-only rigs: one node with four or more finger chains and nothing else of note
  const tryHand = () => {
    const hub = all.filter((b) => kids.get(b).length >= 4).sort((a, b) => desc(b).length - desc(a).length)[0];
    if (!hub) return false;
    const hand = parseHandAt(hub);
    if (!hand || hand.fingers.length < 4) return false;
    A.kind = 'hand';
    A.hands = [hand];
    return true;
  };

  // ---- trunk: from the top bone to the head
  let head = null;
  const named = all.filter((b) => tok.get(b).includes('head') && !isEndish(b) && !sideOfTokens(tok.get(b)));
  if (named.length) head = named.reduce((a, b) => (desc(b).length > desc(a).length ? b : a));
  if (!head) {
    const c = all.filter((b) => centred(b) && !isEndish(b));
    if (c.length) head = c.reduce((a, b) => (P.get(b).y > P.get(a).y ? b : a));
  }
  if (!head) { if (kindHint === 'hand' || kindHint === 'auto') tryHand(); return finish(); }
  const trunk = [];
  for (let b = head; b; b = parentOf.get(b)) trunk.unshift(b);

  // ---- branches off the trunk
  const branches = [];
  trunk.forEach((t, ti) => {
    if (t === head) return;
    for (const c of kids.get(t)) {
      if (c === trunk[ti + 1]) continue;
      const sub = desc(c);
      const toks = sub.flatMap((b) => tok.get(b));
      const pts = sub.map((b) => P.get(b));
      const lo = Math.min(...pts.map((p) => p.y));
      const mx = pts.reduce((s, p) => s + p.x - cx, 0) / pts.length;
      const span = Math.max(...pts.map((p) => p.distanceTo(P.get(t))));
      let nl = 0, nr = 0;
      for (const b of sub) { const s = sideOfTokens(tok.get(b)); if (s === 'L') nl++; else if (s === 'R') nr++; }
      const named = nl !== nr ? (nl > nr ? 'L' : 'R') : null;
      const far = pts.reduce((a, p) => (p.distanceTo(P.get(t)) > a.distanceTo(P.get(t)) ? p : a), P.get(t));
      branches.push({
        t, ti, c, sub, toks, ground: lo < box.min.y + 0.12 * H, mx, span, named,
        side: named || (Math.abs(mx) > S * 0.005 ? (mx > 0 ? 'L' : 'R') : null),
        away: far.clone().sub(P.get(t)).dot(P.get(head).clone().sub(P.get(t))) < 0,
      });
    }
  });
  for (const br of branches) {
    const tk = br.toks;
    // a single bone is not a limb (it may be an IK foot target hanging off the root)
    if (br.span < S * 0.04 || br.sub.every(isEndish) || br.sub.length < 2) br.cls = 'other';
    else if (tk.includes('tail')) br.cls = 'tail';
    else if (anyOf(tk, W_OTHER) && !anyOf(tk, W_LEG) && !anyOf(tk, W_ARM)) br.cls = 'other';
    else if (anyOf(tk, W_LEG) && !anyOf(tk, W_ARM)) br.cls = 'leg';
    else if (anyOf(tk, W_ARM)) br.cls = 'arm';
    else if (Math.abs(br.mx) < S * 0.02) br.cls = br.away ? 'tail' : 'other';
    else br.cls = br.ground ? 'leg' : 'arm';
  }

  // one left and one right of each class (the biggest)
  const pair = (list) => {
    const out = {};
    for (const s of ['L', 'R']) {
      const c = list.filter((b) => b.side === s);
      if (c.length) out[s] = c.reduce((a, b) => (b.span > a.span ? b : a));
    }
    return out.L && out.R ? out : null;
  };
  const legs = branches.filter((b) => b.cls === 'leg');
  const arms = branches.filter((b) => b.cls === 'arm');
  let front = null, hind = null, armPair = null, legPair = null;
  const groundArms = pair(arms.filter((b) => b.ground));
  // four legs on the ground and a trunk that runs forward rather than up: an animal on all fours
  const flat = (ti) => {
    const d = P.get(head).clone().sub(P.get(trunk[ti]));
    return Math.hypot(d.x, d.z) > 0.8 * Math.abs(d.y);
  };
  if (groundArms && pair(legs) && flat(Math.min(...legs.map((b) => b.ti)))) { front = groundArms; hind = pair(legs); }
  else if (legs.length >= 4 && flat(Math.min(...legs.map((b) => b.ti)))) {
    const sorted = [...legs].sort((a, b) => a.ti - b.ti);   // nearer the trunk's start = hind
    const h = pair(sorted.slice(0, Math.ceil(sorted.length / 2))), f = pair(sorted.slice(Math.ceil(sorted.length / 2)));
    if (h && f && f.L.ti > h.L.ti) { front = f; hind = h; } else legPair = pair(legs);
  } else legPair = pair(legs);
  if (!front) armPair = pair(arms);

  let kind = front ? 'quadruped' : legPair ? 'biped' : 'generic';
  if (kindHint === 'biped' && kind === 'quadruped') { legPair = hind; armPair = front; front = hind = null; kind = 'biped'; }
  else if (kindHint === 'quadruped' && kind === 'biped' && armPair) { hind = legPair; front = armPair; legPair = armPair = null; kind = 'quadruped'; }
  else if (kindHint === 'generic') kind = 'generic';
  if (kind === 'generic') {
    if (kindHint === 'hand' || (kindHint === 'auto' && !legs.length && !arms.length)) tryHand();
    return finish();
  }
  A.kind = kind;

  // ---- trunk parts
  const lowerPair = kind === 'quadruped' ? hind : legPair;
  const upperPair = kind === 'quadruped' ? front : armPair;
  const rootTi = Math.min(lowerPair.L.ti, lowerPair.R.ti);
  const chestTi = upperPair ? Math.max(upperPair.L.ti, upperPair.R.ti) : -1;
  const headTi = trunk.length - 1;
  A.root = trunk[rootTi];
  let neckStart;
  if (chestTi > rootTi) neckStart = chestTi + 1;
  else {
    const n = trunk.findIndex((b, i) => i > rootTi && tok.get(b).includes('neck'));
    neckStart = n > 0 ? n : Math.max(rootTi + 1, headTi - 1);
  }
  A.spine = trunk.slice(rootTi + 1, neckStart);
  A.neck = trunk.slice(neckStart, headTi);
  A.head = head;
  for (let i = rootTi; i < headTi; i++) chainTip(trunk[i], trunk[i + 1]);
  const hk = kids.get(head);
  if (hk.length) {
    const top2 = hk.reduce((a, b) => (P.get(b).y > P.get(a).y ? b : a));
    A.tip.set(head, P.get(top2).clone());
  }
  A.jaw = hk.find((b) => anyOf(tok.get(b), ['jaw', 'mouth', 'chin', 'mandible'])) || null;
  if (A.jaw) {
    const jk = kids.get(A.jaw);
    if (jk.length) chainTip(A.jaw, jk[0]);
  }

  // tail: the biggest tail branch, along its main path
  const tails = branches.filter((b) => b.cls === 'tail');
  A.tail = [];
  if (tails.length) {
    const tb = tails.reduce((a, b) => (b.span > a.span ? b : a));
    A.tail = mainPath(tb.c).filter((b) => !isEndish(b));
  }

  // ---- limbs
  const limbSet = (pairs, isArm) => {
    if (!pairs) return null;
    const out = {};
    for (const s of ['L', 'R']) out[s] = parseLimb(pairs[s].c, isArm, s);
    return out.L && out.R ? out : null;
  };
  if (kind === 'biped') {
    A.legs = limbSet(legPair, false);
    A.arms = limbSet(armPair, true);
    if (!A.legs) { A.kind = 'generic'; return finish(); }
  } else {
    A.front = limbSet(front, false);
    A.hind = limbSet(hind, false);
    if (!A.front || !A.hind) { A.kind = 'generic'; return finish(); }
  }

  // IK-style feet that hang off the root instead of the leg: they follow the leg's last bone
  const legsOf = A.legs || A.hind;
  for (const br of branches) {
    if (br.cls !== 'other' || !br.named || !anyOf(br.toks, ['foot', 'ankle', 'toe', 'heel'])) continue;
    const leg = legsOf[br.named];
    const anchor = leg && (leg.end || leg.meta || leg.lower);
    if (anchor && !anchor.children.includes(br.c)) A.followers.push({ bone: br.c, anchor });
  }

  // which way the model faces (it is turned to face +Z by the caller)
  A.facing = facing();
  return finish();

  // ---- helpers (hoisted) ----

  function finish() {
    A.facing = A.facing || 0;
    return A;
  }

  function mainPath(c) {
    const path = [c];
    const from = P.get(c);
    const reach = (x) => Math.max(...desc(x).map((y) => P.get(y).distanceTo(from)));
    for (let b = c; ;) {
      const k = kids.get(b);
      if (!k.length) break;
      if (k.length >= 3) { path.branchEnd = true; break; }
      b = k.reduce((a, x) => (reach(x) > reach(a) ? x : a));
      path.push(b);
    }
    path.forEach((b, i) => chainTip(b, path[i + 1]));
    return path;
  }

  function parseLimb(c, isArm, side) {
    const path = mainPath(c);
    const n = path.length;
    const len = path.map((b, i) => (i < n - 1 ? P.get(path[i + 1]).distanceTo(P.get(b)) : -1));
    let cluster = false, hand = null;
    const last = path[n - 1];
    if (path.branchEnd) {
      const kk = kids.get(last);
      const cen = kk.reduce((s, x) => s.add(P.get(x)), new V3()).multiplyScalar(1 / kk.length);
      const spread = Math.max(...kk.map((x) => P.get(x).distanceTo(cen)));
      const d = cen.distanceTo(P.get(last));
      A.tip.set(last, cen.clone());
      cluster = spread < 0.35 * d;
      // fingers fanning out from the last bone: it is the hand; all starting at one point: it is the forearm
      if (cluster) len[n - 1] = d;
      hand = parseHandAt(last, side, cluster);
    }
    // Blender ".001" continuation bones are one segment with the bone before them
    const segs = [];
    path.forEach((b, i) => {
      if (i > 0 && stripDup(b.name) && stripDup(b.name) === stripDup(path[i - 1].name)) { segs[segs.length - 1].len += Math.max(0, len[i]); return; }
      segs.push({ b, len: len[i], dy: i < n - 1 ? Math.abs(P.get(path[i + 1]).y - P.get(b).y) : 0 });
    });
    const maxLen = Math.max(...segs.map((s) => s.len));
    if (!(maxLen > 0)) return null;
    let longs = segs.filter((s, i) => s.len >= 0.4 * maxLen && !(i === 0 && anyOf(tok.get(s.b), W_GIRDLE) && segs.length > 2));
    const maxLongs = isArm ? 2 : 3;
    while (longs.length > maxLongs) longs = longs.slice(1);
    // a third long segment of a leg is a digitigrade metatarsal only if it runs down; a flat one is the foot
    if (!isArm && longs.length === 3 && longs[2].dy < 0.6 * longs[2].len) longs = longs.slice(0, 2);
    if (!longs.length) return null;
    const L = { girdle: null, upper: longs[0].b, lower: longs[1] ? longs[1].b : null, meta: longs[2] ? longs[2].b : null, end: null, toe: null, hand, path };
    const fi = segs.indexOf(longs[0]);
    if (fi > 0) L.girdle = segs[fi - 1].b;
    let k = segs.indexOf(longs[longs.length - 1]) + 1;
    if (!L.lower && k === segs.length - 1 && segs[k].len < 0) { L.lower = segs[k].b; k++; }   // IK rigs: the lower leg is a leaf
    const rest = segs.slice(k).map((s) => s.b).filter((b) => !isEndish(b));
    if (!cluster) { L.end = rest[0] || null; L.toe = rest[1] || null; }
    if (hand && !cluster) hand.end = L.end || last;
    return L;
  }

  // A hand (or paw) at bone `hub`: finger chains, which one is the thumb, and which way the palm faces.
  function parseHandAt(hub, side = null, cluster = false) {
    const fk = kids.get(hub);
    if (fk.length < 2) return null;
    const fingers = fk.map((c) => {
      const chain = [];
      for (let b = c; b && chain.length < 5; b = kids.get(b).length ? kids.get(b).reduce((a, x) => (desc(x).length > desc(a).length ? x : a)) : null) chain.push(b);
      chain.forEach((b, i) => chainTip(b, chain[i + 1]));
      const t = chain.flatMap((b) => tok.get(b));
      // a palm (metacarpal) bone at the wrist is not curled
      const skip = anyOf(tok.get(chain[0]), ['palm', 'metacarpal', 'meta', 'carpal']) ? 1 : 0;
      const bonesC = chain.slice(skip).filter((b) => !isEndish(b) || kids.get(b).length);
      const tipP = P.get(chain[chain.length - 1]);
      return { name: FINGER_NAMES.find((f) => t.includes(f)) || (t.includes('little') ? 'pinky' : null), bones: bonesC, base: P.get(chain[0]).clone(), tipP: tipP.clone() };
    }).filter((f) => f.bones.length);
    if (fingers.length < 2) return null;
    const hubP = P.get(hub);
    const fdir = (f) => f.tipP.clone().sub(f.base).normalize();
    const mean = fingers.reduce((s, f) => s.add(fdir(f)), new V3()).normalize();
    let thumb = fingers.find((f) => f.name === 'thumb');
    if (!thumb && fingers.length >= 3) {
      const t = fingers.reduce((a, f) => (fdir(f).angleTo(mean) > fdir(a).angleTo(mean) ? f : a));
      if (fdir(t).angleTo(mean) > 25 * DEG) { thumb = t; t.name = 'thumb'; }
    }
    const others = fingers.filter((f) => f !== thumb);
    // index → pinky: the pair of non-thumb fingers that are farthest apart, index nearer the thumb
    let palm = null;
    if (others.length >= 2) {
      let a = others[0], b = others[1], best = -1;
      for (const x of others) for (const y of others) { const d = x.base.distanceTo(y.base); if (d > best) { best = d; a = x; b = y; } }
      if (thumb && a.base.distanceTo(thumb.base) > b.base.distanceTo(thumb.base)) [a, b] = [b, a];
      const across = a.base.clone().sub(b.base);
      palm = new V3().crossVectors(mean, across);
      if (palm.lengthSq() > 1e-10) {
        palm.normalize();
        // the thumb sits on the palm side; without a thumb, use the side
        if (thumb) { if (thumb.tipP.clone().sub(hubP).dot(palm) < 0) palm.negate(); }
        else if (side === 'R') palm.negate();
      } else palm = null;
      // names for fingers without names: in order from the index side
      if (!others.some((f) => f.name)) {
        const ax = across.clone().normalize();
        const order = [...others].sort((x, y) => y.base.dot(ax) - x.base.dot(ax));
        const names = order.length >= 4 ? ['index', 'middle', 'ring', 'pinky'] : order.length === 3 ? ['index', 'middle', 'ring'] : ['index', 'middle'];
        order.forEach((f, i) => { f.name = names[Math.min(i, names.length - 1)]; });
      }
    }
    if (!palm) {
      palm = perp(DOWN.clone(), mean);
      if (palm.length() < 0.3) palm = perp((side === 'R' ? LEFT : RIGHT).clone(), mean);
      palm.normalize();
    }
    return { hub, fingers, palm, dir: mean, cluster };
  }

  function facing() {
    if (A.kind === 'quadruped') {
      const f = P.get(head).clone().sub(P.get(A.root)); f.y = 0;
      if (f.lengthSq() > 1e-10) return snap(Math.atan2(f.x, f.z));
    }
    const limbs = A.kind === 'quadruped' ? [A.front, A.hind] : [A.legs, A.arms];
    const pairs = branches.filter((b) => b.named && (b.cls === 'leg' || b.cls === 'arm'));
    const Ls = pairs.filter((b) => b.named === 'L'), Rs = pairs.filter((b) => b.named === 'R');
    if (Ls.length && Rs.length) {
      const avg = (list) => list.reduce((s, b) => s.add(P.get(b.c)), new V3()).multiplyScalar(1 / list.length);
      const left = avg(Ls).sub(avg(Rs)); left.y = 0;
      const f = new V3().crossVectors(left, UP);
      if (f.lengthSq() > 1e-10) return snap(Math.atan2(f.x, f.z));
    }
    // toes point forward
    const lg = limbs[0];
    if (lg && lg.L.end && lg.L.toe) {
      const f = P.get(lg.L.toe).clone().sub(P.get(lg.L.end)).add(P.get(lg.R.toe)).sub(P.get(lg.R.end)); f.y = 0;
      if (f.lengthSq() > 1e-10) return snap(Math.atan2(f.x, f.z));
    }
    return 0;
  }
}

const snap = (rad) => ((Math.round(rad / (Math.PI / 2)) * 90) % 360 + 360) % 360;

// ---- pose library (degrees) ---------------------------------------------------------------------------
//
// Biped, for each side: arm { r: raised from hanging (0) through forward/sideways (90) to up (180),
// a: direction it is raised toward (0 forward, 90 sideways, 180 back), t: turn outward, elbow: bend,
// wrist: [bend toward palm, toward thumb], curl: 0..1 or per finger, clav: [forward, shrug] };
// leg { f: swing forward from rest, o: outward, t: knee turned out, knee, hock (digitigrade legs), ankle
// (toes up), toe }. root / spine / neck / head / tail: [bend forward or down, turn left, lean right].
// Lying, kneeling and sitting need no height: the model is always stood on its lowest point.

const ARM0 = { r: 6, a: 75, t: 0, elbow: 10, wrist: [0, 0], curl: 0.2, clav: [0, 0] };
const LEG0 = { f: 0, o: 2, t: 0, knee: 2, hock: null, ankle: 0, toe: 0 };
const QLEG0 = { sw: 0, out: 0, j1: 0, j2: 0, j3: 0 };

export const BIPED_POSES = {
  stand: { arms: { r: 6, a: 80, elbow: 10 } },
  relaxed: { root: [0, 6, 3], spine: [2, -8, -4], head: [4, 10, 4], legL: { o: 4, knee: 2 }, legR: { f: 10, o: 8, t: 12, knee: 18, ankle: 4 }, armL: { r: 8, a: 70, elbow: 14 }, armR: { r: 12, a: 85, elbow: 22, curl: 0.35 } },
  walk: { spine: [4, -6, 0], head: [-2, 6, 0], legL: { f: 24, knee: 6, ankle: 6 }, legR: { f: -16, knee: 28, ankle: -14 }, armL: { r: 18, a: 185, elbow: 15 }, armR: { r: 20, a: -5, elbow: 30 } },
  run: { root: [10, 0, 0], spine: [6, -12, 0], head: [-14, 10, 0], legL: { f: 60, knee: 75, ankle: 8 }, legR: { f: -28, knee: 95, ankle: -30 }, armL: { r: 42, a: 190, elbow: 85, curl: 0.6 }, armR: { r: 50, a: -15, elbow: 100, curl: 0.6 } },
  sprint: { root: [18, 0, 0], spine: [8, -14, 0], head: [-22, 8, 0], legL: { f: 80, knee: 100, ankle: 10 }, legR: { f: -35, knee: 70, ankle: -35 }, armL: { r: 55, a: 195, elbow: 80, curl: 0.8 }, armR: { r: 70, a: -20, elbow: 95, curl: 0.8 } },
  jump: { spine: [-12, 0, 0], head: [-18, 0, 0], legs: { f: 35, knee: 75, ankle: -30 }, arms: { r: 155, a: 45, elbow: 15, curl: 0.1 } },
  hop: { spine: [6, 0, 0], legL: { f: 8, knee: 18, ankle: -20 }, legR: { f: 25, knee: 105, ankle: -25 }, armL: { r: 40, a: 70, elbow: 40 }, armR: { r: 55, a: 60, elbow: 50 } },
  squat: { spine: [35, 0, 0], head: [-28, 0, 0], legs: { f: 105, o: 22, t: 18, knee: 140, ankle: 30 }, arms: { r: 75, a: 15, elbow: 25 } },
  crouch: { spine: [28, 0, 0], head: [-22, 0, 0], legL: { f: 75, o: 10, knee: 105, ankle: 25 }, legR: { f: 45, o: 12, knee: 115, ankle: 30 }, armL: { r: 40, a: 15, elbow: 60 }, armR: { r: 55, a: 30, elbow: 70 } },
  kneelOne: { spine: [6, 0, 0], legL: { f: 88, knee: 92, ankle: 2 }, legR: { f: -4, o: 4, knee: 95, ankle: -25 }, armL: { r: 45, a: 15, elbow: 70, wrist: [20, 0] }, armR: { r: 10, a: 80, elbow: 12 } },
  kneel: { spine: [2, 0, 0], legs: { f: -2, o: 6, knee: 92, ankle: -35 }, arms: { r: 12, a: 60, elbow: 25 } },
  sitHeels: { spine: [6, 0, 0], head: [8, 0, 0], legs: { f: 78, o: 4, knee: 165, ankle: -48 }, arms: { r: 28, a: 25, elbow: 70, wrist: [10, 0] } },
  sitFloor: { spine: [12, 0, 0], head: [8, 0, 0], legs: { f: 88, o: 8, knee: 6, ankle: -12 }, arms: { r: 35, a: 165, elbow: 4, wrist: [-60, 0] } },
  crossLegged: { spine: [10, 0, 0], legs: { f: 75, o: 45, t: 55, knee: 145, ankle: -10 }, arms: { r: 30, a: 20, elbow: 60 } },
  hugKnees: { spine: [32, 0, 0], head: [10, 0, 0], legs: { f: 115, o: 6, knee: 150, ankle: 10 }, arms: { r: 55, a: 5, t: -35, elbow: 70 } },
  sitChair: { spine: [4, 0, 0], legs: { f: 90, o: 6, knee: 90 }, arms: { r: 35, a: 10, elbow: 70 } },
  lieBack: { root: [-90, 0, 0], head: [-6, 0, 0], legs: { f: 2, o: 6, knee: 6, ankle: -25 }, arms: { r: 25, a: 80, elbow: 15 } },
  lieFront: { root: [90, 0, 0], head: [-35, 20, 0], legs: { o: 6, knee: 5, ankle: -60 }, arms: { r: 130, a: 55, elbow: 115 } },
  lieSide: { root: [0, 0, 90], spine: [12, 0, 0], head: [8, 0, -10], legL: { f: 35, knee: 50 }, legR: { f: 15, knee: 30 }, armR: { r: 100, a: 0, elbow: 110 }, armL: { r: 30, a: 0, elbow: 40 } },
  crawl: { root: [90, 0, 0], head: [-45, 0, 0], legs: { f: 90, o: 4, knee: 90, ankle: -40 }, arms: { r: 90, a: 4, elbow: 4, wrist: [-75, 0] } },
  plank: { root: [75, 0, 0], head: [-15, 0, 0], legs: { ankle: 40 }, arms: { r: 75, a: 5, elbow: 0, wrist: [-75, 0] } },
  reachUp: { spine: [-8, 0, 0], head: [-25, 0, 0], legs: { ankle: -20 }, armL: { r: 170, a: 25, elbow: 4 }, armR: { r: 150, a: 40, elbow: 18 } },
  stretch: { spine: [0, 0, 22], legs: { o: 8 }, armL: { r: 165, a: 80, elbow: 5 }, armR: { r: 25, a: 80, t: -40, elbow: 30 } },
  point: { spine: [0, -8, 0], head: [0, -12, 0], armR: { r: 88, a: 8, elbow: 2, curl: { thumb: 0.8, index: 0, middle: 1, ring: 1, pinky: 1 } }, armL: { r: 8, a: 75, elbow: 12 } },
  wave: { head: [0, -8, 0], armR: { r: 92, a: 85, t: 85, elbow: 85, curl: 0.05 }, armL: { r: 8, a: 75, elbow: 12 } },
  handsOnHips: { arms: { r: 40, a: 95, t: -70, elbow: 115, wrist: [0, -20], curl: 0.4 } },
  armsCrossed: { arms: { r: 22, a: 20, t: -75, elbow: 115, curl: 0.7 } },
  think: { head: [12, 0, 6], armR: { r: 35, a: 30, t: -40, elbow: 140, wrist: [-20, 0], curl: { thumb: 0.3, index: 0.6, middle: 0.9, ring: 1, pinky: 1 } }, armL: { r: 25, a: 15, t: -70, elbow: 105, curl: 0.5 } },
  lookBack: { spine: [0, 40, 0], neck: [0, 15, 0], head: [-5, 45, 0], legR: { f: 10, knee: 12 }, armL: { r: 12, a: 120, elbow: 15 }, armR: { r: 25, a: 20, elbow: 35 } },
  turn: { spine: [0, -30, 0], head: [0, -30, 0], legL: { f: -5, knee: 10, ankle: -12 }, legR: { f: 15, o: 12, t: -20, knee: 15 }, arms: { r: 15, a: 60, elbow: 25 } },
  bow: { root: [45, 0, 0], spine: [12, 0, 0], head: [10, 0, 0], legs: { f: 45, knee: 4 }, arms: { r: 8, a: 60, elbow: 10 } },
  lunge: { spine: [-4, 0, 0], legL: { f: 85, o: 6, knee: 92, ankle: 2 }, legR: { f: -38, o: 4, knee: 12, ankle: 28 }, arms: { r: 35, a: 60, elbow: 20 } },
  punch: { spine: [6, -28, 0], head: [0, 20, 0], legL: { f: 22, knee: 25 }, legR: { f: -18, knee: 18, ankle: 15 }, armR: { r: 88, a: 0, elbow: 2, curl: 1 }, armL: { r: 45, a: 10, t: -40, elbow: 125, curl: 1 } },
  kick: { spine: [-14, 0, 0], legL: { f: -6, knee: 14, ankle: 4 }, legR: { f: 88, knee: 8, ankle: -35 }, arms: { r: 55, a: 75, elbow: 35 } },
  throw: { spine: [-6, 30, 0], head: [0, -25, 0], legL: { f: 28, knee: 18 }, legR: { f: -20, knee: 15 }, armR: { r: 100, a: 160, t: 70, elbow: 95, curl: 0.7 }, armL: { r: 80, a: 20, elbow: 25 } },
  dance: { spine: [0, 12, -12], head: [-10, 15, 10], legL: { f: 15, o: 25, knee: 30 }, legR: { f: -10, o: 10, knee: 5, ankle: -25 }, armL: { r: 140, a: 70, elbow: 50 }, armR: { r: 70, a: 110, t: 40, elbow: 60 } },
  fall: { root: [-35, 0, 15], spine: [-15, 10, 0], head: [20, 0, 0], legL: { f: 50, knee: 40 }, legR: { f: 20, knee: 60 }, arms: { r: 110, a: 80, elbow: 25 } },
};

// Quadruped legs: sw swings the leg forward (+) or back; out spreads it; j1 bends the elbow (front) or knee
// (hind), j2 the wrist (front) or hock (hind), j3 the toes. Positive bends close the joint.
export const QUAD_POSES = {
  stand: {},
  walk: { head: [4, 0, 0], tail: [8, 6, 0], frontL: { sw: 18, j1: 8 }, frontR: { sw: -14, j1: 28, j2: 45 }, hindL: { sw: -14, j1: 6 }, hindR: { sw: 16, j1: 30, j2: 25 } },
  trot: { tail: [15, 0, 0], frontL: { sw: 25, j1: 5, j2: 10 }, hindR: { sw: 22, j1: 35, j2: 30 }, frontR: { sw: -22, j1: 40, j2: 70 }, hindL: { sw: -22, j1: -5 } },
  gallopReach: { root: [-6, 0, 0], spine: [-10, 0, 0], neck: [-10, 0, 0], tail: [20, 0, 0], fronts: { sw: 50, j1: 0, j2: 10 }, hinds: { sw: -40, j1: -8, j2: -10 } },
  gallopGather: { spine: [18, 0, 0], neck: [8, 0, 0], tail: [10, 0, 0], fronts: { sw: -30, j1: 50, j2: 80 }, hinds: { sw: 45, j1: 40, j2: 35 } },
  sit: { root: [-38, 0, 0], neck: [-6, 0, 0], head: [28, 0, 0], tail: [45, 35, 0], fronts: { sw: -38 }, hinds: { sw: 70, j1: 110, j2: 100 } },
  lie: { neck: [-5, 0, 0], head: [5, 0, 0], tail: [-15, 40, 0], fronts: { sw: 80, j1: 10, j2: -20 }, hinds: { sw: 55, out: 10, j1: 130, j2: 120 } },
  lieSide: { root: [0, 0, 88], neck: [10, 0, 0], head: [0, 0, -15], tail: [-5, 20, 0], fronts: { sw: 20, j1: 25, j2: 30 }, hinds: { sw: 10, j1: 30, j2: 25 } },
  sleep: { spine: [0, 45, 0], neck: [12, 45, 0], head: [20, 30, 0], tail: [-5, 75, 0], fronts: { sw: 75, j1: 20, j2: -10 }, hinds: { sw: 55, out: 10, j1: 130, j2: 120 } },
  playBow: { root: [22, 0, 0], neck: [-25, 0, 0], head: [-15, 0, 0], tail: [30, 0, 0], fronts: { sw: 95, j1: 10, j2: -20 }, hinds: { sw: -22, j1: 10 } },
  lookBack: { spine: [0, 30, 0], neck: [-10, 70, 0], head: [10, 50, 10], tail: [5, -25, 0] },
  alert: { neck: [-22, 0, 0], head: [12, 0, 0], tail: [22, 0, 0], frontL: { sw: 6 } },
  pawLift: { head: [0, -10, 0], frontR: { sw: 30, j1: 70, j2: 90 } },
  rearUp: { root: [-50, 0, 0], neck: [-5, 0, 0], head: [35, 0, 0], tail: [55, 0, 0], hinds: { sw: 50, j1: 35, j2: 25 }, fronts: { sw: 40, j1: 80, j2: 80 } },
  stretch: { root: [14, 0, 0], spine: [-12, 0, 0], neck: [-25, 0, 0], fronts: { sw: 55, j1: -5 }, hinds: { sw: -20, j1: -5 } },
  sniff: { neck: [45, 0, 0], head: [20, 10, 0], tail: [10, 0, 0], frontL: { sw: 10, j1: 10 } },
  leap: { root: [-18, 0, 0], spine: [-8, 0, 0], tail: [10, 0, 0], fronts: { sw: 55, j1: 60, j2: 85 }, hinds: { sw: -45, j1: -10, j2: -15 } },
};

export const HAND_POSES = {
  flat: { curl: 0 },
  relaxed: { curl: { thumb: 0.2, index: 0.25, middle: 0.3, ring: 0.35, pinky: 0.4 } },
  fist: { curl: 1 },
  point: { curl: { thumb: 0.8, index: 0, middle: 1, ring: 1, pinky: 1 } },
  peace: { curl: { thumb: 0.9, index: 0, middle: 0, ring: 1, pinky: 1 } },
  thumbsUp: { curl: { thumb: 0, index: 1, middle: 1, ring: 1, pinky: 1 } },
  grip: { curl: 0.6 },
  claw: { curl: 0.45 },
  rock: { curl: { thumb: 0.8, index: 0, middle: 1, ring: 1, pinky: 0 } },
};

const POSES = { biped: BIPED_POSES, quadruped: QUAD_POSES, hand: HAND_POSES };

// ---- spec helpers ---------------------------------------------------------------------------------------

const v3 = (a) => [(a && a[0]) || 0, (a && a[1]) || 0, (a && a[2]) || 0];
const curlObj = (c, base = 0.2) => {
  if (c && typeof c === 'object') return { thumb: base * 0.6, index: base, middle: base, ring: base, pinky: base, ...c };
  const v = c ?? base;
  return { thumb: v * 0.7, index: v, middle: v, ring: v, pinky: v };
};

function fullSpec(kind, s = {}) {
  const o = { root: v3(s.root), spine: v3(s.spine), neck: v3(s.neck), head: v3(s.head), tail: v3(s.tail), jaw: s.jaw || 0 };
  if (kind === 'biped') {
    for (const side of ['L', 'R']) {
      const a = { ...ARM0, ...s.arms, ...s[`arm${side}`] };
      o[`arm${side}`] = { ...a, wrist: [...(a.wrist || [0, 0])], clav: [...(a.clav || [0, 0])], curl: curlObj(a.curl) };
      o[`leg${side}`] = { ...LEG0, ...s.legs, ...s[`leg${side}`] };
    }
  } else if (kind === 'quadruped') {
    for (const side of ['L', 'R']) {
      o[`front${side}`] = { ...QLEG0, ...s.fronts, ...s[`front${side}`] };
      o[`hind${side}`] = { ...QLEG0, ...s.hinds, ...s[`hind${side}`] };
    }
  } else if (kind === 'hand') {
    o.hand = { wrist: [0, 0], curl: curlObj(s.curl, 0) };
  }
  return o;
}

function mirrorSpec(o) {
  const m = structuredClone(o);
  for (const k of ['root', 'spine', 'neck', 'head', 'tail']) m[k] = [o[k][0], -o[k][1], -o[k][2]];
  for (const [a, b] of [['armL', 'armR'], ['legL', 'legR'], ['frontL', 'frontR'], ['hindL', 'hindR']]) {
    if (o[a]) { m[a] = structuredClone(o[b]); m[b] = structuredClone(o[a]); }
  }
  return m;
}

// natural ranges, and how much each value may wander
const RANGE = {
  arm: { r: [0, 180, 18], a: [-45, 200, 25], t: [-80, 90, 15], elbow: [0, 150, 20], w0: [-70, 70, 12], w1: [-25, 30, 8], curl: [0, 1, 0.25] },
  leg: { f: [-50, 130, 10], o: [-15, 70, 6], t: [-30, 60, 8], knee: [0, 165, 14], ankle: [-60, 40, 10] },
  qleg: { sw: [-60, 100, 10], out: [-15, 30, 4], j1: [-20, 150, 14], j2: [-30, 150, 14], j3: [-30, 90, 10] },
  spine: [[-35, 80, 7], [-60, 60, 10], [-30, 30, 5]],
  neck: [[-45, 60, 7], [-60, 60, 10], [-30, 30, 5]],
  head: [[-45, 50, 9], [-70, 70, 14], [-30, 30, 6]],
  tail: [[-60, 60, 14], [-80, 80, 20], [-40, 40, 10]],
  root: [[-180, 180, 0], [-180, 180, 0], [-180, 180, 0]],
};
const clampTo = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));

function jitter(kind, o, r, amount, k) {
  const n = (sc) => (r.next() * 2 - 1) * sc * amount * k;
  for (const key of ['spine', 'neck', 'head', 'tail']) o[key] = o[key].map((v, i) => clampTo(v + n(RANGE[key][i][2]), RANGE[key][i]));
  if (kind === 'biped') {
    for (const side of ['L', 'R']) {
      const a = o[`arm${side}`], R = RANGE.arm;
      for (const f of ['r', 'a', 't', 'elbow']) a[f] = clampTo(a[f] + n(R[f][2]), R[f]);
      a.wrist = [clampTo(a.wrist[0] + n(R.w0[2]), R.w0), clampTo(a.wrist[1] + n(R.w1[2]), R.w1)];
      for (const f of FINGER_NAMES) a.curl[f] = clampTo(a.curl[f] + n(R.curl[2]), R.curl);
      const l = o[`leg${side}`], RL = RANGE.leg;
      for (const f of ['f', 'o', 't', 'knee', 'ankle']) l[f] = clampTo(l[f] + n(RL[f][2]), RL[f]);
    }
  } else if (kind === 'quadruped') {
    for (const leg of ['frontL', 'frontR', 'hindL', 'hindR']) {
      const l = o[leg];
      for (const f of ['sw', 'out', 'j1', 'j2', 'j3']) l[f] = clampTo(l[f] + n(RANGE.qleg[f][2]), RANGE.qleg[f]);
    }
  } else if (kind === 'hand') {
    for (const f of FINGER_NAMES) o.hand.curl[f] = clampTo(o.hand.curl[f] + n(0.3), [0, 1]);
  }
  o.jaw = clampTo(o.jaw + Math.abs(n(6)), [0, 30]);
  o.root = [o.root[0], o.root[1] + n(12), o.root[2]];
  return o;
}

// A random natural pose: a pose from the library, varied a lot, with freshly chosen arm and head positions.
function randomize(kind, o, r, amount) {
  jitter(kind, o, r, amount, 2);
  const u = (lo, hi) => lo + (hi - lo) * r.next();
  if (kind === 'biped') {
    for (const side of ['L', 'R']) {
      if (!r.chance(0.5)) continue;
      const a = o[`arm${side}`];
      Object.assign(a, { r: u(0, 170), a: u(-30, 150), t: u(-40, 50), elbow: u(0, 140) });
      a.curl = curlObj(u(0, 1));
    }
  }
  if (r.chance(0.6)) o.head = [u(-25, 35), u(-60, 60), u(-15, 15)];
  return o;
}

// ---- turning a spec into bone rotations ------------------------------------------------------------------

function poseRotations(G, s) {
  const D = new Map();
  const put = (b, q) => { if (b) D.set(b, q); };
  const spread = (list, a) => { if (list && list.length) for (const b of list) put(b, eul(a.map((v) => v / list.length))); };
  if (G.kind === 'hand') {
    for (const hd of G.hands) curlFingers(D, hd, s.hand.curl);
    return D;
  }
  put(G.root, eul(s.root));
  spread(G.spine, s.spine);
  spread(G.neck, s.neck);
  put(G.head, eul(s.head));
  if (G.jaw) put(G.jaw, eul([s.jaw, 0, 0]));
  spread(G.tail, s.tail);
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1;
    const out = side === 'L' ? LEFT : RIGHT;
    if (G.kind === 'biped') {
      const A = G.arms && G.arms[side], a = s[`arm${side}`];
      if (A) {
        if (A.girdle) put(A.girdle, eul([0, -a.clav[0] * sg, a.clav[1] * sg]));
        const Hd = FWD.clone().multiplyScalar(Math.cos(a.a * DEG)).addScaledVector(out, Math.sin(a.a * DEG)).normalize();
        const d = DOWN.clone().multiplyScalar(Math.cos(a.r * DEG)).addScaledVector(Hd, Math.sin(a.r * DEG)).normalize();
        const crease = FWD.clone().applyAxisAngle(new V3().crossVectors(DOWN, Hd).normalize(), a.r * DEG);
        put(A.upper, rot(d, -sg * a.t).multiply(aim(G.dir(A.upper), d, A.crease, crease)));
        if (A.lower) put(A.lower, rot(G.axis.get(A.lower), a.elbow));
        if (A.hand) {
          const hand = A.hand;
          if (hand.end && !hand.cluster) put(hand.end, rot(hand.flexAxis, a.wrist[0]).multiply(rot(hand.palm, sg * a.wrist[1])));
          curlFingers(D, hand, a.curl);
        } else if (A.end) put(A.end, rot(G.axis.get(A.end), a.wrist[0]));
      }
      const L = G.legs[side], l = s[`leg${side}`];
      if (L) {
        let q = rot(FWD, sg * l.o).multiply(rot(LEFT, -l.f));
        const d = G.dir(L.upper).applyQuaternion(q);
        put(L.upper, rot(d, -sg * l.t).multiply(q));
        if (L.lower) put(L.lower, rot(G.axis.get(L.lower), l.knee));
        if (L.meta) put(L.meta, rot(G.axis.get(L.meta), l.hock ?? l.knee * 0.8));
        if (L.end) put(L.end, rot(G.axis.get(L.end), l.ankle));
        if (L.toe) put(L.toe, rot(G.axis.get(L.toe), l.toe));
      }
    } else {
      for (const part of ['front', 'hind']) {
        const L = G[part][side], l = s[`${part}${side}`];
        put(L.upper, rot(FWD, sg * l.out).multiply(rot(LEFT, -l.sw)));
        if (L.lower) put(L.lower, rot(G.axis.get(L.lower), l.j1));
        const rest = [L.meta, L.end, L.toe].filter(Boolean);
        if (rest[0]) put(rest[0], rot(G.axis.get(rest[0]), l.j2));
        if (rest[1]) put(rest[1], rot(G.axis.get(rest[1]), l.j3));
      }
    }
  }
  return D;
}

const CURL_MAX = [70, 95, 70, 40], THUMB_MAX = [30, 45, 50, 30];
function curlFingers(D, hand, curl) {
  for (const f of hand.fingers) {
    const c = curl[f.name || 'middle'] ?? 0;
    const max = f.name === 'thumb' ? THUMB_MAX : CURL_MAX;
    f.bones.forEach((b, i) => { if (i < max.length && f.axes[i]) D.set(b, rot(f.axes[i], c * max[i])); });
  }
}

// ---- the rig ------------------------------------------------------------------------------------------

const FULL = { x: [-180, 180], y: [-180, 180], z: [-180, 180] };
const GROUP_ORDER = ['Body', 'Left arm', 'Right arm', 'Left hand', 'Right hand', 'Left leg', 'Right leg', 'Front left leg', 'Front right leg', 'Hind left leg', 'Hind right leg', 'Tail', 'Fingers', 'Other bones'];

// Build a Rig over every bone of an imported model (after it was turned to face +Z), with poses for the
// kind of body found and samples of the file's animation clips.
export function buildRig(root, A, clips = []) {
  const bones = [];
  root.traverse((o) => { if (o.isBone) bones.push(o); });
  if (!bones.length) return null;
  root.updateMatrixWorld(true);
  const rq = root.getWorldQuaternion(new Q()).invert();
  const inv = root.matrixWorld.clone().invert();
  const P = new Map(bones.map((b) => [b, new V3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(inv)]));
  const kind = A ? A.kind : 'generic';

  // body-part labels for the joint menu
  const roles = new Map();
  const mark = (b, group, label) => { if (b && !roles.has(b)) roles.set(b, { group, label }); };
  const sideName = { L: 'Left', R: 'Right' };
  if (A && kind !== 'generic') {
    mark(A.root, 'Body', 'Pelvis');
    (A.spine || []).forEach((b, i, l) => mark(b, 'Body', l.length > 1 ? `Spine ${i + 1}` : 'Spine'));
    (A.neck || []).forEach((b, i, l) => mark(b, 'Body', l.length > 1 ? `Neck ${i + 1}` : 'Neck'));
    mark(A.head, 'Body', 'Head');
    mark(A.jaw, 'Body', 'Jaw');
    (A.tail || []).forEach((b, i) => mark(b, 'Tail', `Tail ${i + 1}`));
    const limb = (L, g, names) => {
      if (!L) return;
      mark(L.girdle, g, names[0]); mark(L.upper, g, names[1]); mark(L.lower, g, names[2]);
      mark(L.meta, g, names[3]); mark(L.end, g, names[4]); mark(L.toe, g, names[5]);
    };
    const handMark = (hand, g) => {
      if (!hand) return;
      for (const f of hand.fingers) f.bones.forEach((b, i) => mark(b, g, `${(f.name || 'finger').replace(/^./, (c) => c.toUpperCase())} ${i + 1}`));
    };
    for (const s of ['L', 'R']) {
      if (kind === 'biped') {
        limb(A.arms && A.arms[s], `${sideName[s]} arm`, ['Collarbone', 'Upper arm', 'Forearm', 'Wrist', 'Hand', 'Hand 2']);
        handMark(A.arms && A.arms[s] && A.arms[s].hand, `${sideName[s]} hand`);
        limb(A.legs[s], `${sideName[s]} leg`, ['Hip', 'Thigh', 'Shin', 'Hock', 'Foot', 'Toes']);
      } else if (kind === 'quadruped') {
        limb(A.front[s], `Front ${sideName[s].toLowerCase()} leg`, ['Shoulder blade', 'Upper arm', 'Forearm', 'Front cannon', 'Front paw', 'Front toes']);
        limb(A.hind[s], `Hind ${sideName[s].toLowerCase()} leg`, ['Hip', 'Thigh', 'Shin', 'Hock', 'Hind paw', 'Hind toes']);
      }
    }
    if (kind === 'hand') handMark(A.hands[0], 'Fingers');
  }
  const followerSet = new Set((A ? A.followers : []).map((f) => f.bone));

  const rig = new Rig();
  rig.kind = kind;
  const used = new Map();
  for (const b of bones) {
    if (followerSet.has(b)) continue;
    let name = b.name || 'bone';
    const k = used.get(name) || 0;
    used.set(name, k + 1);
    if (k) name = `${name}#${k + 1}`;
    const role = roles.get(b);
    const W0 = rq.clone().multiply(b.getWorldQuaternion(new Q()));
    const j = {
      name, base: name, obj: b, limits: FULL, rand: 1,
      label: role ? `${role.label} · ${b.name}` : (b.name || name), group: role ? role.group : 'Other bones', role: !!role,
      restQuat: b.quaternion.clone(), angles: [0, 0, 0], frame: W0, frameInv: W0.clone().invert(),
    };
    b.userData.joint = j;
    rig.joints.push(j);
    rig.byName.set(name, j);
  }
  rig.joints.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));

  // IK feet follow the leg they belong to
  if (A && A.followers.length) {
    const fl = A.followers.map((f) => ({
      bone: f.bone, anchor: f.anchor,
      rel: f.anchor.matrixWorld.clone().invert().multiply(f.bone.matrixWorld),
    }));
    const m = new THREE.Matrix4();
    rig.after = () => {
      root.updateMatrixWorld(true);
      for (const f of fl) {
        m.copy(f.bone.parent.matrixWorld).invert().multiply(f.anchor.matrixWorld).multiply(f.rel);
        m.decompose(f.bone.position, f.bone.quaternion, f.bone.scale);
        f.bone.updateMatrixWorld(true);
      }
    };
  }

  // geometry of the rest pose for the pose engine
  let G = null;
  if (A && POSES[kind]) {
    const dirMap = new Map();
    const dirOf = (b) => {
      if (!b) return UP.clone();
      if (dirMap.has(b)) return dirMap.get(b).clone();
      let d = null;
      const tip = A.tip.get(b);
      if (tip) {
        const t = tip.clone().sub(P.get(b));
        if (t.lengthSq() > 1e-12) d = t.normalize();
      }
      if (!d) d = b.parent && b.parent.isBone && b.parent !== b ? dirOf(b.parent) : UP.clone();
      dirMap.set(b, d);
      return d.clone();
    };
    G = { kind, root: A.root, spine: A.spine, neck: A.neck, head: A.head, jaw: A.jaw, tail: A.tail, dir: dirOf, axis: new Map() };
    const ax = (b, pd, def) => { if (b) G.axis.set(b, flexAxis(pd, dirOf(b), def)); };
    const handGeo = (hand) => {
      if (!hand) return;
      const hd = hand.end ? dirOf(hand.end) : hand.dir.clone();
      hand.flexAxis = bendAxis(hd, hand.palm);
      for (const f of hand.fingers) f.axes = f.bones.map((b) => bendAxis(dirOf(b), hand.palm));
    };
    if (kind === 'biped') {
      G.arms = A.arms; G.legs = A.legs;
      for (const s of ['L', 'R']) {
        const a = A.arms && A.arms[s];
        if (a) {
          const ud = dirOf(a.upper);
          a.crease = perp(FWD.clone(), ud);
          if (a.crease.length() < 0.3) a.crease = perp(UP.clone(), ud);
          a.crease.normalize();
          ax(a.lower, ud, a.crease);
          ax(a.end, a.lower ? dirOf(a.lower) : ud, UP);
          handGeo(a.hand);
        }
        const l = A.legs[s];
        ax(l.lower, dirOf(l.upper), BACK);
        ax(l.meta, dirOf(l.lower), FWD);
        ax(l.end, dirOf(l.meta || l.lower || l.upper), UP);
        ax(l.toe, dirOf(l.end), UP);
      }
    } else if (kind === 'quadruped') {
      G.front = A.front; G.hind = A.hind;
      for (const s of ['L', 'R']) {
        const f = A.front[s], h = A.hind[s];
        ax(f.lower, dirOf(f.upper), FWD);
        const fr = [f.meta, f.end, f.toe].filter(Boolean);
        ax(fr[0], dirOf(f.lower || f.upper), BACK);
        ax(fr[1], dirOf(fr[0]), FWD);
        ax(h.lower, dirOf(h.upper), BACK);
        const hr = [h.meta, h.end, h.toe].filter(Boolean);
        ax(hr[0], dirOf(h.lower || h.upper), FWD);
        ax(hr[1], dirOf(hr[0]), BACK);
      }
    } else if (kind === 'hand') {
      G.hands = A.hands;
      for (const hd of A.hands) handGeo(hd);
    }
  }

  const toAngles = (D) => {
    const out = {};
    const e = new THREE.Euler();
    for (const [b, q] of D) {
      const j = b.userData.joint;
      if (!j) continue;
      e.setFromQuaternion(q, 'XYZ');
      const a = [e.x, e.y, e.z].map((v) => Math.round(v / DEG * 10) / 10);
      if (a.some((v) => v !== 0)) out[j.name] = a;
    }
    return out;
  };
  const specPose = (spec) => toAngles(poseRotations(G, spec));

  // presets: the pose library for this kind, then the animation clips
  rig.presets = {};
  const lib = G ? POSES[kind] : {};
  for (const [name, spec] of Object.entries(lib)) rig.presets[name] = specPose(fullSpec(kind, spec));
  const clipPoses = sampleClips(root, rig, clips);
  for (const c of clipPoses) rig.presets[`${c.name} (clip)`] = c.poses[Math.floor(c.poses.length / 2)];
  rig.clipCount = clipPoses.length;

  rig.gen = (r, mode, amount) => {
    if (mode === 'rest') return {};
    const names = Object.keys(lib);
    const clipP = clipPoses.length ? (mode === 'random' ? 0.3 : 0.45) : 0;
    if (clipPoses.length && (!names.length || r.chance(clipP))) {
      const c = r.pick(clipPoses);
      return { ...r.pick(c.poses) };
    }
    if (!names.length) {
      // no body plan: small turns of every bone
      const pose = {};
      const lim = mode === 'random' ? 30 : 12;
      for (const j of rig.joints) if (j.obj.parent && j.obj.parent.isBone) pose[j.name] = [0, 1, 2].map(() => r.range(-lim, lim) * amount);
      return pose;
    }
    let spec = fullSpec(kind, lib[r.pick(names)]);
    spec = mode === 'random' ? randomize(kind, spec, r, amount) : jitter(kind, spec, r, amount, 1);
    if (r.chance(0.5)) spec = mirrorSpec(spec);
    return specPose(spec);
  };
  return rig;
}

// Poses from the file's animation clips, a few moments of each, as joint angles.
function sampleClips(root, rig, clips) {
  const out = [];
  const usable = (clips || []).filter((c) => c.duration > 0 && c.tracks.some((t) => /\.quaternion$/.test(t.name)));
  if (!usable.length) return out;
  const saved = [];
  root.traverse((o) => saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone(), o.morphTargetInfluences ? [...o.morphTargetInfluences] : null]));
  const mixer = new THREE.AnimationMixer(root);
  const e = new THREE.Euler(), q = new Q();
  for (const clip of usable) {
    const act = mixer.clipAction(clip);
    act.play();
    const poses = [];
    for (let k = 0; k < 6; k++) {
      mixer.setTime(clip.duration * (k + 0.5) / 6);
      const pose = {};
      for (const j of rig.joints) {
        // angles that give this bone's current rotation (inverse of Rig.set for imported joints)
        q.copy(j.frame).multiply(j.restQuat.clone().invert()).multiply(j.obj.quaternion).multiply(j.frameInv);
        e.setFromQuaternion(q, 'XYZ');
        const a = [e.x, e.y, e.z].map((v) => Math.round(v / DEG * 10) / 10);
        if (a.some((v) => Math.abs(v) >= 0.2)) pose[j.name] = a;
      }
      poses.push(pose);
    }
    act.stop();
    mixer.uncacheAction(clip);
    out.push({ name: clip.name || `Clip ${out.length + 1}`, poses });
  }
  mixer.uncacheRoot(root);
  for (const [o, p, r, s, m] of saved) {
    o.position.copy(p); o.quaternion.copy(r); o.scale.copy(s);
    if (m) o.morphTargetInfluences.splice(0, m.length, ...m);
  }
  root.updateMatrixWorld(true);
  return out;
}
