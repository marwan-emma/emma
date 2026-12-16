/* The road to the hospital.

   The house chapter used to end in a fade and the hospital appeared behind it with no
   ground in between. This is the ground in between: a dirt track running out of the
   woods, real instanced trees on both sides, and the hospital front at the far end.
   Walk to the doors and the hospital loads.

   Nothing here is preloaded behind the house: menu.js tears the house down first and
   only then builds this, and the same again for the hospital, because staging a whole
   second area behind a live one is what got the phone's renderer killed. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createForest } from '../../house/mod/horror-env/src/forest.js';
import { createNightSky } from '../../house/mod/horror-env/src/quality.js';
import { makeViewmodel } from './viewmodel.js';
import { makeHint } from './hint.js';

export const SCENE_ID = 'road';

const EYE = 1.62;
const ROAD_HALF = 4.2;        /* half width of the dirt, metres */
const START_Z = 20;           /* she comes out of the house behind this */
const DOOR_Z = -58;           /* the hospital doors */
const WALL_Z = DOOR_Z + 7.0;  /* the wall that ends the walkable road */
const END_Z = -70;
const LOW = typeof window !== 'undefined' && !!window.LOWEND;
const TIER = (typeof window !== 'undefined' && typeof window.DEVICE_TIER === 'number') ? window.DEVICE_TIER : (LOW ? 0 : 1);

export async function buildRoad(scene, opts = {}) {
  const renderer = opts.renderer;
  const camera = opts.camera;
  const audio = opts.audio;
  const root = new THREE.Group();
  root.name = 'road-scene';
  scene.add(root);
  /* menu.js sets the house's fog before the swap. The road is 160 m long and that density
     turned the far half into a wall of grey, so the hospital could not be seen from the
     start of the road at all. Thinner here, and a colder colour. */
  if (scene.fog) { scene.fog.density = 0.009; if (scene.fog.color) scene.fog.color.setHex(0x070a0f); }

  const progress = opts.progress || (() => {});

  /* ---- ground ---- */
  progress(0.05, 'the road');
  const soil = new THREE.MeshStandardMaterial({ color: 0x0e1009, roughness: 1.0, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(460, 460, 1, 1), soil);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.02, -25);
  ground.receiveShadow = false;
  root.add(ground);

  /* ---- the track itself: one strip, ruts and grit painted into a canvas ---- */
  const roadTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#3a3227'; g.fillRect(0, 0, 256, 1024);   /* was #c2a878, a daylight dirt colour: under the moon and the fill it turned the road into a cream slab */
    for (let i = 0; i < 5200; i++) {
      const x = Math.random() * 256, y = Math.random() * 1024;
      const v = 52 + Math.random() * 44;
      g.fillStyle = 'rgba(' + v + ',' + (v - 3) + ',' + (v - 8) + ',' + (0.25 + Math.random() * 0.5) + ')';
      g.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
    /* two ruts, worn where the tyres went */
    for (const cx of [78, 178]) {
      const grad = g.createLinearGradient(cx - 22, 0, cx + 22, 0);
      grad.addColorStop(0, 'rgba(18,16,12,0)');
      grad.addColorStop(0.5, 'rgba(14,12,9,0.55)');
      grad.addColorStop(1, 'rgba(18,16,12,0)');
      g.fillStyle = grad; g.fillRect(cx - 22, 0, 44, 1024);
    }
    /* the edges of a dirt road are darker and softer than the middle */
    const edge = g.createLinearGradient(0, 0, 256, 0);
    edge.addColorStop(0, 'rgba(10,10,8,0.85)');
    edge.addColorStop(0.16, 'rgba(10,10,8,0)');
    edge.addColorStop(0.84, 'rgba(10,10,8,0)');
    edge.addColorStop(1, 'rgba(10,10,8,0.85)');
    g.fillStyle = edge; g.fillRect(0, 0, 256, 1024);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 14);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const roadLen = START_Z + 6 - END_Z;
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF * 2, roadLen, 1, 1),
    new THREE.MeshStandardMaterial({ map: roadTex, roughness: 1.0, metalness: 0 }),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.01, (START_Z + 6 + END_Z) / 2);
  root.add(road);

  /* ---- the woods either side, instanced, with the road kept clear ---- */
  progress(0.25, 'the trees');
  const TREE_NEAR = ['BirchTree_1', 'BirchTree_3', 'BirchTree_5', 'CommonTree_2', 'PineTree_1', 'PineTree_4',
    'BirchTree_Dead_2', 'Willow_Dead_1'].map((n) => `/mod/horror-env/assets/trees/${n}.glb`);
  const TREE_FAR = ['BirchTree_2', 'PineTree_2', 'CommonTree_4'].map((n) => `/mod/horror-env/assets/trees/${n}.glb`);
  let forest = null;
  try {
    forest = await createForest({
      treeUrls: TREE_NEAR, farTreeUrls: TREE_FAR,
      /* the corridor is the whole point: the road runs along z at x=0, so the distance to
         the path is simply |x| and the clearance keeps the trunks off the dirt */
      heightAt: () => 0,
      distToPath: (x) => Math.abs(x),
      pathClearance: ROAD_HALF + 1.1,
      count: TIER === 0 ? 120 : TIER === 2 ? 240 : 170, farCount: TIER === 0 ? 50 : TIER === 2 ? 150 : 90,
      innerRadius: 4, radius: TIER === 0 ? 110 : 140, farRadius: [120, 240],
      minSpacing: 2.7, seed: 771903,
      /* the woods are placed in clumps, and the clumps are put along the road: scattered
         evenly over a 168 m disc the trees were so thin the road read as a field with
         sticks in it */
      clusters: (() => {
        const out = [];
        for (let z = START_Z + 4; z > DOOR_Z - 4; z -= 6.5) {
          out.push({ x: -(ROAD_HALF + 3.2 + Math.random() * 5), z, sigma: 3.6 });
          out.push({ x: (ROAD_HALF + 3.2 + Math.random() * 5), z, sigma: 3.6 });
        }
        return out;
      })(),
      clusterSpread: 4.2,
      clearings: [{ x: 0, z: DOOR_Z - 10, r: 15 }, { x: 0, z: START_Z + 4, r: 8 }],
      noWind: true,
    });
    root.add(forest.group);
    forest.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  } catch (e) { console.warn('[road] forest failed', e && e.message); }

  /* ---- the wall that ends the walk ---- */
  {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6b6560, roughness: 0.95, metalness: 0 });
    /* chest high, not head high: the woods and the hospital past it have to stay visible
       over the top, or the road ends at a slab instead of at a view */
    const w = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2 + 9, 1.12, 0.35), wallMat);
    w.position.set(0, 0.56, WALL_Z);
    root.add(w);
    /* a coping course, so it reads as a built wall and not a slab */
    const cap = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2 + 9.2, 0.11, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x7d766f, roughness: 0.9 }));
    cap.position.set(0, 1.17, WALL_Z);
    root.add(cap);
  }

  /* ---- the hospital front, at the end of the road ---- */
  progress(0.6, 'the hospital');
  const brick = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.95, metalness: 0 });
  const brickDark = new THREE.MeshStandardMaterial({ color: 0x1d1b19, roughness: 0.98, metalness: 0 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x3a3630, roughness: 0.9, metalness: 0.05 });

  const block = new THREE.Mesh(new THREE.BoxGeometry(30, 11, 16), brick);
  block.position.set(0, 5.5, DOOR_Z - 12);
  root.add(block);
  const wingL = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 10), brickDark);
  wingL.position.set(-21, 4, DOOR_Z - 9);
  root.add(wingL);
  const wingR = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 10), brickDark);
  wingR.position.set(21, 4, DOOR_Z - 9);
  root.add(wingR);

  /* the porch over the doors, on two columns */
  const porch = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 4.2), trim);
  porch.position.set(0, 4.3, DOOR_Z - 0.8);
  root.add(porch);
  for (const sx of [-4.1, 4.1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 4.3, 10), trim);
    col.position.set(sx, 2.15, DOOR_Z + 0.9);
    root.add(col);
  }

  /* the doorway: a recess, two doors, and the only warm light on this road */
  const recess = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.0, 0.6), new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 1 }));
  recess.position.set(0, 1.5, DOOR_Z + 0.05);
  root.add(recess);
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x3c4a44, roughness: 0.55, metalness: 0.15, emissive: 0x1d3a34, emissiveIntensity: 0.5 });
  for (const sx of [-0.62, 0.62]) {
    const d = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.5, 0.1), doorMat);
    d.position.set(sx, 1.25, DOOR_Z + 0.16);
    root.add(d);
  }
  const doorGlow = new THREE.PointLight(0xbfe6d8, 6.0, 26, 2.0);
  doorGlow.position.set(0, 2.2, DOOR_Z + 1.6);
  root.add(doorGlow);
  /* the entrance is the only warm thing on this road, and it has to be visible from the
     far end of it: a low light outside the doors throws a pool on the ground you can see
     before you can see the building */
  const porchLamp = new THREE.PointLight(0xffd9a0, 14, 34, 2.0);
  porchLamp.position.set(0, 3.4, DOOR_Z + 3.2);
  root.add(porchLamp);

  /* windows: dark glass with two lit, so the building reads as occupied */
  const glass = new THREE.MeshStandardMaterial({ color: 0x0d1418, roughness: 0.25, metalness: 0.5, emissive: 0x0a1418, emissiveIntensity: 0.6 });
  const litGlass = new THREE.MeshStandardMaterial({ color: 0x2b2a1c, roughness: 0.3, metalness: 0.2, emissive: 0x6a5a2a, emissiveIntensity: 1.1 });
  for (let i = 0; i < 5; i++) {
    const wx = -10 + i * 5;
    if (Math.abs(wx) < 3) continue;
    for (const wy of [2.4, 5.6]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.7, 0.16), (i === 1 || i === 4) && wy < 4 ? litGlass : glass);
      w.position.set(wx, wy, DOOR_Z - 3.94);
      root.add(w);
    }
  }
  /* steps up to the doors */
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(5.4 - i * 0.5, 0.14, 0.6), trim);
    s.position.set(0, 0.07 + i * 0.14, DOOR_Z + 1.3 - i * 0.55);
    root.add(s);
  }
  /* the sign, painted, so the place has a name from the road */
  const signTex = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#14130f'; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#6e6650'; g.lineWidth = 4; g.strokeRect(8, 8, 496, 112);
    g.fillStyle = '#cfc6a8'; g.font = '600 46px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ST  MARY', 256, 52);
    g.font = '400 26px Georgia, serif'; g.fillStyle = '#9d9478';
    g.fillText('WARD 4  \u00b7  NIGHT', 256, 94);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.85, emissive: 0x2a2620, emissiveIntensity: 0.55 }));
  sign.position.set(0, 5.6, DOOR_Z - 0.02);
  root.add(sign);

  /* ---- light: a moon, and the torch she is carrying ---- */
  try {
    const sky = createNightSky({ horizon: 0x0e1726, zenith: 0x03060c, stars: LOW ? 320 : 520 });
    root.add(sky.group);
  } catch (e) { console.warn('[road] sky failed', e && e.message); }

  const hemi = new THREE.HemisphereLight(0x3c5078, 0x10140f, LOW ? 0.7 : 0.85);
  root.add(hemi);
  const moon = new THREE.DirectionalLight(0xb6c8e6, LOW ? 2.2 : 2.8);
  moon.position.set(-40, 60, 30);
  moon.castShadow = false;
  root.add(moon);
  /* a second, colder light from the far end so the trees near the hospital are not a
     silhouette wall: it stands in for the lit windows and the porch lamp */
  const farFill = new THREE.PointLight(0x8fb0c8, LOW ? 12 : 16, 70, 2.0);
  farFill.position.set(0, 5, DOOR_Z + 4);
  root.add(farFill);
  /* a low mist band, so the far end of the road is not a black hole. It sits behind the
     hospital front, not in front of it: a slab across the road was a pale wall that hid
     the building it was supposed to sit behind. */
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(320, 40),
    new THREE.MeshBasicMaterial({ color: 0x0a1017, transparent: true, opacity: 0.65, depthWrite: false }));
  mist.position.set(0, 8, DOOR_Z - 26);
  root.add(mist);

  /* ---- the beam and the arms, the same two-pass rig as the house ---- */
  const torch = new THREE.SpotLight(0xfff1d6, 0, 34, 0.52, 0.72, 1.25);
  torch.position.set(0.10, -0.22, -0.30);
  torch.target.position.set(0.10, -0.30, -1);
  torch.castShadow = false;
  torch.visible = true;
  torch.intensity = 80;
  if (camera) { camera.add(torch); camera.add(torch.target); }

  const vmScene = new THREE.Scene();
  const vmCamera = new THREE.PerspectiveCamera(62, (window.innerWidth || 1280) / (window.innerHeight || 720), 0.02, 3.0);
  let vm = null;
  try {
    vm = makeViewmodel(camera, {
      base: new URL('./assets/vm/', document.baseURI).href,
      GLTFLoader: new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
      /* HANDS ONLY. Without this the viewmodel loads the whole character, so on the road
         her head and shoulder render at the camera - measured on his phone at 13:22, where
         a piece of her head sat at the right edge of the frame. The house already passes
         this; the road was the one scene that did not. */
      handsGlb: true,
      vmScene,
    });
    vm.load().then(() => { if (vm && vm.setTorch) vm.setTorch(true); }).catch(() => {});
    if (typeof window !== 'undefined') window.__vmRoad = vm;
  } catch (e) { console.warn('[road] viewmodel failed', e && e.message); }

  /* ---- the walk ---- */
  const hint = makeHint(scene, { hold: 9 });
  const player = { x: 0, z: START_Z, yaw: 0, pitch: 0, speed: 0 };
  /* DEV HOOK, same as the house's: a walkthrough needs to reach the doors without walking
     sixty metres of road in a headless browser. Position only. */
  if (typeof window !== 'undefined') {
    window.__setRoadPlayer = (x, z) => { player.x = x; player.z = z; player.speed = 0; return { x: player.x, z: player.z }; };
  }
  let exitFn = null, exitFired = false;
  let shown = true;

  /* THE ROAD ENDS AT A WALL, not at a visible edge. She can walk the whole road and then
     stops at a wall; the hospital and the woods past it are the picture, not the floor. */
  const bounds = { x0: -ROAD_HALF - 2.2, x1: ROAD_HALF + 2.2, z0: WALL_Z + 0.9, z1: START_Z + 8 };

  return {
    id: SCENE_ID,
    root,
    player: null,
    firstPerson: true,
    ownsRender: true,
    ownsExposure: true,
    groundHeight: () => 0,
    bounds,
    playSpawn: { pos: [0, 0, START_Z], yaw: 0, camPos: [0, EYE, START_Z + 2], camLook: [0, EYE, START_Z - 6] },
    menuCam: { from: [0, 2.2, START_Z + 4], to: [0, 2.2, START_Z + 1], lookFrom: [0, 1.6, DOOR_Z], lookTo: [0, 1.6, DOOR_Z] },
    exposure: { menu: 1.05, play: 1.15 },

    setBrightness(v) { if (renderer) renderer.toneMappingExposure = Math.max(0.2, Math.min(2, v)) * 1.45; },
    showPlayer(on) { shown = !!on; },
    setHands(on) { if (vm && vm.show) vm.show(!!on); },
    setLocomotion() {},
    placeProp() {},
    update(dt) { if (forest && forest.setTime) forest.setTime(performance.now() * 0.001); },
    flicker() {},

    step(dt, input) {
      /* the same input convention the house uses, so a thumb stick and a key are the
         same thing here: forward is +1, strafe is +1 to the right, and the touch vector
         is added on top. Without the touch terms the road is unplayable on his phone. */
      let fx = input.strafe || 0, fz = -(input.forward || 0);
      if (input.touchX) fx += input.touchX;
      if (input.touchZ) fz += input.touchZ;
      const mag = Math.min(1, Math.hypot(fx, fz));
      player.yaw = input.yaw || 0;
      player.pitch = input.pitch || 0;
      const target = mag > 0.02 ? (input.run ? 4.4 : 2.4) : 0;
      player.speed += (target - player.speed) * Math.min(1, 10 * dt);
      if (player.speed < 0.02) player.speed = 0;
      if (mag > 0.02) {
        const l = Math.hypot(fx, fz) || 1;
        const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
        const dx = (fx / l) * cos + (fz / l) * sin;
        const dz = -(fx / l) * sin + (fz / l) * cos;
        player.x += dx * player.speed * dt;
        player.z += dz * player.speed * dt;
      }
      /* she stays on the road: the verge is soft but it is not a field */
      player.x = Math.max(bounds.x0, Math.min(bounds.x1, player.x));
      player.z = Math.max(bounds.z0, Math.min(bounds.z1, player.z));
      if (camera) {
        camera.position.set(player.x, EYE, player.z);
        camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
        camera.updateMatrixWorld(true);
      }
      if (vm && vm.update) { try { vm.update(dt, player.speed > 0.4 ? 1 : 0); } catch (e) {} }
      /* the fade has to advance every frame, and in first person menu.js calls step(), not
         update() - a line that only fades in update() stays at zero opacity for ever */
      hint.update(dt || 0.016);
      torch.intensity = THREE.MathUtils.damp(torch.intensity, 80, 8, dt || 0.016);
    },

    beats() {
      if (!exitFired && exitFn && player.z <= WALL_Z + 2.2) {
        exitFired = true;
        setTimeout(exitFn, 700);
      }
    },
    onChapterEnd(fn) { exitFn = fn; },
    arrived() { return player.z <= WALL_Z + 2.2; },
    pos() { return { x: player.x, z: player.z }; },
    speedNow() { return player.speed; },
    /* what she is meant to be walking toward, for the hint line and the objective text */
    hintTarget() { return { x: 0, y: 0, z: WALL_Z + 1.4 }; },
    objective() { return 'Walk to the hospital'; },
    objectives() { return [{ text: 'Walk to the hospital', done: false }]; },
    hint() {
      const to = { x: 0, y: 0, z: WALL_Z + 1.4 };
      return hint.show({ x: player.x, y: 0, z: player.z }, to);
    },
    setPos(x, z) { player.x = x; player.z = z; },

    render() {
      renderer.render(scene, camera);
      if (vm && vm.shown) {
        try {
          const prevAuto = renderer.autoClear;
          renderer.autoClear = false;
          renderer.setRenderTarget(null);
          renderer.clearDepth();
          renderer.render(vmScene, vmCamera);
          renderer.autoClear = prevAuto;
        } catch (e) { console.error('[vm] pass', e && e.message); }
      }
    },

    stats() {
      return { road: true, trees: forest ? forest.stats : null, tris: renderer.info.render.triangles, calls: renderer.info.render.calls };
    },

    dispose() {
      if (forest && forest.dispose) { try { forest.dispose(); } catch (e) {} }
      if (vm && vm.dispose) { try { vm.dispose(); } catch (e) {} }
      root.traverse((o) => {
        if (o.isMesh) { if (o.geometry) o.geometry.dispose(); if (o.material) { const m = o.material; (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose()); } }
      });
      if (camera) { camera.remove(torch); camera.remove(torch.target); }
      if (scene.fog) scene.fog.density = 0.042;
    },
  };
}
