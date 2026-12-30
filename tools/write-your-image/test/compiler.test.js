// The compiler: every library example and example program compiles; errors are clear.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, fmt } from '../../../assets/js/write-your-image/compiler.js';
import { LIB, CATEGORIES } from '../../../assets/js/write-your-image/lib.js';
import { EXAMPLES } from '../../../assets/js/write-your-image/examples.js';
import { GUIDE } from '../../../assets/js/write-your-image/docs.js';

const ok = (src, env) => {
  const r = compile(src, env);
  assert.ok(r.ok, `${src}\n→ ${JSON.stringify(r.errors)}`);
  return r;
};
const errs = (src) => compile(src).errors.map((e) => e.msg);

test('fmt writes GLSL float literals', () => {
  assert.equal(fmt(1), '1.0');
  assert.equal(fmt(-2.5), '(-2.5)');
  assert.equal(fmt(1e-20), '0.0');
  assert.equal(fmt(Infinity), '1e30');
});

test('every library function has a category, a description and a compiling example', () => {
  for (const fn of LIB.values()) {
    assert.ok(CATEGORIES.includes(fn.cat), fn.name);
    assert.ok(fn.desc && fn.example, fn.name);
    assert.ok(fn.example.includes(fn.name), `${fn.name}: its example should use it`);
    ok(fn.example, { width: 160, height: 120 });
  }
});

test('the library is big enough to be useful (noises, patterns, effects)', () => {
  for (const n of ['white-noise', 'perlin-noise', 'blue-noise', 'voronoi', 'simplex-noise', 'worley-noise', 'brick', 'grid', 'lines', 'waves', 'dots', 'blur', 'pixelate', 'image']) assert.ok(LIB.has(n), n);
});

test('example programs and guide examples compile', () => {
  for (const e of EXAMPLES) ok(e.code, { width: 800, height: 600 });
  const guide = GUIDE.map((g) => g.html()).join('').match(/data-code="([^"]*)"/g)
    .map((m) => m.slice(11, -1).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.ok(guide.length >= 4);
  for (const g of guide) ok(g);
});

test('the program from the request compiles once br2 is defined', () => {
  const src = `let bg = fill <| color RED # or {0.95, 0.05, 0.05}
let br = brick <| width 10 height 5
let br1 = brick <| 10 5
br1 = transpose <| br1
br1 = shift <| br1 0 10
let ns = perlin-noise <| scale 10 octaves 3
OUTPUT = lerp <| {br1 * br2} bg ns`;
  assert.deepEqual(errs(src), ['“br2” is not defined. Did you mean “br” or “br1”?']);
  ok(src.replace('br2', 'br'));
});

test('blur and other neighbourhood effects add passes; plain programs use one', () => {
  assert.equal(ok('OUTPUT = checker').passes.length, 1);
  const r = ok('OUTPUT = blur <| {checker <| 5} 3');
  assert.equal(r.passes.length, 3);
  assert.ok(r.passes[0].glsl.includes('void main'));
  assert.ok(r.passes[2].samplers.includes('uPass1'));
  // the same source used twice is rendered once (1 shared + 2 horizontal blur passes + the output)
  assert.equal(ok('let c = checker\nOUTPUT = {blur <| c 2} + {blur <| c 2}').passes.length, 4);
});

test('pictures and TIME are reported', () => {
  const r = ok('OUTPUT = image <| "a.png"');
  assert.deepEqual(r.images.map((x) => x.src), ['a.png']);
  assert.equal(ok('OUTPUT = waves <| phase {TIME * 10}').usesTime, true);
  assert.equal(ok('OUTPUT = waves').usesTime, false);
});

test('constant folding of numbers and colours', () => {
  const r = ok('let c = {1, 0.5, 0} * 0.5 + 0.1\nOUTPUT = c');
  assert.match(r.passes[0].glsl, /vec4\(0\.6, 0\.35, 0\.1, 1\.0\)/);
});

test('the canvas shape sets H', () => {
  assert.equal(compile('OUTPUT = fill', { width: 200, height: 100 }).H, 50);
});

test('clear errors', () => {
  assert.match(errs('OUTPUT = brick <| 1 2 3 4 5 6 7 8')[0], /brick takes 7 values/);
  assert.match(errs('OUTPUT = voronoi <| mode stripes')[0], /mode is one of: cells, borders/);
  assert.match(errs('OUTPUT = fill <| colr RED')[0], /Did you mean “color”/);
  assert.match(errs('x = 1\nOUTPUT = fill')[0], /create it with “let x = …”/);
  assert.match(errs('let a = 1\nlet a = 2\nOUTPUT = fill')[0], /already exists/);
  assert.match(errs('let fill = 1\nOUTPUT = 1')[0], /function name/);
  assert.match(errs('let a = checker')[0], /OUTPUT/);
  assert.match(errs('let OUTPUT = 1')[0], /without “let”/);
  assert.match(errs('OUTPUT = image <| 3')[0], /quotes/);
  assert.match(errs('OUTPUT = lerp <| RED BLUE {1, 2}')[0], /number/);
});

test('errors do not cascade: a broken name is not reported again', () => {
  const e = errs('let a = nosuch\nlet b = a * 2\nOUTPUT = b');
  assert.equal(e.length, 1);
});
