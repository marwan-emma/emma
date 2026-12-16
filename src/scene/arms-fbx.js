/* First-person arms, baked.

   The source is the rigged female arms model: 104 bones, five fingers of four joints
   each, and its own Fists Pose clip. None of that is needed at runtime, because the
   hands do not move relative to the camera - so the pose is applied once, offline, and
   the result is baked into a plain static mesh: no skeleton, no per-frame skinning, and
   a fifth of the triangles. That matters on the phone this ships to.

   The bake also records where each fist is, in metres, so the key and the torch hang off
   the hand instead of off a guess. */
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

/* where the RIGHT fist sits in eye space. It used to be the midpoint of both fists,
   which is only true while both arms are in the mesh; the left arm is dropped, so the
   fist is placed directly. ?handmid=x,y,z&hscale=s tune it from the URL without a
   rebuild, because every one of these numbers is judged from a frame. */
const HAND_MID = (() => {
  const q = typeof location !== 'undefined' && /[?&]handmid=(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+)/.exec(location.search);
  return q ? new THREE.Vector3(+q[1], +q[2], +q[3]) : new THREE.Vector3(0.125, -0.195, -0.55);
})();
const SCALE = (() => {
  const q = typeof location !== 'undefined' && /[?&]hscale=([0-9.]+)/.exec(location.search);
  return q ? +q[1] : 1.3;
})();

/* ---- the sleeve ----------------------------------------------------------
   Numbers measured off the bake, not guessed: the right forearm's vertices were
   sliced along their own principal axis and the axis point and radius recorded per
   slice. The sleeve is then a tube along that same axis, so it wraps the arm instead
   of floating around it. */
const SLEEVE = {
  wrist: [0.113, 1.676, -0.418],
  elbow: [0.183, 1.513, -0.287],
  rWrist: 0.042,
  rElbow: 0.047,
  hem: (() => {   /* where the sleeve stops, as a fraction from elbow to wrist */
    const q = typeof location !== 'undefined' && /[?&]hem=([0-9.]+)/.exec(location.search);
    return q ? +q[1] : 0.98;
  })(),
  gap: 0.006,       /* fabric clearance over the skin */
  cuff: 0.012,      /* how far the folded hem stands out */
  cuffLen: 0.045,   /* the fold's length along the arm */
  radial: 20,
};

/* a knit, so the sleeve is a surface with a weave in it rather than a flat colour */
function knitTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#2c3038'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 4) {
    g.fillStyle = (i % 8) ? '#353a43' : '#232730';
    g.fillRect(i, 0, 2, 64);
  }
  for (let j = 0; j < 64; j += 8) {
    g.fillStyle = 'rgba(0,0,0,0.10)';
    g.fillRect(0, j, 64, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 1.4);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let __sleeveMat = null;
function sleeveMaterial() {
  if (!__sleeveMat) {
    __sleeveMat = new THREE.MeshStandardMaterial({
      map: knitTexture(), color: 0xffffff, roughness: 0.94, metalness: 0.0, side: THREE.DoubleSide,
    });
  }
  return __sleeveMat;
}

/* a tube of rings with a radius per ring, so it can taper, fold out at the cuff and
   turn back inside: a plain cylinder cannot make a hem with an edge */
function sleeveGeometry(S) {
  const A = new THREE.Vector3().fromArray(S.wrist);
  const B = new THREE.Vector3().fromArray(S.elbow);
  const axis = A.clone().sub(B);
  const L = axis.length();
  const d = axis.clone().normalize();
  const up = new THREE.Vector3(0, 0, 1).cross(d);
  if (up.lengthSq() < 1e-8) up.set(1, 0, 0);
  up.normalize();
  const side = new THREE.Vector3().crossVectors(d, up).normalize();
  const rings = [];
  const at = (u, r) => rings.push({ c: B.clone().addScaledVector(d, u * L), r });
  const rOf = (u) => S.rElbow + (S.rWrist - S.rElbow) * u;
  const NU = 8;
  for (let i = 0; i <= NU; i++) {
    const u = S.hem * i / NU;
    at(u, rOf(u) + S.gap);
  }
  /* the fold: out over the hem, along it, then back inside the cuff */
  const uHem = S.hem, uEnd = S.hem + S.cuffLen / L;
  at(uHem, rOf(uHem) + S.gap + S.cuff);
  at(uEnd, rOf(uHem) + S.gap + S.cuff);
  at(uEnd, rOf(uHem) + S.gap * 0.35);
  at(uHem - 0.03, rOf(uHem) + S.gap * 0.35);
  const n = S.radial;
  const pos = [], uv = [], idx = [];
  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const p = ring.c.clone()
        .addScaledVector(up, Math.cos(a) * ring.r)
        .addScaledVector(side, Math.sin(a) * ring.r);
      pos.push(p.x, p.y, p.z);
      uv.push(ri / (rings.length - 1), k / n);
    }
  }
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let k = 0; k < n; k++) {
      const a = ri * n + k, b = ri * n + ((k + 1) % n);
      const c2 = (ri + 1) * n + k, e = (ri + 1) * n + ((k + 1) % n);
      idx.push(a, c2, b, b, c2, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildFbxArms(opts = {}) {
  let torchBaseZ = 0;
  /* dx,dy,dz,rx,ry,rz for the torch in the right fist */
  /* tipping it forward (rx -0.5, or yawing it off the view axis) turns the lens toward the
     eye and it reads as a bright grey disc, which is worse than the head above the
     knuckles; measured, so the barrel stays along the view axis */
  const TORCH_SEAT = [0, -0.01, -0.07, 0, Math.PI, 0];
  const rig = new THREE.Group();
  rig.name = 'baked-arms';
  const inner = new THREE.Group();
  rig.add(inner);
  const basePos = new THREE.Vector3();

  /* ---- the skin ---------------------------------------------------------- */
  /* the pack's file names are wrong: the file called BaseColor is a normal map (flat
     lavender, 127/127/252) and the file called Normal is the skin colour (223/169/132).
     Measured both and swapped them back. */
  const skin = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.0 });
  const tl = new THREE.TextureLoader();
  tl.load(new URL('./assets/vm/tex/Normal_1k.png', document.baseURI).href,
    (t) => { t.colorSpace = THREE.SRGBColorSpace; skin.map = t; skin.needsUpdate = true; });
  tl.load(new URL('./assets/vm/tex/BaseColor_1k.png', document.baseURI).href,
    (t) => { skin.normalMap = t; skin.normalScale.set(0.7, 0.7); skin.needsUpdate = true; });
  tl.load(new URL('./assets/vm/tex/Roughness_1k.png', document.baseURI).href,
    (t) => { skin.roughnessMap = t; skin.needsUpdate = true; });

  /* ---- the torch --------------------------------------------------------- */
  const torchGroup = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.028, 0.19, 14),
    new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.55, metalness: 0.55 }));
  body.rotation.x = Math.PI / 2;
  body.position.z = -0.02;
  torchGroup.add(body);
  const head = new THREE.Mesh(
    new THREE.CylinderGeometry(0.040, 0.030, 0.07, 16),
    new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.45, metalness: 0.7 }));
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.10;
  torchGroup.add(head);
  const torchLensMat = new THREE.MeshStandardMaterial({
    color: 0x11151c, emissive: 0x141820, emissiveIntensity: 0.18, roughness: 0.2, metalness: 0.1,
  });
  const torchLens = new THREE.Mesh(new THREE.CircleGeometry(0.034, 18), torchLensMat);
  torchLens.position.z = 0.136;
  torchGroup.add(torchLens);

  /* ---- the key ----------------------------------------------------------- */
  const keyGroup = new THREE.Group();
  const keyMat = new THREE.MeshStandardMaterial({ color: 0x8a7a63, roughness: 0.8, metalness: 0.6 });
  tl.load(new URL('./assets/vm/tex/OldKey_BaseColor_1k.png', document.baseURI).href,
    (t) => { t.colorSpace = THREE.SRGBColorSpace; keyMat.map = t; keyMat.color.set(0x8a7a63); keyMat.needsUpdate = true; if (typeof window !== 'undefined') window.__keyTexOk = true; },
    undefined, (e) => { if (typeof window !== 'undefined') window.__keyTexErr = 'base:' + String(e && e.message || e); });
  tl.load(new URL('./assets/vm/tex/OldKey_Normal_1k.png', document.baseURI).href,
    (t) => { keyMat.normalMap = t; keyMat.needsUpdate = true; });
  /* occlusion/roughness/metallic packed in R/G/B: three reads roughness from G and
     metalness from B, so one texture serves both */
  tl.load(new URL('./assets/vm/tex/OldKey_ORM_1k.png', document.baseURI).href,
    (t) => { keyMat.roughnessMap = t; keyMat.metalnessMap = t; keyMat.needsUpdate = true; });
  new FBXLoader().load(new URL('./assets/vm/oldkey.fbx', document.baseURI).href, (obj) => {
    obj.traverse((o) => { if (o.isMesh) { o.material = keyMat; o.frustumCulled = false; if (typeof location !== 'undefined' && /keydebug/.test(location.search)) { } } });
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    /* centre AFTER scaling: object position is in parent units, so subtracting the raw
       centre (6.5 cm units) threw the key 6.5 m off to the side and made it a speck */
    const kS = 0.20 / (Math.max(size.x, size.y, size.z) || 1);
    obj.scale.setScalar(kS);
    obj.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-kS);
    /* the prop's shaft runs along its own z (13 units long, 0.7 thin): lay it flat and it
       disappears between the fingers, so stand it up, then spin it so the bit shows */
    obj.rotation.set(-Math.PI / 2, 0.5, 0);  /* stood upright; bow clears the knuckles */
    keyGroup.add(obj);
    if (typeof window !== 'undefined') { window.__keyGroup = keyGroup; window.__keyObj = obj; }
    if (typeof window !== 'undefined') window.__keyLoaded = true;
  }, undefined, (e) => { if (typeof window !== 'undefined') window.__keyErr = String(e && e.message); });

  /* ---- the baked mesh ---------------------------------------------------- */
  const anchors = {
    L: { fist: new THREE.Vector3(-0.0331, 1.7986, -0.3461) },
    R: { fist: new THREE.Vector3(0.0752, 1.7666, -0.4575) },
  };
  let ready = false;

  fetch(new URL('./assets/vm/arms.bin', document.baseURI).href)
    .then((r) => r.arrayBuffer())
    .then((buf) => {
      const stride = 8;                       /* xyz normal uv */
      const vBytes = 5562 * stride * 4;
      const f = new Float32Array(buf, 0, 5562 * stride);
      const idx = new Uint32Array(buf, vBytes, 35961);
      const pos = new Float32Array(5562 * 3);
      const nrm = new Float32Array(5562 * 3);
      const uv = new Float32Array(5562 * 2);
      for (let i = 0; i < 5562; i++) {
        pos[i * 3] = f[i * 8]; pos[i * 3 + 1] = f[i * 8 + 1]; pos[i * 3 + 2] = f[i * 8 + 2];
        nrm[i * 3] = f[i * 8 + 3]; nrm[i * 3 + 1] = f[i * 8 + 4]; nrm[i * 3 + 2] = f[i * 8 + 5];
        uv[i * 2] = f[i * 8 + 6]; uv[i * 2 + 1] = f[i * 8 + 7];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      /* ONE HAND. The bake is both arms in a single geometry and there are no bones to
         hide one with, so the left arm's triangles are dropped at build time: every
         triangle whose centroid sits left of the midline goes. An empty clenched fist
         held up beside the torch reads as a boxing guard, which is what he called out;
         with it gone the frame is one hand holding one torch. ?botharms=1 brings it back. */
      const keepBoth = typeof location !== 'undefined' && /[?&]botharms=1/.test(location.search);
      const qm = typeof location !== 'undefined' && /[?&]armcut=([0-9.]+)/.exec(location.search);
      const ARMCUT = qm ? parseFloat(qm[1]) : 0.045;
      if (!keepBoth) {
        const keep = [];
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t], b2 = idx[t + 1], c = idx[t + 2];
          const cx = (pos[a * 3] + pos[b2 * 3] + pos[c * 3]) / 3;
          if (cx >= ARMCUT) keep.push(a, b2, c);
        }
        geo.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
      } else {
        geo.setIndex(new THREE.BufferAttribute(idx, 1));
      }
      const mesh = new THREE.Mesh(geo, skin);
      mesh.frustumCulled = false;
      mesh.scale.setScalar(SCALE);
      inner.add(mesh);

      /* ---- the sleeve ---------------------------------------------------
         The bake is a bare arm, and a bare arm reads as a limb, not as someone
         dressed. The sleeve is a tube laid over the forearm along the arm's own
         measured axis (PCA slices of the right-arm vertices: the forearm runs from
         [0.183,1.513,-0.287] at the elbow to [0.113,1.676,-0.418] at the wrist,
         radius 0.047 falling to 0.042), stopping mid-forearm in a folded cuff that
         stands 26 mm proud and turns back inside, so the hem has an edge with
         thickness instead of the flat cut that read as a grey tube. */
      const sleeve = new THREE.Mesh(sleeveGeometry(SLEEVE), sleeveMaterial());
      sleeve.scale.setScalar(SCALE);
      sleeve.frustumCulled = false;
      sleeve.name = 'emma-sleeve';
      inner.add(sleeve);

      /* the RIGHT fist goes where the viewmodel wants it, directly: the left arm is
         dropped, so a midpoint of two fists is a point with no hand on it */
      /* ?armrot=x,y,z swings the arm about its own fist, so the forearm can enter
         from the bottom of the frame instead of out of the corner */
      const rotQ = typeof location !== 'undefined' && /[?&]armrot=(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+)/.exec(location.search);
      const swing = rotQ ? [+rotQ[1], +rotQ[2], +rotQ[3]] : [0, -18, 0];
      inner.rotation.set(swing[0] * Math.PI / 180, swing[1] * Math.PI / 180, swing[2] * Math.PI / 180);
      inner.position.copy(HAND_MID).sub(anchors.R.fist.clone().multiplyScalar(SCALE).applyEuler(inner.rotation));
      basePos.copy(inner.position);

      /* the fist is a closed hand, so a key centred on it is simply inside it: bring it
         forward out of the fingers and drop it so the bow rises above the grip */
      /* the props ride the arm, so they have to go through the same scale AND the same
         swing the arm got, or a rotated arm leaves the torch floating in the frame */
      const propPos = (v) => v.clone().multiplyScalar(SCALE).applyEuler(inner.rotation).add(inner.position);
      keyGroup.position.copy(propPos(anchors.L.fist));
      keyGroup.rotation.set(0.0, 0.35, 0.15);
      torchGroup.position.copy(propPos(anchors.R.fist));
      /* the barrel is built along +z, which points back at the eye: turn it round so the
         head faces the way she is looking */
      torchGroup.rotation.set(-0.06, Math.PI, 0);
      torchGroup.scale.setScalar(0.85);
      torchBaseZ = torchGroup.position.z;
      /* the key hangs off the left fist, so it goes with that arm */
      keyGroup.visible = keepBoth;
      rig.add(keyGroup);
      rig.add(torchGroup);
      ready = true;
      if (typeof window !== 'undefined') window.__fbxReady = true;
    })
    .catch((e) => { if (typeof window !== 'undefined') window.__fbxError = String(e && e.message); });

  return {
    rig, torchGroup, torchLens, torchLensMat, keyGroup,
    get loaded() { return ready; },
    tick(t) {
      const a = Math.sin(t * 1.1) * 0.004;
      const b = Math.cos(t * 0.83) * 0.003;
      inner.position.set(basePos.x + a, basePos.y + b, basePos.z);
      const kp = anchors.L.fist.clone().multiplyScalar(SCALE).applyEuler(inner.rotation).add(inner.position);
      keyGroup.position.set(kp.x, kp.y + 0.06, kp.z);
      /* the torch in the fist, movable without a rebuild: [dx,dy,dz,rx,ry,rz] */
      /* seated in the fist and tipped so the barrel runs forward along the arm with the
         head out past the fingers: standing upright on the knuckles read as a grey
         mushroom. Measured off the frame, not guessed. */
      const n = (typeof window !== 'undefined' && window.__fbxTorchNudge) || TORCH_SEAT;
      const tp = anchors.R.fist.clone().multiplyScalar(SCALE).applyEuler(inner.rotation).add(inner.position);
      torchGroup.position.set(tp.x + (n ? n[0] : 0), tp.y + (n ? n[1] : 0), tp.z + (n ? n[2] : 0));
      if (n && n.length >= 6) torchGroup.rotation.set(n[3], n[4], n[5]);
    },
    setNarrow(aspect) {
      rig.scale.set(aspect < 1.15 ? Math.max(0.78, aspect / 1.15) : 1.0, 1.0, 1.0);
    },
  };
}
