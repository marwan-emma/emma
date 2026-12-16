/* First-person arms from MakeHuman (CC0), posed in Blender and baked.

   The MakeHuman rig has five fingers of three joints on each hand, so the grip is a real
   grip: the fingers were curled round a 19 mm barrel with the thumb rotated across it,
   the forearm was brought up into a first-person position, and the whole thing was baked
   to a static mesh - arm, knit sleeve, torch body, head and lens - with the fist centre
   at the origin. 2,525 vertices, one glb.

   The glb is exported Y-up with the torch pointing up and the arm running back along +Z.
   Rotating X by -90 degrees stands the torch along -Z (forward, where the beam goes) and
   then Z by -150 degrees swings the arm down and to the right, out of the frame corner. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const HAND_MID = (() => {
  const q = typeof location !== 'undefined' && /[?&]handmid=(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+)/.exec(location.search);
  return q ? new THREE.Vector3(+q[1], +q[2], +q[3]) : new THREE.Vector3(0.125, -0.195, -0.55);
})();
const SCALE = (() => {
  const q = typeof location !== 'undefined' && /[?&]hscale=([0-9.]+)/.exec(location.search);
  return q ? +q[1] : 1.0;
})();

export function buildMhArms(opts = {}) {
  const rig = new THREE.Group();
  rig.name = 'mh-arms';
  const model = new THREE.Group();
  model.rotation.set(-Math.PI / 2, 0, -Math.PI * 5 / 6);
  rig.add(model);
  /* tuning hooks: the glb is still loading when a harness runs its setup, so a value
     set before the load lands is held here and applied the moment the mesh arrives */
  const pending = { rot: null, pos: null, align: null };
  const applyPending = () => {
    if (!torchLens) return;   /* the glb is not in yet: the values are held until it is */
    if (pending.rot) model.rotation.set(pending.rot[0], pending.rot[1], pending.rot[2]);
    if (pending.pos) { rig.position.set(pending.pos[0], pending.pos[1], pending.pos[2]); basePos.copy(rig.position); }
    if (pending.align && typeof THREE !== 'undefined') {
      const d = api.barrelDir();
      if (d) {
        const t = new THREE.Vector3(pending.align[0], pending.align[1], pending.align[2]).normalize();
        model.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(d.clone().normalize(), t));
        if (pending.align[3]) model.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(t, pending.align[3]));
      }
    }
  };
  if (typeof window !== 'undefined') {
    window.__mhRot = (x, y, z) => { pending.rot = [x, y, z]; applyPending(); };
    window.__mhPos = (x, y, z) => { pending.pos = [x, y, z]; applyPending(); };
    /* aim the barrel at a view-space direction, then roll about it: [x,y,z,roll] */
    window.__mhAim = (x, y, z, roll) => { pending.align = [x, y, z, roll || 0]; applyPending(); };
    window.__mhApply = () => applyPending();
  }
  const basePos = new THREE.Vector3();
  let torchLens = null, torchTip = null, torchLensMat = null, ready = false;

  const api = {
    rig, torchGroup: rig,
    get torchLens() { return torchLens || rig; },
    get torchLensMat() {
      return torchLensMat || (torchLensMat = new THREE.MeshStandardMaterial({ color: 0x11151c, emissive: 0x141820, emissiveIntensity: 0.18 }));
    },
    get loaded() { return ready; },
    barrelDir() {
      if (!torchLens || !torchTip) return null;
      const a = torchLens.getWorldPosition(new THREE.Vector3());
      const b = torchTip.getWorldPosition(new THREE.Vector3());
      return b.sub(a).normalize();
    },
    tick(t) {
      const a = Math.sin(t * 1.1) * 0.004, b = Math.cos(t * 0.83) * 0.003;
      rig.position.set(basePos.x + a, basePos.y + b, basePos.z);
    },
    setNarrow(aspect) {
      rig.scale.setScalar(SCALE * (aspect < 1.15 ? Math.max(0.78, aspect / 1.15) : 1.0));
    },
  };

  new GLTFLoader().loadAsync(opts.url || './assets/vm/mh/arm.glb').then((g) => {
    const m = g.scene;
    m.traverse((o) => {
      o.frustumCulled = false;
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mm of mats) {
        if (!mm) continue;
        mm.envMapIntensity = 0;
        if (mm.name && /lens/i.test(mm.name)) { torchLensMat = mm; torchLens = o; }
        mm.needsUpdate = true;
      }
    });
    if (!torchLens) {
      torchLens = new THREE.Object3D();
      torchLens.position.set(0, 0.242, 0);
      m.add(torchLens);
    }
    /* the barrel's far end is a real node in the glb, placed in Blender on the knuckle
       line, so the beam direction is the torch's own axis and not a guess */
    let tip = null;
    m.traverse((o) => { if (o.name === 'torchTip') tip = o; });
    if (tip) torchTip = tip;
    else {
      torchTip = new THREE.Object3D();
      torchTip.position.set(0, 0.60, 0);
      (torchLens.parent || m).add(torchTip);
    }
    model.add(m);
    rig.position.copy(HAND_MID);
    basePos.copy(HAND_MID);
    applyPending();
    api.setNarrow(typeof innerWidth !== 'undefined' && innerHeight ? innerWidth / innerHeight : 1.78);
    ready = true;
    if (typeof window !== 'undefined') { window.__mhReady = true; window.__mhArms = api; }
  }).catch((e) => { if (typeof window !== 'undefined') window.__mhError = String(e && e.message); });

  return api;
}
