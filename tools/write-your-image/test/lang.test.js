// Tokenizer, parser and the editor scanner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, parse, scan, currentParam, nearNames } from '../../../assets/js/write-your-image/lang.js';
import { LIB, CONST_NAMES } from '../../../assets/js/write-your-image/lib.js';

const types = (src) => tokenize(src).tokens.map((t) => t.t);

test('tokens: comments, hex colours, names with dashes, pipes', () => {
  const { tokens, errors } = tokenize('let ns = perlin-noise <| scale 10 # note\nOUTPUT = #f80');
  assert.deepEqual(errors, []);
  assert.deepEqual(tokens.map((t) => t.t), ['id', 'id', '=', 'id', 'pipe', 'id', 'num', 'comment', 'nl', 'id', '=', 'hex', 'eof']);
  assert.equal(tokens[3].v, 'perlin-noise');
  assert.deepEqual(tokens[11].v.map((x) => +x.toFixed(3)), [1, 0.533, 0]);
});

test('tokens: "#" followed by a non-colour is a comment; a-b is one name, a - b is a sum', () => {
  assert.deepEqual(types('# abc'), ['comment', 'eof']);
  assert.deepEqual(types('x #12345'), ['id', 'comment', 'eof']);
  assert.deepEqual(types('a-b'), ['id', 'eof']);
  assert.deepEqual(types('a - b'), ['id', '-', 'id', 'eof']);
  assert.deepEqual(types('a-1'), ['id', '-', 'num', 'eof']);
});

test('tokens: newlines inside braces do not end the statement', () => {
  assert.deepEqual(types('{1,\n2}\n'), ['{', 'num', ',', 'num', '}', 'nl', 'eof']);
});

test('tokens: errors for bad characters, unclosed text and 2x', () => {
  assert.equal(tokenize('a @ b').errors.length, 1);
  assert.match(tokenize('"abc').errors[0].msg, /closing/);
  assert.match(tokenize('2x').errors[0].msg, /space/);
});

test('parse: statements, named and positional arguments, groups and vectors', () => {
  const { stmts, errors } = parse(tokenize('let br = brick <| width 10 5\nOUTPUT = lerp <| {br * br} {1, 0, 0} 0.5').tokens, LIB);
  assert.deepEqual(errors, []);
  assert.equal(stmts.length, 2);
  const call = stmts[0].expr;
  assert.equal(call.k, 'call');
  assert.deepEqual(call.args.map((a) => a.name || null), ['width', null]);
  const lerp = stmts[1].expr;
  assert.equal(lerp.args[0].value.k, 'bin');
  assert.equal(lerp.args[1].value.k, 'vec');
});

test('parse: a parameter name followed by a minus is a value, not a name', () => {
  const { stmts } = parse(tokenize('OUTPUT = shift <| x -5').tokens, LIB);
  // "x" is the image argument "X"? no: it is the param name only when a value follows without "-"
  assert.equal(stmts[0].expr.args[0].name, undefined);
});

test('parse: recovers after an error and reports a typo in a function name', () => {
  const { stmts, errors } = parse(tokenize('let a = = 3\nOUTPUT = blurr <| a 2\nlet b = 1').tokens, LIB);
  assert.equal(errors.length, 2);
  assert.match(errors[1].msg, /“blurr” is not a function\. Did you mean “blur”/);
  assert.equal(stmts.length, 1);
});

test('nearNames finds close names', () => {
  assert.deepEqual(nearNames('perlinnoise', LIB.keys()), ['perlin-noise']);
  assert.deepEqual(nearNames('zzzz', LIB.keys()), []);
});

test('scan: highlighting classes', () => {
  const src = 'let bg = fill <| color RED # c\nOUTPUT = bg';
  const { tokens } = tokenize(src);
  const { cls } = scan(tokens, LIB, CONST_NAMES);
  const byText = Object.fromEntries(tokens.map((t, i) => [src.slice(t.s, t.e), cls[i]]));
  assert.equal(byText.let, 'kw');
  assert.equal(byText.fill, 'fn');
  assert.equal(byText.color, 'pa');
  assert.equal(byText.RED, 'co');
  assert.equal(byText['# c'], 'cm');
  assert.equal(byText.OUTPUT, 'out');
  assert.equal(cls[tokens.length - 2], 'va'); // bg used
});

test('scan: the call context at the cursor (for autocomplete and signature help)', () => {
  const src = 'let a = perlin-noise <| scale 12 ';
  const { ctx } = scan(tokenize(src).tokens, LIB, CONST_NAMES, src.length);
  assert.equal(ctx.frame.fn, 'perlin-noise');
  assert.ok(ctx.frame.used.has('scale'));
  assert.equal(currentParam(LIB.get('perlin-noise'), ctx.frame, ctx.pendingParam).n, 'octaves');
  const src2 = 'let a = perlin-noise <| style ';
  const c2 = scan(tokenize(src2).tokens, LIB, CONST_NAMES, src2.length).ctx;
  assert.equal(c2.pendingParam.n, 'style');
  const c3 = scan(tokenize('let ').tokens, LIB, CONST_NAMES, 4).ctx;
  assert.ok(c3.afterLet);
});

test('a parameter name at the end waits for a value, unless it is also your name', () => {
  assert.match(parse(tokenize('OUTPUT = perlin-noise <| style').tokens, LIB).errors[0].msg, /needs a value/);
  assert.deepEqual(parse(tokenize('let src = checker\nOUTPUT = blur <| src').tokens, LIB).errors, []);
  assert.deepEqual(parse(tokenize('let color = RED\nOUTPUT = fill <| color').tokens, LIB).errors, []);
  const src = 'let a = perlin-noise <| style ';
  assert.equal(scan(tokenize(src).tokens, LIB, CONST_NAMES, src.length).ctx.pendingParam.n, 'style');
});
