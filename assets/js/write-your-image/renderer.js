// WebGL2 renderer for compiled programs. Every pass draws a full-screen triangle into its own
// texture (RGBA16F when the GPU can render to floats); the final pass draws to the canvas, or, for
// exports, into a strip framebuffer that is read back strip by strip (so big exports do not need one
// giant buffer). Large draws are split into tiles so a slow program cannot freeze the GPU driver.

import { blueNoise } from './bluenoise.js';

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const TILE = 1024; // largest square drawn in one go

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL 2 is not available in this browser, so the GPU preview cannot run.');
    this.gl = gl;
    this.canvas = canvas;
    this.floatRender = !!gl.getExtension('EXT_color_buffer_float');
    this.floatLinear = !!gl.getExtension('OES_texture_float_linear');
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 16384);
    this.maxUnits = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS);
    this.vao = gl.createVertexArray();
    this.vs = this.shader(gl.VERTEX_SHADER, VERT);
    this.programs = new Map(); // glsl -> { prog, loc }
    this.images = new Map(); // src -> { tex, w, h, state, error }
    this.pools = new Map(); // name -> { w, h, textures: [], fbo }
    this.blank = this.texture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    const t0 = performance.now();
    const bn = blueNoise();
    this.blueMs = performance.now() - t0;
    this.blue = this.texture(64, 64, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bn, gl.NEAREST, gl.REPEAT);
  }

  shader(type, src) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      const err = new Error('GPU shader did not compile: ' + log);
      err.glsl = src;
      throw err;
    }
    return s;
  }

  program(glsl) {
    let p = this.programs.get(glsl);
    if (p) return p;
    const gl = this.gl;
    const fs = this.shader(gl.FRAGMENT_SHADER, glsl);
    const prog = gl.createProgram();
    gl.attachShader(prog, this.vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('GPU program did not link: ' + gl.getProgramInfoLog(prog));
    const loc = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(prog, i);
      loc[u.name] = gl.getUniformLocation(prog, u.name);
    }
    p = { prog, loc };
    this.programs.set(glsl, p);
    if (this.programs.size > 400) { // forget the oldest
      const [k, old] = this.programs.entries().next().value;
      gl.deleteProgram(old.prog);
      this.programs.delete(k);
    }
    return p;
  }

  // compile all passes now (throws with the GPU log if one fails)
  prepare(compiled) {
    return compiled.passes.map((ps) => {
      if (ps.samplers.length > this.maxUnits) throw new Error(`This program needs ${ps.samplers.length} textures in one pass; this GPU allows ${this.maxUnits}.`);
      return { ...ps, ...this.program(ps.glsl) };
    });
  }

  texture(w, h, internal, format, type, data = null, filter = this.gl.LINEAR, wrap = this.gl.CLAMP_TO_EDGE) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  passTexture(w, h) {
    const gl = this.gl;
    return this.floatRender
      ? this.texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)
      : this.texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  }

  pool(name, w, h, count) {
    const gl = this.gl;
    let p = this.pools.get(name);
    if (!p) { p = { w: 0, h: 0, textures: [], fbo: gl.createFramebuffer() }; this.pools.set(name, p); }
    if (p.w !== w || p.h !== h) {
      p.textures.forEach((t) => gl.deleteTexture(t));
      p.textures = [];
      p.w = w; p.h = h;
    }
    while (p.textures.length < count) p.textures.push(this.passTexture(w, h));
    return p;
  }

  freePool(name) {
    const p = this.pools.get(name);
    if (!p) return;
    p.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteFramebuffer(p.fbo);
    this.pools.delete(name);
  }

  // --- images used by programs
  imageState(src) { return this.images.get(src); }

  // url: something an <img> can load (an object URL for added images, or the web address)
  loadImage(src, url) {
    const known = this.images.get(src);
    if (known && known.url === url) return known.promise;
    const entry = { state: 'loading', tex: null, w: 1, h: 1, url };
    entry.promise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        try {
          const gl = this.gl;
          if (img.naturalWidth > this.maxSize || img.naturalHeight > this.maxSize) throw new Error(`the picture is larger than this GPU allows (${this.maxSize} px)`);
          const t = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          if (entry.tex) gl.deleteTexture(entry.tex);
          Object.assign(entry, { tex: t, w: img.naturalWidth, h: img.naturalHeight, state: 'ready' });
        } catch (e) {
          Object.assign(entry, { state: 'error', error: /SecurityError|insecure/i.test(String(e)) ? 'the site does not allow other pages to use this picture' : e.message });
        }
        resolve(entry);
      };
      img.onerror = () => {
        Object.assign(entry, { state: 'error', error: /^https?:/.test(url) ? 'could not load it (wrong address, offline, or the site does not allow other pages to use its pictures)' : 'could not read this picture' });
        resolve(entry);
      };
      img.src = url;
    });
    this.images.set(src, entry);
    return entry.promise;
  }

  forgetImage(src) {
    const e = this.images.get(src);
    if (e && e.tex) this.gl.deleteTexture(e.tex);
    this.images.delete(src);
  }

  // --- drawing
  bindPass(pass, compiled, textures, w, h, time, clamp) {
    const gl = this.gl;
    gl.useProgram(pass.prog);
    const L = pass.loc;
    if (L.uRes) gl.uniform2f(L.uRes, w, h);
    if (L.uTime) gl.uniform1f(L.uTime, time);
    if (L.uClamp) gl.uniform1f(L.uClamp, clamp ? 1 : 0);
    pass.samplers.forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      let tex = this.blank;
      if (name === 'uBlue') tex = this.blue;
      else if (name.startsWith('uPass')) tex = textures[+name.slice(5)];
      else if (name.startsWith('uImg')) {
        const img = compiled.images[+name.slice(4)];
        const st = img && this.images.get(img.src);
        if (st && st.state === 'ready') tex = st.tex;
        const sl = L[name.replace('uImg', 'uImgSize')];
        if (sl) gl.uniform2f(sl, st && st.state === 'ready' ? st.w : 1, st && st.state === 'ready' ? st.h : 1);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (L[name]) gl.uniform1i(L[name], unit);
    });
  }

  drawTiled(L, w, h, offsetY = 0) {
    const gl = this.gl;
    if (L.uOffset) gl.uniform2f(L.uOffset, 0, offsetY);
    if (w * h <= TILE * TILE) {
      gl.disable(gl.SCISSOR_TEST);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }
    gl.enable(gl.SCISSOR_TEST);
    for (let y = 0; y < h; y += TILE) {
      for (let x = 0; x < w; x += TILE) {
        gl.scissor(x, y, Math.min(TILE, w - x), Math.min(TILE, h - y));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  // render the intermediate passes into the pool's textures
  renderPasses(prepared, compiled, pool, w, h, time) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    const n = prepared.length - 1;
    const p = this.pool(pool, w, h, n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.fbo);
    gl.viewport(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.textures[i], 0);
      this.bindPass(prepared[i], compiled, p.textures, w, h, time, false);
      this.drawTiled(prepared[i].loc, w, h);
    }
    return p.textures;
  }

  // preview: everything at w×h, the result into the canvas
  render(prepared, compiled, w, h, time = 0, pool = 'preview') {
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const textures = this.renderPasses(prepared, compiled, pool, w, h, time);
    const fin = prepared[prepared.length - 1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.bindPass(fin, compiled, textures, w, h, time, true);
    this.drawTiled(fin.loc, w, h);
  }

  // offscreen: returns top-first RGBA pixels, Uint8ClampedArray or (float) Float32Array
  async readImage(prepared, compiled, w, h, { time = 0, float = false, clamp = true, pool = 'export', onProgress } = {}) {
    const gl = this.gl;
    if (w > this.maxSize || h > this.maxSize) throw new Error(`This GPU renders at most ${this.maxSize} × ${this.maxSize} pixels.`);
    float = float && this.floatRender;
    const textures = this.renderPasses(prepared, compiled, pool, w, h, time);
    const fin = prepared[prepared.length - 1];
    const stripH = Math.max(1, Math.min(h, Math.floor((float ? 8 : 16) * 1024 * 1024 / (w * 4 * (float ? 4 : 1)))));
    const strip = float
      ? this.texture(w, stripH, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.NEAREST)
      : this.texture(w, stripH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, strip, 0);
    const out = float ? new Float32Array(w * h * 4) : new Uint8ClampedArray(w * h * 4);
    const buf = float ? new Float32Array(w * stripH * 4) : new Uint8Array(w * stripH * 4);
    try {
      for (let top = 0; top < h; top += stripH) {
        const sh = Math.min(stripH, h - top);
        gl.viewport(0, 0, w, sh);
        this.bindPass(fin, compiled, textures, w, h, time, clamp);
        // strip rows [top, top+sh) counted from the top; GL rows count from the bottom
        this.drawTiled(fin.loc, w, sh, h - top - sh);
        gl.readPixels(0, 0, w, sh, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, buf);
        for (let r = 0; r < sh; r++) {
          const src = buf.subarray((sh - 1 - r) * w * 4, (sh - r) * w * 4);
          out.set(src, (top + r) * w * 4);
        }
        if (onProgress) onProgress((top + sh) / h);
        await new Promise((res) => setTimeout(res, 0));
      }
    } finally {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(strip);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return { w, h, data: out, float };
  }
}
