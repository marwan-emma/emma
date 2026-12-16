/* First-person arms from LESED's "PSX Survivor Hands" (free for commercial use,
   credit "Hands by LESED"). One armature, real finger bones, and a flashlight that is
   skinned to a prop bone and gripped by the hand that holds it.

   The old arms were a single rigid mesh with no bones, so a grip could only ever be
   faked by sliding a barrel between two closed fists. Here the grip is in the clip:
   the left arm plays flashlight_idle, the right arm plays R_idle_empty so the free
   hand hangs relaxed, and the torch is part of the same skinned mesh as the fingers
   closed round it. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const HAND_LAYER = 2;   /* the hands' own layer: lit by the hand lights only */

export function buildLesedArms(opts = {}) {
  const rig = new THREE.Group();
  rig.name = 'lesedArms';
  /* the beam has to leave the torch head: this marker rides the prop bone */
  const torchLens = new THREE.Object3D();
  torchLens.name = 'torchLens';
  let torchLensMat = new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0x141820, emissiveIntensity: 0.18 });
  let mixer = null, lastT = 0, loaded = false;
  const api = { rig, torchLens, setNarrow() {}, loaded: false };
  Object.defineProperty(api, 'torchLensMat', { get: () => torchLensMat });

  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(opts.url || './assets/vm/lesed/hands.glb').then((gltf) => {
    const g = gltf.scene;
    g.traverse((o) => {
      if (!o.isMesh) return;
      /* keep layer 0 AND the hand layer: the viewmodel pass camera on the road only
         sees layer 0, so a mesh that lives only on the hand layer is never drawn */
      o.layers.enable(HAND_LAYER);
      o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.envMapIntensity = 0;
        if (m.map) {
          /* the pack is drawn for nearest filtering, 256 px, one sheet for both arms */
          m.map.magFilter = THREE.NearestFilter;
          m.map.minFilter = THREE.NearestFilter;
          m.map.colorSpace = THREE.SRGBColorSpace;
          m.map.needsUpdate = true;
        }
        if (m.name === 'fl_lens') torchLensMat = m;
        m.needsUpdate = true;
      }
    });
    mixer = new THREE.AnimationMixer(g);
    const find = (n) => gltf.animations.find((a) => a.name === n);
    const left = find('flashlight_idle');
    const right = find('R_idle_empty');
    if (left) mixer.clipAction(left).play();
    if (right) mixer.clipAction(right).play();
    mixer.update(0);
    const propBone = g.getObjectByName('prop_flashlight');
    if (propBone) propBone.add(torchLens); else g.add(torchLens);
    rig.add(g);
    if (typeof window !== 'undefined') {
      window.__lesed = { scene: g, clips: gltf.animations.map((a) => a.name), mixer };
      (window.__lesedAll = window.__lesedAll || []).push({ scene: g, api, mixer });
    }
    loaded = true;
    api.loaded = true;
    console.log('lesed hands ready', gltf.animations.length, 'clips');
  }).catch((e) => console.error('lesed hands failed', e && e.message));

  /* viewmodel calls tick with an absolute time; the mixer wants a delta */
  api.tick = (t) => {
    if (!mixer) return;
    const dt = Math.min(0.1, Math.max(0, (t || 0) - lastT));
    lastT = t || 0;
    mixer.update(dt);
    /* placement measured off the rendered frame: at 1.0 the forearm filled the lower
       left corner, so the rig is scaled to 0.75 and turned 0.35 rad so the torch sits
       in the middle of the view instead of across it */
    const n = (typeof window !== 'undefined' && window.__lesedNudge) || [0.04, -0.06, 0, 0, 0.35, 0, 0.75];
    rig.position.set(n[0] || 0, n[1] || 0, n[2] || 0);
    rig.rotation.set(n[3] || 0, n[4] || 0, n[5] || 0);
    rig.scale.setScalar(n[6] || 0.75);
  };
  return api;
}
