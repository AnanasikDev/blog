// Drawing Lab — your own model files: reading them (glTF/GLB, OBJ, FBX, STL), unpacking folders and
// archives (zip, tar, tar.gz), guessing tags from file and folder names, and preparing a loaded file for
// the viewer (turned upright and facing the front, with a rig when it has bones).
// Textures are never decoded: the app draws everything in plain clay, silhouette or depth.

import { THREE } from './geo.js';
import { analyzeSkeleton, buildRig } from './skeleton.js';
import { GLTFLoader } from '../vendor/three/addons/GLTFLoader.js';
import { FBXLoader } from '../vendor/three/addons/FBXLoader.js';
import { OBJLoader } from '../vendor/three/addons/OBJLoader.js';
import { STLLoader } from '../vendor/three/addons/STLLoader.js';
import { MeshoptDecoder } from '../vendor/three/addons/meshopt_decoder.module.js';
import { mergeVertices } from '../vendor/three/addons/BufferGeometryUtils.js';
import { clone as cloneSkinned } from '../vendor/three/addons/SkeletonUtils.js';
import { unzipSync, gunzipSync, strFromU8 } from '../vendor/three/addons/fflate.module.js';

export const MODEL_EXT = ['glb', 'gltf', 'obj', 'fbx', 'stl'];
export const ARCHIVE_EXT = ['zip', 'tar', 'tgz', 'gz'];
export const UP_AXES = ['+Y', '+Z', '-Z', '+X', '-X', '-Y'];
export const MANIFEST = 'drawlab-library.json';

export const extOf = (p) => { const m = /\.([a-z0-9]+)$/i.exec(p || ''); return m ? m[1].toLowerCase() : ''; };
const baseName = (p) => String(p).split('/').pop();
const dirOf = (p) => { const i = String(p).lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); };
const JUNK = /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;
const IMAGE = /\.(png|jpe?g|gif|bmp|tga|tiff?|webp|avif|ktx2?|dds|exr|hdr|psd)(\?|#|$)/i;
// a 1×1 white PNG, handed to loaders that insist on fetching a texture
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

// ---- reading ------------------------------------------------------------------------------------------

// Parse one model file. data: ArrayBuffer; resolve(uri) gives a URL for a file the model refers to
// (a glTF's .bin), or null. Returns { scene, clips }.
export async function parseModel(format, data, resolve = null) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(data|blob):/i.test(url)) return url;
    if (IMAGE.test(url)) return BLANK;
    return (resolve && resolve(url)) || url;
  });
  let scene, clips = [];
  if (format === 'glb' || format === 'gltf') {
    const loader = new GLTFLoader(manager);
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.register(() => ({ name: 'drawlab_no_textures', loadTexture: () => Promise.resolve(null) }));
    let json = null;
    if (format === 'gltf') json = new TextDecoder().decode(data);
    else if (data.byteLength > 20) {
      const dv = new DataView(data);
      const len = dv.getUint32(12, true);
      if (dv.getUint32(16, true) === 0x4e4f534a) json = new TextDecoder().decode(new Uint8Array(data, 20, len));
    }
    if (json) {
      const req = (JSON.parse(json).extensionsRequired || []);
      if (req.includes('KHR_draco_mesh_compression')) throw new Error('it is Draco-compressed, which this app does not read; export it again without Draco (or as OBJ/FBX)');
    }
    const g = await loader.parseAsync(format === 'gltf' ? json : data, '');
    scene = g.scene || (g.scenes && g.scenes[0]);
    clips = g.animations || [];
  } else if (format === 'fbx') {
    scene = new FBXLoader(manager).parse(data, '');
    clips = scene.animations || [];
  } else if (format === 'obj') {
    scene = new OBJLoader(manager).parse(new TextDecoder().decode(data));
  } else if (format === 'stl') {
    let geo = new STLLoader().parse(data);
    geo.deleteAttribute('normal');
    geo = mergeVertices(geo, 1e-5);
    geo.computeVertexNormals();
    scene = new THREE.Group();
    scene.add(new THREE.Mesh(geo));
  } else throw new Error(`unknown file type .${format}`);
  if (!scene) throw new Error('the file has no scene');
  tidy(scene);
  let meshes = 0;
  scene.traverse((o) => { if (o.isMesh) meshes++; });
  if (!meshes) throw new Error('no meshes in the file');
  return { scene, clips };
}

// Lights and cameras in a file would light our scene; points, lines and sprites are hidden.
function tidy(scene) {
  const drop = [];
  scene.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    else if (o.isPoints || o.isLine || o.isSprite) o.visible = false;
    else if (o.isMesh) {
      const g = o.geometry;
      if (!g.attributes.normal && g.attributes.position) g.computeVertexNormals();
    }
  });
  for (const o of drop) o.removeFromParent();
}

// ---- preparing a model for the viewer ------------------------------------------------------------------

const upQuat = (up) => {
  const e = { '+Y': [0, 0, 0], '-Y': [Math.PI, 0, 0], '+Z': [-Math.PI / 2, 0, 0], '-Z': [Math.PI / 2, 0, 0], '+X': [0, 0, Math.PI / 2], '-X': [0, 0, -Math.PI / 2] }[up] || [0, 0, 0];
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'XYZ'));
};

// A fresh copy of a parsed model, turned so that it stands on +Y and faces +Z, centred over the origin,
// with a rig when it has bones. opts: { up: '+Y'…, facing: 'auto' | degrees, kind: 'auto' | 'biped' |
// 'quadruped' | 'hand' | 'generic' | 'none' }. Returns { root, rig, analysis, turned }.
export function instantiate(asset, opts = {}) {
  const scene = cloneSkinned(asset.scene);
  scene.traverse((o) => { if (o.isMesh) { o.userData.shared = true; o.userData.tone = 0; if (o.isSkinnedMesh) o.frustumCulled = false; } });
  const orient = new THREE.Group();
  orient.add(scene);
  orient.quaternion.copy(upQuat(opts.up || '+Y'));
  const root = new THREE.Group();
  root.add(orient);
  const kind = opts.kind || 'auto';
  let analysis = kind === 'none' ? null : analyzeSkeleton(root, kind);
  let turned = 0;
  if (opts.facing !== undefined && opts.facing !== 'auto') turned = Number(opts.facing) || 0;
  else if (analysis) turned = analysis.facing || 0;
  if (turned) {
    orient.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -turned * Math.PI / 180));
    if (analysis) analysis = analyzeSkeleton(root, kind);
  }
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  orient.position.set(-c.x, 0, -c.z);
  root.updateMatrixWorld(true);
  if (analysis) analysis = analyzeSkeleton(root, kind);   // positions after centring
  const rig = analysis ? buildRig(root, analysis, asset.clips) : null;
  return { root, rig, analysis, turned };
}

// What a parsed file contains, for the library: counts, clip names and the kind of skeleton.
export function describe(asset, opts = {}) {
  let verts = 0, tris = 0, meshes = 0, bones = 0;
  asset.scene.traverse((o) => {
    if (o.isBone) bones++;
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    verts += g.attributes.position ? g.attributes.position.count : 0;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  const clips = asset.clips.filter((c) => c.duration > 0).map((c) => c.name || 'clip');
  let kind = 'none';
  if (bones) {
    const { analysis } = instantiate(asset, opts);
    kind = analysis ? analysis.kind : 'generic';
  }
  return { verts, tris: Math.round(tris), meshes, bones, clips, kind };
}

export function disposeAsset(asset) {
  asset.scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
}

// ---- collecting files -------------------------------------------------------------------------------------

// From an <input type=file> (files or a folder): [{ path, blob }]
export const fromFileList = (list) => [...list].map((f) => ({ path: f.webkitRelativePath || f.name, blob: f }));

// From a drop: files and whole folders (Firefox and Chromium both offer webkitGetAsEntry).
export async function fromDrop(dt) {
  const out = [];
  const entries = [...(dt.items || [])].map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null));
  if (!entries.some(Boolean)) return fromFileList(dt.files || []);
  const file = (e) => new Promise((res, rej) => e.file(res, rej));
  const readAll = async (dir) => {
    const r = dir.createReader();
    const all = [];
    for (;;) {
      const batch = await new Promise((res, rej) => r.readEntries(res, rej));
      if (!batch.length) break;
      all.push(...batch);
    }
    return all;
  };
  const walk = async (e, prefix) => {
    if (!e) return;
    if (e.isFile) out.push({ path: prefix + e.name, blob: await file(e) });
    else if (e.isDirectory) for (const c of await readAll(e)) await walk(c, `${prefix}${e.name}/`);
  };
  for (const e of entries) await walk(e, '');
  return out;
}

// Unpack archives (zip, tar, tar.gz) into their files; other files pass through. Returns [{ path, blob }].
export async function expandArchives(items, onProgress = () => {}) {
  const out = [];
  for (const it of items) {
    if (JUNK.test(it.path)) continue;
    const ext = extOf(it.path);
    if (!ARCHIVE_EXT.includes(ext)) { out.push(it); continue; }
    onProgress(`Unpacking ${baseName(it.path)}…`);
    const base = it.path.replace(/\.(zip|tar|tgz|tar\.gz|gz)$/i, '') + '/';
    const bytes = new Uint8Array(await it.blob.arrayBuffer());
    let files = [];
    try {
      if (ext === 'zip') files = Object.entries(unzipSync(bytes)).map(([p, d]) => [p, d]);
      else if (ext === 'tar') files = untar(bytes);
      else {
        const raw = gunzipSync(bytes);
        files = (ext === 'tgz' || /\.tar\.gz$/i.test(it.path)) ? untar(raw) : [[baseName(it.path).replace(/\.gz$/i, ''), raw]];
      }
    } catch (err) {
      out.push({ path: it.path, error: `could not unpack (${err.message || err})` });
      continue;
    }
    for (const [p, d] of files) {
      if (!d.length || p.endsWith('/') || JUNK.test(p)) continue;
      const inner = { path: base + p, blob: new Blob([d]) };
      if (ARCHIVE_EXT.includes(extOf(p)) && extOf(p) !== 'gz') out.push(...await expandArchives([inner], onProgress));
      else out.push(inner);
    }
  }
  return out;
}

function untar(b) {
  const files = [];
  const str = (o, n) => { let e = o; while (e < o + n && b[e]) e++; return strFromU8(b.subarray(o, e)); };
  let longName = null;
  for (let o = 0; o + 512 <= b.length;) {
    if (b[o] === 0) break;
    let name = str(o, 100);
    const size = parseInt(str(o + 124, 12).trim() || '0', 8) || 0;
    const type = String.fromCharCode(b[o + 156] || 48);
    const prefix = str(o + 345, 155);
    if (prefix) name = `${prefix}/${name}`;
    const data = b.subarray(o + 512, o + 512 + size);
    if (type === 'L') longName = strFromU8(data).replace(/\0+$/, '');
    else {
      if (longName) { name = longName; longName = null; }
      if (type === '0' || type === '\0' || type === '7') files.push([name, data.slice()]);
    }
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

// Group files into models: each model file plus the files it needs (a glTF's .bin buffers).
// Returns { models: [{ name, format, main, files: [{ path, blob }], dir, manifest }], skipped: [{ path, why }] }.
export async function groupModels(items) {
  const byPath = new Map(items.filter((i) => i.blob).map((i) => [i.path, i]));
  const lower = new Map([...byPath.keys()].map((p) => [p.toLowerCase(), p]));
  const find = (p) => byPath.get(p) || byPath.get(lower.get(p.toLowerCase()));
  const skipped = items.filter((i) => i.error).map((i) => ({ path: i.path, why: i.error }));

  // library exports carry their names and tags
  const manifests = [];
  for (const it of items) {
    if (it.blob && baseName(it.path) === MANIFEST) {
      try { manifests.push({ dir: dirOf(it.path), data: JSON.parse(await it.blob.text()) }); } catch { /* not ours */ }
    }
  }
  const fromManifest = (path) => {
    for (const m of manifests) {
      for (const e of (m.data.models || [])) if (m.dir + e.main === path) return e;
    }
    return null;
  };

  const models = [];
  const used = new Set();
  for (const it of items) {
    if (!it.blob) continue;
    const ext = extOf(it.path);
    if (!MODEL_EXT.includes(ext)) continue;
    const dir = dirOf(it.path);
    const files = [{ path: it.path, blob: it.blob }];
    if (ext === 'gltf') {
      let json;
      try { json = JSON.parse(await it.blob.text()); } catch { skipped.push({ path: it.path, why: 'not valid glTF JSON' }); continue; }
      let missing = null;
      for (const buf of json.buffers || []) {
        if (!buf.uri || /^data:/i.test(buf.uri)) continue;
        const p = normPath(dir + decodeURIComponent(buf.uri));
        const f = find(p);
        if (!f) { missing = buf.uri; break; }
        files.push({ path: f.path, blob: f.blob });
      }
      if (missing) { skipped.push({ path: it.path, why: `needs ${missing}, which was not among the files` }); continue; }
    }
    files.forEach((f) => used.add(f.path));
    models.push({ name: niceName(it.path), format: ext, main: it.path, files, dir, manifest: fromManifest(it.path) });
  }
  for (const it of items) {
    if (it.blob && !used.has(it.path) && !IMAGE.test(it.path) && baseName(it.path) !== MANIFEST && !/\.(mtl|bin|txt|md|json|blend\d*|max|ma|mb|c4d|spp|zip)$/i.test(it.path)) {
      skipped.push({ path: it.path, why: 'not a model file this app reads (glb, gltf, obj, fbx, stl)' });
    }
  }
  return { models, skipped };
}

function normPath(p) {
  const out = [];
  for (const s of p.split('/')) {
    if (s === '..') out.pop();
    else if (s && s !== '.') out.push(s);
  }
  return out.join('/');
}

const GENERIC = /^(scene|model|mesh|untitled|export|object|default|file|source|\d+)$/i;
export function niceName(path) {
  const parts = String(path).split('/');
  let n = parts.pop().replace(/\.[a-z0-9]+$/i, '');
  if (GENERIC.test(n) && parts.length) n = parts.pop();
  n = n.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return n || 'Model';
}

// ---- tags from names ---------------------------------------------------------------------------------------

const TAG_WORDS = {
  human: 'human humans man men woman women male female girl boy person people guy lady character char soldier knight zombie ninja warrior mannequin xbot ybot mixamo figure anatomy businessman police doctor nurse kid child baby elder worker farmer pirate wizard witch viking samurai adventurer survivor citizen athlete dancer astronaut ecorche',
  furry: 'furry anthro kemono protogen sergal fursona werewolf lycan kobold avali',
  animal: 'animal animals wolf dog puppy cat kitten fox horse pony deer stag doe cow bull calf pig sheep lamb goat bear lion tiger leopard cheetah panther jaguar lynx rabbit bunny hare mouse rat squirrel elephant giraffe zebra camel monkey ape gorilla chimp bird eagle owl crow raven parrot chicken hen duck goose swan penguin fish shark whale dolphin orca snake lizard gecko dragon dino dinosaur trex raptor frog toad turtle tortoise spider crab octopus alpaca llama donkey mule husky shiba corgi raccoon otter badger weasel ferret hyena bat kangaroo koala sloth hippo rhino moose elk bison buffalo boar beaver hedgehog',
  head: 'head heads face faces bust busts skull portrait',
  hand: 'hand hands fist finger fingers',
  paw: 'paw paws hoof hooves claw claws foot feet',
  prop: 'prop props item items tool tools weapon weapons sword axe hammer gun rifle pistol shield bow helmet lamp book books box crate barrel chest bag phone camera clock key bucket can plate knife fork spoon guitar piano violin drum ball bottle cup mug vase jar bowl teapot kettle pot pan glass candle lantern umbrella hat shoe boot',
  furniture: 'furniture chair chairs table tables desk sofa couch bed shelf shelves cabinet bench stool wardrobe drawer dresser armchair',
  vessel: 'vessel cup mug bottle vase jar bowl teapot kettle glass pot',
  vehicle: 'vehicle vehicles car cars truck bus van bike bicycle motorcycle motorbike scooter tractor tank train tram plane airplane aircraft jet helicopter boat ship yacht submarine rocket spaceship spacecraft taxi jeep kart wagon cart',
  architecture: 'architecture house houses building buildings tower castle church temple cathedral bridge wall gate arch column pillar ruin ruins hut cabin barn shop store skyscraper lighthouse windmill fountain stairs staircase room interior',
  city: 'city town village street streets block district downtown skyline',
  nature: 'nature tree trees plant plants flower flowers bush grass rock rocks stone boulder mountain cliff log stump mushroom cactus pine oak leaf',
  primitive: 'primitive primitives cube sphere cylinder cone torus pyramid prism icosphere capsule platonic',
};
const WORD_TAGS = new Map();
for (const [tag, words] of Object.entries(TAG_WORDS)) for (const w of words.split(' ')) WORD_TAGS.set(w, [...(WORD_TAGS.get(w) || []), tag]);

export function autoTags(path) {
  const toks = String(path).replace(/\.[a-z0-9]+$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const tags = new Set();
  for (const t of toks) {
    for (const w of [t, t.replace(/s$/, ''), t.replace(/es$/, '')]) for (const tag of WORD_TAGS.get(w) || []) tags.add(tag);
  }
  if (tags.has('furry')) tags.delete('human');
  return [...tags];
}

// Tags that follow from the skeleton: what kind of body it is and that it can be posed.
export function skeletonTags(info, nameTags) {
  const t = new Set();
  if (info.bones) t.add('posable');
  const has = (x) => nameTags.includes(x);
  if (info.kind === 'biped') {
    t.add('full body');
    if (!has('animal') && !has('furry') && !has('human')) t.add('human');
  } else if (info.kind === 'quadruped') {
    t.add('full body');
    if (!has('furry') && !has('human')) t.add('animal');
  } else if (info.kind === 'hand' && !has('paw')) t.add('hand');
  return [...t];
}
