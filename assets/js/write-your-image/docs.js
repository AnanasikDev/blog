// The in-app documentation: a guide to the language, and a reference generated from the library
// with a rendered thumbnail for every example.

import { LIB, CATEGORIES, CONSTANTS, TYPE_NAMES, defaultText } from './lib.js';
import { highlightHTML } from './editor.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const code = (src) => `<pre class="wyi-code-block">${highlightHTML(src)}</pre>`;
const ex = (src, note = '') => `<div class="wyi-ex" data-code="${esc(src)}">${code(src)}<div class="wyi-ex-side"><canvas class="wyi-thumb" width="160" height="120" data-thumb="${esc(src)}"></canvas><button type="button" class="wyi-btn small" data-open>Open in editor</button></div>${note ? `<p class="note">${note}</p>` : ''}</div>`;

export const GUIDE = [
  {
    id: 'start', title: 'Getting started',
    html: () => `
<p>WriteYourImage draws a picture from a short program. Every line makes or changes a named image; the last
<code>OUTPUT = …</code> is what you see. The picture redraws on the graphics card while you type.</p>
${ex(`let bg = fill <| color #20324d
let spot = circle <| radius 30 softness 6
OUTPUT = lerp <| bg ORANGE spot`)}
<p>The canvas is <b>100 units wide</b>, whatever its size in pixels; its height in units is <code>H</code>
(100 × height / width). Positions count from the top left: <code>{0, 0}</code> is the top-left corner,
<code>{W, H}</code> the bottom right. Because programs work in units, the same program gives the same picture
at any export size, only sharper.</p>`,
  },
  {
    id: 'lines', title: 'Lines and names',
    html: () => `
<ul>
<li><code>let name = value</code> makes a new name.</li>
<li><code>name = value</code> gives an existing name a new value; the old value can be used on the right:
<code>br = shift &lt;| br 5 0</code>.</li>
<li><code>OUTPUT = value</code> sets the picture. It may appear more than once; the last one counts.</li>
<li><code>#</code> starts a comment to the end of the line, except colours like <code>#ff8800</code>.</li>
<li>One statement per line. Inside <code>{ }</code> or <code>( )</code> a statement may go on over several lines.</li>
</ul>
<p>Names are letters, digits, <code>_</code> and <code>-</code> between letters (<code>my-noise</code>). So
<code>a-b</code> is one name: write <code>a - b</code> to subtract.</p>`,
  },
  {
    id: 'calls', title: 'Calling functions',
    html: () => `
<p>A call is the function name, <code>&lt;|</code>, then its values separated by spaces. Values can be given in
order, or by name, or mixed; everything left out takes its default (see the reference).</p>
${code(`let a = brick <| 10 5                 # width 10, height 5, in order
let b = brick <| height 5 width 10    # by name, any order
let c = brick <| 10 gap 1             # mixed: width 10, gap 1`)}
<p>A value that is itself a call or a sum goes in braces: <code>blur &lt;| {perlin-noise &lt;| 8} 2</code> or
<code>lerp &lt;| {a * b} bg mix</code>. Without the braces <code>perlin-noise</code> would get the 2. A function
with no values can stand alone: <code>OUTPUT = checker</code>.</p>`,
  },
  {
    id: 'values', title: 'Values',
    html: () => `
<table class="wyi-table">
<tr><th>Kind</th><th>Written as</th></tr>
<tr><td>number</td><td><code>3</code>, <code>0.25</code>, <code>.5</code>, <code>-2</code>, <code>1e3</code>, <code>PI</code>, <code>W / 4</code></td></tr>
<tr><td>colour</td><td><code>{0.95, 0.05, 0.05}</code> (red, green, blue from 0 to 1), <code>{r, g, b, a}</code> with alpha, <code>#f22</code>, <code>#ff2222</code>, <code>#ff222280</code>, or a name like <code>RED</code></td></tr>
<tr><td>position</td><td><code>{x, y}</code> in units, or <code>CENTER</code></td></tr>
<tr><td>image</td><td>anything a function returns; <code>X</code> and <code>Y</code> (0 to 1 across and down); <code>TIME</code></td></tr>
<tr><td>word</td><td>an option: <code>mode borders</code>, <code>style ridged</code>; yes/no options take <code>yes</code> or <code>no</code></td></tr>
<tr><td>text</td><td><code>"photo.jpg"</code>, only for <code>image</code></td></tr>
</table>
<p>A number or a colour works anywhere an image is wanted: it fills the canvas.</p>`,
  },
  {
    id: 'math', title: 'Arithmetic',
    html: () => `
<p><code>+ - * /</code> work on numbers, colours and images, pixel by pixel and channel by channel, with the usual
order (<code>*</code> before <code>+</code>) and braces for grouping. A number or a three-part colour changes only
the colour, not the transparency; the result is as opaque as the more opaque side.</p>
${ex(`let n = perlin-noise <| scale 12 octaves 4
OUTPUT = n * {0.2, 0.6, 1} + {circle <| radius 20 softness 10} * 0.5`)}
<p>Use <code>lerp</code> to mix by a mask, <code>blend</code> for Photoshop-style modes, <code>over</code> to stack
transparent images, <code>min</code>/<code>max</code>/<code>power</code>/<code>remap</code> for more maths.</p>`,
  },
  {
    id: 'driven', title: 'Images as numbers',
    html: () => `
<p>Every number a function takes can also be an image: then each pixel uses the brightness of that image at
its place. This makes effects vary across the canvas.</p>
${ex(`let pic = checker <| 8
OUTPUT = blur <| pic radius {X * 3}`, 'The blur grows from left to right.')}
${ex(`let n = simplex-noise <| scale 30
OUTPUT = dots <| spacing 6 radius {1 + 2 * n}`)}`,
  },
  {
    id: 'anim', title: 'Animation',
    html: () => `
<p><code>TIME</code> is the number of seconds since the preview started. As soon as a program uses it, the
preview keeps redrawing. Use it in an <code>offset</code>, an angle, a phase…</p>
${ex(`let w = waves <| wavelength 12 phase {TIME * 90} wobble 3
OUTPUT = colorize <| w #0b132b #5bc0be`)}
<p>Export draws the moment shown in the export window, which you can choose there.</p>`,
  },
  {
    id: 'pictures', title: 'Pictures',
    html: () => `
<p><code>image &lt;| "name"</code> uses a picture. There are two kinds of names:</p>
<ul>
<li><b>A picture from your device.</b> Click <b>Images</b> and add files (or drop them on the canvas). They are
kept in this browser only (in its IndexedDB storage) and are never uploaded. Use the file name:
<code>image &lt;| "photo.jpg"</code>.</li>
<li><b>A web address</b>: <code>image &lt;| "https://…/picture.png"</code>. Your browser downloads it straight from
that site when the program runs, so that site sees your address, as with any link. It works only if the site
allows other pages to use its pictures (many do not; then you get a message, and you can save the picture and
add it as a file instead).</li>
</ul>
<p><code>fit</code> chooses how the picture fills the canvas: <code>cover</code> (fill, crop the rest),
<code>contain</code> (all of it, transparent around) or <code>stretch</code>. A picture is an image like any
other: transform it, blur it, use it as a mask.</p>`,
  },
  {
    id: 'export', title: 'Export',
    html: () => `
<p><b>File → Export</b> renders the picture at the size you choose (up to what your graphics card allows) and
writes it as PNG, JPEG, WebP, TIFF or BMP.</p>
<ul>
<li><b>Bit depth</b>: PNG and TIFF can store 16 bits per channel (smoother gradients); TIFF also 32-bit
floating point, stored as linear light the way image editors expect, which can keep values below 0 and above 1.</li>
<li><b>Orientation</b>: transpose, rotate or mirror the result.</li>
<li><b>Quality</b>: for JPEG and WebP. The preview in the export window is decoded from the real file, so you
see the actual loss; <i>Difference</i> shows the error ten times stronger, with its PSNR and largest error.</li>
<li><b>Metadata</b>: title, author, description, copyright, keywords, date and your own fields. PNG and TIFF keep
them as text fields and XMP; JPEG and WebP as XMP; BMP has no room for them.</li>
<li><b>Embed the program</b> puts the program text in the file (XMP). <b>File → Open</b> on that picture loads the
program back.</li>
</ul>`,
  },
  {
    id: 'keys', title: 'Keyboard',
    html: () => `
<table class="wyi-table">
<tr><td><kbd>Ctrl</kbd>+<kbd>Space</kbd></td><td>suggestions (they also open while you type)</td></tr>
<tr><td><kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Enter</kbd> or <kbd>Tab</kbd>, <kbd>Esc</kbd></td><td>pick, insert, close a suggestion</td></tr>
<tr><td><kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd></td><td>indent / outdent</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>/</kbd></td><td>comment or uncomment the lines</td></tr>
<tr><td><kbd>F1</kbd></td><td>docs for the function under the cursor</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>save the program as a file</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>E</kbd></td><td>export</td></tr>
</table>
<p>Hover a name for its help; hover a red underline for the error.</p>`,
  },
  {
    id: 'data', title: 'Where your work is kept',
    html: () => `
<p>Everything stays in this browser; the app has no server and sends nothing.</p>
<ul>
<li>The program, the canvas size and your export choices: <code>localStorage</code>, keys starting with <code>wyi:v1:</code>.</li>
<li>Pictures you add: IndexedDB database <code>writeyourimage</code>. Remove them in <b>Images</b>.</li>
<li>Clearing this site's data in the browser removes both. Save programs with <b>File → Save program</b> to keep them elsewhere.</li>
</ul>
<p>The only outside requests are pictures you name by web address, and only while they are in the program.</p>`,
  },
  {
    id: 'constants', title: 'Built-in names',
    html: () => `<table class="wyi-table">${CONSTANTS.map((c) => `<tr><td><code>${c.name}</code>${c.kind === 'color' ? ` <span class="swatch" style="background:rgba(${c.v.slice(0, 3).map((x) => Math.round(x * 255)).join(',')},${c.v[3] ?? 1})"></span>` : ''}</td><td>${esc(c.desc)}</td></tr>`).join('')}</table>`,
  },
];

function fnHTML(fn) {
  const rows = fn.params.map((p) => `<tr><td><code>${esc(p.n)}</code></td><td>${esc(TYPE_NAMES[p.t])}${p.t === 'enum' ? `<div class="opts">${p.opts.map((o) => `<code>${esc(o)}</code>`).join(' ')}</div>` : ''}</td><td><code>${esc(defaultText(p))}</code></td><td>${esc(p.desc)}</td></tr>`).join('');
  const example = fn.noThumb ? `<div class="wyi-ex" data-code="${esc(fn.example)}">${code(fn.example)}<div class="wyi-ex-side"><button type="button" class="wyi-btn small" data-open>Open in editor</button></div></div>` : ex(fn.example);
  return `<section class="wyi-fn" id="wyi-fn-${fn.name}" data-name="${fn.name}">
  <h3><code>${esc(fn.name)}</code> <span class="cat">${fn.cat}</span></h3>
  <p>${esc(fn.desc)}</p>
  <pre class="wyi-code-block sig"><span class="t-fn">${esc(fn.name)}</span> <span class="t-op">&lt;|</span> ${fn.params.map((p) => `<span class="t-pa">${esc(p.n)}</span>`).join(' ')}</pre>
  ${fn.params.length ? `<table class="wyi-table params"><tr><th>value</th><th>kind</th><th>default</th><th></th></tr>${rows}</table>` : ''}
  ${example}
</section>`;
}

export class Docs {
  // thumb(code, canvas) draws an example; open(code) puts it into the editor
  constructor(root, { thumb, open }) {
    this.root = root;
    this.thumb = thumb;
    this.open = open;
    this.built = false;
  }

  build() {
    if (this.built) return;
    this.built = true;
    const byCat = CATEGORIES.map((c) => [c, [...LIB.values()].filter((f) => f.cat === c)]);
    this.root.innerHTML = `
<div class="wyi-docs-nav">
  <input type="search" class="wyi-docs-search" placeholder="Search functions and topics" aria-label="Search the docs">
  <nav>
    <div class="grp">Guide</div>
    ${GUIDE.map((g) => `<a href="#wyi-g-${g.id}" data-target="wyi-g-${g.id}" data-search="${esc(g.title.toLowerCase())}">${esc(g.title)}</a>`).join('')}
    ${byCat.map(([c, fns]) => `<div class="grp">${c}</div>${fns.map((f) => `<a href="#wyi-fn-${f.name}" data-target="wyi-fn-${f.name}" data-search="${esc((f.name + ' ' + f.desc + ' ' + f.cat).toLowerCase())}" class="fn">${esc(f.name)}</a>`).join('')}`).join('')}
  </nav>
</div>
<div class="wyi-docs-main" tabindex="-1">
  <h2>Guide</h2>
  ${GUIDE.map((g) => `<section class="wyi-guide" id="wyi-g-${g.id}"><h3>${esc(g.title)}</h3>${g.html()}</section>`).join('')}
  <h2>Reference</h2>
  ${byCat.map(([c, fns]) => `<h2 class="cat-h">${c}</h2>${fns.map(fnHTML).join('')}`).join('')}
</div>`;
    this.main = this.root.querySelector('.wyi-docs-main');
    this.root.querySelector('nav').addEventListener('click', (e) => {
      const a = e.target.closest('a[data-target]');
      if (!a) return;
      e.preventDefault();
      this.show(a.dataset.target);
    });
    this.root.querySelector('.wyi-docs-search').addEventListener('input', (e) => this.filter(e.target.value));
    this.main.addEventListener('click', (e) => {
      const b = e.target.closest('[data-open]');
      if (b) this.open(b.closest('.wyi-ex').dataset.code);
    });
    this.io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        this.io.unobserve(en.target);
        this.queue.push(en.target);
      }
      this.pump();
    }, { root: this.main, rootMargin: '200px' });
    this.queue = [];
    this.root.querySelectorAll('canvas[data-thumb]').forEach((c) => this.io.observe(c));
  }

  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    while (this.queue.length) {
      const c = this.queue.shift();
      try { await this.thumb(c.dataset.thumb, c); } catch (err) { c.title = err.message; c.classList.add('failed'); }
      await new Promise((r) => setTimeout(r, 0));
    }
    this.pumping = false;
  }

  show(target) {
    this.build();
    const el = target && this.root.querySelector('#' + CSS.escape(target));
    if (el) {
      this.main.scrollTop = el.offsetTop - this.main.offsetTop - 8;
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 900);
    }
  }
  showFunction(name) { this.show(name ? 'wyi-fn-' + name : null); }

  filter(q) {
    q = q.trim().toLowerCase();
    this.root.querySelectorAll('nav a').forEach((a) => { a.hidden = !!q && !a.dataset.search.includes(q); });
    this.root.querySelectorAll('nav .grp').forEach((g) => {
      let n = g.nextElementSibling, any = false;
      while (n && !n.classList.contains('grp')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
      g.hidden = !!q && !any;
    });
    if (q) {
      const first = [...this.root.querySelectorAll('nav a')].find((a) => !a.hidden);
      if (first) this.show(first.dataset.target);
    }
  }
}
