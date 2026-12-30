// Compiles a WriteYourImage program into GPU passes (GLSL ES 3.0 fragment shaders).
//
// Every image value becomes a node: a GLSL function `vec4 nID(vec2 p)` evaluated at a position p in
// canvas units. Transforms simply call their source at another position, so procedural images stay
// sharp at any resolution. Effects that look at neighbours (blur, edges, …) first "materialize" their
// source: it is rendered into a texture in an earlier pass, and the node reads that texture.
//
// compile(src, { width, height }) -> { ok, errors, warnings, passes, images, usesTime, W, H }
//   passes: [{ glsl, samplers: [names], final }]  in render order; the last one is the output
//   images: [{ index, src, s, e }]  pictures the program uses (uImg<index>, uImgSize<index>)

import { tokenize, parse, nearNames } from './lang.js';
import { LIB, COLORS, CONST_NAMES, CENTER } from './lib.js';
import { chunkCode } from './glsl.js';

const SILENT = { silent: true };

// a GLSL float literal
export function fmt(x) {
  if (!Number.isFinite(x)) return x > 0 ? '1e30' : (x < 0 ? '(-1e30)' : '0.0');
  let s = String(Math.abs(x) < 1e-12 ? 0 : x);
  if (!/[.eE]/.test(s)) s += '.0';
  return x < 0 ? '(' + s + ')' : s;
}

const vec4lit = (v) => {
  const c = v.length === 2 ? [v[0], v[1], 0, 1] : v.length === 3 ? [...v, 1] : v;
  return `vec4(${c.map(fmt).join(', ')})`;
};

const BOOL = { yes: true, true: true, on: true, no: false, false: false, off: false };

class CompileError {
  constructor(node, msg) { this.s = node ? node.s : 0; this.e = node ? Math.max(node.e, node.s + 1) : 1; this.msg = msg; }
}

class Ctx {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.U = { W: fmt(W), H: fmt(H) };
    this.nodes = [];
    this.passes = []; // { root }
    this.matCache = new Map();
    this.images = [];
    this.usesTime = false;
    this.warnings = [];
  }

  // --- nodes
  node(body, deps, extra = {}) {
    const id = this.nodes.length;
    this.nodes.push({ id, body, deps: [...deps], samplers: extra.samplers || [], chunks: extra.chunks || [], texPass: extra.texPass });
    return { k: 'img', id };
  }

  // A node whose body is written by fn(at): at.img(value) -> (q) => vec4 expr, at.num(value, q) -> float expr
  custom(fn, extra = {}) {
    const deps = new Set();
    const at = {
      img: (v) => (q = 'p') => this.imgExpr(v, q, deps),
      num: (v, q = 'p') => this.numExpr(v, q, deps),
      vec2: (v, q = 'p') => this.vec2Expr(v, q, deps),
    };
    const body = fn(at);
    return this.node(body, deps, extra);
  }

  materialize(v) {
    if (v.k !== 'img') return v;
    const n = this.nodes[v.id];
    if (n.texPass !== undefined) return v;
    if (this.matCache.has(v.id)) return this.matCache.get(v.id);
    const pass = this.passes.length;
    this.passes.push({ root: v.id });
    const t = this.node(`return texture(uPass${pass}, vec2(p.x / ${this.U.W}, 1.0 - p.y / ${this.U.H}));`, [], { samplers: ['uPass' + pass], texPass: pass });
    this.matCache.set(v.id, t);
    return t;
  }

  image(src, at) {
    if (typeof src !== 'string' || !src.trim()) throw new CompileError(at, 'image needs a name or an address in "quotes"');
    let img = this.images.find((x) => x.src === src);
    if (!img) {
      img = { index: this.images.length, src, s: at.s, e: at.e };
      this.images.push(img);
    }
    return { sampler: 'uImg' + img.index, size: 'uImgSize' + img.index };
  }

  // call a library function from inside a build step, with values for (some of) its params
  apply(name, vals, at = null) {
    const fn = LIB.get(name);
    const bound = {};
    for (const p of fn.params) bound[p.n] = vals[p.n] !== undefined ? vals[p.n] : this.defaultValue(p, bound, at, fn);
    return this.callWith(fn, bound, at);
  }

  // --- coercions to GLSL (deps collects the nodes used)
  imgExpr(v, q, deps) {
    switch (v.k) {
      case 'num': return `vec4(vec3(${fmt(v.v)}), 1.0)`;
      case 'vec': return vec4lit(v.v);
      case 'img': deps.add(v.id); return `n${v.id}(${q})`;
      default: throw new CompileError(v.node, `Expected an image or colour here, not ${describe(v)}`);
    }
  }
  numExpr(v, q, deps) {
    switch (v.k) {
      case 'num': return fmt(v.v);
      case 'img': deps.add(v.id); return `lum(n${v.id}(${q}))`;
      case 'vec': throw new CompileError(v.node, 'Expected a number here, not a colour or position');
      default: throw new CompileError(v.node, `Expected a number here, not ${describe(v)}`);
    }
  }
  vec2Expr(v, q, deps) {
    switch (v.k) {
      case 'num': return `vec2(${fmt(v.v)})`;
      case 'vec': return `vec2(${fmt(v.v[0])}, ${fmt(v.v[1])})`;
      case 'img': deps.add(v.id); return `n${v.id}(${q}).rg`;
      default: throw new CompileError(v.node, `Expected a position {x, y} here, not ${describe(v)}`);
    }
  }
  // for + - * /: numbers and 3-component colours do not touch the alpha
  arithExpr(v, deps) {
    if (v.k === 'num') return `vec4(vec3(${fmt(v.v)}), 0.0)`;
    if (v.k === 'vec') {
      if (v.v.length === 4) return vec4lit(v.v);
      const c = v.v.length === 2 ? [v.v[0], v.v[1], 0] : v.v;
      return `vec4(${c.map(fmt).join(', ')}, 0.0)`;
    }
    return this.imgExpr(v, 'p', deps);
  }

  toImage(v) {
    if (v.k === 'img') return v;
    const deps = new Set();
    return this.node(`return ${this.imgExpr(v, 'p', deps)};`, deps);
  }

  defaultValue(p, bound, at, fn) {
    const d = p.d;
    if (d === undefined) throw new CompileError(at, `${fn.name} needs “${p.n}” (${p.desc})`);
    if (d === CENTER) return { k: 'vec', v: [this.W / 2, this.H / 2] };
    if (d && d.same) return bound[d.same];
    if (Array.isArray(d)) return { k: 'vec', v: d };
    if (typeof d === 'number') return { k: 'num', v: d };
    return { k: 'lit', v: d };
  }

  // fn with every param bound to a value -> result value
  callWith(fn, bound, at) {
    const v = {};
    for (const p of fn.params) {
      let x = bound[p.n];
      if (p.t === 'enum' || p.t === 'bool' || p.t === 'str') { v[p.n] = x.k === 'lit' ? x.v : x; continue; }
      if (p.mat) x = this.materialize(x);
      v[p.n] = x;
    }
    if (fn.build) return fn.build(this, v, at);
    const deps = new Set();
    const $ = {};
    for (const p of fn.params) {
      const x = v[p.n];
      if (p.t === 'enum' || p.t === 'bool' || p.t === 'str') { $[p.n] = x; continue; }
      if (p.t === 'num') $[p.n] = (q = 'p') => this.numExpr(x, q, deps);
      else if (p.t === 'vec2') $[p.n] = (q = 'p') => this.vec2Expr(x, q, deps);
      else $[p.n] = (q = 'p') => this.imgExpr(x, q, deps);
    }
    const body = fn.glsl($, this.U);
    return this.node(body, deps, { samplers: fn.samplers, chunks: fn.chunks });
  }

  // --- GLSL for every pass
  buildPasses(outId) {
    const passes = [...this.passes, { root: outId, final: true }];
    return passes.map((ps, i) => {
      const need = new Set();
      const stack = [ps.root];
      while (stack.length) {
        const id = stack.pop();
        if (need.has(id)) continue;
        need.add(id);
        const n = this.nodes[id];
        if (n.texPass === undefined) n.deps.forEach((d) => stack.push(d));
      }
      const ids = [...need].sort((a, b) => a - b);
      const samplers = new Set();
      const chunks = new Set(['core']);
      const fns = ids.map((id) => {
        const n = this.nodes[id];
        n.samplers.forEach((s) => samplers.add(s));
        n.chunks.forEach((c) => chunks.add(c));
        return `vec4 n${id}(vec2 p) {\n  ${n.body}\n}`;
      });
      const sam = [...samplers].sort();
      const decl = sam.map((s) => `uniform sampler2D ${s};` + (s.startsWith('uImg') ? `\nuniform vec2 ${s.replace('uImg', 'uImgSize')};` : '')).join('\n');
      const glsl = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 uRes;
uniform vec2 uOffset;
uniform float uTime;
uniform float uClamp;
${decl}
out vec4 outColor;
#define PX (${this.U.W} / uRes.x)
${chunkCode([...chunks])}
${fns.join('\n')}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - (gl_FragCoord.y + uOffset.y));
  vec2 p = px / uRes * vec2(${this.U.W}, ${this.U.H});
  vec4 c = n${ps.root}(p);
  if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
  outColor = uClamp > 0.5 ? clamp(c, 0.0, 1.0) : c;
}
`;
      return { glsl, samplers: sam, final: !!ps.final, index: i };
    });
  }
}

function describe(v) {
  switch (v.k) {
    case 'str': return 'text';
    case 'lit': return `the word “${v.v}”`;
    case 'word': return `“${v.v}”`;
    case 'vec': return 'a colour';
    case 'num': return 'a number';
    default: return 'an image';
  }
}

export function compile(src, env = { width: 1024, height: 1024 }) {
  const W = 100;
  const H = 100 * (env.height / env.width);
  const lex = tokenize(src);
  const ast = parse(lex.tokens, LIB);
  const errors = [...lex.errors, ...ast.errors];
  const base = { W, H, tokens: lex.tokens, ast };
  if (errors.length) return { ok: false, errors, warnings: [], ...base };

  const c = new Ctx(W, H);
  const scope = new Map();
  const special = () => ({
    W: { k: 'num', v: W }, H: { k: 'num', v: H }, PI: { k: 'num', v: Math.PI }, TAU: { k: 'num', v: Math.PI * 2 },
    CENTER: { k: 'vec', v: [W / 2, H / 2] },
  });
  const consts = special();
  const lazyImages = {
    X: () => c.node(`return gray(p.x / ${c.U.W});`, []),
    Y: () => c.node(`return gray(p.y / ${c.U.H});`, []),
    TIME: () => { c.usesTime = true; return c.node('return gray(uTime);', []); },
  };
  const made = {};
  let output = null;

  const evalExpr = (e) => {
    switch (e.k) {
      case 'num': return { k: 'num', v: e.v, node: e };
      case 'str': return { k: 'str', v: e.v, node: e };
      case 'ref': {
        if (scope.has(e.name)) {
          const v = scope.get(e.name);
          if (v.k === 'err') throw SILENT;
          return { ...v, node: e };
        }
        if (e.name in consts) return { ...consts[e.name], node: e };
        if (e.name in COLORS) return { k: 'vec', v: COLORS[e.name], node: e };
        if (lazyImages[e.name]) {
          made[e.name] = made[e.name] || lazyImages[e.name]();
          return { ...made[e.name], node: e };
        }
        if (LIB.has(e.name)) return callExpr({ k: 'call', fn: e.name, args: [], s: e.s, e: e.e });
        if (e.name === 'OUTPUT') throw new CompileError(e, 'OUTPUT can only be set, not read');
        return { k: 'word', v: e.name, node: e };
      }
      case 'vec': {
        const items = e.items.map(evalExpr);
        if (items.length < 2 || items.length > 4) throw new CompileError(e, 'A vector has 2, 3 or 4 numbers: {x, y}, {r, g, b} or {r, g, b, a}');
        items.forEach(check);
        if (items.every((x) => x.k === 'num')) return { k: 'vec', v: items.map((x) => x.v), node: e };
        const deps = new Set();
        const parts = items.map((x) => {
          if (x.k === 'vec') throw new CompileError(x.node, 'A vector item must be a number (or a grayscale image)');
          return c.numExpr(x, 'p', deps);
        });
        while (parts.length < 3) parts.push('0.0');
        if (parts.length < 4) parts.push('1.0');
        return { ...c.node(`return vec4(${parts.join(', ')});`, deps), node: e };
      }
      case 'neg': {
        const a = check(evalExpr(e.a));
        if (a.k === 'num') return { k: 'num', v: -a.v, node: e };
        if (a.k === 'vec') return { k: 'vec', v: a.v.map((x, i) => (a.v.length === 4 && i === 3 ? x : -x)), node: e };
        const deps = new Set();
        return { ...c.node(`vec4 a = ${c.imgExpr(a, 'p', deps)};\n  return vec4(-a.rgb, a.a);`, deps), node: e };
      }
      case 'bin': {
        const a = check(evalExpr(e.a));
        const b = check(evalExpr(e.b));
        const op = e.op;
        const f = (x, y) => (op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y);
        if (a.k === 'num' && b.k === 'num') return { k: 'num', v: f(a.v, b.v), node: e };
        if ((a.k === 'num' || a.k === 'vec') && (b.k === 'num' || b.k === 'vec')) {
          const len = Math.max(a.k === 'vec' ? a.v.length : 0, b.k === 'vec' ? b.v.length : 0);
          const get = (x, i) => (x.k === 'num' ? (len === 4 && i === 3 ? null : x.v) : (x.v[i] !== undefined ? x.v[i] : (i === 3 ? null : 0)));
          const v = [];
          for (let i = 0; i < len; i++) {
            const x = get(a, i), y = get(b, i);
            v.push(len === 4 && i === 3 ? Math.max(x ?? 0, y ?? 0) : f(x, y));
          }
          return { k: 'vec', v, node: e };
        }
        const deps = new Set();
        return { ...c.node(`vec4 a = ${c.arithExpr(a, deps)};\n  vec4 b = ${c.arithExpr(b, deps)};\n  return vec4(a.rgb ${op} b.rgb, max(a.a, b.a));`, deps), node: e };
      }
      case 'call': return callExpr(e);
      default: throw new CompileError(e, 'Unexpected expression');
    }
  };

  const check = (v) => {
    if (v.k === 'word') throw new CompileError(v.node, unknownName(v.v));
    if (v.k === 'str') throw new CompileError(v.node, 'Text in quotes only goes to image');
    return v;
  };

  function unknownName(name, params = []) {
    const near = nearNames(name, new Set([...params, ...scope.keys(), ...LIB.keys(), ...CONST_NAMES]));
    return `“${name}” is not defined` + (near.length ? `. Did you mean ${near.map((n) => '“' + n + '”').join(' or ')}?` : '');
  }

  function callExpr(e) {
    const fn = LIB.get(e.fn);
    const bound = {};
    const named = e.args.filter((a) => a.name);
    const positional = e.args.filter((a) => !a.name);
    const raw = (p, a) => {
      if (p.t === 'enum') {
        const word = a.value.k === 'ref' ? a.value.name : a.value.k === 'str' ? a.value.v : null;
        if (!word || !p.opts.includes(word)) throw new CompileError(a.value, `${p.n} is one of: ${p.opts.join(', ')}`);
        return { k: 'lit', v: word };
      }
      if (p.t === 'bool') {
        if (a.value.k === 'ref' && a.value.name in BOOL) return { k: 'lit', v: BOOL[a.value.name] };
        if (a.value.k === 'num') return { k: 'lit', v: a.value.v !== 0 };
        throw new CompileError(a.value, `${p.n} is yes or no`);
      }
      if (p.t === 'str') {
        if (a.value.k !== 'str') throw new CompileError(a.value, `${p.n} is text in "quotes"`);
        return { k: 'str', v: a.value.v, node: a.value };
      }
      const v = evalExpr(a.value);
      if (v.k === 'word') throw new CompileError(a.value, unknownName(v.v, fn.params.map((x) => x.n)));
      if (v.k === 'str') throw new CompileError(a.value, `${p.n} is ${p.t === 'num' ? 'a number' : 'an image or colour'}, not text`);
      if ((p.t === 'num') && v.k === 'vec') throw new CompileError(a.value, `${p.n} is a number, not a colour or position`);
      if (p.t === 'vec2' && v.k === 'vec' && v.v.length !== 2) throw new CompileError(a.value, `${p.n} is a position {x, y}`);
      return v;
    };
    for (const a of named) {
      const p = fn.params.find((x) => x.n === a.name);
      if (bound[p.n]) throw new CompileError(a.nameTok, `${p.n} is given twice`);
      bound[p.n] = raw(p, a);
    }
    let i = 0;
    for (const a of positional) {
      while (i < fn.params.length && bound[fn.params[i].n]) i++;
      if (i >= fn.params.length) {
        throw new CompileError(a.value, `${fn.name} takes ${fn.params.length} value${fn.params.length === 1 ? '' : 's'}: ${fn.params.map((p) => p.n).join(', ')}`);
      }
      bound[fn.params[i].n] = raw(fn.params[i], a);
      i++;
    }
    for (const p of fn.params) if (!bound[p.n]) bound[p.n] = c.defaultValue(p, bound, e, fn);
    try {
      const r = c.callWith(fn, bound, e);
      return { ...r, node: e };
    } catch (err) {
      if (err instanceof CompileError && err.s === 0 && err.e === 1) throw new CompileError(e, err.msg);
      throw err;
    }
  }

  for (const st of ast.stmts) {
    try {
      if (st.kind === 'let') {
        if (st.name === 'OUTPUT') throw new CompileError(st.nameTok, 'OUTPUT is set without “let”: OUTPUT = …');
        if (LIB.has(st.name)) throw new CompileError(st.nameTok, `“${st.name}” is a function name; pick another name`);
        if (CONST_NAMES.has(st.name)) throw new CompileError(st.nameTok, `“${st.name}” is a built-in name; pick another name`);
        if (scope.has(st.name)) throw new CompileError(st.nameTok, `“${st.name}” already exists; to change it write “${st.name} = …” without let`);
      } else if (st.name !== 'OUTPUT' && !scope.has(st.name)) {
        if (LIB.has(st.name) || CONST_NAMES.has(st.name)) throw new CompileError(st.nameTok, `“${st.name}” is built in and cannot be changed`);
        throw new CompileError(st.nameTok, `“${st.name}” does not exist yet; create it with “let ${st.name} = …”`);
      }
      const v = check(evalExpr(st.expr));
      if (st.name === 'OUTPUT') output = { v, st };
      else scope.set(st.name, v);
    } catch (err) {
      if (st.kind === 'let' || st.name !== 'OUTPUT') scope.set(st.name, { k: 'err' });
      if (err === SILENT) continue;
      if (err instanceof CompileError) errors.push({ s: err.s, e: err.e, msg: err.msg });
      else errors.push({ s: st.s, e: st.e, msg: 'Internal error: ' + (err && err.message) });
    }
  }
  if (!errors.length && !output) errors.push({ s: Math.max(0, src.length - 1), e: src.length, msg: 'Nothing is drawn yet: end with OUTPUT = …' });
  if (errors.length) return { ok: false, errors, warnings: c.warnings, ...base };

  if (output.v.k === 'lit') return { ok: false, errors: [{ s: output.st.s, e: output.st.e, msg: 'OUTPUT needs an image or a colour' }], warnings: [], ...base };
  const out = c.toImage(output.v);
  const passes = c.buildPasses(out.id);
  return {
    ok: true, errors: [], warnings: c.warnings, passes, images: c.images, usesTime: c.usesTime,
    stats: { nodes: c.nodes.length, passes: passes.length }, ...base,
  };
}
