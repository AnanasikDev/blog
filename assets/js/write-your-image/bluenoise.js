// A real blue-noise tile (void-and-cluster, Ulichney 1993), 64×64, toroidal, generated once.
// The same seed always gives the same tile, so images are reproducible. Takes ~50–150 ms.

export function blueNoise(size = 64, sigma = 1.5, seed = 7) {
  const N = size * size;
  // toroidal Gaussian kernel, indexed by offset
  const kernel = new Float64Array(N);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.min(x, size - x);
      const dy = Math.min(y, size - y);
      kernel[y * size + x] = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
    }
  }
  const energy = new Float64Array(N);
  const bits = new Uint8Array(N);
  const splat = (i, sign) => {
    const ix = i % size, iy = (i / size) | 0;
    for (let y = 0; y < size; y++) {
      const ky = ((y - iy + size) % size) * size;
      const row = y * size;
      for (let x = 0; x < size; x++) energy[row + x] += sign * kernel[ky + ((x - ix + size) % size)];
    }
  };
  const tightestCluster = () => {
    let best = -1, bv = -Infinity;
    for (let i = 0; i < N; i++) if (bits[i] && energy[i] > bv) { bv = energy[i]; best = i; }
    return best;
  };
  const largestVoid = () => {
    let best = -1, bv = Infinity;
    for (let i = 0; i < N; i++) if (!bits[i] && energy[i] < bv) { bv = energy[i]; best = i; }
    return best;
  };

  // deterministic random start: about 10% ones
  let s = seed >>> 0;
  const rand = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let ones = 0;
  const target = Math.floor(N * 0.1);
  while (ones < target) {
    const i = Math.floor(rand() * N);
    if (!bits[i]) { bits[i] = 1; splat(i, 1); ones++; }
  }
  // spread the initial points evenly
  for (let guard = 0; guard < N; guard++) {
    const c = tightestCluster();
    bits[c] = 0; splat(c, -1);
    const v = largestVoid();
    bits[v] = 1; splat(v, 1);
    if (v === c) break;
  }

  const rank = new Int32Array(N).fill(-1);
  const proto = bits.slice();
  const protoEnergy = energy.slice();
  // phase 1: remove the ones, tightest cluster first, ranking downwards
  for (let r = ones - 1; r >= 0; r--) {
    const c = tightestCluster();
    bits[c] = 0; splat(c, -1);
    rank[c] = r;
  }
  // phases 2 and 3: from the prototype, fill the largest voids, ranking upwards
  bits.set(proto);
  energy.set(protoEnergy);
  for (let r = ones; r < N; r++) {
    const v = largestVoid();
    bits[v] = 1; splat(v, 1);
    rank[v] = r;
  }
  const out = new Uint8Array(N);
  for (let i = 0; i < N; i++) out[i] = Math.floor((rank[i] * 256) / N);
  return out;
}
