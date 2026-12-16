// forest.js — dense night forest built from real tree model assets.
//
// The tree geometry is NOT generated here. It is loaded from GLB models
// (Quaternius "Ultimate Stylized Nature" pack, CC0 — see assets/trees) and
// instanced. Two things are done to the loaded models, both documented:
//   1. each model's per-material primitives are merged into one bark geometry
//      and one foliage geometry, with the material colour baked to vertex
//      colours (one draw call per model per part instead of 2-4);
//   2. the model is Y-warped so the trunk below the crown is stretched and the
//      crown sits high up, which is the look the art direction asked for
//      ("bare tall trunks, canopy high up"). Canopy start fraction and crown
//      stretch are parameters.
//
//   const forest = await createForest({ ground, treeUrls, farTreeUrls });
//   scene.add(forest.group);
//
// Requires an import map entry for "three/addons/" (GLTFLoader).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mulberry32, clamp, lerp } from './noise.js';

// Material-name based: Quaternius packs name leaf materials Green / DarkGreen
// and bark materials Wood / White / Black. Match on the material name only —
// mesh names contain the species ("PineTree_1_1"), which would misclassify.
const FOLIAGE_RE = /green|leaf|leaves|foliage|needle|blossom/i;
const BARK_RE = /wood|bark|trunk|white|black|rock|stone|stump/i;

// ---------------------------------------------------------------- wind
// Every tree is the same handful of models, so a still frame reads as cardboard
// unless something moves. The sway is done in the vertex shader: it costs no CPU
// per tree and it needs no per-frame matrix upload for a thousand instances.
const wind = { time: { value: 0 } };
const windShaders = [];

function applyWind(mat, amp) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.time;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 iRoot = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 iRoot = vec3(0.0);
      #endif
      float wPhase = iRoot.x * 0.31 + iRoot.z * 0.23;
      float wHeight = clamp(transformed.y, 0.0, 1.0);
      float wBend = wHeight * wHeight;
      float wGust = 0.55 + 0.45 * sin(uWindTime * 0.21 + iRoot.x * 0.017 + iRoot.z * 0.011);
      float wAmp = ${amp.toFixed(4)} * wBend * wGust;
      transformed.x += sin(uWindTime * 1.05 + wPhase) * wAmp;
      transformed.z += cos(uWindTime * 0.83 + wPhase * 1.27) * wAmp * 0.85;`
    );
    windShaders.push(shader);
  };
  mat.customProgramCacheKey = () => 'wind' + amp;
}

// ---------------------------------------------------------------- model load

function mergeParts(parts, k = 1) {
  let total = 0;
  const prepared = [];
  for (const p of parts) {
    let g = p.geo;
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    prepared.push({ g, color: p.color });
    total += g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let off = 0;
  for (const { g, color } of prepared) {
    const pa = g.attributes.position;
    const na = g.attributes.normal;
    const n = pa.count;
    for (let i = 0; i < n; i++) {
      const o = (off + i) * 3;
      pos[o] = pa.getX(i);
      pos[o + 1] = pa.getY(i);
      pos[o + 2] = pa.getZ(i);
      nor[o] = na.getX(i);
      nor[o + 1] = na.getY(i);
      nor[o + 2] = na.getZ(i);
      col[o] = color.r * k;
      col[o + 1] = color.g * k;
      col[o + 2] = color.b * k;
    }
    off += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// Normalise to height 1 with the base at y=0, then stretch the bare trunk so
// the crown starts at `canopyStart` of the final height.
function normaliseAndLift(bark, foliage, { canopyStart, canopyStretch, maxTrunkStretch }) {
  const barkBox = new THREE.Box3().setFromBufferAttribute(bark.attributes.position);
  const box = barkBox.clone();
  if (foliage) box.union(new THREE.Box3().setFromBufferAttribute(foliage.attributes.position));
  const height = box.max.y - box.min.y || 1;
  const cx = (barkBox.min.x + barkBox.max.x) / 2;
  const cz = (barkBox.min.z + barkBox.max.z) / 2;

  let split = 1;
  let a = 1;
  if (foliage) {
    const fMin = new THREE.Box3().setFromBufferAttribute(foliage.attributes.position).min.y;
    split = clamp((fMin - box.min.y) / height, 0.2, 0.88);
    const b = canopyStretch;
    // a*split / (a*split + b*(1-split)) = canopyStart
    a = (canopyStart * b * (1 - split)) / (split * (1 - canopyStart));
    a = clamp(a, 1, maxTrunkStretch);
  }
  const warp = (t) => (t < split ? t * a : a * split + (t - split) * (foliage ? canopyStretch : 1));
  const top = warp(1) || 1;

  for (const g of [bark, foliage]) {
    if (!g) continue;
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = (pa.getX(i) - cx) / height;
      const y = (pa.getY(i) - box.min.y) / height;
      const z = (pa.getZ(i) - cz) / height;
      pa.setXYZ(i, x, warp(y) / top, z);
    }
    pa.needsUpdate = true;
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return { trunkStretch: a, canopyStart: split, heightUnit: 1 };
}

async function loadTreeModel(url, loader, warpOpts) {
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const bark = [];
  const foliage = [];
  let doubleSided = false;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const matName = (mat && mat.name) || '';
    const color = mat && mat.color ? mat.color.clone() : new THREE.Color(0xffffff);
    if (mat && mat.side === THREE.DoubleSide) doubleSided = true;
    const isFoliage = !BARK_RE.test(matName) && FOLIAGE_RE.test(matName);
    (isFoliage ? foliage : bark).push({ geo, color });
  });
  if (!bark.length) throw new Error(`no geometry in ${url}`);

  /* Bark and leaf colours are scaled down here: at night the birch trunks were the
     brightest thing in frame after the sky, which is what made them read as plastic. */
  const barkGeo = mergeParts(bark, 0.5);
  const foliageGeo = foliage.length ? mergeParts(foliage, 0.62) : null;
  const info = normaliseAndLift(barkGeo, foliageGeo, warpOpts);
  const tris = (barkGeo.attributes.position.count + (foliageGeo ? foliageGeo.attributes.position.count : 0)) / 3;
  return { url, bark: barkGeo, foliage: foliageGeo, tris, doubleSided, info };
}

// ------------------------------------------------------------------ placement

function makePlacer(rng) {
  return function place({
    count, rMin, rMax, clearings, pathClearance, minSpacing, clusters,
    distToPath, heightAt, heightRange, modelCount, sink = 0.25, tilt = 0.03,
  }) {
    const out = [];
    const cell = Math.max(1, minSpacing);
    const grid = new Map();
    const key = (ix, iz) => `${ix},${iz}`;
    let attempts = 0;
    const maxAttempts = count * 60;
    while (out.length < count && attempts < maxAttempts) {
      attempts++;
      let x;
      let z;
      if (clusters && clusters.length && rng() < 0.62) {
        const c = clusters[Math.floor(rng() * clusters.length)];
        const ca = rng() * Math.PI * 2;
        const cr = Math.abs((rng() + rng() + rng() - 1.5) / 1.5) * c.sigma;
        x = c.x + Math.cos(ca) * cr;
        z = c.z + Math.sin(ca) * cr;
      } else {
        const ang = rng() * Math.PI * 2;
        const r = Math.sqrt(lerp(rMin * rMin, rMax * rMax, rng()));
        x = Math.cos(ang) * r;
        z = Math.sin(ang) * r;
      }

      let blocked = false;
      for (const c of clearings) {
        if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) { blocked = true; break; }
      }
      if (blocked) continue;
      if (distToPath && distToPath(x, z) < pathClearance) continue;

      const ix = Math.floor(x / cell);
      const iz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1 && !blocked; dx++) {
        for (let dz = -1; dz <= 1 && !blocked; dz++) {
          const arr = grid.get(key(ix + dx, iz + dz));
          if (!arr) continue;
          for (const p of arr) {
            if ((p.x - x) ** 2 + (p.z - z) ** 2 < cell * cell) { blocked = true; break; }
          }
        }
      }
      if (blocked) continue;

      const scale = lerp(heightRange[0], heightRange[1], Math.pow(rng(), 0.8));
      /* Width varies independently of height, so no two trees share a silhouette
         even when they use the same model. */
      const wide = 0.76 + rng() * 0.52;
      const p = {
        x,
        z,
        y: (heightAt ? heightAt(x, z) : 0) - sink,
        scale,
        wide,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * tilt * 2,
        tiltZ: (rng() - 0.5) * tilt * 2,
        modelIndex: Math.floor(rng() * modelCount),
        tint: (() => {
          const base = 0.5 + rng() * 0.46;
          return [base * (0.9 + rng() * 0.2), base * (0.92 + rng() * 0.18), base * (0.95 + rng() * 0.2)];
        })(),
      };
      out.push(p);
      const k = key(ix, iz);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(p);
    }
    return out;
  };
}

function buildInstanced(geometry, material, placements, castShadow, receiveShadow) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    e.set(p.tiltX, p.rotY, p.tiltZ);
    q.setFromEuler(e);
    v.set(p.x, p.y, p.z);
    s.set(p.scale * (p.wide || 1), p.scale, p.scale * (p.wide || 1));
    m.compose(v, q, s);
    mesh.setMatrixAt(i, m);
    c.setRGB(p.tint[0], p.tint[1], p.tint[2]);
    mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  if (mesh.computeBoundingSphere) mesh.computeBoundingSphere();
  return mesh;
}

// --------------------------------------------------------------------- public

export async function createForest(options = {}) {
  const {
    ground = null,
    treeUrls = [],
    farTreeUrls = treeUrls.slice(0, 3),
    heightAt = ground ? ground.heightAt : null,
    distToPath = ground ? ground.distToPath : null,
    count = 1100,
    radius = 150,
    innerRadius = 24,
    farCount = 900,
    farRadius = [148, 285],
    minSpacing = 3.4,
    seed = 20261210,
    clearings = [],
    pathClearance = 3.2,
    heightRange = [11, 31],
    farHeightRange = [10, 29],
    shadowRadius = 62,
    clusters = 14,
    clusterSpread = 9,
    tilt = 0.03,
    canopyStart = 0.62,
    canopyStretch = 0.9,
    maxTrunkStretch = 2.2,
    sink = 0.25,
    name = 'forest',
    noWind = false,
  } = options;

  if (!treeUrls.length) throw new Error('createForest: pass treeUrls (GLB urls)');

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const warpOpts = { canopyStart, canopyStretch, maxTrunkStretch };
  const nearModels = [];
  const farModels = [];

  for (const url of treeUrls) {
    try {
      nearModels.push(await loadTreeModel(url, loader, warpOpts));
    } catch (err) {
      console.warn('[forest] could not load', url, err && err.message);
    }
  }
  if (!nearModels.length) throw new Error('createForest: no tree models loaded');
  const farSource = farTreeUrls.length ? farTreeUrls : treeUrls.slice(0, 3);
  for (const url of farSource) {
    try {
      farModels.push(await loadTreeModel(url, loader, warpOpts));
    } catch (err) {
      console.warn('[forest] could not load far model', url, err && err.message);
    }
  }
  if (!farModels.length) farModels.push(nearModels[0]);

  const rng = mulberry32(seed);
  const place = makePlacer(rng);
  /* Cluster centres: real woods clump, they do not sit on an even lattice. */
  const clusterList = [];
  for (let i = 0; i < clusters; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(lerp(innerRadius * innerRadius, radius * radius, rng()));
    clusterList.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, sigma: clusterSpread * (0.6 + rng() * 0.8) });
  }
  const near = place({
    count, rMin: innerRadius, rMax: radius, clearings, pathClearance, minSpacing, clusters: clusterList,
    distToPath, heightAt, heightRange, modelCount: nearModels.length, sink, tilt,
  });
  const far = place({
    count: farCount, rMin: farRadius[0], rMax: farRadius[1], clearings, pathClearance: 0,
    minSpacing: 5.2, distToPath: null, heightAt, heightRange: farHeightRange,
    modelCount: farModels.length, sink, tilt,
  });

  const barkMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.94, metalness: 0.0, dithering: true,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.88, metalness: 0.0, dithering: true,
    side: THREE.DoubleSide,
  });
  foliageMat.shadowSide = THREE.FrontSide;
  /* Mobile build: the custom wind shader is off. It is the most likely cause of the
     launch crash on the phone, and a shader that fails to compile kills the whole page. */
  if (!options.noWind) {
    applyWind(barkMat, 0.012);
    applyWind(foliageMat, 0.05);
  }

  const group = new THREE.Group();
  group.name = name;

  let casters = 0;
  const bucket = (list, models, castShadowFn, withFoliage = true) => {
    const byModel = models.map(() => ({ caster: [], plain: [] }));
    for (const p of list) {
      const b = byModel[p.modelIndex] || byModel[0];
      const cast = castShadowFn(p);
      if (cast) casters++;
      (cast ? b.caster : b.plain).push(p);
    }
    byModel.forEach((b, i) => {
      const model = models[i];
      for (const [arr, cast] of [[b.caster, true], [b.plain, false]]) {
        if (!arr.length) continue;
        group.add(buildInstanced(model.bark, barkMat, arr, cast, true));
        if (model.foliage && withFoliage) group.add(buildInstanced(model.foliage, foliageMat, arr, cast, true));
      }
    });
  };

  /* THE NEAR TREES ARE LEAF CARDS, NOT POLYGONS. The solid low-poly canopy reads as
     folded card at any distance a player can walk to: hard flat edges, one green plate.
     Near and mid trees now carry three crossed alpha-cut leaf quads at canopy height
     instead of their solid crown (six triangles, one draw call per texture), with a per
     tree tone and size so the forest is not one repeated shape. The solid crowns stay in
     the far band only, where a tree is a couple of pixels wide and the silhouette is all
     that survives. */
  /* The solid crown stays on the near trees: with the cards alone the birches read as
     white bare antlers, because the crown was what gave the tree a body. The cards now
     sit over the crown in three layers and do the job they are good at, breaking the
     silhouette edge against the sky. */
  bucket(near, nearModels, (p) => Math.hypot(p.x, p.z) < shadowRadius, true);
  bucket(far, farModels, () => false);
  {
    const texLoader = new THREE.TextureLoader();
    const sets = [
      { c: './assets/foliage/leaf01_color.jpg', a: './assets/foliage/leaf01_opacity.jpg' },
      { c: './assets/foliage/leaf03_color.jpg', a: './assets/foliage/leaf03_opacity.jpg' },
    ];
    /* one geometry: three quads crossed at 60 degrees */
    const parts = [0, 1, 2].map((k) => { const g = new THREE.PlaneGeometry(1, 1).toNonIndexed(); g.rotateY((k * Math.PI) / 3); return g; });
    const total = parts.reduce((a, g) => a + g.attributes.position.count, 0);
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
    let o3 = 0, o2 = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, o3); nor.set(g.attributes.normal.array, o3); uv.set(g.attributes.uv.array, o2);
      o3 += g.attributes.position.array.length; o2 += g.attributes.uv.array.length;
    }
    const cardGeo = new THREE.BufferGeometry();
    cardGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    cardGeo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    cardGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    sets.forEach((set, ti) => {
      const colorTex = texLoader.load(set.c);
      const alphaTex = texLoader.load(set.a);
      colorTex.colorSpace = THREE.SRGBColorSpace;
      colorTex.wrapS = colorTex.wrapT = alphaTex.wrapS = alphaTex.wrapT = THREE.ClampToEdgeWrapping;
      const mat = new THREE.MeshStandardMaterial({
        /* THE LEAVES WERE THE BRIGHTEST THING AT NIGHT. He filmed a close pass through
           the canopy: flat cards, lit a bright yellow-green, reading as cardboard stuck in
           the air. At night a leaf is nearly black unless something lights it, so the card
           colour is pulled down to a dark olive and the sheen is gone. */
        map: colorTex, alphaMap: alphaTex, alphaTest: 0.45, transparent: false,
        side: THREE.DoubleSide, roughness: 1.0, metalness: 0.0, color: 0x44523c,
      });
      const mine = near.filter((_, i) => i % sets.length === ti);
      if (!mine.length) return;
      /* three card clusters per tree, at three heights, so a crown is a mass with a
         ragged edge rather than one blob on a stick */
      /* CARD SIZE. wf is a fraction of the tree's own height, so 0.54 on a 12 m tree put a
         6.5 m leaf card in the air - wider than the tree, which is why it read as a sheet
         of cardboard rather than foliage. Halved, and the crown keeps its ragged edge from
         the three layers instead of from one enormous quad. */
      const LAYERS = [
        { hf: 0.60, wf: 0.27, ox: 0.10, oy: -0.06, oz: -0.06 },
        { hf: 0.76, wf: 0.23, ox: -0.09, oy: 0.00, oz: 0.08 },
        { hf: 0.90, wf: 0.17, ox: 0.04, oy: 0.04, oz: 0.02 },
      ];
      const im = new THREE.InstancedMesh(cardGeo, mat, mine.length * LAYERS.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      const v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
      let n = 0;
      for (let i = 0; i < mine.length; i++) {
        const p = mine[i];
        const h = p.scale;
        for (let L = 0; L < LAYERS.length; L++) {
          const ly = LAYERS[L];
          const jitter = ((i * 29 + L * 13) % 7) / 7 - 0.5;
          e.set(0, p.rotY + (i % 3) * 0.4 + L * 0.7, 0); q.setFromEuler(e);
          v.set(p.x + h * (ly.ox + jitter * 0.12), p.y + h * (ly.hf + jitter * 0.03), p.z + h * (ly.oz - jitter * 0.10));
          const w = h * (ly.wf + ((i + L) % 5) * 0.025);
          sc.set(w, h * (ly.wf * 0.86), h * (ly.wf * 0.92 + ((i + L * 2) % 7) * 0.012));
          m4.compose(v, q, sc);
          im.setMatrixAt(n, m4);
          const k = 0.84 + ((i * 37 + L * 17) % 11) / 36;
          col.setRGB(p.tint[0] * k, p.tint[1] * k, p.tint[2] * k);
          im.setColorAt(n, col);
          n++;
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = false; im.receiveShadow = false;
      im.userData.canopyCards = true;
      group.add(im);
    });
  }

  const trisPerTree = nearModels.reduce((a, m) => a + m.tris, 0) / nearModels.length;
  const trisFar = farModels.reduce((a, m) => a + m.tris, 0) / farModels.length;

  return {
    group,
    setTime(t) {
      wind.time.value = t;
    },
    trees: near,
    farTrees: far,
    models: nearModels.map((m) => ({ url: m.url, tris: m.tris, trunkStretch: m.info.trunkStretch, canopyStart: m.info.canopyStart })),
    stats: {
      near: near.length,
      far: far.length,
      trisNear: Math.round(near.length * trisPerTree),
      trisFar: Math.round(far.length * trisFar),
      trisPerTree: Math.round(trisPerTree),
      casters,
      drawCalls: group.children.length,
      shadowRadius,
    },
    dispose() {
      group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      for (const m of [...nearModels, ...farModels]) {
        m.bark.dispose();
        if (m.foliage) m.foliage.dispose();
      }
      barkMat.dispose();
      foliageMat.dispose();
    },
  };
}
