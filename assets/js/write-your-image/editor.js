// The code editor: a plain <textarea> (so undo, selection, IME and screen readers work as usual)
// over a highlighted copy of the text. Adds line numbers, autocomplete, signature help, hover help
// and error underlines.

import { tokenize, scan, currentParam } from './lang.js';
import { LIB, CONSTANTS, CONST_NAMES, TYPE_NAMES, defaultText, signature } from './lib.js';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const isWordChar = (c) => /[A-Za-z0-9_-]/.test(c);
const CONST_BY_NAME = new Map(CONSTANTS.map((c) => [c.name, c]));
const KIND_LABEL = { fn: 'function', pa: 'parameter', va: 'name', co: 'constant', kw: 'keyword', en: 'option' };

export function paramLine(p) {
  const opts = p.t === 'enum' ? ` (${p.opts.join(' | ')})` : '';
  return `<b>${esc(p.n)}</b> <i>${esc(TYPE_NAMES[p.t])}${esc(opts)}</i>, default ${esc(defaultText(p))}: ${esc(p.desc)}`;
}

export function highlightHTML(src, errors = []) {
  const { tokens } = tokenize(src);
  const { cls } = scan(tokens, LIB, CONST_NAMES);
  const cuts = new Set([0, src.length]);
  tokens.forEach((t) => { cuts.add(t.s); cuts.add(t.e); });
  errors.forEach((e) => { cuts.add(Math.min(e.s, src.length)); cuts.add(Math.min(e.e, src.length)); });
  const pts = [...cuts].sort((a, b) => a - b);
  let ti = 0;
  let html = '';
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    if (a === b) continue;
    while (ti < tokens.length && tokens[ti].e <= a) ti++;
    const t = tokens[ti];
    let c = t && t.s <= a && t.e >= b ? cls[ti] : '';
    if (errors.some((e) => e.s < b && e.e > a)) c = (c ? c + ' ' : '') + 'err';
    const text = esc(src.slice(a, b));
    html += c ? `<span class="t-${c.replace(' ', ' t-')}">${text}</span>` : text;
  }
  return html;
}

export class Editor {
  constructor(root, { value = '', onChange = () => {}, onDocs = () => {} } = {}) {
    this.root = root;
    this.onChange = onChange;
    this.onDocs = onDocs;
    this.errors = [];
    root.classList.add('wyi-editor');
    root.innerHTML = `
      <div class="wyi-gutter" aria-hidden="true"><div class="wyi-lines"></div></div>
      <div class="wyi-code">
        <pre class="wyi-hl" aria-hidden="true"></pre>
        <textarea class="wyi-input" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"
          aria-label="Program" aria-autocomplete="list" aria-haspopup="listbox"></textarea>
      </div>
      <div class="wyi-pop wyi-complete" role="listbox" hidden></div>
      <div class="wyi-pop wyi-sig" hidden></div>
      <div class="wyi-pop wyi-hover" hidden></div>
      <span class="wyi-measure" aria-hidden="true">MMMMMMMMMM</span>`;
    this.ta = root.querySelector('textarea');
    this.hl = root.querySelector('.wyi-hl');
    this.lines = root.querySelector('.wyi-lines');
    this.code = root.querySelector('.wyi-code');
    this.pop = root.querySelector('.wyi-complete');
    this.sig = root.querySelector('.wyi-sig');
    this.hov = root.querySelector('.wyi-hover');
    this.measure = root.querySelector('.wyi-measure');
    this.items = [];
    this.sel = 0;
    this.ta.value = value;

    this.ta.addEventListener('input', (e) => this.onInput(e));
    this.ta.addEventListener('scroll', () => this.syncScroll());
    this.ta.addEventListener('keydown', (e) => this.onKey(e));
    this.ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== this.ta) this.closePopups(); }, 150));
    this.ta.addEventListener('click', () => { this.closeComplete(); this.updateSig(); });
    this.ta.addEventListener('keyup', (e) => { if (/^Arrow|^Home|^End|^Page/.test(e.key) && !this.isOpen()) this.updateSig(); });
    this.ta.addEventListener('mousemove', (e) => this.onHoverMove(e));
    this.ta.addEventListener('mouseleave', () => { clearTimeout(this.hoverT); this.hov.hidden = true; });
    this.pop.addEventListener('mousedown', (e) => {
      const li = e.target.closest('[data-i]');
      if (!li) return;
      e.preventDefault();
      this.sel = +li.dataset.i;
      this.accept();
    });
    new ResizeObserver(() => this.metrics()).observe(this.code);
    this.render();
  }

  get value() { return this.ta.value; }
  // replace everything as one undoable edit
  setValue(text) {
    this.ta.focus();
    this.ta.select();
    if (!document.execCommand('insertText', false, text)) { this.ta.value = text; }
    this.ta.setSelectionRange(0, 0);
    this.ta.scrollTop = 0;
    this.render();
    this.onChange(this.value);
  }
  focus() { this.ta.focus(); }
  goTo(offset, end = offset) {
    this.ta.focus();
    this.ta.setSelectionRange(offset, end);
    const { line } = this.lineCol(offset);
    const m = this.metrics();
    const y = line * m.lh;
    if (y < this.ta.scrollTop || y > this.ta.scrollTop + this.ta.clientHeight - m.lh * 2) this.ta.scrollTop = Math.max(0, y - this.ta.clientHeight / 3);
  }
  insert(text) {
    this.ta.focus();
    if (!document.execCommand('insertText', false, text)) this.ta.setRangeText(text, this.ta.selectionStart, this.ta.selectionEnd, 'end');
    this.render();
    this.onChange(this.value);
  }
  setErrors(errors) {
    this.errors = errors || [];
    this.render();
  }

  metrics() {
    const r = this.measure.getBoundingClientRect();
    const cs = getComputedStyle(this.ta);
    this.m = {
      cw: r.width / 10 || 8,
      lh: parseFloat(cs.lineHeight) || 20,
      pl: parseFloat(cs.paddingLeft) || 0,
      pt: parseFloat(cs.paddingTop) || 0,
    };
    return this.m;
  }

  lineCol(offset) {
    const before = this.ta.value.slice(0, offset);
    const line = (before.match(/\n/g) || []).length;
    return { line, col: offset - before.lastIndexOf('\n') - 1 };
  }

  // caret position relative to the editor root
  caretXY(offset) {
    const m = this.m || this.metrics();
    const { line, col } = this.lineCol(offset);
    const rr = this.root.getBoundingClientRect(), cr = this.ta.getBoundingClientRect();
    const text = this.ta.value.split('\n')[line] || '';
    const vis = text.slice(0, col).replace(/\t/g, '  ').length;
    return {
      x: cr.left - rr.left + m.pl + vis * m.cw - this.ta.scrollLeft,
      y: cr.top - rr.top + m.pt + line * m.lh - this.ta.scrollTop,
      lh: m.lh,
    };
  }

  render() {
    const v = this.ta.value;
    this.hl.innerHTML = highlightHTML(v, this.errors) + '\n ';
    const n = (v.match(/\n/g) || []).length + 1;
    const errLines = new Set(this.errors.map((e) => this.lineCol(Math.min(e.s, v.length)).line));
    let html = '';
    for (let i = 0; i < n; i++) html += `<div${errLines.has(i) ? ' class="bad"' : ''}>${i + 1}</div>`;
    this.lines.innerHTML = html;
    this.syncScroll();
  }

  syncScroll() {
    this.hl.style.transform = `translate(${-this.ta.scrollLeft}px, ${-this.ta.scrollTop}px)`;
    this.lines.style.transform = `translateY(${-this.ta.scrollTop}px)`;
    if (!this.pop.hidden) this.placePop(this.pop, this.wordStart);
    if (!this.sig.hidden) this.placeSig();
  }

  onInput(e) {
    this.render();
    this.onChange(this.value);
    const typed = e.inputType === 'insertText' && e.data;
    if (typed && isWordChar(e.data.slice(-1))) this.openComplete(false);
    else if (typed && e.data === ' ' && this.isOpen()) this.closeComplete();
    else if (this.isOpen()) this.openComplete(false);
    this.updateSig();
  }

  // ---------------------------------------------------------------- keys
  onKey(e) {
    const ta = this.ta;
    if (this.isOpen()) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.sel = (this.sel + (e.key === 'ArrowDown' ? 1 : -1) + this.items.length) % this.items.length;
        this.drawComplete();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.accept(); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.closeComplete(); return; }
      if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        this.sel = Math.max(0, Math.min(this.items.length - 1, this.sel + (e.key === 'PageDown' ? 8 : -8)));
        this.drawComplete();
        return;
      }
    }
    if (e.key === 'Escape') { if (!this.sig.hidden || !this.hov.hidden) { e.preventDefault(); this.closePopups(); } return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === ' ' || e.code === 'Space')) { e.preventDefault(); this.openComplete(true); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); this.toggleComment(); return; }
    if (e.key === 'F1') { e.preventDefault(); const w = this.wordAt(ta.selectionStart); this.onDocs(w && LIB.has(w) ? w : null); return; }
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (e.shiftKey) this.outdent();
      else if (ta.selectionStart !== ta.selectionEnd && ta.value.slice(ta.selectionStart, ta.selectionEnd).includes('\n')) this.indent();
      else this.insert('  ');
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const s = ta.selectionStart;
      const lineStart = ta.value.lastIndexOf('\n', s - 1) + 1;
      const indent = /^[ \t]*/.exec(ta.value.slice(lineStart, s))[0];
      const open = (ta.value.slice(lineStart, s).match(/[{(]/g) || []).length - (ta.value.slice(lineStart, s).match(/[})]/g) || []).length;
      this.insert('\n' + indent + (open > 0 ? '  ' : ''));
    }
  }

  selectedLines() {
    const ta = this.ta, v = ta.value;
    const a = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let b = v.indexOf('\n', Math.max(ta.selectionEnd - (ta.selectionEnd > ta.selectionStart && v[ta.selectionEnd - 1] === '\n' ? 1 : 0), a));
    if (b < 0) b = v.length;
    return { a, b, lines: v.slice(a, b).split('\n') };
  }
  replaceLines(fn) {
    const { a, b, lines } = this.selectedLines();
    const out = fn(lines).join('\n');
    this.ta.setSelectionRange(a, b);
    this.insert(out);
    this.ta.setSelectionRange(a, a + out.length);
  }
  toggleComment() {
    this.replaceLines((lines) => {
      const all = lines.filter((l) => l.trim()).every((l) => /^\s*#(?![0-9a-fA-F]{3,8}\b)/.test(l));
      return lines.map((l) => (!l.trim() ? l : all ? l.replace(/^(\s*)# ?/, '$1') : l.replace(/^(\s*)/, '$1# ')));
    });
  }
  indent() { this.replaceLines((lines) => lines.map((l) => '  ' + l)); }
  outdent() { this.replaceLines((lines) => lines.map((l) => l.replace(/^ {1,2}|^\t/, ''))); }

  wordAt(offset) {
    const v = this.ta.value;
    let a = offset, b = offset;
    while (a > 0 && isWordChar(v[a - 1])) a--;
    while (b < v.length && isWordChar(v[b])) b++;
    return v.slice(a, b) || null;
  }

  // ---------------------------------------------------------------- autocomplete
  isOpen() { return !this.pop.hidden; }

  contextAt(offset) {
    const { tokens } = tokenize(this.ta.value);
    return scan(tokens, LIB, CONST_NAMES, offset);
  }

  openComplete(explicit) {
    const ta = this.ta;
    const v = ta.value;
    const end = ta.selectionStart;
    if (ta.selectionEnd !== end) return this.closeComplete();
    let start = end;
    while (start > 0 && isWordChar(v[start - 1])) start--;
    if (start > 0 && v[start - 1] === '#') return this.closeComplete(); // a hex colour
    const lineStart = v.lastIndexOf('\n', end - 1) + 1;
    const line = v.slice(lineStart, end);
    if (/#/.test(line.replace(/#[0-9a-fA-F]{3,8}\b/g, '')) || (line.split('"').length % 2 === 0)) return this.closeComplete();
    const prefix = v.slice(start, end);
    if (!explicit && !prefix) return this.closeComplete();
    if (/^[0-9]/.test(prefix)) return this.closeComplete();
    const { ctx } = this.contextAt(start);
    const items = this.suggestions(ctx, prefix);
    if (!items.length || (items.length === 1 && items[0].label === prefix && !explicit)) return this.closeComplete();
    this.items = items;
    this.sel = 0;
    this.wordStart = start;
    this.drawComplete();
    this.pop.hidden = false;
    this.ta.setAttribute('aria-expanded', 'true');
    this.placePop(this.pop, start);
  }

  suggestions(ctx, prefix) {
    if (!ctx || ctx.afterLet) return [];
    const out = [];
    const add = (label, kind, detail, insert = label) => out.push({ label, kind, detail, insert });
    const vars = [...ctx.declared];
    if (ctx.statementStart) {
      add('let', 'kw', 'make a new name: let name = …', 'let ');
      add('OUTPUT', 'kw', 'what is drawn: OUTPUT = …', 'OUTPUT = ');
      vars.forEach((n) => add(n, 'va', 'give it a new value', n + ' = '));
    } else {
      const f = ctx.frame;
      const fnDef = f && LIB.get(f.fn);
      const want = fnDef && currentParam(fnDef, f, ctx.pendingParam);
      if (ctx.pendingParam && (ctx.pendingParam.t === 'enum' || ctx.pendingParam.t === 'bool')) {
        const opts = ctx.pendingParam.t === 'enum' ? ctx.pendingParam.opts : ['yes', 'no'];
        opts.forEach((o) => add(o, 'en', `${ctx.pendingParam.n} option`, o + ' '));
        return filter(out, prefix);
      }
      if (fnDef && !ctx.pendingParam) {
        fnDef.params.filter((p) => !f.used.has(p.n)).forEach((p) => { add(p.n, 'pa', `${TYPE_NAMES[p.t]}: ${p.desc}`, p.n + ' '); out[out.length - 1].choices = p.t === 'enum' || p.t === 'bool'; });
        if (want && (want.t === 'enum' || want.t === 'bool')) {
          (want.t === 'enum' ? want.opts : ['yes', 'no']).forEach((o) => add(o, 'en', `${want.n} option`, o + ' '));
        }
      }
      vars.forEach((n) => add(n, 'va', 'your name'));
      for (const fn of LIB.values()) add(fn.name, 'fn', fn.desc, fn.name + ' <| ');
      for (const c of CONSTANTS) add(c.name, 'co', c.desc);
    }
    return filter(out, prefix);

    function filter(list, pre) {
      const p = pre.toLowerCase();
      const seen = new Set();
      const score = (it) => {
        const l = it.label.toLowerCase();
        if (!p) return 1;
        if (l.startsWith(p)) return 3;
        if (l.split('-').some((part) => part.startsWith(p))) return 2;
        return l.includes(p) ? 1 : 0;
      };
      const order = { pa: 0, en: 0, kw: 1, va: 2, fn: 3, co: 4 };
      return list
        .map((it) => ({ ...it, score: score(it) }))
        .filter((it) => it.score > 0 && !seen.has(it.kind + it.label) && seen.add(it.kind + it.label))
        .sort((a, b) => b.score - a.score || order[a.kind] - order[b.kind] || a.label.localeCompare(b.label))
        .slice(0, 60);
    }
  }

  drawComplete() {
    this.pop.innerHTML = this.items.map((it, i) => `<div class="it${i === this.sel ? ' on' : ''}" role="option" data-i="${i}"${i === this.sel ? ' aria-selected="true"' : ''}>
      <span class="k k-${it.kind}">${KIND_LABEL[it.kind]}</span><span class="l">${esc(it.label)}</span><span class="d">${esc(it.detail || '')}</span></div>`).join('');
    const on = this.pop.querySelector('.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  accept() {
    const it = this.items[this.sel];
    if (!it) return this.closeComplete();
    const ta = this.ta;
    let end = ta.selectionStart;
    while (end < ta.value.length && isWordChar(ta.value[end])) end++;
    let ins = it.insert;
    // do not double a following space or " <| "
    const after = ta.value.slice(end, end + 4);
    if (ins.endsWith(' <| ') && after.startsWith(' <|')) ins = it.label;
    else if (ins.endsWith(' ') && after.startsWith(' ')) ins = ins.trimEnd();
    ta.setSelectionRange(this.wordStart, end);
    this.closeComplete();
    this.insert(ins);
    this.updateSig();
    if ((it.kind === 'kw' && it.label === 'OUTPUT') || it.choices) this.openComplete(true);
  }

  closeComplete() {
    this.pop.hidden = true;
    this.ta.setAttribute('aria-expanded', 'false');
  }
  closePopups() {
    this.closeComplete();
    this.sig.hidden = true;
    this.hov.hidden = true;
  }

  placePop(el, offset) {
    const c = this.caretXY(offset);
    const rw = this.root.clientWidth, rh = this.root.clientHeight;
    el.style.maxWidth = Math.max(200, rw - 16) + 'px';
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = Math.min(Math.max(4, c.x - 4), rw - w - 4);
    let y = c.y + c.lh + 2;
    if (y + h > rh - 4 && c.y - h - 2 > 0) y = c.y - h - 2;
    el.style.left = Math.max(0, x) + 'px';
    el.style.top = y + 'px';
  }

  // ---------------------------------------------------------------- signature help
  updateSig() {
    const ta = this.ta;
    const { ctx } = this.contextAt(ta.selectionStart);
    const f = ctx && ctx.frames.length ? ctx.frames[ctx.frames.length - 1] : null;
    if (!f) { this.sig.hidden = true; return; }
    const fn = LIB.get(f.fn);
    const inFrame = ctx.frame && ctx.frame.tokIndex === f.tokIndex;
    const cur = inFrame ? currentParam(fn, ctx.frame, ctx.pendingParam) : null;
    const parts = fn.params.map((p) => {
      const used = f.used.has(p.n);
      return `<span class="${p === cur ? 'cur' : ''}${used ? ' used' : ''}">${esc(p.n)}</span>`;
    });
    this.sig.innerHTML = `<div class="sig"><span class="t-fn">${esc(fn.name)}</span> <span class="t-op">&lt;|</span> ${parts.join(' ')}</div>` +
      (cur ? `<div class="pd">${paramLine(cur)}</div>` : `<div class="pd">${esc(fn.desc)}</div>`);
    this.sig.hidden = false;
    this.sigAnchor = ta.selectionStart;
    this.placeSig();
  }
  placeSig() {
    const c = this.caretXY(this.ta.selectionStart);
    const rw = this.root.clientWidth;
    const w = this.sig.offsetWidth, h = this.sig.offsetHeight;
    const above = c.y - h - 4;
    this.sig.style.left = Math.max(4, Math.min(c.x - 20, rw - w - 4)) + 'px';
    this.sig.style.top = (above > 0 && this.pop.hidden ? above : above > 0 ? above : c.y + c.lh + 4) + 'px';
  }

  // ---------------------------------------------------------------- hover help
  onHoverMove(e) {
    clearTimeout(this.hoverT);
    const x = e.clientX, y = e.clientY;
    this.hoverT = setTimeout(() => this.showHover(x, y), 450);
  }

  offsetFromPoint(cx, cy) {
    const m = this.m || this.metrics();
    const r = this.ta.getBoundingClientRect();
    const line = Math.floor((cy - r.top - m.pt + this.ta.scrollTop) / m.lh);
    const col = Math.floor((cx - r.left - m.pl + this.ta.scrollLeft) / m.cw);
    const lines = this.ta.value.split('\n');
    if (line < 0 || line >= lines.length || col < 0 || col >= lines[line].length) return -1;
    let off = 0;
    for (let i = 0; i < line; i++) off += lines[i].length + 1;
    return off + col;
  }

  showHover(cx, cy) {
    const off = this.offsetFromPoint(cx, cy);
    if (off < 0) { this.hov.hidden = true; return; }
    const html = this.hoverHTML(off);
    if (!html) { this.hov.hidden = true; return; }
    this.hov.innerHTML = html;
    this.hov.hidden = false;
    const rr = this.root.getBoundingClientRect();
    const w = this.hov.offsetWidth, h = this.hov.offsetHeight;
    const m = this.m;
    let top = cy - rr.top + m.lh;
    if (top + h > this.root.clientHeight) top = cy - rr.top - h - m.lh / 2;
    this.hov.style.left = Math.max(4, Math.min(cx - rr.left - 10, this.root.clientWidth - w - 4)) + 'px';
    this.hov.style.top = Math.max(0, top) + 'px';
  }

  hoverHTML(off) {
    const parts = [];
    const errs = this.errors.filter((er) => er.s <= off && er.e > off);
    errs.forEach((er) => parts.push(`<div class="herr">${esc(er.msg)}</div>`));
    const { tokens } = tokenize(this.ta.value);
    const i = tokens.findIndex((t) => t.s <= off && t.e > off);
    if (i >= 0) {
      const t = tokens[i];
      const { cls, ctx } = scan(tokens, LIB, CONST_NAMES, t.s);
      const c = cls[i];
      if (c === 'fn') {
        const fn = LIB.get(t.v);
        parts.push(`<div class="sig"><span class="t-fn">${esc(fn.name)}</span> <span class="t-op">&lt;|</span> ${fn.params.map((p) => esc(p.n)).join(' ')}</div><div>${esc(fn.desc)}</div>` +
          `<ul>${fn.params.map((p) => `<li>${paramLine(p)}</li>`).join('')}</ul><div class="hint">F1 or Docs for examples</div>`);
      } else if (c === 'pa' && ctx.frame) {
        const p = LIB.get(ctx.frame.fn).params.find((x) => x.n === t.v);
        if (p) parts.push(`<div>${paramLine(p)}</div>`);
      } else if (c === 'co') {
        const k = CONST_BY_NAME.get(t.v);
        parts.push(`<div><b>${esc(k.name)}</b>: ${esc(k.desc)}</div>`);
      } else if (c === 'hx') {
        parts.push(`<div>colour {${t.v.map((x) => +x.toFixed(3)).join(', ')}} <span class="swatch" style="background:rgba(${t.v.slice(0, 3).map((x) => Math.round(x * 255)).join(',')},${t.v[3] ?? 1})"></span></div>`);
      } else if (c === 'out') {
        parts.push('<div><b>OUTPUT</b>: the picture that is drawn. Set it with OUTPUT = …</div>');
      } else if (c === 'kw') {
        parts.push('<div><b>let</b> makes a new name: let name = value</div>');
      }
    }
    return parts.join('');
  }
}
