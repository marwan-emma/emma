// ground.js — night terrain for the horror scene.
//
// One mesh, no edges: a large heightfield that rises into low hills far out,
// so the horizon is a silhouette instead of a cut plane, and fog finishes the
// job. Textures are generated at runtime on a canvas (no external assets).
//
//   const ground = createGround({ seed: 7 });
//   scene.add(ground.mesh);
//   ground.heightAt(x, z);      // terrain height, use it to seat props
//   ground.distToPath(x, z);    // metres to the implied dirt path

import * as THREE from 'three';
import { fbm2, smoothstep, clamp, lerp } from './noise.js';

// A path from the south treeline into the house clearing, plus a fork east.
// The path *mesh* is someone else's job; this only paints and flattens it.
export const DEFAULT_PATH = [
  [3, 200], [-1, 158], [-7, 122], [-6, 96], [-1, 70], [4, 48], [3, 32], [0, 22],
];
export const DEFAULT_BRANCH = [
  [-6, 96], [18, 82], [46, 74], [76, 66],
];

export function distToPolyline(pts, x, z) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0];
    const az = pts[i][1];
    const dx = pts[i + 1][0] - ax;
    const dz = pts[i + 1][1] - az;
    const l2 = dx * dx + dz * dz || 1e-6;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

export function createGround(options = {}) {
  const {
    size = 700,
    segments = 200,
    seed = 1337,
    amplitude = 2.6,
    clearingRadius = 20,      // flat pad for the house
    clearingFalloff = 26,
    pathWidth = 2.8,
    pathFlatten = 0.45,
    hillStart = 150,
    hillSpan = 190,
    hillHeight = 30,
    path = DEFAULT_PATH,
    branch = DEFAULT_BRANCH,
    textureSize = 1024,
    detailSize = 512,
    detailRepeat = 320,
    anisotropy = 8,
    color = 0xffffff,
  } = options;

  const paths = [path, branch].filter(Boolean);
  const distToPath = (x, z) => {
    let d = Infinity;
    for (const p of paths) d = Math.min(d, distToPolyline(p, x, z));
    return d;
  };

  // ---- height field -------------------------------------------------------
  const heightAt = (x, z) => {
    const d = Math.hypot(x, z);
    let h = (fbm2(x * 0.010, z * 0.010, { seed, octaves: 4 }) - 0.5) * 2 * amplitude;
    h += (fbm2(x * 0.045, z * 0.045, { seed: seed + 7, octaves: 3 }) - 0.5) * 2 * amplitude * 0.22;

    // flat pad around the house, blended out
    h *= smoothstep(clearingRadius, clearingRadius + clearingFalloff, d);

    // the path sits in a shallow worn trough
    const pd = distToPath(x, z);
    h *= lerp(pathFlatten, 1, smoothstep(pathWidth * 0.9, pathWidth * 5.0, pd));

    // distant hills: no void, the horizon is a shape
    const hill = smoothstep(hillStart, hillStart + hillSpan, d);
    h += hill * hillHeight *
      (0.55 + 0.75 * fbm2(x * 0.006 + 31, z * 0.006 - 17, { seed: seed + 3, octaves: 3 }));
    return h;
  };

  // ---- geometry -----------------------------------------------------------
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const step = size / segments;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heightAt(x, z);
    pos.setY(i, y);

    // fake contact shading: slope darkening + mottling, multiplied over the map
    const hx = heightAt(x + step, z) - heightAt(x - step, z);
    const hz = heightAt(x, z + step) - heightAt(x, z - step);
    const slope = Math.min(1, Math.hypot(hx, hz) / (step * 1.6));
    const mottle = fbm2(x * 0.035, z * 0.035, { seed: seed + 11, octaves: 3 });
    let shade = (0.78 + 0.42 * mottle) * (1 - 0.42 * slope);
    // slightly warmer, darker where the path runs
    const onPath = 1 - smoothstep(pathWidth, pathWidth * 2.4, distToPath(x, z));
    shade *= 1 - 0.1 * onPath;
    shade = clamp(shade, 0.35, 1.25);
    colors[i * 3 + 0] = shade * 1.02;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade * 0.94;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // ---- textures -----------------------------------------------------------
  const albedo = makeAlbedoTexture({ size, textureSize, seed, path, branch, pathWidth, clearingRadius });
  const normalMap = makeDetailNormal({ detailSize, seed: seed + 51 });
  const roughnessMap = makeDetailRoughness({ detailSize, seed: seed + 77 });

  for (const t of [normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(detailRepeat, detailRepeat);
    t.anisotropy = anisotropy;
  }
  albedo.anisotropy = anisotropy;
  albedo.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshStandardMaterial({
    map: albedo,
    normalMap,
    /* roughnessMap removed: see below */
    vertexColors: true,
    color,
    /* THE GROUND WAS SHINY. He said the yard is glossy and there is no grass: the detail
       albedo is a floor scan with its gain pushed to 1.9, and the roughness map let a
       moon-wide sheen sit on top of it. No roughness map, no metalness, and the detail is
       turned down so the yard is matte earth rather than a polished floor. */
    roughness: 1.0, metalness: 0.0,
    metalness: 0.0,
    normalScale: new THREE.Vector2(1.3, 1.3),
    dithering: true,
  });

  /* Real forest floor tiled over the procedural albedo. The procedural map carries the
     path and the clearing, which a tiled photo cannot; multiplying a detail albedo into it
     adds the leaf litter, twig and soil breakup that a flat canvas cannot fake at 5 m.
     Gain is the inverse of the map's mean (0.49), so the average brightness is unchanged
     and only the contrast arrives. */
  if (options.detailAlbedo) {
    const da = new THREE.TextureLoader().load(options.detailAlbedo, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = anisotropy;
      mat.needsUpdate = true;
    });
    const rep = options.detailAlbedoRepeat || 120;
    const gain = options.detailAlbedoGain || 1.9;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.detailAlbedo = { value: da };
      shader.uniforms.detailRepeat = { value: rep };
      shader.uniforms.detailGain = { value: gain };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>',
          '#include <common>\nuniform sampler2D detailAlbedo;\nuniform float detailRepeat;\nuniform float detailGain;')
        .replace('#include <map_fragment>',
          '#include <map_fragment>\n  diffuseColor.rgb *= texture2D(detailAlbedo, vMapUv * detailRepeat).rgb * detailGain;');
    };
    mat.customProgramCacheKey = () => 'ground-detail-albedo';
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = true;

  return {
    mesh,
    heightAt,
    distToPath,
    size,
    paths,
    material: mat,
    dispose() {
      geo.dispose();
      mat.dispose();
      albedo.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Runtime textures
// ---------------------------------------------------------------------------

function makeCanvas(w, h) {
  if (typeof document === 'undefined') throw new Error('createGround needs a browser (document)');
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toPx(p, size, tex) {
  return [((p[0] + size / 2) / size) * tex, ((p[1] + size / 2) / size) * tex];
}

function makeAlbedoTexture({ size, textureSize, seed, path, branch, pathWidth, clearingRadius }) {
  const tex = textureSize;
  const canvas = makeCanvas(tex, tex);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // grass / soil mottle, per pixel
  const img = ctx.createImageData(tex, tex);
  const data = img.data;
  const px2world = size / tex;
  for (let py = 0; py < tex; py++) {
    const wz = py * px2world - size / 2;
    for (let px = 0; px < tex; px++) {
      const wx = px * px2world - size / 2;
      const a = fbm2(wx * 0.06, wz * 0.06, { seed: seed + 21, octaves: 4 });
      const b = fbm2(wx * 0.5, wz * 0.5, { seed: seed + 22, octaves: 2 });
      const t = clamp(a * 0.72 + b * 0.28);
      // dry grass -> moss -> bare soil
      const r = lerp(56, 80, t) + b * 13;
      const g = lerp(60, 78, t) + b * 11;
      const bl = lerp(42, 56, t) + b * 8;
      const i = (py * tex + px) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = bl;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // trampled ring around the house pad
  const c0 = toPx([0, 0], size, tex);
  const padR = (clearingRadius * 1.15 / size) * tex;
  const grad = ctx.createRadialGradient(c0[0], c0[1], padR * 0.15, c0[0], c0[1], padR);
  grad.addColorStop(0, 'rgba(78,68,54,0.55)');
  grad.addColorStop(0.75, 'rgba(72,62,50,0.35)');
  grad.addColorStop(1, 'rgba(60,56,44,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, tex, tex);

  // the implied dirt path
  const paint = (pts, w) => {
    const wpx = (w / size) * tex;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#4b4033';
    for (const [lw, alpha] of [[wpx * 3.2, 0.22], [wpx * 1.9, 0.45], [wpx * 1.05, 0.72]]) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = lw;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = toPx(p, size, tex);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    // uneven, broken edges
    ctx.globalAlpha = 0.5;
    for (let k = 0; k < 3; k++) {
      ctx.lineWidth = wpx * (0.5 + k * 0.35);
      ctx.strokeStyle = k % 2 ? '#544736' : '#3f3629';
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [x0, y0] = toPx(p, size, tex);
        const j = (Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453) % 1;
        const x = x0 + j * wpx * 0.7;
        const y = y0 + j * wpx * 0.5;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    ctx.restore();
  };
  if (path) paint(path, pathWidth * 2.0);
  if (branch) paint(branch, pathWidth * 1.45);

  const t = new THREE.CanvasTexture(canvas);
  t.needsUpdate = true;
  return t;
}

// Tileable normal map from a periodic height noise, so the repeat seam is invisible.
function makeDetailNormal({ detailSize, seed, strength = 3.4 }) {
  const n = detailSize;
  const h = new Float32Array(n * n);
  const lattice = 8;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      h[y * n + x] = fbm2((x / n) * lattice, (y / n) * lattice, {
        seed, octaves: 4, period: lattice,
      });
    }
  }
  const canvas = makeCanvas(n, n);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(n, n);
  const d = img.data;
  const at = (x, y) => h[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      d[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      d[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      d[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.needsUpdate = true;
  return t;
}

// Tileable roughness: 0.7..1.0 in the green channel (what MeshStandardMaterial reads).
function makeDetailRoughness({ detailSize, seed }) {
  const n = detailSize;
  const canvas = makeCanvas(n, n);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(n, n);
  const d = img.data;
  const lattice = 6;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const a = fbm2((x / n) * lattice, (y / n) * lattice, { seed, octaves: 4, period: lattice });
      const b = fbm2((x / n) * lattice * 4, (y / n) * lattice * 4, { seed: seed + 5, octaves: 3, period: lattice * 4 });
      const v = clamp(0.72 + 0.22 * a + 0.12 * (b - 0.5)) * 255;
      const i = (y * n + x) * 4;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.needsUpdate = true;
  return t;
}
