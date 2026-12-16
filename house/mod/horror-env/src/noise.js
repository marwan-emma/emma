// Tiny deterministic noise helpers shared by ground.js and forest.js.
// No dependencies, no textures, no external assets. Same seed -> same world.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(edge0, edge1, x) {
  const d = edge1 - edge0;
  const t = clamp(d === 0 ? 0 : (x - edge0) / d);
  return t * t * (3 - 2 * t);
}

function hash2i(x, y, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise, 0..1. Pass a positive integer `period` to make it tile
// (lattice coordinates wrap), which is what the tiling ground textures use.
export function noise2(x, y, seed = 0, period = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (a, b) => {
    let ix = a;
    let iy = b;
    if (period > 0) {
      ix = ((ix % period) + period) % period;
      iy = ((iy % period) + period) % period;
    }
    return hash2i(ix, iy, seed);
  };
  const n00 = wrap(xi, yi);
  const n10 = wrap(xi + 1, yi);
  const n01 = wrap(xi, yi + 1);
  const n11 = wrap(xi + 1, yi + 1);
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

// Fractal value noise, 0..1.
export function fbm2(x, y, { seed = 0, octaves = 4, lacunarity = 2, gain = 0.5, period = 0 } = {}) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq, y * freq, seed + i * 131, period ? period * freq : 0);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

// Same, signed -1..1.
export const fbm2s = (x, y, o) => fbm2(x, y, o) * 2 - 1;
