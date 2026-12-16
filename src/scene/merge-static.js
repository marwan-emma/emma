/* Merge static geometry so a procedural scene stops being hundreds of draws.
   Buckets by material, layer mask, shadow flags and a coarse 6 m cell, so culling
   still throws away whole rooms instead of one merged mesh that is always drawn. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const KEY = (m, cell) => [
  m.material.uuid,
  m.layers.mask,
  m.castShadow ? 1 : 0,
  m.receiveShadow ? 1 : 0,
  cell,
].join('|');

export function mergeStatic(root, opts = {}) {
  const skip = opts.skip || null;
  const cellSize = opts.cell || 6;
  const minGroup = opts.minGroup || 3;
  root.updateMatrixWorld(true);

  const buckets = new Map();
  const victims = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    /* AN INSTANCED MESH CANNOT BE MERGED. mergeGeometries takes the base geometry only and
       drops every instance matrix, so an instanced foliage set collapses into one leaf card
       at the world origin. Measured 4:45: the raycast at the green clump in front of the
       porch returns a merged part whose victims are all forest meshes, and the hit point is
       the origin, not a tree. The instanced sets draw themselves in one call each anyway. */
    if (o.isInstancedMesh) return;
    if (!o.geometry || !o.geometry.attributes.position) return;
    if (o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length) return;
    if (o.material && o.material.transparent) return;      /* transparent draw order matters */
    /* A mesh with a material ARRAY (a wall whose outward face is timber and inward face is
       plaster) cannot be merged: mergeGeometries would keep one group index per face and the
       merged mesh would wear only the first material, so the whole wall turns timber. */
    if (Array.isArray(o.material)) return;
    if (skip && skip.test(o.name || '')) return;
    if (o.userData && o.userData.noMerge) return;
    let animated = false;
    for (let p = o; p; p = p.parent) { if (p.userData && (p.userData.animated || p.userData.noMerge)) { animated = true; break; } }
    if (animated) return;

    const box = new THREE.Box3().setFromObject(o);
    const cx = Math.floor(((box.min.x + box.max.x) / 2) / cellSize);
    const cz = Math.floor(((box.min.z + box.max.z) / 2) / cellSize);
    const key = KEY(o, cx + ',' + cz);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(o);
  });

  let merged = 0, removed = 0;
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const [bkey, list] of buckets) {
    if (list.length < minGroup) continue;
    const geos = [];
    const rel = new THREE.Matrix4();
    for (const m of list) {
      /* A prop that arrived after the last update still has an identity world matrix, and
         baking that puts the mesh at the origin: this is why a cabinet and a toilet lid
         were standing in the yard in front of the porch. Refresh each one before reading
         its world matrix. */
      m.updateWorldMatrix(true, false);
      const g = m.geometry.clone();
      rel.copy(inv).multiply(m.matrixWorld);
      g.applyMatrix4(rel);
      if (!g.attributes.uv) {
        /* mergeGeometries refuses mixed attribute sets; give it a flat uv */
        const n = g.attributes.position.count;
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      }
      geos.push(g);
    }
    let out = null;
    try { out = mergeGeometries(geos, false); } catch (e) { out = null; }
    if (!out) { geos.forEach((g) => g.dispose()); continue; }
    const first = list[0];
    const mesh = new THREE.Mesh(out, first.material);
    mesh.name = 'merged:' + (first.name || 'part');
    /* NOTHING IS ALLOWED TO BECOME ANONYMOUS. A merged mesh used to lose every victim's
       name, so a stray prop in the yard could only be described as "merged:part" and the
       hunt for it cost a night. Every victim is logged with its name and world box, and
       the record is hung on the merged mesh itself as well as on the window. */
    if (typeof window !== 'undefined') {
      window.__mergeLog = window.__mergeLog || [];
      const rec = { merged: mesh.name, cell: String(bkey).split('|').pop(), victims: [] };
      for (const m of list) {
        const vb = new THREE.Box3().setFromObject(m);
        rec.victims.push({
          n: m.name || '(unnamed)',
          chain: (() => { const a = []; for (let p = m; p && a.length < 4; p = p.parent) a.push(p.name || '(' + p.type + ')'); return a.join('<'); })(),
          b: [vb.min.x, vb.min.y, vb.min.z, vb.max.x, vb.max.y, vb.max.z].map((v) => Math.round(v * 100) / 100),
        });
      }
      mesh.userData.mergeVictims = rec.victims;
      window.__mergeLog.push(rec);
    }
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.layers.mask = first.layers.mask;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    merged++;
    for (const m of list) {
      removed++;
      if (m.parent) m.parent.remove(m);
    }
  }
  if (typeof window !== 'undefined') window.__mergeInfo = { merged, removed };
  return { merged, removed };
}

/* SHARE ONE MATERIAL BETWEEN MESHES THAT WOULD SHADE IDENTICALLY. Measured in the living
   room: 256 static meshes carried 165 distinct materials and 83 distinct textures, so the
   merge below could only bucket a handful of them and the scene sat at 299 draw calls.
   Two materials with the same maps and the same scalars produce the same pixels, so giving
   every one of those meshes a single shared instance costs nothing visually and is the
   thing that lets the merge actually fire. Skipped: material arrays, transparent surfaces
   (draw order), anything under a node marked animated or noMerge (a per-frame tint would
   otherwise leak across every mesh that shares the instance), and anything a material's own
   userData marks noShare. */
export function shareMaterials(root) {
  root.updateMatrixWorld(true);
  const bySig = new Map();
  let shared = 0, freed = 0;
  const sig = (m) => {
    const u = (t) => (t ? t.uuid : '-');
    return [
      m.type,
      m.color ? m.color.getHexString() : '-',
      u(m.map), u(m.normalMap), u(m.roughnessMap), u(m.metalnessMap), u(m.aoMap), u(m.emissiveMap),
      u(m.alphaMap), u(m.lightMap),
      m.emissive ? m.emissive.getHexString() : '-',
      m.emissiveIntensity, m.roughness, m.metalness, m.envMapIntensity,
      m.side, m.alphaTest, m.depthWrite ? 1 : 0, m.vertexColors ? 1 : 0, m.flatShading ? 1 : 0,
    ].join('|');
  };
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) return;
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent) return;
    if (m.userData && m.userData.noShare) return;
    for (let p = o; p; p = p.parent) {
      if (p.userData && (p.userData.animated || p.userData.noMerge)) return;
    }
    const k = sig(m);
    const first = bySig.get(k);
    if (!first) { bySig.set(k, m); return; }
    if (first === m) return;
    o.material = first;
    shared++; freed++;
  });
  return { distinct: bySig.size, shared, freed };
}
