// File writers: PNG, TIFF and BMP byte layout, metadata, orientation, the embedded program.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { encodePNG, encodeTIFF, encodeBMP, orient, flatten, findSource, buildXMP, crc32, compare, srgbToLinear, zlib as deflate } from '../../../assets/js/write-your-image/encode.js';

// a 3×2 test picture: red, green, blue / white, half-transparent gray, transparent
const px = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255], [128, 128, 128, 128], [0, 0, 0, 0]];
const img = { w: 3, h: 2, float: false, data: new Uint8ClampedArray(px.flat()) };
const bytes = async (blob) => Buffer.from(await blob.arrayBuffer());

function pngChunks(b) {
  const out = [];
  for (let o = 8; o < b.length;) {
    const len = b.readUInt32BE(o);
    const type = b.toString('latin1', o + 4, o + 8);
    const crc = b.readUInt32BE(o + 8 + len);
    assert.equal(crc, (crc32(b.subarray(o + 4, o + 8 + len)) ^ 0xffffffff) >>> 0, `CRC of ${type}`);
    out.push({ type, data: b.subarray(o + 8, o + 8 + len) });
    o += 12 + len;
  }
  return out;
}
// undo PNG filters (types 0–4)
function unfilter(raw, w, h, bpp) {
  const rb = w * bpp, out = Buffer.alloc(rb * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (rb + 1)];
    for (let i = 0; i < rb; i++) {
      const x = raw[y * (rb + 1) + 1 + i];
      const a = i >= bpp ? out[y * rb + i - bpp] : 0, b = y ? out[(y - 1) * rb + i] : 0, c = i >= bpp && y ? out[(y - 1) * rb + i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      out[y * rb + i] = (x + pred) & 255;
    }
  }
  return out;
}

test('PNG 8-bit: valid chunks, exact pixels, text and XMP with the program', async () => {
  const meta = { title: 'T', author: 'Ann', description: 'ünï & <x>', custom: [['Mood', 'calm']], software: 'WYI' };
  const b = await bytes(await encodePNG(img, { depth: 8, alpha: true, meta, source: 'OUTPUT = fill <| color "q" & <x>' }));
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const ch = pngChunks(b);
  assert.equal(ch[0].type, 'IHDR');
  assert.equal(ch.at(-1).type, 'IEND');
  const raw = zlib.inflateSync(Buffer.concat(ch.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  assert.deepEqual([...unfilter(raw, 3, 2, 4)], px.flat());
  const texts = ch.filter((c) => c.type === 'iTXt').map((c) => c.data.toString('latin1', 0, c.data.indexOf(0)));
  assert.deepEqual(texts, ['Title', 'Author', 'Description', 'Software', 'Mood', 'XML:com.adobe.xmp']);
  assert.equal(findSource(new Uint8Array(b)), 'OUTPUT = fill <| color "q" & <x>');
});

test('PNG 16-bit from float pixels, without alpha', async () => {
  const f = { w: 1, h: 1, float: true, data: new Float32Array([1, 0.5, -1, 1]) };
  const b = await bytes(await encodePNG(f, { depth: 16, alpha: false }));
  const ch = pngChunks(b);
  assert.equal(ch[0].data[8], 16);
  assert.equal(ch[0].data[9], 2);
  const raw = unfilter(zlib.inflateSync(Buffer.concat(ch.filter((c) => c.type === 'IDAT').map((c) => c.data))), 1, 1, 6);
  assert.deepEqual([raw.readUInt16BE(0), raw.readUInt16BE(2), raw.readUInt16BE(4)], [65535, 32768, 0]);
});

test('the deflate fallback writes valid zlib data', async () => {
  const saved = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    const data = new Uint8Array(70000).map((_, i) => i * 7);
    assert.deepEqual(new Uint8Array(zlib.inflateSync(await deflate(data))), data);
  } finally { globalThis.CompressionStream = saved; }
});

test('TIFF: header, tags in order, the pixels at the strip offset', async () => {
  const b = await bytes(encodeTIFF(img, { depth: 8, alpha: true, meta: { title: 'T', copyright: 'me' }, source: 'x' }));
  assert.equal(b.toString('latin1', 0, 2), 'II');
  assert.equal(b.readUInt16LE(2), 42);
  const ifd = b.readUInt32LE(4);
  const n = b.readUInt16LE(ifd);
  const tags = [];
  for (let i = 0; i < n; i++) tags.push(b.readUInt16LE(ifd + 2 + i * 12));
  assert.deepEqual(tags, [...tags].sort((a, c) => a - c));
  const tag = (t) => ifd + 2 + tags.indexOf(t) * 12;
  const off = b.readUInt32LE(tag(273) + 8), len = b.readUInt32LE(tag(279) + 8);
  assert.equal(len, 3 * 2 * 4);
  assert.deepEqual([...b.subarray(off, off + len)], px.flat());
  assert.ok(tags.includes(700) && tags.includes(33432) && tags.includes(338));
  assert.equal(findSource(new Uint8Array(b)), 'x');
});

test('TIFF 32-bit float is linear light', async () => {
  const f = { w: 1, h: 1, float: true, data: new Float32Array([0.5, 1, 2, 0.25]) };
  const b = await bytes(encodeTIFF(f, { depth: 32, alpha: true }));
  const off = b.length - 16;
  assert.ok(Math.abs(b.readFloatLE(off) - srgbToLinear(0.5)) < 1e-6);
  assert.ok(Math.abs(b.readFloatLE(off) - 0.214) < 0.001);
  assert.ok(b.readFloatLE(off + 8) > 1); // kept above 1
  assert.equal(b.readFloatLE(off + 12), 0.25); // alpha unchanged
});

test('BMP: bottom-up BGRA rows', async () => {
  const b = await bytes(encodeBMP(img, { alpha: true }));
  assert.equal(b.toString('latin1', 0, 2), 'BM');
  assert.equal(b.readUInt32LE(2), b.length);
  const off = b.readUInt32LE(10);
  assert.deepEqual([...b.subarray(off, off + 4)], [255, 255, 255, 255]); // bottom row first: white
  assert.deepEqual([...b.subarray(off + 12, off + 16)], [0, 0, 255, 255]); // then the red pixel (BGRA)
  const b24 = await bytes(encodeBMP(img, { alpha: false }));
  assert.equal(b24.readUInt16LE(28), 24);
  assert.equal((b24.length - b24.readUInt32LE(10)) % 4, 0);
});

test('orientation', () => {
  const at = (o, x, y) => [...o.data.subarray((y * o.w + x) * 4, (y * o.w + x) * 4 + 4)];
  const t = orient(img, 'transpose');
  assert.deepEqual([t.w, t.h], [2, 3]);
  assert.deepEqual(at(t, 1, 0), px[3]);
  const r = orient(img, 'rot90');
  assert.deepEqual(at(r, 0, 0), px[3]); // bottom-left comes to the top-left
  assert.deepEqual(at(r, 1, 0), px[0]);
  const r2 = orient(img, 'rot270');
  assert.deepEqual(at(r2, 0, 0), px[2]);
  assert.deepEqual(at(orient(img, 'rot180'), 0, 0), px[5]);
  assert.deepEqual(at(orient(img, 'flipH'), 0, 0), px[2]);
  assert.deepEqual(at(orient(img, 'flipV'), 0, 0), px[3]);
  assert.equal(orient(img, 'none'), img);
});

test('flatten onto a background', () => {
  const f = flatten(img, [1, 1, 1]);
  assert.deepEqual([...f.data.subarray(20, 24)], [255, 255, 255, 255]); // transparent -> background
  assert.deepEqual([...f.data.subarray(16, 20)], [191, 191, 191, 255]);
});

test('XMP escapes text and keeps keywords and custom fields', () => {
  const x = buildXMP({ title: 'a<b', keywords: 'x, y', custom: [['k', 'v&w']] }, '"s"');
  assert.match(x, /a&lt;b/);
  assert.match(x, /<rdf:li>x<\/rdf:li><rdf:li>y<\/rdf:li>/);
  assert.match(x, /v&amp;w/);
  assert.equal(findSource(new TextEncoder().encode(x)), '"s"');
});

test('compare: PSNR and the largest error', () => {
  const a = new Uint8ClampedArray([10, 10, 10, 255]);
  assert.equal(compare(a, { float: false, data: a }).psnr, Infinity);
  const s = compare(new Uint8ClampedArray([20, 10, 10, 255]), { float: false, data: a });
  assert.equal(s.max, 10);
});
