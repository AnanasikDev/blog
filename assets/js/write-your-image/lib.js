// The WriteYourImage function library. One table drives the compiler, the autocomplete,
// the hover help and the in-app reference.
//
// A function: name, cat (category), desc, params, example, and either
//   glsl($, U) -> the body of a GLSL function `vec4 f(vec2 p)`; $.<param>(q = 'p') gives the
//               argument as GLSL evaluated at position q (vec4 for images and colours, float for
//               numbers, vec2 for positions); enum/bool/str params are plain JS values.
//               U.W, U.H are the canvas size in units as GLSL literals.
//   build(c, v) -> custom compile step (blur passes, images); see compiler.js.
// Param: { n: name, t: type, d: default, desc, opts (enum), mat (sample the source as a texture) }
//   types: img (image; numbers and colours also work), col (colour; same as img),
//          num (number; an image gives its brightness per pixel), vec2 (position {x, y}),
//          enum (one of opts), bool (yes/no), str ("text")
//   default: number | [r, g, b(, a)] | 'option' | true/false | CENTER | { same: 'otherParam' }

export const CENTER = { center: true };
const P = (n, t, d, desc, extra = {}) => ({ n, t, d, desc, ...extra });
const SRC = P('src', 'img', undefined, 'the image to change');
const SEED = P('seed', 'num', 0, 'another number gives another random pattern');
const TILE = P('tile', 'bool', false, 'repeat seamlessly across the canvas edges (the scale is rounded so a whole number of cells fits)');
const OFFSET = P('offset', 'vec2', [0, 0], 'move the pattern by {x, y} units (animate it with TIME)');
const SOFT = P('softness', 'num', 0, 'blur the edge over this many units (0: crisp)');

export const CATEGORIES = ['Basics', 'Noise', 'Patterns', 'Transform', 'Color', 'Math', 'Effects', 'Images'];

const L = [];
const def = (o) => L.push(o);

// ---------------------------------------------------------------- Basics
def({
  name: 'fill', cat: 'Basics',
  desc: 'One flat colour over the whole canvas.',
  params: [P('color', 'col', [1, 1, 1], 'the colour')],
  glsl: ($) => `return ${$.color()};`,
  example: 'OUTPUT = fill <| color ORANGE',
});
def({
  name: 'gradient', cat: 'Basics',
  desc: 'A straight gradient from one colour to another, across the whole canvas.',
  params: [P('from', 'col', [0, 0, 0], 'colour at the start'), P('to', 'col', [1, 1, 1], 'colour at the end'),
    P('angle', 'num', 0, 'direction in degrees: 0 goes left to right, 90 top to bottom')],
  glsl: ($, U) => `float a = radians(${$.angle()});
  vec2 dir = vec2(cos(a), sin(a));
  vec2 h = vec2(${U.W}, ${U.H}) * 0.5;
  float t = clamp(dot(p - h, dir) / max(dot(abs(dir), h), 1e-6) * 0.5 + 0.5, 0.0, 1.0);
  return mix(${$.from()}, ${$.to()}, t);`,
  example: 'OUTPUT = gradient <| from #1b2a49 to #f2a65a angle 90',
});
def({
  name: 'radial-gradient', cat: 'Basics',
  desc: 'A round gradient from a centre outwards.',
  params: [P('from', 'col', [1, 1, 1], 'colour in the centre'), P('to', 'col', [0, 0, 0], 'colour at the radius and beyond'),
    P('center', 'vec2', CENTER, 'centre {x, y} in units'), P('radius', 'num', 50, 'radius in units')],
  glsl: ($) => `float t = clamp(length(p - ${$.center()}) / max(${$.radius()}, 1e-6), 0.0, 1.0);
  return mix(${$.from()}, ${$.to()}, t);`,
  example: 'OUTPUT = radial-gradient <| from YELLOW to PURPLE radius 60',
});
def({
  name: 'circle', cat: 'Basics',
  desc: 'A circle: white inside, black outside. Use it as a mask.',
  params: [P('center', 'vec2', CENTER, 'centre {x, y} in units'), P('radius', 'num', 25, 'radius in units'), SOFT],
  glsl: ($) => `return gray(edge(length(p - ${$.center()}) - ${$.radius()}, ${$.softness()}));`,
  example: 'OUTPUT = circle <| radius 30 softness 4',
});
def({
  name: 'rect', cat: 'Basics',
  desc: 'A rectangle, optionally rounded and rotated: white inside, black outside.',
  params: [P('center', 'vec2', CENTER, 'centre {x, y} in units'), P('size', 'vec2', [60, 40], 'width and height {w, h} in units'),
    P('corner', 'num', 0, 'corner radius in units'), P('angle', 'num', 0, 'rotation in degrees'), SOFT],
  glsl: ($) => `vec2 q = rot2(p - ${$.center()}, -radians(${$.angle()}));
  vec2 sz = ${$.size()} * 0.5;
  float r = min(${$.corner()}, min(sz.x, sz.y));
  vec2 d = abs(q) - sz + r;
  return gray(edge(length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r, ${$.softness()}));`,
  example: 'OUTPUT = rect <| size {70, 40} corner 8 angle 15',
});
def({
  name: 'polygon', cat: 'Basics',
  desc: 'A regular polygon (triangle, hexagon, …): white inside, black outside.',
  params: [P('sides', 'num', 6, 'number of sides (3 or more)'), P('center', 'vec2', CENTER, 'centre {x, y} in units'),
    P('radius', 'num', 30, 'distance from the centre to a corner, in units'), P('angle', 'num', 0, 'rotation in degrees'), SOFT],
  glsl: ($) => `vec2 q = rot2(p - ${$.center()}, -radians(${$.angle()}));
  float n = max(floor(${$.sides()}), 3.0);
  float an = PI / n;
  float a = atan(q.x, -q.y);
  float b = mod(a + an, 2.0 * an) - an;
  return gray(edge(length(q) * cos(b) - ${$.radius()} * cos(an), ${$.softness()}));`,
  example: 'OUTPUT = polygon <| sides 3 radius 35',
});

// ---------------------------------------------------------------- Noise
const FRACTAL = [
  P('scale', 'num', 10, 'size of the features in units (bigger: zoomed in)'),
  P('octaves', 'num', 1, 'layers of finer detail on top (1 to 10)'),
  P('persistence', 'num', 0.5, 'strength of each next layer (0 to 1)'),
  P('lacunarity', 'num', 2, 'how much finer each next layer is'),
  P('style', 'enum', 'fbm', 'fbm: plain sum · ridged: sharp crests · turbulence: billowy', { opts: ['fbm', 'ridged', 'turbulence'] }),
  SEED,
];
const STYLE = { fbm: 0, ridged: 1, turbulence: 2 };
// cell coordinates x and a tiling period for lattice noises
const lattice = ($, U, scale = $.scale()) => $.tile
  ? `vec2 q = p + ${$.offset()};
  vec2 per = max(floor(vec2(${U.W}, ${U.H}) / max(${scale}, 1e-4) + 0.5), 1.0);
  vec2 x = q / (vec2(${U.W}, ${U.H}) / per);
  float cellU = ${U.W} / per.x;`
  : `vec2 q = p + ${$.offset()};
  vec2 per = vec2(0.0);
  float cellU = max(${scale}, 1e-4);
  vec2 x = q / cellU;`;
const fractal = (kind) => ($, U) => `${lattice($, U)}
  return gray(fbm_${kind}(x, ${$.octaves()}, ${$.persistence()}, ${$.lacunarity()}, ${$.seed()}, per, ${STYLE[$.style]}));`;

def({
  name: 'white-noise', cat: 'Noise',
  desc: 'Independent random values: TV static. With cell 0 there is one value per output pixel (so it changes with the export size).',
  params: [P('cell', 'num', 0, 'size of a cell in units; 0: one per pixel'), SEED, P('color', 'bool', false, 'random colours instead of grays')],
  glsl: ($) => `float cs = ${$.cell()};
  vec2 c = floor(p / (cs > 0.0 ? cs : PX));
  float s = ${$.seed()};
  return ${$.color ? 'vec4(hash2(c, s), hash2(c, s + 101.0), hash2(c, s + 202.0), 1.0)' : 'gray(hash2(c, s))'};`,
  example: 'OUTPUT = white-noise <| cell 2 color yes',
});
def({
  name: 'value-noise', cat: 'Noise',
  desc: 'Smoothly blended random values on a grid: soft, blobby noise.',
  params: [...FRACTAL, TILE, OFFSET], chunks: ['fbm_value'], glsl: fractal('value'),
  example: 'OUTPUT = value-noise <| scale 15 octaves 4',
});
def({
  name: 'perlin-noise', cat: 'Noise',
  desc: 'Classic gradient noise: natural looking, good for clouds, terrain, marble and wood.',
  params: [...FRACTAL, TILE, OFFSET], chunks: ['fbm_perlin'], glsl: fractal('perlin'),
  example: 'OUTPUT = perlin-noise <| scale 25 octaves 5',
});
def({
  name: 'simplex-noise', cat: 'Noise',
  desc: 'Simplex noise: like Perlin noise with fewer grid-aligned artefacts. It cannot tile.',
  params: [...FRACTAL, OFFSET], chunks: ['fbm_simplex'],
  glsl: ($) => `vec2 x = (p + ${$.offset()}) / max(${$.scale()}, 1e-4);
  return gray(fbm_simplex(x, ${$.octaves()}, ${$.persistence()}, ${$.lacunarity()}, ${$.seed()}, vec2(0.0), ${STYLE[$.style]}));`,
  example: 'OUTPUT = simplex-noise <| scale 20 octaves 4 style ridged',
});
def({
  name: 'blue-noise', cat: 'Noise',
  desc: 'Random dots spread out evenly, with no clumps (a 64×64 void-and-cluster tile). Ideal for dithering and scattering. With cell 0 there is one value per output pixel.',
  params: [P('cell', 'num', 0, 'size of a cell in units; 0: one per pixel'), SEED], samplers: ['uBlue'],
  glsl: ($) => `float cs = ${$.cell()};
  vec2 c = floor(p / (cs > 0.0 ? cs : PX)) + floor(hash22(vec2(${$.seed()}), 3.0) * 64.0);
  return gray(texture(uBlue, (c + 0.5) / 64.0).r);`,
  example: 'OUTPUT = threshold <| {blue-noise <| cell 1} 0.8',
});
def({
  name: 'worley-noise', cat: 'Noise',
  desc: 'Cellular (Worley) noise: the distance to scattered points. Looks like cells, scales, stone.',
  params: [P('scale', 'num', 10, 'size of a cell in units'), P('jitter', 'num', 1, 'how randomly the points are placed (0: a grid)'),
    P('mode', 'enum', 'f1', 'f1: distance to the nearest point · f2: to the second nearest · edges: f2 − f1, dark at the borders', { opts: ['f1', 'f2', 'edges'] }),
    P('metric', 'enum', 'euclidean', 'how distance is measured', { opts: ['euclidean', 'manhattan', 'chebyshev'] }),
    SEED, TILE, OFFSET],
  chunks: ['worley'],
  glsl: ($, U) => `${lattice($, U)}
  vec4 w = worleyN(x, ${$.jitter()}, ${$.seed()}, per, ${['euclidean', 'manhattan', 'chebyshev'].indexOf($.metric)});
  return gray(clamp(${{ f1: 'w.x', f2: 'w.y', edges: 'w.y - w.x' }[$.mode]}, 0.0, 1.0));`,
  example: 'OUTPUT = worley-noise <| scale 12',
});
def({
  name: 'voronoi', cat: 'Noise',
  desc: 'Voronoi cells: each cell a random gray, or the borders between cells as lines.',
  params: [P('scale', 'num', 10, 'size of a cell in units'), P('jitter', 'num', 1, 'how randomly the cells are placed (0: a grid)'),
    P('mode', 'enum', 'cells', 'cells: a random gray per cell · borders: white lines between cells', { opts: ['cells', 'borders'] }),
    P('thickness', 'num', 0.5, 'line thickness in units (borders mode)'),
    P('metric', 'enum', 'euclidean', 'how distance is measured', { opts: ['euclidean', 'manhattan', 'chebyshev'] }),
    SEED, TILE, OFFSET],
  chunks: ['worley'],
  glsl: ($, U) => `${lattice($, U)}
  vec4 w = worleyN(x, ${$.jitter()}, ${$.seed()}, per, ${['euclidean', 'manhattan', 'chebyshev'].indexOf($.metric)});
  ${$.mode === 'cells' ? 'return gray(w.z);' : `return gray(edge((w.y - w.x) * cellU * 0.5 - ${$.thickness()} * 0.5, 0.0));`}`,
  example: 'OUTPUT = colorize <| {voronoi <| scale 14} #203040 #9fd3c7',
});

// ---------------------------------------------------------------- Patterns
def({
  name: 'brick', cat: 'Patterns',
  desc: 'A brick wall: white bricks, black mortar.',
  params: [P('width', 'num', 10, 'brick width in units'), P('height', 'num', 5, 'brick height in units'),
    P('gap', 'num', 0.5, 'mortar thickness in units'), P('offset', 'num', 0.5, 'shift of every next row, as a part of a brick'),
    P('bevel', 'num', 0, 'round the brick edges over this many units'),
    P('variation', 'num', 0, 'random darkening per brick (0 to 1)'), SEED],
  glsl: ($) => `vec2 sz = vec2(${$.width()}, ${$.height()});
  float row = floor(p.y / sz.y);
  float bx = p.x + row * ${$.offset()} * sz.x;
  float col = floor(bx / sz.x);
  vec2 l = vec2(bx - col * sz.x, p.y - row * sz.y);
  vec2 e2 = min(l, sz - l);
  float d = min(e2.x, e2.y) - ${$.gap()} * 0.5;
  float bev = ${$.bevel()};
  float m = bev > 0.0 ? smoothstep(0.0, bev, d) : 1.0 - edge(d, 0.0);
  return gray(m * (1.0 - ${$.variation()} * hash2(vec2(col, row), ${$.seed()})));`,
  example: 'OUTPUT = brick <| width 12 height 6 bevel 1 variation 0.3',
});
def({
  name: 'grid', cat: 'Patterns',
  desc: 'Grid lines: white lines on black.',
  params: [P('width', 'num', 10, 'cell width in units'), P('height', 'num', { same: 'width' }, 'cell height in units (default: same as width)'),
    P('thickness', 'num', 0.5, 'line thickness in units'), SOFT],
  glsl: ($) => `vec2 sz = vec2(${$.width()}, ${$.height()});
  vec2 g = abs(fract(p / sz + 0.5) - 0.5) * sz;
  return gray(edge(min(g.x, g.y) - ${$.thickness()} * 0.5, ${$.softness()}));`,
  example: 'OUTPUT = grid <| width 10 thickness 0.4',
});
def({
  name: 'lines', cat: 'Patterns',
  desc: 'Parallel straight lines (stripes): white on black.',
  params: [P('spacing', 'num', 10, 'distance between lines in units'), P('thickness', 'num', 1, 'line thickness in units'),
    P('angle', 'num', 0, 'direction in degrees: 0 horizontal, 90 vertical'), SOFT],
  glsl: ($) => `vec2 q = rot2(p, -radians(${$.angle()}));
  float s = max(${$.spacing()}, 1e-4);
  float t = q.y / s;
  return gray(edge(abs(t - floor(t + 0.5)) * s - ${$.thickness()} * 0.5, ${$.softness()}));`,
  example: 'OUTPUT = lines <| spacing 6 thickness 3 angle 45',
});
def({
  name: 'waves', cat: 'Patterns',
  desc: 'Smooth sine waves, optionally wobbling.',
  params: [P('wavelength', 'num', 10, 'distance between crests in units'), P('angle', 'num', 0, 'direction in degrees: 0 horizontal bands'),
    P('phase', 'num', 0, 'shift in degrees (animate with TIME)'), P('wobble', 'num', 0, 'how far the waves bend, in units'),
    P('wobble-length', 'num', 40, 'length of one bend, in units')],
  glsl: ($) => `vec2 q = rot2(p, -radians(${$.angle()}));
  float y = q.y + ${$.wobble()} * sin(TAU * q.x / max(${$['wobble-length']()}, 1e-4));
  return gray(0.5 + 0.5 * sin(TAU * y / max(${$.wavelength()}, 1e-4) + radians(${$.phase()})));`,
  example: 'OUTPUT = waves <| wavelength 8 wobble 4',
});
def({
  name: 'dots', cat: 'Patterns',
  desc: 'A grid of round dots: white on black.',
  params: [P('spacing', 'num', 10, 'distance between dots in units'), P('radius', 'num', 3, 'dot radius in units'), SOFT,
    P('stagger', 'num', 0, 'shift of every next row, as a part of the spacing (0.5: honeycomb-like)')],
  glsl: ($) => `float s = max(${$.spacing()}, 1e-4);
  float row = floor(p.y / s);
  vec2 l = mod(vec2(p.x + row * ${$.stagger()} * s, p.y), s) - s * 0.5;
  return gray(edge(length(l) - ${$.radius()}, ${$.softness()}));`,
  example: 'OUTPUT = dots <| spacing 8 radius 2.5 stagger 0.5',
});
def({
  name: 'checker', cat: 'Patterns',
  desc: 'A checkerboard of black and white cells.',
  params: [P('width', 'num', 10, 'cell width in units'), P('height', 'num', { same: 'width' }, 'cell height in units (default: same as width)')],
  glsl: ($) => `vec2 c = floor(p / vec2(${$.width()}, ${$.height()}));
  return gray(mod(c.x + c.y, 2.0));`,
  example: 'OUTPUT = checker <| width 12.5',
});
def({
  name: 'hexagons', cat: 'Patterns',
  desc: 'A honeycomb: the lines between hexagons, or each hexagon in a random gray.',
  params: [P('size', 'num', 10, 'hexagon width in units'), P('thickness', 'num', 0.5, 'line thickness in units (lines mode)'),
    P('mode', 'enum', 'lines', 'lines: white borders · cells: a random gray per hexagon', { opts: ['lines', 'cells'] }), SEED],
  chunks: ['hex'],
  glsl: ($) => `float s = max(${$.size()}, 1e-4);
  vec4 h = hexTile(p / s);
  ${$.mode === 'cells' ? `return gray(hash2(h.yz * 2.0, ${$.seed()}));` : `return gray(edge(h.x * s - ${$.thickness()} * 0.5, 0.0));`}`,
  example: 'OUTPUT = hexagons <| size 12 thickness 1',
});
def({
  name: 'rings', cat: 'Patterns',
  desc: 'Concentric circles: white on black.',
  params: [P('spacing', 'num', 10, 'distance between rings in units'), P('thickness', 'num', 1, 'ring thickness in units'),
    P('center', 'vec2', CENTER, 'centre {x, y} in units'), SOFT],
  glsl: ($) => `float s = max(${$.spacing()}, 1e-4);
  float t = length(p - ${$.center()}) / s;
  return gray(edge(abs(t - floor(t + 0.5)) * s - ${$.thickness()} * 0.5, ${$.softness()}));`,
  example: 'OUTPUT = rings <| spacing 8 thickness 2',
});
def({
  name: 'spiral', cat: 'Patterns',
  desc: 'An Archimedean spiral line: white on black.',
  params: [P('spacing', 'num', 10, 'distance between turns in units'), P('thickness', 'num', 1.5, 'line thickness in units'),
    P('arms', 'num', 1, 'number of arms'), P('center', 'vec2', CENTER, 'centre {x, y} in units'), SOFT],
  glsl: ($) => `vec2 q = p - ${$.center()};
  float s = max(${$.spacing()}, 1e-4);
  float t = length(q) / s * max(floor(${$.arms()}), 1.0) - atan(q.y, q.x) / TAU * max(floor(${$.arms()}), 1.0);
  return gray(edge(abs(t - floor(t + 0.5)) * s / max(floor(${$.arms()}), 1.0) - ${$.thickness()} * 0.5, ${$.softness()}));`,
  example: 'OUTPUT = spiral <| spacing 8 arms 2',
});

// ---------------------------------------------------------------- Transform
def({
  name: 'shift', cat: 'Transform',
  desc: 'Move an image by x to the right and y down (in units).',
  params: [SRC, P('x', 'num', 0, 'units to the right'), P('y', 'num', 0, 'units down')],
  glsl: ($) => `vec2 q = p - vec2(${$.x()}, ${$.y()});
  return ${$.src('q')};`,
  example: 'OUTPUT = shift <| {circle <| radius 20} 20 10',
});
def({
  name: 'transpose', cat: 'Transform',
  desc: 'Swap x and y: mirror the image over its top-left to bottom-right diagonal.',
  params: [SRC],
  glsl: ($) => `return ${$.src('p.yx')};`,
  example: 'OUTPUT = transpose <| {brick <| 10 5}',
});
def({
  name: 'rotate', cat: 'Transform',
  desc: 'Turn an image around a centre.',
  params: [SRC, P('angle', 'num', 0, 'degrees, clockwise'), P('center', 'vec2', CENTER, 'pivot {x, y} in units')],
  glsl: ($) => `vec2 c = ${$.center()};
  vec2 q = c + rot2(p - c, -radians(${$.angle()}));
  return ${$.src('q')};`,
  example: 'OUTPUT = rotate <| {checker <| 10} 30',
});
def({
  name: 'scale', cat: 'Transform',
  desc: 'Zoom an image around a centre (2: twice as big). Negative values mirror.',
  params: [SRC, P('x', 'num', 1, 'horizontal factor'), P('y', 'num', { same: 'x' }, 'vertical factor (default: same as x)'),
    P('center', 'vec2', CENTER, 'centre of the zoom {x, y} in units')],
  glsl: ($) => `vec2 c = ${$.center()};
  vec2 f = vec2(${$.x()}, ${$.y()});
  f += vec2(equal(f, vec2(0.0))) * 1e-4;
  return ${$.src('c + (p - c) / f')};`,
  example: 'OUTPUT = scale <| {dots <| 10 3} 2 1',
});
def({
  name: 'flip', cat: 'Transform',
  desc: 'Mirror the whole image.',
  params: [SRC, P('axis', 'enum', 'x', 'x: left–right · y: top–bottom · both', { opts: ['x', 'y', 'both'] })],
  glsl: ($, U) => {
    const q = { x: `vec2(${U.W} - p.x, p.y)`, y: `vec2(p.x, ${U.H} - p.y)`, both: `vec2(${U.W}, ${U.H}) - p` }[$.axis];
    return `return ${$.src(q)};`;
  },
  example: 'OUTPUT = flip <| {gradient <| RED BLUE} x',
});
def({
  name: 'tile', cat: 'Transform',
  desc: 'Shrink the whole image and repeat it x by y times.',
  params: [SRC, P('x', 'num', 2, 'copies across'), P('y', 'num', { same: 'x' }, 'copies down (default: same as x)')],
  glsl: ($, U) => `vec2 u = vec2(${U.W}, ${U.H});
  return ${$.src(`fract(p / u * vec2(${$.x()}, ${$.y()})) * u`)};`,
  example: 'OUTPUT = tile <| {circle <| radius 40} 4',
});
def({
  name: 'repeat', cat: 'Transform',
  desc: 'Repeat the top-left part of an image (width × height units) over the whole canvas.',
  params: [SRC, P('width', 'num', 50, 'width of the part in units'), P('height', 'num', { same: 'width' }, 'height of the part in units (default: same as width)')],
  glsl: ($) => `return ${$.src(`mod(p, vec2(${$.width()}, ${$.height()}))`)};`,
  example: 'OUTPUT = repeat <| {radial-gradient <| center {12.5, 12.5} radius 12} 25',
});
def({
  name: 'mirror', cat: 'Transform',
  desc: 'Fold the image onto itself: the left (or top) half is mirrored onto the other half.',
  params: [SRC, P('axis', 'enum', 'x', 'x: left onto right · y: top onto bottom · both', { opts: ['x', 'y', 'both'] }),
    P('center', 'vec2', CENTER, 'the fold line(s) {x, y} in units')],
  glsl: ($) => {
    const fx = $.axis !== 'y' ? 'q.x = c.x - abs(p.x - c.x);' : '';
    const fy = $.axis !== 'x' ? 'q.y = c.y - abs(p.y - c.y);' : '';
    return `vec2 c = ${$.center()};
  vec2 q = p;
  ${fx} ${fy}
  return ${$.src('q')};`;
  },
  example: 'OUTPUT = mirror <| {perlin-noise <| 20 4} both',
});
def({
  name: 'kaleidoscope', cat: 'Transform',
  desc: 'Mirror a wedge of the image around a centre, like a kaleidoscope.',
  params: [SRC, P('segments', 'num', 6, 'number of mirrored wedges'), P('angle', 'num', 0, 'rotation in degrees'),
    P('center', 'vec2', CENTER, 'centre {x, y} in units')],
  glsl: ($) => `vec2 c = ${$.center()};
  vec2 d = p - c;
  float ang = radians(${$.angle()});
  float s = TAU / max(floor(${$.segments()}), 1.0);
  float a = mod(atan(d.y, d.x) - ang, s);
  a = min(a, s - a) + ang;
  return ${$.src('c + length(d) * vec2(cos(a), sin(a))')};`,
  example: 'OUTPUT = kaleidoscope <| {colorize <| {perlin-noise <| 15 3} #101030 #f0a040} 8',
});
def({
  name: 'twirl', cat: 'Transform',
  desc: 'Twist the image around a centre, strongest in the middle.',
  params: [SRC, P('angle', 'num', 180, 'twist in the centre, in degrees'), P('radius', 'num', 40, 'size of the twisted area in units'),
    P('center', 'vec2', CENTER, 'centre {x, y} in units')],
  glsl: ($) => `vec2 c = ${$.center()};
  vec2 d = p - c;
  float t = clamp(1.0 - length(d) / max(${$.radius()}, 1e-4), 0.0, 1.0);
  return ${$.src(`c + rot2(d, -radians(${$.angle()}) * t * t)`)};`,
  example: 'OUTPUT = twirl <| {checker <| 10} 270 45',
});
def({
  name: 'warp', cat: 'Transform',
  desc: 'Push the image around by another image (usually a noise): organic distortion.',
  params: [SRC, P('by', 'img', undefined, 'the image that decides the push: mid-gray is no push'), P('amount', 'num', 5, 'largest push in units')],
  glsl: ($) => `vec2 d = vec2(lum(${$.by('p')}), lum(${$.by('p + vec2(37.13, 91.71)')})) - 0.5;
  return ${$.src(`p + d * 2.0 * ${$.amount()}`)};`,
  example: 'let n = perlin-noise <| 20 3\nOUTPUT = warp <| {lines <| 6 2} n 8',
});
def({
  name: 'polar', cat: 'Transform',
  desc: 'Wrap the image around a centre: its x becomes the angle and its y the distance.',
  params: [SRC, P('center', 'vec2', CENTER, 'centre {x, y} in units')],
  glsl: ($, U) => `vec2 d = p - ${$.center()};
  float a = atan(d.y, d.x) / TAU + 0.5;
  float r = length(d) / (min(${U.W}, ${U.H}) * 0.5);
  return ${$.src(`vec2(a * ${U.W}, r * ${U.H})`)};`,
  example: 'OUTPUT = polar <| {lines <| spacing 10 thickness 4 angle 90}',
});

// ---------------------------------------------------------------- Color
def({
  name: 'lerp', cat: 'Color',
  desc: 'Mix two images: where t is 0 you see a, where t is 1 you see b, in between a blend.',
  params: [P('a', 'img', undefined, 'shown where t is 0'), P('b', 'img', undefined, 'shown where t is 1'),
    P('t', 'num', 0.5, 'the mix: a number, or an image (its brightness per pixel)')],
  glsl: ($) => `return mix(${$.a()}, ${$.b()}, clamp(${$.t()}, 0.0, 1.0));`,
  example: 'OUTPUT = lerp <| RED BLUE {perlin-noise <| 20 3}',
});
const MODES = ['normal', 'multiply', 'screen', 'overlay', 'add', 'subtract', 'difference', 'darken', 'lighten', 'soft-light'];
def({
  name: 'blend', cat: 'Color',
  desc: 'Put one image on top of another with a blend mode, like layers in a paint program.',
  params: [P('base', 'img', undefined, 'the lower layer'), P('top', 'img', undefined, 'the upper layer'),
    P('mode', 'enum', 'normal', MODES.join(' · '), { opts: MODES }), P('opacity', 'num', 1, 'strength of the top layer (0 to 1)')],
  chunks: ['blend'],
  glsl: ($) => `return blendOver(${MODES.indexOf($.mode)}, ${$.base()}, ${$.top()}, ${$.opacity()});`,
  example: 'OUTPUT = blend <| {gradient <| ORANGE PURPLE} {checker <| 10} overlay 0.6',
});
def({
  name: 'over', cat: 'Color',
  desc: 'Put an image with transparency on top of another.',
  params: [P('top', 'img', undefined, 'the upper image'), P('bottom', 'img', undefined, 'the lower image')],
  chunks: ['blend'],
  glsl: ($) => `return blendOver(0, ${$.bottom()}, ${$.top()}, 1.0);`,
  example: 'let dot = mask <| RED {circle <| radius 30}\nOUTPUT = over <| dot {checker <| 10}',
});
def({
  name: 'invert', cat: 'Color', desc: 'Negative: black becomes white, colours their opposite.', params: [SRC],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(1.0 - c.rgb, c.a);`,
  example: 'OUTPUT = invert <| {worley-noise <| 12}',
});
def({
  name: 'grayscale', cat: 'Color', desc: 'Remove the colour, keep the brightness.', params: [SRC],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(vec3(lum(c)), c.a);`,
  example: 'OUTPUT = grayscale <| {hsv <| X}',
});
def({
  name: 'threshold', cat: 'Color',
  desc: 'Black where the image is darker than the level, white where it is brighter.',
  params: [SRC, P('level', 'num', 0.5, 'the cut-off brightness (0 to 1)'), P('softness', 'num', 0, 'width of the soft transition (0 to 1)')],
  glsl: ($) => `vec4 c = ${$.src()};
  float s = max(${$.softness()} * 0.5, 1e-4);
  float l = ${$.level()};
  return vec4(vec3(smoothstep(l - s, l + s, lum(c))), c.a);`,
  example: 'OUTPUT = threshold <| {perlin-noise <| 20 4} 0.5 0.05',
});
def({
  name: 'levels', cat: 'Color',
  desc: 'Stretch the brightness range: low becomes black, high becomes white, gamma bends the middle.',
  params: [SRC, P('low', 'num', 0, 'input black point'), P('high', 'num', 1, 'input white point'), P('gamma', 'num', 1, 'above 1 brightens the middle')],
  glsl: ($) => `vec4 c = ${$.src()};
  float lo = ${$.low()};
  vec3 v = clamp((c.rgb - lo) / max(${$.high()} - lo, 1e-5), 0.0, 1.0);
  return vec4(pow(v, vec3(1.0 / max(${$.gamma()}, 1e-4))), c.a);`,
  example: 'OUTPUT = levels <| {perlin-noise <| 20 4} 0.3 0.7',
});
def({
  name: 'brightness', cat: 'Color', desc: 'Add (or with a negative amount, remove) light.',
  params: [SRC, P('amount', 'num', 0, '−1 to 1')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(c.rgb + ${$.amount()}, c.a);`,
  example: 'OUTPUT = brightness <| {perlin-noise <| 20} 0.3',
});
def({
  name: 'contrast', cat: 'Color', desc: 'Push colours away from (or towards) middle gray.',
  params: [SRC, P('amount', 'num', 1, '1: unchanged · above 1: more contrast · below 1: less')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4((c.rgb - 0.5) * ${$.amount()} + 0.5, c.a);`,
  example: 'OUTPUT = contrast <| {perlin-noise <| 20 4} 2.5',
});
def({
  name: 'saturation', cat: 'Color', desc: 'Make colours stronger or duller.',
  params: [SRC, P('amount', 'num', 1, '0: gray · 1: unchanged · 2: twice as colourful')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(mix(vec3(lum(c)), c.rgb, ${$.amount()}), c.a);`,
  example: 'OUTPUT = saturation <| {gradient <| RED BLUE} 0.3',
});
def({
  name: 'hue-shift', cat: 'Color', desc: 'Turn every colour around the colour wheel.',
  params: [SRC, P('degrees', 'num', 0, '0 to 360')], chunks: ['color'],
  glsl: ($) => `vec4 c = ${$.src()};
  vec3 h = rgb2hsv(clamp(c.rgb, 0.0, 1.0));
  h.x = fract(h.x + ${$.degrees()} / 360.0);
  return vec4(hsv2rgb(h), c.a);`,
  example: 'OUTPUT = hue-shift <| {gradient <| RED YELLOW} 120',
});
def({
  name: 'colorize', cat: 'Color',
  desc: 'Paint a grayscale image with two colours: from for black, to for white.',
  params: [SRC, P('from', 'col', [0, 0, 0], 'colour for black'), P('to', 'col', [1, 1, 1], 'colour for white')],
  glsl: ($) => `vec4 c = ${$.src()};
  vec4 k = mix(${$.from()}, ${$.to()}, clamp(lum(c), 0.0, 1.0));
  return vec4(k.rgb, k.a * c.a);`,
  example: 'OUTPUT = colorize <| {perlin-noise <| 25 5} #0b1d3a #e8d9b0',
});
def({
  name: 'posterize', cat: 'Color', desc: 'Reduce every channel to a few steps.',
  params: [SRC, P('levels', 'num', 4, 'steps per channel (2 or more)')],
  glsl: ($) => `vec4 c = ${$.src()};
  float n = max(floor(${$.levels()}), 2.0);
  return vec4(floor(clamp(c.rgb, 0.0, 0.9999) * n) / (n - 1.0), c.a);`,
  example: 'OUTPUT = posterize <| {perlin-noise <| 25 4} 5',
});
def({
  name: 'rgb', cat: 'Color', desc: 'Build a colour image from three grayscale images (or numbers).',
  params: [P('r', 'num', 0, 'red'), P('g', 'num', 0, 'green'), P('b', 'num', 0, 'blue'), P('a', 'num', 1, 'opacity')],
  glsl: ($) => `return vec4(${$.r()}, ${$.g()}, ${$.b()}, ${$.a()});`,
  example: 'OUTPUT = rgb <| X Y {perlin-noise <| 20}',
});
def({
  name: 'hsv', cat: 'Color', desc: 'Build a colour from hue, saturation and value (each 0 to 1; numbers or images).',
  params: [P('h', 'num', 0, 'hue, 0 to 1 around the colour wheel'), P('s', 'num', 1, 'saturation'), P('v', 'num', 1, 'value (brightness)')],
  chunks: ['color'],
  glsl: ($) => `return vec4(hsv2rgb(vec3(fract(${$.h()}), clamp(${$.s()}, 0.0, 1.0), ${$.v()})), 1.0);`,
  example: 'OUTPUT = hsv <| X 0.8 1',
});
def({
  name: 'channel', cat: 'Color', desc: 'Take one channel of an image as a grayscale image.',
  params: [SRC, P('pick', 'enum', 'luma', 'r · g · b · a · luma (brightness)', { opts: ['r', 'g', 'b', 'a', 'luma'] })],
  glsl: ($) => `vec4 c = ${$.src()};
  return gray(${$.pick === 'luma' ? 'lum(c)' : 'c.' + $.pick});`,
  example: 'OUTPUT = channel <| {rgb <| X Y 0} r',
});
def({
  name: 'set-alpha', cat: 'Color', desc: 'Set the opacity of an image (a number, or an image per pixel).',
  params: [SRC, P('alpha', 'num', 1, '0: transparent · 1: opaque')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(c.rgb, clamp(${$.alpha()}, 0.0, 1.0));`,
  example: 'OUTPUT = set-alpha <| RED {gradient}',
});
def({
  name: 'mask', cat: 'Color', desc: 'Cut an image out with a mask: keep it where the mask is white.',
  params: [SRC, P('by', 'img', undefined, 'the mask: white keeps, black removes')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(c.rgb, c.a * clamp(lum(${$.by()}), 0.0, 1.0));`,
  example: 'OUTPUT = mask <| {perlin-noise <| 10 4} {circle <| radius 40}',
});

// ---------------------------------------------------------------- Math
def({
  name: 'min', cat: 'Math', desc: 'The darker of two images, per channel.',
  params: [P('a', 'img', undefined, 'first image'), P('b', 'img', undefined, 'second image')],
  glsl: ($) => `vec4 x = ${$.a()};
  vec4 y = ${$.b()};
  return vec4(min(x.rgb, y.rgb), max(x.a, y.a));`,
  example: 'OUTPUT = min <| {lines <| 10 4} {lines <| 10 4 90}',
});
def({
  name: 'max', cat: 'Math', desc: 'The brighter of two images, per channel.',
  params: [P('a', 'img', undefined, 'first image'), P('b', 'img', undefined, 'second image')],
  glsl: ($) => `vec4 x = ${$.a()};
  vec4 y = ${$.b()};
  return vec4(max(x.rgb, y.rgb), max(x.a, y.a));`,
  example: 'OUTPUT = max <| {lines <| 10 1} {lines <| 10 1 90}',
});
def({
  name: 'abs', cat: 'Math', desc: 'Make negative values positive.', params: [SRC],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(abs(c.rgb), c.a);`,
  example: 'OUTPUT = abs <| {{waves <| 20} - 0.5}',
});
def({
  name: 'power', cat: 'Math', desc: 'Raise every channel to a power: above 1 darkens the middle, below 1 brightens it.',
  params: [SRC, P('exponent', 'num', 2, 'the power')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(pow(max(c.rgb, 0.0), vec3(${$.exponent()})), c.a);`,
  example: 'OUTPUT = power <| {perlin-noise <| 20 4} 3',
});
def({
  name: 'remap', cat: 'Math', desc: 'Map values from one range to another (not clamped).',
  params: [SRC, P('low', 'num', 0, 'old low'), P('high', 'num', 1, 'old high'), P('to-low', 'num', 0, 'new low'), P('to-high', 'num', 1, 'new high')],
  glsl: ($) => `vec4 c = ${$.src()};
  float lo = ${$.low()};
  vec3 t = (c.rgb - lo) / max(${$.high()} - lo, 1e-6);
  return vec4(mix(vec3(${$['to-low']()}), vec3(${$['to-high']()}), t), c.a);`,
  example: 'OUTPUT = remap <| {perlin-noise <| 20} 0.3 0.7 0 1',
});
def({
  name: 'smoothstep', cat: 'Math', desc: 'A soft step: 0 below low, 1 above high, a smooth S-curve between.',
  params: [SRC, P('low', 'num', 0, 'where the curve starts'), P('high', 'num', 1, 'where it ends')],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(smoothstep(vec3(${$.low()}), vec3(${$.high()}), c.rgb), c.a);`,
  example: 'OUTPUT = smoothstep <| {perlin-noise <| 20 4} 0.45 0.55',
});
def({
  name: 'fract', cat: 'Math', desc: 'Keep only the part after the decimal point: repeats any ramp as a saw tooth.',
  params: [SRC],
  glsl: ($) => `vec4 c = ${$.src()};
  return vec4(fract(c.rgb), c.a);`,
  example: 'OUTPUT = fract <| {{perlin-noise <| 30 3} * 6}',
});

// ---------------------------------------------------------------- Effects
const blurBody = (S, R, axis) => `float r = max(${R}, 0.0);
  if (r <= 0.0) return ${S('p')};
  float sigma = r * 0.5;
  float stp = sigma * 3.0 / 12.0;
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int i = -12; i <= 12; i++) {
    float o = float(i) * stp;
    float w = exp(-0.5 * o * o / (sigma * sigma));
    vec4 c = ${S(axis === 'x' ? 'p + vec2(o, 0.0)' : 'p + vec2(0.0, o)')};
    acc += w * vec4(c.rgb * c.a, c.a);
    wsum += w;
  }
  acc /= wsum;
  return vec4(acc.rgb / max(acc.a, 1e-6), acc.a);`;
def({
  name: 'blur', cat: 'Effects',
  desc: 'A soft Gaussian blur. Rendered in two extra GPU passes, so it is fast even when large.',
  params: [SRC, P('radius', 'num', 2, 'blur size in units')],
  build: (c, v) => {
    if (v.src.k !== 'img' || (v.radius.k === 'num' && v.radius.v <= 0)) return v.src;
    const t = c.materialize(v.src);
    const h = c.custom((at) => blurBody(at.img(t), at.num(v.radius), 'x'));
    const ht = c.materialize(h);
    return c.custom((at) => blurBody(at.img(ht), at.num(v.radius), 'y'));
  },
  example: 'OUTPUT = blur <| {checker <| 10} 3',
});
def({
  name: 'sharpen', cat: 'Effects', desc: 'Make edges crisper (unsharp mask).',
  params: [SRC, P('amount', 'num', 1, 'strength'), P('radius', 'num', 1, 'size of the edges to sharpen, in units')],
  build: (c, v) => {
    const b = c.apply('blur', { src: v.src, radius: v.radius });
    return c.custom((at) => `vec4 s = ${at.img(v.src)('p')};
  vec4 b = ${at.img(b)('p')};
  return vec4(s.rgb + ${at.num(v.amount)} * (s.rgb - b.rgb), s.a);`);
  },
  example: 'OUTPUT = sharpen <| {perlin-noise <| 20 3} 2 1',
});
def({
  name: 'glow', cat: 'Effects', desc: 'Let bright parts glow: a blurred copy of the highlights is added on top.',
  params: [SRC, P('radius', 'num', 4, 'glow size in units'), P('strength', 'num', 1, 'glow brightness'),
    P('threshold', 'num', 0.5, 'only parts brighter than this glow')],
  build: (c, v) => {
    const bright = c.custom((at) => `vec4 c = ${at.img(v.src)('p')};
  float th = ${at.num(v.threshold)};
  return vec4(max(c.rgb - th, 0.0) / max(1.0 - th, 1e-4), c.a);`);
    const b = c.apply('blur', { src: bright, radius: v.radius });
    return c.custom((at) => `vec4 s = ${at.img(v.src)('p')};
  vec4 g = ${at.img(b)('p')};
  float k = ${at.num(v.strength)};
  return vec4(s.rgb + k * g.rgb * g.a, max(s.a, clamp(g.a * k, 0.0, 1.0)));`);
  },
  example: 'OUTPUT = glow <| {rings <| 12 1} 3 1.5 0.2',
});
def({
  name: 'edges', cat: 'Effects', desc: 'Find edges (Sobel filter): white where the brightness changes quickly.',
  params: [{ ...SRC, mat: true }, P('width', 'num', 0.3, 'distance between the samples, in units'), P('strength', 'num', 1, 'brightness of the edges')],
  glsl: ($) => {
    const s = (dx, dy) => `lum(${$.src(`p + vec2(${dx}, ${dy}) * e`)})`;
    return `float e = max(${$.width()}, 1e-4);
  float tl = ${s(-1, -1)}, tc = ${s(0, -1)}, tr = ${s(1, -1)};
  float ml = ${s(-1, 0)}, mr = ${s(1, 0)};
  float bl = ${s(-1, 1)}, bc = ${s(0, 1)}, br = ${s(1, 1)};
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
  return gray(clamp(length(vec2(gx, gy)) * 0.25 * ${$.strength()}, 0.0, 1.0));`;
  },
  example: 'OUTPUT = edges <| {voronoi <| 14} 0.4 4',
});
def({
  name: 'emboss', cat: 'Effects', desc: 'Make the image look pressed into metal, lit from one side.',
  params: [{ ...SRC, mat: true }, P('angle', 'num', 45, 'light direction in degrees'), P('strength', 'num', 2, 'depth'),
    P('width', 'num', 0.3, 'distance between the samples, in units')],
  glsl: ($) => `float a = radians(${$.angle()});
  vec2 d = vec2(cos(a), sin(a)) * max(${$.width()}, 1e-4);
  float v = lum(${$.src('p - d')}) - lum(${$.src('p + d')});
  return vec4(vec3(0.5 + v * ${$.strength()}), ${$.src('p')}.a);`,
  example: 'OUTPUT = emboss <| {perlin-noise <| 15 5} 45 3',
});
def({
  name: 'vignette', cat: 'Effects', desc: 'Darken the corners.',
  params: [SRC, P('amount', 'num', 0.5, 'how dark the corners get (0 to 1)'), P('radius', 'num', 0.8, 'where darkening starts (0: centre, 1: middle of an edge)'),
    P('softness', 'num', 0.6, 'width of the transition')],
  glsl: ($, U) => `vec4 c = ${$.src()};
  float d = length((p / vec2(${U.W}, ${U.H}) - 0.5) * 2.0);
  float r = ${$.radius()}, s = max(${$.softness()}, 1e-4);
  float v = 1.0 - ${$.amount()} * smoothstep(r - s * 0.5, r + s * 0.5, d);
  return vec4(c.rgb * v, c.a);`,
  example: 'OUTPUT = vignette <| {fill <| #e8d9b0} 0.7',
});
def({
  name: 'grain', cat: 'Effects', desc: 'Add film grain (random noise per pixel, or per cell).',
  params: [SRC, P('amount', 'num', 0.1, 'strength'), P('cell', 'num', 0, 'grain size in units; 0: one per pixel'), SEED],
  glsl: ($) => `vec4 c = ${$.src()};
  float cs = ${$.cell()};
  float n = hash2(floor(p / (cs > 0.0 ? cs : PX)), ${$.seed()}) - 0.5;
  return vec4(c.rgb + n * ${$.amount()}, c.a);`,
  example: 'OUTPUT = grain <| {gradient <| #203040 #c0a080} 0.15',
});
def({
  name: 'dither', cat: 'Effects', desc: 'Reduce to a few levels per channel, with blue-noise dithering to keep the shading.',
  params: [SRC, P('levels', 'num', 2, 'levels per channel (2: black or white)'), P('cell', 'num', 0, 'dot size in units; 0: one per pixel')],
  samplers: ['uBlue'],
  glsl: ($) => `vec4 c = ${$.src()};
  float cs = ${$.cell()};
  float n = texture(uBlue, (floor(p / (cs > 0.0 ? cs : PX)) + 0.5) / 64.0).r;
  float L = max(floor(${$.levels()}) - 1.0, 1.0);
  return vec4(clamp(floor(c.rgb * L + n) / L, 0.0, 1.0), c.a);`,
  example: 'OUTPUT = dither <| {gradient} 2 0.5',
});
def({
  name: 'halftone', cat: 'Effects', desc: 'Print-style halftone: black dots, bigger where the image is darker.',
  params: [SRC, P('size', 'num', 4, 'distance between dots in units'), P('angle', 'num', 45, 'angle of the dot grid in degrees')],
  glsl: ($) => `float a = radians(${$.angle()});
  float s = max(${$.size()}, 1e-4);
  vec2 q = rot2(p, -a);
  vec2 cell = (floor(q / s) + 0.5) * s;
  float v = clamp(lum(${$.src('rot2(cell, a)')}), 0.0, 1.0);
  float r = s * 0.5 * 1.4142 * sqrt(1.0 - v);
  return gray(1.0 - edge(length(q - cell) - r, 0.0));`,
  example: 'OUTPUT = halftone <| {radial-gradient <| radius 70} 3',
});
def({
  name: 'chromatic', cat: 'Effects', desc: 'Chromatic aberration: red and blue drift apart towards the edges.',
  params: [SRC, P('amount', 'num', 0.5, 'drift at the edges, in units')],
  glsl: ($, U) => `vec2 d = (p - vec2(${U.W}, ${U.H}) * 0.5) / (${U.W} * 0.5) * ${$.amount()};
  vec4 m = ${$.src('p')};
  return vec4(${$.src('p + d')}.r, m.g, ${$.src('p - d')}.b, m.a);`,
  example: 'OUTPUT = chromatic <| {rings <| 10 1} 1.5',
});
def({
  name: 'pixelate', cat: 'Effects', desc: 'Big square pixels.',
  params: [SRC, P('size', 'num', 4, 'pixel size in units')],
  glsl: ($) => `float s = max(${$.size()}, 1e-4);
  return ${$.src('(floor(p / s) + 0.5) * s')};`,
  example: 'OUTPUT = pixelate <| {radial-gradient <| YELLOW RED} 5',
});

// ---------------------------------------------------------------- Images
const FITS = ['cover', 'contain', 'stretch'];
def({
  name: 'image', cat: 'Images',
  desc: 'A picture: the name of an image you added with the Images button, or a web address (the site must allow other pages to use its images).',
  params: [P('src', 'str', undefined, 'an added image\'s name, or a https:// address, in "quotes"'),
    P('fit', 'enum', 'cover', 'cover: fill the canvas, cropping · contain: whole picture, empty borders · stretch: fill exactly', { opts: FITS }),
    P('repeat', 'bool', false, 'repeat the picture outside its area instead of leaving it transparent')],
  build: (c, v, call) => {
    const img = c.image(v.src.v, call);
    return c.custom(() => {
      const size = {
        cover: 'U.x / U.y > ia ? vec2(U.x, U.x / ia) : vec2(U.y * ia, U.y)',
        contain: 'U.x / U.y > ia ? vec2(U.y * ia, U.y) : vec2(U.x, U.x / ia)',
        stretch: 'U',
      }[v.fit];
      return `vec2 U = vec2(${c.U.W}, ${c.U.H});
  vec2 isz = ${img.size};
  float ia = isz.x / max(isz.y, 1.0);
  vec2 sz = ${size};
  vec2 uv = (p - (U - sz) * 0.5) / sz;
  ${v.repeat ? 'uv = fract(uv);' : 'if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);'}
  return texture(${img.sampler}, uv);`;
    }, { samplers: [img.sampler] });
  },
  // no thumbnail in the reference: it would need your image (or an outside server)
  noThumb: true,
  example: '# add a picture with the Images button first; its file name goes in the quotes\nOUTPUT = pixelate <| {image <| "photo.jpg" fit cover} 2',
});

export const LIB = new Map(L.map((f) => [f.name, f]));

// Named values. Colours are [r, g, b] (0 to 1). W, H and CENTER depend on the canvas shape.
export const COLORS = {
  RED: [0.95, 0.05, 0.05], GREEN: [0.1, 0.72, 0.25], BLUE: [0.1, 0.3, 0.95], YELLOW: [0.98, 0.85, 0.1],
  ORANGE: [1, 0.55, 0.1], PURPLE: [0.55, 0.2, 0.8], PINK: [1, 0.45, 0.7], CYAN: [0.1, 0.85, 0.9],
  MAGENTA: [0.9, 0.1, 0.8], BROWN: [0.5, 0.3, 0.15], WHITE: [1, 1, 1], BLACK: [0, 0, 0], GRAY: [0.5, 0.5, 0.5],
  TRANSPARENT: [0, 0, 0, 0],
};
export const CONSTANTS = [
  ...Object.entries(COLORS).map(([name, v]) => ({ name, kind: 'color', v, desc: 'colour ' + JSON.stringify(v).replace(/,/g, ', ') })),
  { name: 'PI', kind: 'num', v: Math.PI, desc: '3.14159…' },
  { name: 'TAU', kind: 'num', v: Math.PI * 2, desc: '2 × PI' },
  { name: 'W', kind: 'num', desc: 'canvas width in units (always 100)' },
  { name: 'H', kind: 'num', desc: 'canvas height in units (100 × height / width)' },
  { name: 'CENTER', kind: 'vec', desc: 'the middle of the canvas {W/2, H/2}' },
  { name: 'X', kind: 'img', desc: 'image: 0 at the left edge to 1 at the right' },
  { name: 'Y', kind: 'img', desc: 'image: 0 at the top to 1 at the bottom' },
  { name: 'TIME', kind: 'img', desc: 'seconds since the preview started: using it animates the preview' },
];
export const CONST_NAMES = new Set(CONSTANTS.map((c) => c.name));

export const TYPE_NAMES = {
  img: 'image', col: 'colour', num: 'number', vec2: 'position {x, y}', enum: 'word', bool: 'yes / no', str: '"text"',
};

export function defaultText(p) {
  const d = p.d;
  if (d === undefined) return 'required';
  if (d === CENTER || (d && d.center)) return 'CENTER';
  if (d && d.same) return 'same as ' + d.same;
  if (Array.isArray(d)) return '{' + d.join(', ') + '}';
  if (typeof d === 'boolean') return d ? 'yes' : 'no';
  return String(d);
}

export function signature(fn) {
  return fn.name + ' <| ' + fn.params.map((p) => p.n).join(' ');
}
