// Example programs for the Examples menu (the first one is the starting program).

export const EXAMPLES = [
  {
    name: 'Bricks over red',
    code: `# Bricks mixed into a red background by a cloudy noise.
let bg = fill <| color RED          # or {0.95, 0.05, 0.05}
let br = brick <| width 10 height 5
let br1 = brick <| 10 5
br1 = transpose <| br1
br1 = shift <| br1 0 10
let ns = perlin-noise <| scale 10 octaves 3
OUTPUT = lerp <| {br1 * br} bg ns
`,
  },
  {
    name: 'Sunset',
    code: `# A gradient sky, a soft sun and dithered hills.
let sky = gradient <| from #1b2a49 to #f2a65a angle 90
let sun = circle <| center {50, H * 0.5} radius 12 softness 1.5
let glowing = glow <| {sun * YELLOW} radius 8 strength 1.2 threshold 0.2
let hills = threshold <| {Y + 0.25 * {perlin-noise <| scale 30 octaves 2} - 0.55} 0.2 0.02
let scene = blend <| sky glowing screen
scene = lerp <| scene {#2a1838} hills
OUTPUT = vignette <| {dither <| scene 6} 0.4
`,
  },
  {
    name: 'Marble',
    code: `# Marble: stripes bent by fractal noise, then coloured.
let n = perlin-noise <| scale 18 octaves 5 style turbulence
let veins = waves <| wavelength 14 angle 30
veins = warp <| veins n amount 8
let marble = colorize <| {power <| veins 3} #f4efe6 #3d4451
OUTPUT = sharpen <| marble 0.6
`,
  },
  {
    name: 'Stained glass',
    code: `# Voronoi cells with random colours, lead lines on top.
let cells = voronoi <| scale 9 seed 3
let tint = hsv <| {cells} 0.55 0.9
let lead = voronoi <| scale 9 seed 3 mode borders thickness 0.8
let glass = tint * {0.75 + 0.35 * {simplex-noise <| scale 40}}
OUTPUT = lerp <| glass {#151515} lead
`,
  },
  {
    name: 'Kaleidoscope',
    code: `# Turbulent noise folded into a kaleidoscope; it turns slowly (TIME).
let n = simplex-noise <| scale 20 octaves 4 style ridged offset {TIME * 2, 0}
let col = hsv <| {n * 0.6 + 0.5} 0.8 {n}
let k = kaleidoscope <| col 8 angle {TIME * 5}
OUTPUT = vignette <| {glow <| k 3 0.8} 0.6
`,
  },
  {
    name: 'Halftone poster',
    code: `# Rings and a twirl, printed as a halftone with colour fringes.
let r = rings <| spacing 8 thickness 3 softness 1
r = twirl <| r 220 45
let poster = colorize <| r #0b3954 #ffd166
OUTPUT = chromatic <| {halftone <| poster 3 angle 30} 0.6
`,
  },
  {
    name: 'Tiles',
    code: `# Seamless tiles: tile yes makes noise repeat across the edges.
let n = worley-noise <| scale 8 mode edges tile yes
let tiles = checker <| 25
let base = lerp <| #e8d8c3 #b9a184 tiles
let grooves = smoothstep <| n 0 0.3
let stone = base * {0.6 + 0.4 * grooves}
let relief = emboss <| grooves 135 1.5
OUTPUT = blend <| stone relief overlay
`,
  },
  {
    name: 'Noise gallery',
    code: `# Six noises side by side: white, value, perlin, simplex, worley, blue.
let a = white-noise <| cell 1
let b = value-noise <| scale 8 octaves 4
let c = perlin-noise <| scale 8 octaves 4
let d = simplex-noise <| scale 8 octaves 4
let e = worley-noise <| scale 8
let f = blue-noise <| cell 1
let s1 = threshold <| X {1 / 6}
let s2 = threshold <| X {2 / 6}
let s3 = threshold <| X {3 / 6}
let s4 = threshold <| X {4 / 6}
let s5 = threshold <| X {5 / 6}
let out = lerp <| a b s1
out = lerp <| out c s2
out = lerp <| out d s3
out = lerp <| out e s4
OUTPUT = lerp <| out f s5
`,
  },
  {
    name: 'Woven',
    code: `# Two sets of lines over and under each other.
let h = lines <| spacing 6 thickness 4.6 softness 0.8
let v = transpose <| h
let pick = checker <| 6
# where pick is white the vertical threads are on top, elsewhere the horizontal ones
let top = lerp <| {h * #c44536} {v * #2f6f6a} {pick * v + {1 - pick} * {1 - h}}
OUTPUT = grain <| {vignette <| top 0.3} 0.06
`,
  },
  {
    name: 'Spiral galaxy',
    code: `# A spiral, twisted noise and a soft core.
let arms = spiral <| spacing 22 thickness 7 arms 2 softness 5
let dust = perlin-noise <| scale 25 octaves 5
let stars = threshold <| {white-noise <| cell 0.3} 0.985
let core = radial-gradient <| from WHITE to BLACK radius 25
let g = {arms * dust * 1.6 + core * core} * {radial-gradient <| radius 55}
g = twirl <| g 120 60
let sky = colorize <| g #05030f #9fc5ff
OUTPUT = glow <| {sky + stars} 2 0.7 0.6
`,
  },
  {
    name: 'Your picture',
    code: `# Use a picture: click Images, add one from your device, then put its name here.
# A web address works too, if that site allows other pages to use its pictures:
#   image <| "https://example.com/picture.jpg"
let pic = image <| "photo.jpg" fit cover
let toon = posterize <| {saturation <| pic 1.3} 5
let ink = edges <| pic 0.25 2
OUTPUT = toon * {1 - ink}
`,
  },
];
