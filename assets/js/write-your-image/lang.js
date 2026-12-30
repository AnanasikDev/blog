// The WriteYourImage language: tokenizer, parser, and a scanner for the editor
// (highlighting classes and the call context at the cursor).
//
//   let bg = fill <| color RED          # a new name
//   bg = blur <| bg 2                   # a new value for an existing name
//   OUTPUT = lerp <| {a * b} bg ns      # what is drawn
//
// A call is `function <| arguments`; arguments are values separated by spaces, positional or
// named (`width 10`). Braces group an expression {a * b}; with commas they make a vector {1, 0.5, 0}.
// Newlines end a statement, except inside braces. `#` starts a comment, except #rgb / #rrggbb(aa) colours.

const isIdStart = (c) => /[A-Za-z_]/.test(c);
const isIdChar = (c) => /[A-Za-z0-9_]/.test(c);

function hexColor(h) {
  const n = (s) => parseInt(s, 16) / 255;
  if (h.length <= 4) return [...h].map((c) => n(c + c));
  return h.match(/../g).map(n);
}

export function tokenize(src) {
  const toks = [];
  const errors = [];
  let i = 0;
  let depth = 0;
  const n = src.length;
  const push = (t, s, e, v) => toks.push({ t, s, e, v });
  while (i < n) {
    const ch = src[i];
    if (ch === '\n') { if (depth === 0) push('nl', i, i + 1); i++; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
    if (ch === '#') {
      const m = /^#([0-9a-fA-F]+)/.exec(src.slice(i, i + 12));
      if (m && [3, 4, 6, 8].includes(m[1].length) && !isIdChar(src[i + m[0].length] || '') && src[i + m[0].length] !== '-') {
        push('hex', i, i + m[0].length, hexColor(m[1]));
        i += m[0].length;
        continue;
      }
      let j = src.indexOf('\n', i);
      if (j < 0) j = n;
      push('comment', i, j);
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i, i + 64));
      push('num', i, i + m[0].length, parseFloat(m[0]));
      i += m[0].length;
      if (isIdStart(src[i] || '')) {
        let j = i;
        while (j < n && isIdChar(src[j])) j++;
        errors.push({ s: i, e: j, msg: 'Put a space between a number and a name' });
      }
      continue;
    }
    if (isIdStart(ch)) {
      let j = i + 1;
      while (j < n && (isIdChar(src[j]) || (src[j] === '-' && isIdStart(src[j + 1] || '')))) j++;
      push('id', i, j, src.slice(i, j));
      i = j;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let v = '';
      while (j < n && src[j] !== '"' && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < n) { const e = src[j + 1]; v += e === 'n' ? '\n' : e; j += 2; continue; }
        v += src[j++];
      }
      if (src[j] !== '"') errors.push({ s: i, e: j, msg: 'This text is missing its closing "' });
      else j++;
      push('str', i, j, v);
      i = j;
      continue;
    }
    if (ch === '<' && src[i + 1] === '|') { push('pipe', i, i + 2); i += 2; continue; }
    if (ch === '{' || ch === '(') { depth++; push(ch, i, i + 1); i++; continue; }
    if (ch === '}' || ch === ')') { depth = Math.max(0, depth - 1); push(ch, i, i + 1); i++; continue; }
    if (',=+-*/'.includes(ch)) { push(ch, i, i + 1); i++; continue; }
    errors.push({ s: i, e: i + 1, msg: `“${ch}” has no meaning here` });
    push('bad', i, i + 1);
    i++;
  }
  push('eof', n, n);
  return { tokens: toks, errors };
}

export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

// up to three known names close to `name` (typos)
export function nearNames(name, names) {
  const lim = Math.max(1, Math.floor(name.length / 4));
  const l = name.toLowerCase();
  return [...names]
    .map((n) => [n, editDistance(n.toLowerCase(), l)])
    .filter(([, d]) => d <= lim)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3)
    .map(([n]) => n);
}

const END = new Set(['nl', 'eof', '}', ')', ',']);
const VALUE_START = new Set(['num', 'str', 'hex', 'id', '{', '(', '-']);
export const startsValue = (t) => !!t && VALUE_START.has(t.t);

const tokText = (t) => ({ nl: 'the end of the line', eof: 'the end', pipe: '<|' }[t.t] || (t.v !== undefined ? String(t.v) : t.t));

// lib: Map name -> function definition (for calls and their parameter names)
export function parse(tokens, lib) {
  const toks = tokens.filter((t) => t.t !== 'comment');
  const errors = [];
  const stmts = [];
  const declared = new Set(); // names made with let so far (a parameter name may also be one)
  let k = 0;
  const peek = (o = 0) => toks[Math.min(k + o, toks.length - 1)];
  const prev = () => toks[Math.max(k - 1, 0)];
  const next = () => toks[Math.min(k++, toks.length - 1)];
  const fail = (t, msg) => { throw { s: t.s, e: Math.max(t.e, t.s + 1), msg }; };

  while (peek().t !== 'eof') {
    if (peek().t === 'nl') { k++; continue; }
    try {
      stmts.push(statement());
      if (peek().t !== 'nl' && peek().t !== 'eof') fail(peek(), `Unexpected ${tokText(peek())}: one statement per line`);
    } catch (err) {
      if (!err || err.msg === undefined) throw err;
      errors.push(err);
      while (peek().t !== 'nl' && peek().t !== 'eof') k++;
    }
  }
  return { stmts, errors };

  function statement() {
    const start = peek();
    let t = next();
    let isLet = false;
    if (t.t === 'id' && t.v === 'let') {
      isLet = true;
      t = next();
      if (t.t !== 'id') fail(t, 'Expected a name after “let”');
    }
    if (t.t !== 'id') fail(t, 'A line is “let name = …” or “name = …”');
    const eq = next();
    if (eq.t !== '=') fail(eq.t === 'nl' || eq.t === 'eof' ? t : eq, `Expected “=” after ${t.v}`);
    if (peek().t === 'nl' || peek().t === 'eof') fail(eq, 'Expected a value after “=”');
    const expr = expression();
    if (isLet) declared.add(t.v);
    return { kind: isLet ? 'let' : 'set', name: t.v, nameTok: t, expr, s: start.s, e: prev().e };
  }

  function expression() {
    const t = peek();
    if (t.t === 'id' && peek(1).t === 'pipe') {
      if (lib.has(t.v)) return call();
      const near = nearNames(t.v, lib.keys());
      fail(t, `“${t.v}” is not a function` + (near.length ? `. Did you mean ${near.map((n) => '“' + n + '”').join(' or ')}?` : ''));
    }
    return arith();
  }

  function call() {
    const f = next();
    next(); // <|
    const fn = lib.get(f.v);
    const names = new Set(fn.params.map((p) => p.n));
    const args = [];
    for (;;) {
      const t = peek();
      if (!startsValue(t)) {
        if (t.t === 'nl' || t.t === 'eof' || t.t === '}' || t.t === ')' || t.t === ',') break;
        fail(t, `Unexpected ${tokText(t)} in the arguments of ${f.v}`);
      }
      if (t.t === 'id' && names.has(t.v) && END.has(peek(1).t) && !declared.has(t.v) && !lib.has(t.v)) fail(t, `“${t.v}” needs a value after it`);
      if (t.t === 'id' && names.has(t.v) && startsValue(peek(1)) && peek(1).t !== '-') {
        next();
        args.push({ name: t.v, nameTok: t, value: atom(), s: t.s });
      } else {
        const v = atom();
        args.push({ value: v, s: v.s });
      }
    }
    return { k: 'call', fn: f.v, fnTok: f, args, s: f.s, e: prev().e };
  }

  function arith() {
    let a = term();
    while (peek().t === '+' || peek().t === '-') {
      const op = next();
      const b = term();
      a = { k: 'bin', op: op.t, a, b, s: a.s, e: b.e };
    }
    return a;
  }
  function term() {
    let a = unary();
    while (peek().t === '*' || peek().t === '/') {
      const op = next();
      const b = unary();
      a = { k: 'bin', op: op.t, a, b, s: a.s, e: b.e };
    }
    return a;
  }
  function unary() {
    if (peek().t === '-') {
      const t = next();
      const a = unary();
      return { k: 'neg', a, s: t.s, e: a.e };
    }
    return atom();
  }

  function atom() {
    const t = next();
    switch (t.t) {
      case 'num': return { k: 'num', v: t.v, s: t.s, e: t.e };
      case 'str': return { k: 'str', v: t.v, s: t.s, e: t.e };
      case 'hex': return { k: 'vec', items: t.v.map((v) => ({ k: 'num', v, s: t.s, e: t.e })), s: t.s, e: t.e };
      case 'id':
        if (t.v === 'let') fail(t, '“let” only starts a line');
        return { k: 'ref', name: t.v, s: t.s, e: t.e };
      case '-': {
        const a = atom();
        return { k: 'neg', a, s: t.s, e: a.e };
      }
      case '{':
      case '(': {
        const close = t.t === '{' ? '}' : ')';
        if (peek().t === close) fail(peek(), 'Empty braces');
        const first = expression();
        if (t.t === '{' && peek().t === ',') {
          const items = [first];
          while (peek().t === ',') { next(); items.push(expression()); }
          const c = next();
          if (c.t !== close) fail(c, `Expected “${close}” to close the vector`);
          return { k: 'vec', items, s: t.s, e: c.e };
        }
        const c = next();
        if (c.t !== close) fail(c.t === 'eof' || c.t === 'nl' ? t : c, `Expected “${close}” to close “${t.t}”`);
        return { ...first, s: t.s, e: c.e, grouped: true };
      }
      default:
        fail(t, t.t === 'nl' || t.t === 'eof' ? 'Expected a value' : `Unexpected ${tokText(t)}`);
    }
    return null;
  }
}

// One walk over the tokens for the editor: a class per token (for highlighting), and the
// state at `at` (a character offset) for autocomplete and signature help.
// Classes: kw out fn pa en co va vd nu st hx cm op pu id bad
export function scan(tokens, lib, constNames, at = -1) {
  const cls = new Array(tokens.length);
  const declared = new Set();
  let depth = 0;
  let frames = []; // { fn, depth, pos, used:Set, tokIndex }
  let lastSig = null; // significant (non-comment) token before the current one
  let lastSigIndex = -1;
  let ctx = null;
  let pendingParam = null; // { frame, param } after a parameter name

  const nextSig = (i) => { for (let j = i + 1; j < tokens.length; j++) if (tokens[j].t !== 'comment') return tokens[j]; return tokens[tokens.length - 1]; };
  const top = () => frames[frames.length - 1];

  const snapshot = (i) => {
    const f = top() && top().depth === depth ? top() : null;
    return {
      tokenIndex: i,
      frames: frames.map((x) => ({ ...x, used: new Set(x.used) })),
      frame: f ? { ...f, used: new Set(f.used) } : null,
      pendingParam: pendingParam && f && pendingParam.frame === f ? pendingParam.param : null,
      statementStart: !lastSig || lastSig.t === 'nl',
      afterLet: !!lastSig && lastSig.t === 'id' && lastSig.v === 'let' && cls[lastSigIndex] === 'kw',
      afterEq: !!lastSig && lastSig.t === '=',
      depth,
      declared: new Set(declared),
    };
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (at >= 0 && !ctx && (t.s >= at || t.t === 'eof' || (t.e >= at && t.t === 'id'))) ctx = snapshot(i);
    let c = 'op';
    switch (t.t) {
      case 'comment': cls[i] = 'cm'; continue;
      case 'num': c = 'nu'; break;
      case 'str': c = 'st'; break;
      case 'hex': c = 'hx'; break;
      case 'bad': c = 'bad'; break;
      case 'nl': case 'eof': frames = []; depth = 0; pendingParam = null; c = ''; break;
      case '{': case '(': c = 'pu'; break;
      case '}': case ')':
        depth = Math.max(0, depth - 1);
        frames = frames.filter((f) => f.depth <= depth);
        c = 'pu';
        break;
      case 'id': {
        const nx = nextSig(i);
        const f = top() && top().depth === depth ? top() : null;
        if (t.v === 'let' && (!lastSig || lastSig.t === 'nl')) c = 'kw';
        else if (lastSig && lastSig.t === 'id' && lastSig.v === 'let' && cls[lastSigIndex] === 'kw') { c = 'vd'; declared.add(t.v); }
        else if (pendingParam && f && pendingParam.frame === f && pendingParam.param.t === 'enum' && pendingParam.param.opts.includes(t.v)) c = 'en';
        else if (pendingParam && f && pendingParam.frame === f && pendingParam.param.t === 'bool' && /^(yes|no|true|false|on|off)$/.test(t.v)) c = 'en';
        else if (t.v === 'OUTPUT') c = 'out';
        else if (f && !pendingParam && lib.get(f.fn).params.some((p) => p.n === t.v) && ((startsValue(nx) && nx.t !== '-') || (END.has(nx.t) && !declared.has(t.v) && !lib.has(t.v)))) c = 'pa';
        else if (lib.has(t.v)) c = 'fn';
        else if (constNames.has(t.v)) c = 'co';
        else if (declared.has(t.v)) c = 'va';
        else if (/^(yes|no|true|false|on|off)$/.test(t.v)) c = 'en';
        else c = 'id';
        break;
      }
      default: c = 'op';
    }
    cls[i] = c;

    // argument bookkeeping for the innermost call
    const f = top() && top().depth === depth ? top() : null;
    if (t.t === 'id' && c === 'fn' && nextSig(i).t === 'pipe') {
      if (f && pendingParam && pendingParam.frame === f) pendingParam = null;
      else if (f) f.pos++;
      frames.push({ fn: t.v, depth, pos: 0, used: new Set(), tokIndex: i });
    } else if (t.t !== 'pipe' && f) {
      if (c === 'pa') {
        const param = lib.get(f.fn).params.find((p) => p.n === t.v);
        f.used.add(t.v);
        pendingParam = { frame: f, param };
      } else if (VALUE_START.has(t.t) && !(t.t === 'num' && lastSig && lastSig.t === '-' && tokens[lastSigIndex] && cls[lastSigIndex] === 'op' && lastSigIndex === i - 1)) {
        if (pendingParam && pendingParam.frame === f) pendingParam = null;
        else f.pos++;
      }
    }
    if (t.t === '{' || t.t === '(') depth++;
    lastSig = t;
    lastSigIndex = i;
  }
  if (at >= 0 && !ctx) ctx = snapshot(tokens.length - 1);
  return { cls, ctx, declared };
}

// The parameter a call is waiting for: a named one, else the next free positional one.
export function currentParam(fnDef, frame, pendingParam) {
  if (pendingParam) return pendingParam;
  let pos = frame.pos;
  for (const p of fnDef.params) {
    if (frame.used.has(p.n)) continue;
    if (pos === 0) return p;
    pos--;
  }
  return null;
}
