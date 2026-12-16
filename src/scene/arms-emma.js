/* First-person arms taken from EMMA's own rig: her right shoulder, elbow, wrist and
   fingers posed into a torch grip, her forearm entering the bottom of the frame.

   Why it is built this way (each line here was a frame that did not read):
   - Her body is ONE skinned mesh with ONE material, so the sleeve, the hand and the
     rest of her are separated by a triangle split on the dominant bone, not by
     swapping materials. The rest of her is in the same mesh and would otherwise stand
     in front of the camera, so it is kept in the split and made invisible.
   - Her bones carry their own scale and children inherit it, so the torch is never
     parented to a bone: it lives in world space and copies the fist's transform.
   - Her bind pose is arms-down, so local-axis rotations swing the arm sideways. Every
     bone is aimed in world space instead.
   - Moving the fist only slides it across the frame. What the hand LOOKS like is set
     by the palm-normal target, the hole axis through the fist, and a roll about the
     barrel; those are the three parameters to compose with. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { buildTorchModel } from './torch-model.js';

const HAND_RE = /^(hand_r|index_|middle_|ring_|pinky_|thumb_)/;
const ARM_RE = /^(upperarm_r|lowerarm_r)/;

/* the composed grip, measured in eye space (camera at the origin looking down -z).
   aim: upperarm_r, lowerarm_r, hand_r targets, each a world direction for that bone.
   at: where the fist must land. hole: the barrel through the fist. palm: which way the
   back of the hand faces. roll: rotation about the barrel. */
export const GRIP = {
  aim: [0.20, -0.57, 0.78, 0.05, 0.82, -0.53, 0.05, -0.39, -0.92],
  curl: 0.95,
  thumb: 0.45,
  at: [0.15, -0.13, -0.27],
  hole: [-0.10, -0.30, -0.94],
  palm: [0.6, -0.9, 0],
  roll: 30,
  /* the barrel sits forward in the fist, so the head is beyond the hand instead of
     the torch body sitting between the eye and the fingers */
  foff: 0.14,
  tscale: 0.9,
  /* the viewmodel trick every first-person game uses and none of them mention: the
     arms on screen are not the character's real hands at real size. Her hand is 2,738
     triangles, so it is scaled up in the first-person view only; the world model is
     untouched. */
  vscale: 1.35,
  /* roll of the torch about its own barrel, so the body is not square between the eye
     and the fist */
  troll: 40,
};

export function buildEmmaArms(opts = {}) {
  const P = Object.assign({}, GRIP, opts.grip || {});
  const rig = new THREE.Group();
  rig.name = 'emma-arms';
  let root = null, bones = {}, handR = null, torch = null, lens = null;
  let ready = false, failed = null, basePos = null, skinMat = null, lensLight = null;
  /* reused every frame; nothing here is created inside the render loop */
  const HOLE_BONES = ['index_02_r', 'middle_02_r', 'ring_02_r', 'pinky_02_r'];
  const holePos = new THREE.Vector3();
  const scratchV = new THREE.Vector3();
  const scratchQ = new THREE.Quaternion();
  const scratchV2 = new THREE.Vector3();
  const api = {
    rig, isEmma: true, torchLens: null,
    get ready() { return ready; },
    get failed() { return failed; },
    get bones() { return bones; },
    setNarrow(aspect) { api._aspect = aspect || 1.777; },
    /* re-compose the grip in place, for tuning without a reload */
    setGrip(g) {
      if (!ready || !g) return false;
      Object.assign(P, g);
      if (g.tscale && torch) torch.scale.setScalar(g.tscale);
      if (g.vscale && root) root.scale.setScalar(g.vscale);
      if (g.skin && skinMat) skinMat.color.setHex(g.skin);
      root.position.copy(basePos);
      pose();
      api.update();
      return true;
    },
    get grip() { return P; },
    /* which way the torch points: the beam has to leave the lens and follow the barrel,
       or the light lands where the torch is not pointing */
    barrelDir() {
      if (!torch) return null;
      return new THREE.Vector3(0, 1, 0).applyQuaternion(torch.getWorldQuaternion(scratchQ)).normalize();
    },
    update() {
      if (!ready || !torch) return;
      const axis = api._axis;
      if (!axis) return;
      /* scratch objects, allocated once: the old form made a dozen Vector3 and Quaternion
         objects every frame and threw them away, which is garbage for the collector to
         walk for the whole session */
      holePos.set(0, 0, 0);
      let n = 0;
      for (let i = 0; i < HOLE_BONES.length; i++) {
        const b = bones[HOLE_BONES[i]]; if (!b) continue;
        holePos.add(b.getWorldPosition(scratchV)); n++;
      }
      if (n) holePos.multiplyScalar(1 / n);
      else holePos.copy(handR.getWorldPosition(scratchV));
      torch.position.copy(holePos).addScaledVector(axis, P.foff || 0);
      torch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      torch.rotateY((P.troll || 0) * Math.PI / 180);
      torch.updateWorldMatrix(true, true);
    },
  };
  if (typeof window !== 'undefined') window.__emmaArms = api;

  const aimBone = (name, tgt) => {
    const b = bones[name]; if (!b || !b.parent) return;
    const wp = b.getWorldPosition(new THREE.Vector3());
    const ch = b.children.find((c) => c.isBone);
    const wc = ch ? ch.getWorldPosition(new THREE.Vector3()) : wp.clone().setY(wp.y - 1);
    const cur = wc.sub(wp).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(cur, tgt.clone().normalize());
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
    root.updateWorldMatrix(true, true);
  };

  function split() {
    let sm = null;
    root.traverse((o) => { if (o.isSkinnedMesh && !sm) sm = o; });
    if (!sm) throw new Error('no skinned mesh');
    const sk = sm.skeleton, geo = sm.geometry;
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, pos = geo.attributes.position;
    const names = sk.bones.map((b) => b.name);
    const kind = new Array(pos.count);
    for (let v = 0; v < pos.count; v++) {
      let best = -1, bi = 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > best) { best = w; bi = si.getComponent(v, k); } }
      const nm = names[bi] || '';
      kind[v] = HAND_RE.test(nm) ? 1 : (ARM_RE.test(nm) ? 0 : 2);
    }
    const idx = geo.index, tri = idx.count / 3, buckets = [[], [], []];
    for (let t = 0; t < tri; t++) {
      const a = idx.getX(t * 3), b = idx.getX(t * 3 + 1), c = idx.getX(t * 3 + 2);
      const k0 = kind[a], k1 = kind[b], k2 = kind[c];
      const kk = (k0 === k1 && k1 === k2) ? k0 : ((k0 === 1 || k1 === 1 || k2 === 1) ? 1 : ((k0 === 0 || k1 === 0 || k2 === 0) ? 0 : 2));
      buckets[kk].push(a, b, c);
    }
    /* THE REST OF HER IS DROPPED, not just hidden. It used to stay in the index with an
       invisible material: three.js still skinned all 21,492 vertices every frame to draw
       3,364 of them, on the phone's GPU. Only the sleeve and the hand go into the index
       now. The vertex buffer is left alone (the bones index into it), the draw does not. */
    geo.clearGroups();
    const all = buckets[0].concat(buckets[1]);
    geo.setIndex(all);
    let off = 0;
    geo.addGroup(off, buckets[0].length, 0); off += buckets[0].length;
    geo.addGroup(off, buckets[1].length, 1);
    /* her own skin map stays, with no specular at all: Lambert has no highlight to
       blow out, which is what the shiny hand was */
    const src = Array.isArray(sm.material) ? sm.material[0] : sm.material;
    const skinMap = src && src.map ? src.map : null;
    if (skinMap) skinMap.colorSpace = THREE.SRGBColorSpace;
    const sleeve = new THREE.MeshLambertMaterial({ color: 0x33333a, side: THREE.DoubleSide });
    /* HER SKIN WAS TOO DARK. He said part of the hand is almost black and she has not been
       in the sun. The map is a dark tan and the tint multiplied it down further, so against
       a pale wall the arm was the darkest thing in the frame. Pale, cool, indoor: a light
       tint over the map, and a little of its own light so the torch is not the only thing
       lighting her. */
    const skin = new THREE.MeshLambertMaterial({ color: skinMap ? 0xe2d2c6 : 0xe2d2c6, map: skinMap, side: THREE.DoubleSide, emissive: 0x241c18 });
    sm.material = [sleeve, skin];
    skinMat = skin;
    sm.frustumCulled = false;
    return { arm: buckets[0].length / 3, hand: buckets[1].length / 3, hidden: buckets[2].length / 3 };
  }

  function pose() {
    /* curl the four fingers and the thumb into the barrel */
    /* THE BEND AXIS IS LOCAL Z, NOT Y. In this rig the finger bones run along their
       local X (index_02_r sits at (-2.87, 0, 0) from index_01_r), so a rotation about
       local Y twists each finger around its own length and the hand stays open however
       high curl goes. That is why the drawn hand read as a flat mitten. The rig's own
       rest pose bends about Z (every finger joint carries a +0.0872 z rotation), so the
       curl goes on Z, positive, in the same direction the skeleton already bends. */
    ['index', 'middle', 'ring', 'pinky'].forEach((f) => {
      [['_01', 1.15], ['_02', 1.30], ['_03', 0.75]].forEach((p) => {
        const b = bones[f + p[0] + '_r']; if (!b) return;
        if (!b.userData.__q0) b.userData.__q0 = b.quaternion.clone();
        b.quaternion.copy(b.userData.__q0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), p[1] * P.curl));
      });
    });
    const th = bones['thumb_01_r'];
    if (th) {
      if (!th.userData.__q0) th.userData.__q0 = th.quaternion.clone();
      th.quaternion.copy(th.userData.__q0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, -0.093, -0.996).normalize(), -0.7 * P.thumb));
    }
    root.updateWorldMatrix(true, true);
    aimBone('upperarm_r', new THREE.Vector3(P.aim[0], P.aim[1], P.aim[2]));
    aimBone('lowerarm_r', new THREE.Vector3(P.aim[3], P.aim[4], P.aim[5]));
    aimBone('hand_r', new THREE.Vector3(P.aim[6], P.aim[7], P.aim[8]));
    /* put the fist where the frame wants it */
    const hp = handR.getWorldPosition(new THREE.Vector3());
    const tgt = new THREE.Vector3().fromArray(P.at);
    root.position.sub(hp.clone().sub(tgt));
    root.updateWorldMatrix(true, true);
    /* orient the hand from an explicit basis: the barrel runs along the hole through
       the fist, the back of the hand faces the palm target, the third axis follows */
    const hp2 = handR.getWorldPosition(new THREE.Vector3());
    const hq0 = handR.getWorldQuaternion(new THREE.Quaternion());
    const nrm0 = new THREE.Vector3(0, 1, 0).applyQuaternion(hq0).normalize();
    const f0 = bones['middle_01_r'] ? bones['middle_01_r'].getWorldPosition(new THREE.Vector3()) : hp2.clone();
    const fingerDir = f0.clone().sub(hp2).normalize();
    const holeW = new THREE.Vector3().crossVectors(nrm0, fingerDir).normalize();
    const thirdW = new THREE.Vector3().crossVectors(holeW, nrm0).normalize();
    const Bt = new THREE.Vector3().fromArray(P.hole).normalize();
    const Pt = new THREE.Vector3().fromArray(P.palm);
    Pt.addScaledVector(Bt, -Pt.dot(Bt)).normalize();
    const Tt = new THREE.Vector3().crossVectors(Bt, Pt).normalize();
    const Mw = new THREE.Matrix4().makeBasis(holeW, nrm0, thirdW);
    const Mt = new THREE.Matrix4().makeBasis(Bt, Pt, Tt);
    const qFix = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(Mt, Mw.clone().transpose()));
    const pq0 = handR.parent.getWorldQuaternion(new THREE.Quaternion());
    const rollQ = new THREE.Quaternion().setFromAxisAngle(Bt, (P.roll || 0) * Math.PI / 180);
    const pqR = handR.parent.getWorldQuaternion(new THREE.Quaternion());
    handR.quaternion.premultiply(pqR.clone().invert().multiply(rollQ).multiply(pqR));
    handR.quaternion.premultiply(pq0.clone().invert().multiply(qFix).multiply(pq0));
    root.updateWorldMatrix(true, true);
    api._axis = Bt.clone();
  }

  async function load() {
    try {
      const draco = new DRACOLoader().setDecoderPath(opts.draco || './assets/draco/');
      const loader = new GLTFLoader().setDRACOLoader(draco);
      const g = await loader.loadAsync((opts.base || './assets/mother/') + 'claudia_phone.glb');
      root = g.scene;
      root.rotation.x = -Math.PI / 2;
      root.traverse((o) => {
        if (o.isBone) bones[o.name] = o;
        if (o.isSkinnedMesh) o.frustumCulled = false;
      });
      handR = bones['hand_r'];
      if (!handR) throw new Error('no hand_r');
      rig.add(root);
      rig.updateWorldMatrix(true, true);
      root.scale.setScalar(P.vscale || 1);
      const counts = split();
      pose();
      torch = buildTorchModel();
      torch.scale.setScalar(P.tscale || 1.35);
      /* the only light that touches her arm is the torch's own: a short-reach warm lamp
         at the head, so the knuckles catch a hot rim and everything else stays dark.
         Pale and flat was the failure; this cannot reach the room, it is in the vm
         scene with the arm. */
      /* a hot dot at the head that reads from behind as well: the lens itself faces
         down the corridor, so a camera-facing glow is what says "torch" from the eye */
      {
        const cv = document.createElement('canvas'); cv.width = cv.height = 64;
        const g2 = cv.getContext('2d');
        const grd = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
        grd.addColorStop(0, 'rgba(255,244,214,1)');
        grd.addColorStop(0.35, 'rgba(255,226,160,0.55)');
        grd.addColorStop(1, 'rgba(255,210,120,0)');
        g2.fillStyle = grd; g2.fillRect(0, 0, 64, 64);
        const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
        glow.position.set(0, 0.192, 0);
        glow.scale.setScalar(0.075);
        torch.add(glow);
      }
      /* THE RIM. A curled finger reads in silhouette only if the top edge of each finger
         catches a line of light; without it the whole hand is one value and the fingers
         merge into a mass. This sits behind and above the eye, in the arms' own scene, so
         it can only touch her arm. */
      {
        const rim = new THREE.DirectionalLight(0xffd2a6, 1.35);
        rim.position.set(-0.55, 0.95, 0.75);
        rim.target.position.set(0.16, -0.16, -0.34);
        rig.add(rim); rig.add(rim.target);
        const kick = new THREE.DirectionalLight(0x9fb6d8, 0.45);
        kick.position.set(0.9, 0.2, 0.55);
        kick.target.position.set(0.16, -0.16, -0.34);
        rig.add(kick); rig.add(kick.target);
      }
      lensLight = new THREE.PointLight(0xffe6c0, 2.2, 0.55, 2.0);
      lensLight.position.set(0, 0.19, 0);
      torch.add(lensLight);
      rig.add(torch);
      lens = torch.userData.lens;
      api.torchLens = lens;
      basePos = root.position.clone();
      ready = true;
      api.update();
      if (typeof window !== 'undefined') window.__emmaArmsInfo = counts;
      return true;
    } catch (e) {
      failed = String((e && e.message) || e);
      if (typeof console !== 'undefined') console.warn('[emma arms]', failed);
      return false;
    }
  }

  return Object.assign(api, { load });
}
