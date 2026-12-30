// Image file writers: PNG (8/16-bit), JPEG, WebP, TIFF (8/16-bit, 32-bit float), BMP.
// Pixels come in as { w, h, data, float } with data RGBA, top row first: Uint8ClampedArray (0..255)
// or Float32Array (0..1, maybe outside when unclamped).
// PNG, TIFF and BMP are written here byte by byte; JPEG and WebP use the browser's encoder through
// a canvas, then the metadata (XMP) is added to the file.

export const FORMATS = {
  png: { label: 'PNG', ext: 'png', mime: 'image/png', depths: [8, 16], alpha: true, lossy: false, meta: 'full' },
  jpeg: { label: 'JPEG', ext: 'jpg', mime: 'image/jpeg', depths: [8], alpha: false, lossy: true, meta: 'xmp' },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', depths: [8], alpha: true, lossy: true, meta: 'xmp' },
  tiff: { label: 'TIFF', ext: 'tif', mime: 'image/tiff', depths: [8, 16, 32], alpha: true, lossy: false, meta: 'full' },
  bmp: { label: 'BMP', ext: 'bmp', mime: 'image/bmp', depths: [8], alpha: true, lossy: false, meta: 'none' },
};

export const ORIENTATIONS = {
  none: 'As drawn',
  transpose: 'Transpose (swap x and y)',
  rot90: 'Rotate 90° clockwise',
  rot180: 'Rotate 180°',
  rot270: 'Rotate 90° anticlockwise',
  flipH: 'Mirror left–right',
  flipV: 'Mirror top–bottom',
};

const enc = new TextEncoder();

// ------------------------------------------------------------ pixels
export function orient(img, how) {
  if (!how || how === 'none') return img;
  const { w, h, data } = img;
  const swap = how === 'transpose' || how === 'rot90' || how === 'rot270';
  const W = swap ? h : w, H = swap ? w : h;
  const out = new data.constructor(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let sx, sy;
      switch (how) {
        case 'transpose': sx = y; sy = x; break;
        case 'rot90': sx = y; sy = h - 1 - x; break;
        case 'rot180': sx = w - 1 - x; sy = h - 1 - y; break;
        case 'rot270': sx = w - 1 - y; sy = x; break;
        case 'flipH': sx = w - 1 - x; sy = y; break;
        default: sx = x; sy = h - 1 - y; // flipV
      }
      const si = (sy * w + sx) * 4, di = (y * W + x) * 4;
      out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2]; out[di + 3] = data[si + 3];
    }
  }
  return { ...img, w: W, h: H, data: out };
}

// put the picture on a solid background (bg: [r, g, b] 0..1); alpha becomes 1
export function flatten(img, bg) {
  const { data } = img;
  const out = new data.constructor(data.length);
  const s = img.float ? 1 : 255;
  const b = bg.map((x) => x * s);
  for (let i = 0; i < data.length; i += 4) {
    const a = Math.min(Math.max(data[i + 3] / s, 0), 1);
    out[i] = data[i] * a + b[0] * (1 - a);
    out[i + 1] = data[i + 1] * a + b[1] * (1 - a);
    out[i + 2] = data[i + 2] * a + b[2] * (1 - a);
    out[i + 3] = s;
  }
  return { ...img, data: out };
}

export function hasAlpha(img) {
  const { data } = img;
  const one = img.float ? 1 : 255;
  for (let i = 3; i < data.length; i += 4) if (data[i] < one) return true;
  return false;
}

export function to8(img) {
  if (!img.float) return img.data;
  const d = img.data;
  const out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i++) out[i] = Math.round(d[i] * 255); // clamped by the array type
  return out;
}

function to16(img) {
  const d = img.data;
  const out = new Uint16Array(d.length);
  if (img.float) for (let i = 0; i < d.length; i++) out[i] = Math.round(Math.min(Math.max(d[i], 0), 1) * 65535);
  else for (let i = 0; i < d.length; i++) out[i] = d[i] * 257;
  return out;
}

// ------------------------------------------------------------ metadata
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const xmlUnesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');

// meta: { title, author, description, copyright, keywords, software, created (Date), custom: [[k, v]] }
export function buildXMP(meta, source) {
  const alt = (tag, v) => (v ? `<dc:${tag}><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(v)}</rdf:li></rdf:Alt></dc:${tag}>` : '');
  const kws = (meta.keywords || '').split(',').map((s) => s.trim()).filter(Boolean);
  const custom = (meta.custom || []).filter(([k]) => k && k.trim());
  const body = [
    alt('title', meta.title),
    meta.author ? `<dc:creator><rdf:Seq><rdf:li>${xmlEsc(meta.author)}</rdf:li></rdf:Seq></dc:creator>` : '',
    alt('description', meta.description),
    alt('rights', meta.copyright),
    kws.length ? `<dc:subject><rdf:Bag>${kws.map((k) => `<rdf:li>${xmlEsc(k)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>` : '',
    meta.software ? `<xmp:CreatorTool>${xmlEsc(meta.software)}</xmp:CreatorTool>` : '',
    meta.created ? `<xmp:CreateDate>${isoLocal(meta.created)}</xmp:CreateDate>` : '',
    custom.length ? `<wyi:Fields><rdf:Bag>${custom.map(([k, v]) => `<rdf:li rdf:parseType="Resource"><wyi:name>${xmlEsc(k.trim())}</wyi:name><wyi:value>${xmlEsc(v || '')}</wyi:value></rdf:li>`).join('')}</rdf:Bag></wyi:Fields>` : '',
    source ? `<wyi:Source>${xmlEsc(source)}</wyi:Source>` : '',
  ].filter(Boolean).join('\n   ');
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:wyi="https://writeyourimage.invalid/ns/1.0/">
   ${body}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function isoLocal(d) {
  const z = (n, l = 2) => String(n).padStart(l, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}` +
    `${off >= 0 ? '+' : '-'}${z(Math.floor(Math.abs(off) / 60))}:${z(Math.abs(off) % 60)}`;
}
const tiffDate = (d) => {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}:${z(d.getMonth() + 1)}:${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
};

// find a program embedded by buildXMP in any file's bytes
export function findSource(bytes) {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const m = /<wyi:Source>([\s\S]*?)<\/wyi:Source>/.exec(text);
  return m ? xmlUnesc(m[1]) : null;
}

// ------------------------------------------------------------ bytes
class Bytes {
  constructor(size = 1024) { this.buf = new Uint8Array(size); this.n = 0; }
  need(k) {
    if (this.n + k <= this.buf.length) return;
    let s = this.buf.length * 2;
    while (s < this.n + k) s *= 2;
    const b = new Uint8Array(s);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  u8(v) { this.need(1); this.buf[this.n++] = v & 255; }
  u16be(v) { this.u8(v >>> 8); this.u8(v); }
  u32be(v) { this.u8(v >>> 24); this.u8(v >>> 16); this.u8(v >>> 8); this.u8(v); }
  u16le(v) { this.u8(v); this.u8(v >>> 8); }
  u32le(v) { this.u8(v); this.u8(v >>> 8); this.u8(v >>> 16); this.u8(v >>> 24); }
  bytes(a) { this.need(a.length); this.buf.set(a, this.n); this.n += a.length; }
  ascii(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); }
  out() { return this.buf.subarray(0, this.n); }
}

let CRC_TABLE = null;
export function crc32(data, crc = 0xffffffff) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 255] ^ (crc >>> 8);
  return crc;
}

export async function zlib(raw) {
  if (typeof CompressionStream !== 'undefined') {
    const s = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  // no compression available: stored deflate blocks
  const b = new Bytes(raw.length + Math.ceil(raw.length / 65535) * 5 + 16);
  b.u8(0x78); b.u8(0x01);
  for (let i = 0; i < raw.length || i === 0; i += 65535) {
    const len = Math.min(65535, raw.length - i);
    b.u8(i + len >= raw.length ? 1 : 0);
    b.u16le(len); b.u16le(~len & 0xffff);
    b.bytes(raw.subarray(i, i + len));
    if (!raw.length) break;
  }
  let a = 1, c = 0;
  for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; c = (c + a) % 65521; }
  b.u32be(((c << 16) | a) >>> 0);
  return b.out();
}

// ------------------------------------------------------------ PNG
function pngChunk(b, type, data) {
  b.u32be(data.length);
  const t = enc.encode(type);
  b.bytes(t);
  b.bytes(data);
  b.u32be((crc32(data, crc32(t)) ^ 0xffffffff) >>> 0);
}

function iTXt(keyword, text) {
  const k = Array.from(keyword.replace(/[^\x20-\x7e]/g, '_').slice(0, 79));
  const t = enc.encode(text);
  const out = new Uint8Array(k.length + 5 + t.length);
  k.forEach((c, i) => { out[i] = c.charCodeAt(0); });
  // keyword \0, compression flag 0, method 0, language "" \0, translated keyword "" \0, text
  out.set(t, k.length + 5);
  return out;
}

// filter rows (PNG filter types 0–4, picked per row by the usual smallest-sum rule)
function filterRows(raw, rowBytes, h, bpp) {
  const out = new Uint8Array((rowBytes + 1) * h);
  const adaptive = raw.length <= 48 * 1024 * 1024;
  const cand = adaptive ? [0, 1, 2, 3, 4].map(() => new Uint8Array(rowBytes)) : null;
  for (let y = 0; y < h; y++) {
    const row = raw.subarray(y * rowBytes, (y + 1) * rowBytes);
    const up = y ? raw.subarray((y - 1) * rowBytes, y * rowBytes) : null;
    const o = y * (rowBytes + 1);
    if (!adaptive) {
      out[o] = 4;
      paeth(row, up, bpp, out.subarray(o + 1, o + 1 + rowBytes));
      continue;
    }
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      if (f === 0) c.set(row);
      else if (f === 1) for (let i = 0; i < rowBytes; i++) c[i] = row[i] - (i >= bpp ? row[i - bpp] : 0);
      else if (f === 2) for (let i = 0; i < rowBytes; i++) c[i] = row[i] - (up ? up[i] : 0);
      else if (f === 3) for (let i = 0; i < rowBytes; i++) c[i] = row[i] - (((i >= bpp ? row[i - bpp] : 0) + (up ? up[i] : 0)) >> 1);
      else paeth(row, up, bpp, c);
      let s = 0;
      for (let i = 0; i < rowBytes && s < bestSum; i++) s += c[i] < 128 ? c[i] : 256 - c[i];
      if (s < bestSum) { bestSum = s; best = f; }
    }
    out[o] = best;
    out.set(cand[best], o + 1);
  }
  return out;
}
function paeth(row, up, bpp, dst) {
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0, b = up ? up[i] : 0, c = i >= bpp && up ? up[i - bpp] : 0;
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    dst[i] = row[i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
  }
}

export async function encodePNG(img, { depth = 8, alpha = true, meta = {}, source = null } = {}) {
  const { w, h } = img;
  const ch = alpha ? 4 : 3;
  const bps = depth === 16 ? 2 : 1;
  const raw = new Uint8Array(w * h * ch * bps);
  const src = depth === 16 ? to16(img) : to8(img);
  for (let i = 0, j = 0; i < src.length; i += 4) {
    for (let k = 0; k < ch; k++) {
      const v = src[i + k];
      if (bps === 2) { raw[j++] = v >>> 8; raw[j++] = v & 255; } else raw[j++] = v;
    }
  }
  const filtered = filterRows(raw, w * ch * bps, h, ch * bps);
  const idat = await zlib(filtered);

  const b = new Bytes(idat.length + 4096);
  b.bytes([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Bytes(13);
  ihdr.u32be(w); ihdr.u32be(h); ihdr.u8(depth); ihdr.u8(alpha ? 6 : 2); ihdr.u8(0); ihdr.u8(0); ihdr.u8(0);
  pngChunk(b, 'IHDR', ihdr.out());
  const text = [
    ['Title', meta.title], ['Author', meta.author], ['Description', meta.description], ['Copyright', meta.copyright],
    ['Keywords', meta.keywords], ['Software', meta.software], ['Creation Time', meta.created && isoLocal(meta.created)],
    ...(meta.custom || []).filter(([k]) => k && k.trim()).map(([k, v]) => [k.trim(), v || '']),
  ];
  for (const [k, v] of text) if (v) pngChunk(b, 'iTXt', iTXt(k, v));
  pngChunk(b, 'iTXt', iTXt('XML:com.adobe.xmp', buildXMP(meta, source)));
  for (let i = 0; i < idat.length; i += 1 << 20) pngChunk(b, 'IDAT', idat.subarray(i, i + (1 << 20)));
  pngChunk(b, 'IEND', new Uint8Array(0));
  return new Blob([b.out()], { type: 'image/png' });
}

// ------------------------------------------------------------ TIFF
export function srgbToLinear(v) {
  const a = Math.abs(v);
  const l = a <= 0.04045 ? a / 12.92 : Math.pow((a + 0.055) / 1.055, 2.4);
  return v < 0 ? -l : l;
}

export function encodeTIFF(img, { depth = 8, alpha = true, meta = {}, source = null } = {}) {
  const { w, h } = img;
  const ch = alpha ? 4 : 3;
  const bps = depth / 8;
  const dataLen = w * h * ch * bps;
  const pix = new Uint8Array(dataLen);
  const dv = new DataView(pix.buffer);
  if (depth === 32) {
    // 32-bit float images are linear light by convention (image editors read them so)
    const d = img.data;
    const s = img.float ? 1 : 255;
    for (let i = 0, j = 0; i < d.length; i += 4) {
      for (let k = 0; k < ch; k++, j += 4) dv.setFloat32(j, k < 3 ? srgbToLinear(d[i + k] / s) : d[i + k] / s, true);
    }
  } else if (depth === 16) {
    const d = to16(img);
    for (let i = 0, j = 0; i < d.length; i += 4) for (let k = 0; k < ch; k++, j += 2) dv.setUint16(j, d[i + k], true);
  } else {
    const d = to8(img);
    for (let i = 0, j = 0; i < d.length; i += 4) for (let k = 0; k < ch; k++) pix[j++] = d[i + k];
  }

  // tags: [tag, type, values (array of numbers) or string/bytes]
  const SHORT = 3, LONG = 4, RATIONAL = 5, ASCII = 2, UNDEF = 7;
  const tags = [
    [256, LONG, [w]], [257, LONG, [h]], [258, SHORT, new Array(ch).fill(depth)], [259, SHORT, [1]], [262, SHORT, [2]],
  ];
  if (meta.title) tags.push([269, ASCII, meta.title]);
  if (meta.description) tags.push([270, ASCII, meta.description]);
  tags.push([273, LONG, [0]], [277, SHORT, [ch]], [278, LONG, [h]], [279, LONG, [dataLen]],
    [282, RATIONAL, [72, 1]], [283, RATIONAL, [72, 1]], [284, SHORT, [1]], [296, SHORT, [2]]);
  if (meta.software) tags.push([305, ASCII, meta.software]);
  if (meta.created) tags.push([306, ASCII, tiffDate(meta.created)]);
  if (meta.author) tags.push([315, ASCII, meta.author]);
  if (alpha) tags.push([338, SHORT, [2]]);
  tags.push([339, SHORT, new Array(ch).fill(depth === 32 ? 3 : 1)]);
  tags.push([700, UNDEF, enc.encode(buildXMP(meta, source))]);
  if (meta.copyright) tags.push([33432, ASCII, meta.copyright]);
  tags.sort((a, b) => a[0] - b[0]);

  const size = { 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
  const items = tags.map(([tag, type, v]) => {
    let bytes;
    if (type === ASCII) bytes = enc.encode(String(v).replace(/[^\x20-\x7e\n]/g, '?') + '\0');
    else if (type === UNDEF) bytes = v;
    else {
      const b = new Bytes(v.length * 4);
      v.forEach((x) => (type === SHORT ? b.u16le(x) : b.u32le(x)));
      bytes = b.out();
    }
    const count = type === ASCII || type === UNDEF ? bytes.length : type === RATIONAL ? v.length / 2 : v.length;
    return { tag, type, count, bytes, unit: size[type] };
  });
  const ifdOffset = 8;
  const ifdSize = 2 + items.length * 12 + 4;
  let extra = ifdOffset + ifdSize;
  for (const it of items) {
    if (it.bytes.length > 4) { it.offset = extra; extra += it.bytes.length + (it.bytes.length & 1); }
  }
  const pixOffset = extra;
  items.find((it) => it.tag === 273).bytes = new Uint8Array(new Uint32Array([pixOffset]).buffer);

  const b = new Bytes(pixOffset + dataLen);
  b.ascii('II'); b.u16le(42); b.u32le(ifdOffset);
  b.u16le(items.length);
  for (const it of items) {
    b.u16le(it.tag); b.u16le(it.type); b.u32le(it.count);
    if (it.bytes.length > 4) b.u32le(it.offset);
    else { const pad = new Uint8Array(4); pad.set(it.bytes); b.bytes(pad); }
  }
  b.u32le(0);
  for (const it of items) if (it.bytes.length > 4) { b.bytes(it.bytes); if (it.bytes.length & 1) b.u8(0); }
  b.bytes(pix);
  return new Blob([b.out()], { type: 'image/tiff' });
}

// ------------------------------------------------------------ BMP
export function encodeBMP(img, { alpha = true } = {}) {
  const { w, h } = img;
  const d = to8(img);
  const bpp = alpha ? 4 : 3;
  const rowBytes = Math.ceil((w * bpp) / 4) * 4;
  const header = alpha ? 108 : 40;
  const off = 14 + header;
  const b = new Bytes(off + rowBytes * h);
  b.ascii('BM'); b.u32le(off + rowBytes * h); b.u32le(0); b.u32le(off);
  b.u32le(header); b.u32le(w); b.u32le(h); b.u16le(1); b.u16le(bpp * 8);
  b.u32le(alpha ? 3 : 0); // BI_BITFIELDS or BI_RGB
  b.u32le(rowBytes * h); b.u32le(2835); b.u32le(2835); b.u32le(0); b.u32le(0);
  if (alpha) {
    b.u32le(0x00ff0000); b.u32le(0x0000ff00); b.u32le(0x000000ff); b.u32le(0xff000000);
    b.ascii('BGRs'); // LCS_sRGB, stored little-endian as 'sRGB'
    for (let i = 0; i < 12; i++) b.u32le(0); // endpoints + gamma
  }
  const row = new Uint8Array(rowBytes);
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0, j = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      row[j++] = d[i + 2]; row[j++] = d[i + 1]; row[j++] = d[i];
      if (alpha) row[j++] = d[i + 3];
    }
    b.bytes(row);
  }
  return new Blob([b.out()], { type: 'image/bmp' });
}

// ------------------------------------------------------------ JPEG / WebP via canvas
function canvasBlob(img, mime, quality) {
  const c = document.createElement('canvas');
  c.width = img.w; c.height = img.h;
  const g = c.getContext('2d');
  g.putImageData(new ImageData(to8(img), img.w, img.h), 0, 0);
  return new Promise((res, rej) => c.toBlob((bl) => (bl ? res(bl) : rej(new Error('The browser could not write this format'))), mime, quality));
}

function jpegWithXMP(bytes, xmp) {
  const ns = enc.encode('http://ns.adobe.com/xap/1.0/\0');
  const x = enc.encode(xmp);
  if (2 + ns.length + x.length > 65535) return null;
  const out = new Bytes(bytes.length + ns.length + x.length + 4);
  out.bytes(bytes.subarray(0, 2)); // SOI
  let i = 2;
  // keep JFIF (APP0) first
  if (bytes[2] === 0xff && bytes[3] === 0xe0) {
    const len = (bytes[4] << 8) | bytes[5];
    out.bytes(bytes.subarray(2, 4 + len));
    i = 4 + len;
  }
  out.u8(0xff); out.u8(0xe1); out.u16be(2 + ns.length + x.length);
  out.bytes(ns); out.bytes(x);
  out.bytes(bytes.subarray(i));
  return out.out();
}

function webpWithXMP(bytes, xmp, w, h, alpha) {
  const str = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (str(0) !== 'RIFF' || str(8) !== 'WEBP') return null;
  const chunks = [];
  for (let o = 12; o + 8 <= bytes.length;) {
    const len = bytes[o + 4] | (bytes[o + 5] << 8) | (bytes[o + 6] << 16) | (bytes[o + 7] << 24);
    chunks.push({ id: str(o), data: bytes.subarray(o + 8, o + 8 + len) });
    o += 8 + len + (len & 1);
  }
  let vp8x = chunks.find((c) => c.id === 'VP8X');
  const hasAlphaData = chunks.some((c) => c.id === 'ALPH') || (chunks.some((c) => c.id === 'VP8L') && alpha);
  if (!vp8x) {
    const d = new Uint8Array(10);
    d[0] = hasAlphaData ? 0x10 : 0;
    const W = w - 1, H = h - 1;
    d[4] = W & 255; d[5] = (W >> 8) & 255; d[6] = (W >> 16) & 255;
    d[7] = H & 255; d[8] = (H >> 8) & 255; d[9] = (H >> 16) & 255;
    vp8x = { id: 'VP8X', data: d };
    chunks.unshift(vp8x);
  } else vp8x.data = new Uint8Array(vp8x.data);
  vp8x.data[0] |= 0x04;
  const kept = chunks.filter((c) => c.id !== 'XMP ');
  kept.push({ id: 'XMP ', data: enc.encode(xmp) });
  const b = new Bytes(bytes.length + xmp.length * 3 + 64);
  b.ascii('RIFF'); b.u32le(0); b.ascii('WEBP');
  for (const c of kept) {
    b.ascii(c.id); b.u32le(c.data.length); b.bytes(c.data);
    if (c.data.length & 1) b.u8(0);
  }
  const out = b.out();
  new DataView(out.buffer, out.byteOffset).setUint32(4, out.length - 8, true);
  return out;
}

// ------------------------------------------------------------ one entry point
// opts: { format, depth, quality (0..1), alpha, background [r,g,b], orientation, meta, embedSource, source }
// -> { blob, img (what is stored, oriented and flattened), warnings }
export async function encode(input, opts) {
  const F = FORMATS[opts.format];
  if (!F) throw new Error('Unknown format ' + opts.format);
  const warnings = [];
  let img = orient(input, opts.orientation);
  const alpha = F.alpha && opts.alpha;
  if (!alpha) img = flatten(img, opts.background || [1, 1, 1]);
  const depth = F.depths.includes(opts.depth) ? opts.depth : F.depths[0];
  const meta = { ...(opts.meta || {}) };
  const source = opts.embedSource ? opts.source : null;
  const xmp = buildXMP(meta, source);
  let blob;
  switch (opts.format) {
    case 'png': blob = await encodePNG(img, { depth, alpha, meta, source }); break;
    case 'tiff': blob = encodeTIFF(img, { depth, alpha, meta, source }); break;
    case 'bmp':
      blob = encodeBMP(img, { alpha });
      if (opts.embedSource || Object.values(meta).some((v) => v && (!Array.isArray(v) || v.length))) warnings.push('BMP files have no place for metadata; it is left out.');
      break;
    case 'jpeg': case 'webp': {
      const raw = await canvasBlob(img, F.mime, opts.quality);
      if (raw.type !== F.mime) throw new Error(`This browser cannot write ${F.label} files.`);
      const bytes = new Uint8Array(await raw.arrayBuffer());
      let withMeta = opts.format === 'jpeg' ? jpegWithXMP(bytes, xmp) : webpWithXMP(bytes, xmp, img.w, img.h, alpha);
      if (!withMeta && opts.format === 'jpeg' && source) {
        warnings.push('The program is too long to fit in a JPEG metadata block; it is left out.');
        withMeta = jpegWithXMP(bytes, buildXMP(meta, null));
      }
      if (!withMeta) { warnings.push('Could not add metadata to this file.'); withMeta = bytes; }
      blob = new Blob([withMeta], { type: F.mime });
      break;
    }
    default: throw new Error('Unknown format');
  }
  return { blob, img, depth, alpha, warnings };
}

// difference between what was stored (decoded 8-bit RGBA) and a reference (img in the same orientation)
export function compare(decoded, ref) {
  const r = ref.float ? ref.data : ref.data;
  const s = ref.float ? 255 : 1;
  let se = 0, max = 0;
  const n = decoded.length;
  for (let i = 0; i < n; i++) {
    if ((i & 3) === 3) continue;
    const e = Math.abs(decoded[i] - Math.min(Math.max(r[i] * s, 0), 255));
    se += e * e;
    if (e > max) max = e;
  }
  const mse = se / (n * 0.75);
  return { mse, psnr: mse < 1e-10 ? Infinity : 10 * Math.log10((255 * 255) / mse), max };
}
