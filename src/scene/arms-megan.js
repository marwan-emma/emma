/* First-person arms from Megan: her own forearms, her hands with every finger bone, and
   the sleeves of her grey t-shirt, on her own Mixamo skeleton.

   The file ships in the rest pose with the arms hanging down, so nothing here is an
   animation: the shoulder and elbow are rotated into a first-person carry, the fingers
   are curled round the torch barrel, and the whole rig is placed a forearm's length in
   front of the eye. Every one of those numbers can be set from the URL so a placement can
   be tried in a frame instead of a rebuild: ?arms=megan&sx=..&ex=..&px=..&curl=..
   Angles are degrees, positions are metres in camera space. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildTorchModel } from './torch-model.js';

const num = (k, d) => {
  const m = typeof location !== 'undefined' && new RegExp('[?&]' + k + '=(-?[0-9.]+)').exec(location.search);
  return m ? +m[1] : d;
};

export function buildMeganArms(opts = {}) {
  const rig = new THREE.Group();
  rig.name = 'megan-arms';
  const bones = {};
  let torch = null, handB = null, midB = null;
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), qA = new THREE.Quaternion();
  const api = {
    rig, _ready: false, get ready() { return api._ready; }, setNarrow() {}, bones,
    /* the torch is never parented to a bone: Mixamo bones carry their own scale and a
       child would inherit it. It lives in the rig and copies the fist every frame. */
    update() {
      if (!api._ready || !torch || !handB) return;
      handB.getWorldPosition(vA);
      /* the fist is a WORLD point and the torch is a child of the rig, so the world point
         has to be brought into the rig's own space. Without this the rig's own offset was
         added a second time and the torch sat a metre to the right of the hand, outside the
         frame, which is why every frame showed an empty fist. */
      rig.worldToLocal(vA);
      if (midB) midB.getWorldPosition(vB); else vB.copy(vA).setZ(vA.z - 1);
      /* The barrel is aimed EXPLICITLY, not derived from the finger bones. Deriving it from
         the middle finger gave a direction that collapsed as the fingers curled, and aiming
         it straight down the view axis hides the torch behind its own end cap: from the eye
         you see a circle the size of the lens and nothing else. Angled across the view, the
         body, the head and the beam cone all read. */
      const d = P.torchDir;
      const axis = vB.set(d[0], d[1], d[2]).normalize();
      torch.position.copy(vA).addScaledVector(axis, 0.03 + (P.torchOff || 0));
      torch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      handB.getWorldQuaternion(qA);
      torch.rotateY(0.5);
      torch.updateMatrixWorld(true);
    },
  };
  const P = {
    s: num('s', 0.80),
    px: num('px', 0.30), py: num('py', -0.28), pz: num('pz', -0.50),
    sx: num('sx', 0), sy: num('sy', 0), sz: num('sz', 0),
    ex: num('ex', 0), ey: num('ey', 0), ez: num('ez', 0),
    curl: num('curl', 55),
    torchDir: [num('tdx', -0.12), num('tdy', -0.08), num('tdz', -0.99)],
    torchOff: num('toff', 0),
    torchRoll: num('troll', 0.5),
  };
  const D = Math.PI / 180;
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(opts.url || './assets/vm/megan/emma_arms.glb').then((gl) => {
    const root = gl.scene;
    root.traverse((o) => {
      if (o.isBone) bones[o.name.replace(/^mixamorig\d*:?/, '')] = o;
      if (o.isMesh) {
        o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false;
        /* NOT the hand layer (2): the viewmodel pass renders with its own camera, which
           only has layer 0 enabled, so an arm moved to 2 disappears from the frame
           entirely. That was measured, not guessed - the arm vanished. It stays on the
           layer the viewmodel pass actually draws, and the darkness is answered on the
           material instead: a dim warm emissive, small enough that it cannot read as a
           glowing hand in a dark room but enough that the skin keeps its form when the
           room lights are down. */
        if (o.material && o.material.emissive) {
          o.material = o.material.clone();
          o.material.emissive.setHex(0x2a201a);
          o.material.emissiveIntensity = 1.0;
          o.material.needsUpdate = true;
        }
      }
    });
    /* HANDS AND FOREARM ONLY. This model is her whole clothed body, and the viewmodel
       pass draws all of it: on the road at 784x250 her head and hair sat at the right
       edge of the frame, which he photographed. The clothing and hair meshes come off
       here, and the head joint is collapsed so the head that lives inside the body mesh
       stops drawing too. Nothing in the world scene is touched by this; the body there is
       already hidden in first person. */
    {
      let hidden = 0;
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (/Hair|Eyelash|Sneaker|Pants|Shirt/i.test(o.name || '')) { o.visible = false; hidden++; }
      });
      const hb = bones.Head || bones.head;
      if (hb) hb.scale.setScalar(0.001);
      if (typeof window !== 'undefined') window.__armsHidden = hidden;
    }
    rig.add(root);
    rig.scale.setScalar(P.s);
    rig.position.set(P.px, P.py, P.pz);
    const arm = bones.RightArm, fore = bones.RightForeArm, hand = bones.RightHand;
    if (arm) arm.rotation.set(P.sx * D, P.sy * D, P.sz * D);
    /* THE OTHER ARM. Only the right arm is posed for the carry, so the left one stayed in
       the model's bind pose with the arm straight out, and on the road at 784x250 its
       forearm sat at the right edge of the frame - the brown shape he and I both saw after
       the head came off. It is brought down the same way, mirrored. */
    {
      const la = bones.LeftArm, lf = bones.LeftForeArm;
      if (la) la.rotation.set(P.sx * D, -P.sy * D, -P.sz * D);
      if (lf) lf.rotation.set(P.ex * D, -P.ey * D, -P.ez * D);
    }
    if (fore) fore.rotation.set(P.ex * D, P.ey * D, P.ez * D);
    /* curl every finger joint the same amount: a real grip is not one angle, but a hand
       that is closed at all reads as holding something and an open hand does not */
    if (hand) {
      hand.traverse((b) => {
        if (!b.isBone || b === hand) return;
        if (/Thumb/.test(b.name)) { b.rotation.z += (P.curl * 0.5) * D; return; }
        if (/Hand(Index|Middle|Ring|Pinky)/.test(b.name)) b.rotation.z += P.curl * D;
      });
    }
    /* put the FIST at a point in view space, which is how a first-person hand is actually
       placed: the arm's own offset then falls where it falls, instead of being guessed. */
    api.placeAt = (tx, ty, tz) => {
      if (!handB) return 'nohand';
      rig.updateMatrixWorld(true);
      const h = handB.getWorldPosition(new THREE.Vector3());
      rig.position.x += (tx - h.x); rig.position.y += (ty - h.y); rig.position.z += (tz - h.z);
      rig.updateMatrixWorld(true);
      api.update();
      return 'ok';
    };
    /* point the fingers down a chosen direction, so the torch follows the fist instead of
       lying across the frame: rotating the hand bone in world space, then re-deriving the
       torch from the new fist. */
    api.aimHand = (dx, dy, dz) => {
      if (!handB || !midB || !handB.parent) return 'nohand';
      rig.updateMatrixWorld(true);
      const hw = handB.getWorldPosition(new THREE.Vector3());
      const mw = midB.getWorldPosition(new THREE.Vector3());
      const cur = mw.sub(hw).normalize();
      const want = new THREE.Vector3(dx, dy, dz).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(cur, want);
      const pq = handB.parent.getWorldQuaternion(new THREE.Quaternion());
      handB.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
      rig.updateMatrixWorld(true);
      api.update();
      return 'ok';
    };
    /* a placement can be changed without a reload: the harness tries several in one run */
    api.setPose = (q = {}) => {
      const D2 = Math.PI / 180;
      if (q.rx !== undefined) rig.rotation.x = q.rx * D2;
      if (q.ry !== undefined) rig.rotation.y = q.ry * D2;
      if (q.rz !== undefined) rig.rotation.z = q.rz * D2;
      if (q.px !== undefined) rig.position.x = q.px;
      if (q.py !== undefined) rig.position.y = q.py;
      if (q.pz !== undefined) rig.position.z = q.pz;
      if (q.s !== undefined) rig.scale.setScalar(q.s);
      if (q.tdx !== undefined) P.torchDir = [q.tdx, q.tdy, q.tdz];
      if (q.tscale !== undefined && torch) torch.scale.setScalar(q.tscale);
      if (arm && (q.ax !== undefined || q.ay !== undefined || q.az !== undefined)) arm.rotation.set((q.ax || 0) * D2, (q.ay || 0) * D2, (q.az || 0) * D2);
      if (fore && (q.ex !== undefined || q.ey !== undefined || q.ez !== undefined)) fore.rotation.set((q.ex || 0) * D2, (q.ey || 0) * D2, (q.ez || 0) * D2);
      rig.updateMatrixWorld(true);
      api.update();
      const h = bones.RightHand ? bones.RightHand.getWorldPosition(new THREE.Vector3()) : null;
      return h ? [h.x, h.y, h.z].map((v) => +v.toFixed(2)).join(',') : 'nohand';
    };
    handB = bones.RightHand || null;
    midB = bones.RightHandMiddle1 || bones.RightHandIndex1 || null;
    try {
      torch = buildTorchModel();
      torch.scale.setScalar(1.25);
      rig.add(torch);
      api._ready = true;
      api.placeAt(P.px, P.py, P.pz);
      api.aimHand(P.torchDir[0], P.torchDir[1], P.torchDir[2]);
      api.update();
    } catch (e) { torch = null; }
    /* the viewmodel does not tick this module, so the torch would keep whatever transform
       it had at load: it is driven from its own frame callback instead, once a frame. */
    const tick = () => { try { api.update(); } catch (e) {} requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    if (typeof window !== 'undefined') window.__meganArms = api;
    api._ready = true;
  }).catch((e) => { api.failed = String((e && e.message) || e); });
  return api;
}
