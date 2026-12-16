/* =============================================================================
   SCENE SWAP POINT  -  the one file to touch when a new scene arrives.

   Everything outside src/scene/ talks to the contract below, never to a
   particular scene. To swap in the modelled house: put its files in this
   folder, point buildScene() at it, update manifest.json, rebuild. Nothing in
   src/menu.js, src/ui.js, src/audio.js or build.mjs needs to change.
   Contract details: ./CONTRACT.md
   ========================================================================== */
import { buildPorch, groundHeight as porchGround } from './porch.js';
import { buildHouse } from './house.js';
import { buildHospital } from './hospital.js';
import { buildHospitalTevy } from './hospital-tevy.js';
import { buildRoad } from './road.js';

export const SCENE_ID = 'porch';

/* The page template sets window.SCENE_KIND ('porch' or 'house'); nothing else in the
   codebase needs to know which scene is loaded. */
export async function buildScene(scene, opts = {}) {
  const kind = opts.kind || (typeof window !== 'undefined' && window.SCENE_KIND) || 'porch';
  if (kind === 'road') return buildRoad(scene, opts);
  if (kind === 'hospital2') return buildHospitalTevy(scene, opts);
  /* THE HOSPITAL-ONLY BUILD BOOTS THE TEVY WARD. It used to build the old corridor scene,
     whose id is also 'hospital', so the boot code's "am I already in the hospital?" check
     passed and the swap to the ward was skipped for ever: the build came up in the old
     corridor with no objectives and no error. The old scene stays behind 'hospital-old'
     for comparison; nothing ships it. */
  if (kind === 'hospital') return buildHospitalTevy(scene, opts);
  if (kind === 'hospital-old') return buildHospital(scene, opts);
  if (kind === 'house') return buildHouse(scene, opts);
  return adaptPorch(await buildPorch(scene, opts));
}

/* porch implementation -> scene contract (see CONTRACT.md) */
function adaptPorch(w) {
  return {
    id: SCENE_ID,
    root: w.world,
    player: w.emma || null,
    groundHeight: porchGround,
    bounds: { x0: -12, x1: 12, z0: -12, z1: 12 },
    playSpawn: { pos: [0, 0, 3.0], yaw: Math.PI, camPos: [0, 2, 6.6], camLook: [0, 1.28, 3] },
    menuCam: {
      from: [3.0, 1.5, 6.9], to: [2.5, 1.5, 5.3],
      lookFrom: [1.1, 1.5, -2.6], lookTo: [0.85, 1.5, -2.6],
    },
    /* MEASURED: at 1.28 the room's dark furniture sat at 4-10 out of 255. The armchair's own
       colour texture averages 13 percent luminance by design, so the only lever that lifts it
       without washing the walls is exposure, and the walls' albedo was already brought down to
       make room for it. Target from the measured frame: chair 35-50, floor 65-90, wall 55-90. */
    exposure: { menu: 2.20, play: 3.40 },

    showPlayer(on) {
      if (w.emma) w.emma.visible = !!on;
      if (w.torchPivot) w.torchPivot.visible = !!on;
    },

    update(dt) {
      if (w.mixer) w.mixer.update(dt);
    },

    setLocomotion(speed, runBlend) {
      if (!w.walkAction || !w.runAction) return;
      const moving = speed > 0.06;
      w.walkAction.setEffectiveWeight((1 - runBlend) * (moving ? 1 : 0.9));
      w.runAction.setEffectiveWeight(runBlend);
      w.walkAction.setEffectiveTimeScale(moving ? Math.max(0.6, speed / 1.5) : 0.1);
      w.runAction.setEffectiveTimeScale(Math.max(0.75, speed / 4.7));
    },

    /* keep the held prop on the hand (called every frame while playing) */
    placeProp(playerPos, playerYaw, tmpVec) {
      if (!w.hand || !w.torchPivot) return;
      w.hand.getWorldPosition(tmpVec);
      w.torchPivot.position.set(tmpVec.x, tmpVec.y - 0.02, tmpVec.z);
      w.torchPivot.rotation.set(0.34, playerYaw, 0);
    },

    flicker(t) {
      const fl = 1 + Math.sin(t * 11.3) * 0.08 + Math.sin(t * 27.7) * 0.05;
      if (w.torchLight) w.torchLight.intensity = 9 * fl;
      if (w.torchSpot) w.torchSpot.intensity = 18 * fl;
    },

    dispose() {},
    raw: w,
  };
}
