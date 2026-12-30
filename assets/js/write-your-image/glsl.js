// GLSL building blocks shared by the generated shaders. A pass only includes the chunks its
// nodes ask for (and their deps), which keeps compile times short.
//
// Conventions: p is a position in canvas units (x 0..W to the right, y 0..H downwards, W = 100).
// Masks and noises return 0..1. Signed distances are negative inside a shape.

export const CHUNKS = {
  core: {
    deps: [],
    code: `
#define PI 3.14159265359
#define TAU 6.28318530718
float lum(vec4 c) { return dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); }
vec4 gray(float v) { return vec4(vec3(v), 1.0); }
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
// random 0..1 for an integer cell and seed
float hash2(vec2 c, float seed) {
  uvec3 u = uvec3(vec3(floor(c) + 1048576.0, floor(seed) + 1048576.0));
  return float(pcg(u.x ^ pcg(u.y ^ pcg(u.z)))) * (1.0 / 4294967296.0);
}
vec2 hash22(vec2 c, float seed) { return vec2(hash2(c, seed), hash2(c, seed + 7919.0)); }
vec2 rot2(vec2 v, float a) { float s = sin(a), c = cos(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
vec2 wrapCell(vec2 c, vec2 per) {
  return vec2(per.x > 0.5 ? mod(c.x, per.x) : c.x, per.y > 0.5 ? mod(c.y, per.y) : c.y);
}
// 1 inside (d < 0), 0 outside; antialiased over about a pixel, or softened over 'soft' units
float edge(float d, float soft) {
  float w = max(fwidth(d) * 0.7, soft * 0.5) + 1e-6;
  return 1.0 - smoothstep(-w, w, d);
}
`,
  },

  noise: {
    deps: ['core'],
    code: `
float valueN(vec2 x, float seed, vec2 per) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash2(wrapCell(i, per), seed), b = hash2(wrapCell(i + vec2(1, 0), per), seed);
  float c = hash2(wrapCell(i + vec2(0, 1), per), seed), d = hash2(wrapCell(i + vec2(1, 1), per), seed);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
vec2 grad2(vec2 c, float seed) { float a = hash2(c, seed) * TAU; return vec2(cos(a), sin(a)); }
float perlinN(vec2 x, float seed, vec2 per) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(grad2(wrapCell(i, per), seed), f);
  float b = dot(grad2(wrapCell(i + vec2(1, 0), per), seed), f - vec2(1, 0));
  float c = dot(grad2(wrapCell(i + vec2(0, 1), per), seed), f - vec2(0, 1));
  float d = dot(grad2(wrapCell(i + vec2(1, 1), per), seed), f - vec2(1, 1));
  return clamp(0.5 + 0.7071 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}
float simplexN(vec2 v, float seed, vec2 per) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec2 x1 = x0 + C.xx - i1;
  vec2 x2 = x0 + C.zz;
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)), 0.0);
  m = m * m; m = m * m;
  vec3 n = vec3(dot(grad2(i, seed), x0), dot(grad2(i + i1, seed), x1), dot(grad2(i + 1.0, seed), x2));
  return clamp(0.5 + 35.0 * dot(m, n), 0.0, 1.0);
}
`,
  },

  worley: {
    deps: ['core'],
    code: `
// x: F1, y: F2, z: random value of the nearest cell, w: unused
vec4 worleyN(vec2 x, float jitter, float seed, vec2 per, int metric) {
  vec2 i = floor(x), f = fract(x);
  float F1 = 8.0, F2 = 8.0, id = 0.0;
  for (int yy = -1; yy <= 1; yy++) {
    for (int xx = -1; xx <= 1; xx++) {
      vec2 g = vec2(float(xx), float(yy));
      vec2 c = wrapCell(i + g, per);
      vec2 o = 0.5 + (hash22(c, seed) - 0.5) * jitter;
      vec2 r = g + o - f;
      float d = metric == 1 ? abs(r.x) + abs(r.y) : (metric == 2 ? max(abs(r.x), abs(r.y)) : length(r));
      if (d < F1) { F2 = F1; F1 = d; id = hash2(c, seed + 13.0); }
      else if (d < F2) { F2 = d; }
    }
  }
  return vec4(F1, F2, id, 0.0);
}
`,
  },

  color: {
    deps: ['core'],
    code: `
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`,
  },

  blend: {
    deps: ['core'],
    code: `
vec3 blendRGB(int m, vec3 a, vec3 b) {
  if (m == 1) return a * b;
  if (m == 2) return 1.0 - (1.0 - a) * (1.0 - b);
  if (m == 3) return mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(0.5, a));
  if (m == 4) return a + b;
  if (m == 5) return a - b;
  if (m == 6) return abs(a - b);
  if (m == 7) return min(a, b);
  if (m == 8) return max(a, b);
  if (m == 9) return mix(2.0 * a * b + a * a * (1.0 - 2.0 * b), sqrt(max(a, 0.0)) * (2.0 * b - 1.0) + 2.0 * a * (1.0 - b), step(0.5, b));
  return b;
}
// straight-alpha "b over a" with a blend mode for the colour where both are present
vec4 blendOver(int m, vec4 a, vec4 b, float opacity) {
  float ba = clamp(b.a * opacity, 0.0, 1.0);
  vec3 mixed = mix(b.rgb, blendRGB(m, a.rgb, b.rgb), a.a);
  float outA = ba + a.a * (1.0 - ba);
  vec3 c = (mixed * ba + a.rgb * a.a * (1.0 - ba)) / max(outA, 1e-6);
  return vec4(c, outA);
}
`,
  },

  hex: {
    deps: ['core'],
    code: `
// hexagonal tiling of x (hexagons 1 unit wide flat-to-flat): edge distance, cell id
vec4 hexTile(vec2 x) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hC = floor(vec4(x, x - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(x - hC.xy * s, x - (hC.zw + 0.5) * s);
  vec4 r = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hC.xy) : vec4(h.zw, hC.zw + 0.5);
  vec2 a = abs(r.xy);
  return vec4(0.5 - max(dot(a, s * 0.5), a.x), r.zw, 0.0);
}
`,
  },
};

// Fractal sum of a base noise: octaves, persistence, lacunarity, and a style
// (0 plain fbm, 1 ridged, 2 turbulence). The period (for seamless tiling) grows with the lacunarity.
function fbm(name, call) {
  return {
    deps: ['noise'],
    code: `
float fbm_${name}(vec2 x, float oct, float pers, float lac, float seed, vec2 per, int style) {
  float sum = 0.0, amp = 1.0, norm = 0.0;
  for (int k = 0; k < 10; k++) {
    if (float(k) >= max(oct, 1.0)) break;
    float n = ${call};
    if (style == 1) { n = 1.0 - abs(2.0 * n - 1.0); n *= n; }
    else if (style == 2) { n = abs(2.0 * n - 1.0); }
    sum += amp * n; norm += amp;
    amp *= pers; x *= lac; per *= lac;
  }
  return sum / max(norm, 1e-6);
}
`,
  };
}
CHUNKS.fbm_value = fbm('value', 'valueN(x, seed + float(k) * 17.0, per)');
CHUNKS.fbm_perlin = fbm('perlin', 'perlinN(x, seed + float(k) * 17.0, per)');
CHUNKS.fbm_simplex = fbm('simplex', 'simplexN(x, seed + float(k) * 17.0, per)');

// The chunks named, with their dependencies first, without repeats.
export function chunkCode(names) {
  const done = new Set();
  const out = [];
  const add = (n) => {
    if (done.has(n)) return;
    const c = CHUNKS[n];
    if (!c) throw new Error('unknown GLSL chunk ' + n);
    done.add(n);
    c.deps.forEach(add);
    out.push(c.code);
  };
  names.forEach(add);
  return out.join('\n');
}
