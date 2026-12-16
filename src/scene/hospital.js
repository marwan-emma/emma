/* =============================================================================
   HOSPITAL  -  chapter two, a separate loadable place.

   Built from his modular kit: 25 FBX pieces, measured at metres on a 2.00 m
   grid with a 2.50 m storey height. The kit carries no image maps at all, so
   every piece is tinted here by material name; the geometry is his.

   This is the swappable unit. A complete building replaces the contents of
   buildHospital() without the game logic changing, as long as the returned
   object keeps the scene contract (./CONTRACT.md) plus:
     floors, floorAt(y), stairs, lift, blocked(x, z)
   ========================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeBeats } from './beats.js';

const TILE = 2.0;       /* the kit's grid */
const FH = 2.5;         /* the kit's storey height */

/* The kit ships flat grey materials, so colour comes from here. */
const TINT = {
  tile_wall: 0xd9d6cc, tile_wall_half: 0xd9d6cc, tile_corner: 0xd9d6cc,
  tile_doorway_1: 0xd2cfc4, tile_doorway_2: 0xd2cfc4, tile_window: 0xcfd6d8,
  floor_tile_1: 0xb9bfb6, floor_tile_2: 0x9aa39c,
  ceiling_tile: 0xe4e4de, ceiling_light: 0xf2f6f7,
  door_1: 0x9db4b8, door_2: 0x9db4b8, pillar: 0xc6c4ba,
  bed: 0xf0efe9, bench: 0x8d9298, chair: 0x8d9298, table: 0xb0a89a,
  cabinet_1: 0xb9b3a6, cabinet_2: 0xc3bcae, cabinet_3: 0xa9a396,
  wheel_chair: 0x6f7780, IV_Bag: 0xdfe7ea, IV_Bag_holder: 0xa7aeb2,
  Exit_sign: 0x3fbf7a, Magazine1: 0xc46a5a,
};

export async function buildHospital(scene, opts = {}) {
  const progress = opts.progress || (() => {});
  const audioRef = opts.audio;
  progress(0.05, 'hospital');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const base = opts.assetBase || './assets/hosp/';
  const root = new THREE.Group();
  root.name = 'hospital';
  scene.add(root);

  /* ---- load the kit ------------------------------------------------------ */
  const NAMES = Object.keys(TINT);
  const kit = {};
  await Promise.all(NAMES.map(async (n) => {
    try {
      const g = await loader.loadAsync(base + n + '.glb');
      const src = g.scene;
      src.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        const m = new THREE.MeshStandardMaterial({
          color: TINT[n],
          roughness: n.startsWith('floor') ? 0.55 : 0.82,
          metalness: n.startsWith('wheel') || n === 'IV_Bag_holder' ? 0.45 : 0.04,
          emissive: n === 'Exit_sign' ? 0x1d6b41 : 0x000000,
          emissiveIntensity: n === 'Exit_sign' ? 0.9 : 0,
        });
        o.material = m;
      });
      kit[n] = src;
    } catch (e) { console.warn('[hospital] missing piece', n, e && e.message); }
  }));

  /* Collapse each kit piece to a single geometry so the whole building can be drawn
     with one instanced draw call per piece type instead of a mesh per tile. */
  const geoOf = {};
  for (const n of Object.keys(kit)) {
    const parts = [];
    kit[n].updateMatrixWorld(true);
    kit[n].traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.index) { /* merge needs consistent indexing */ }
      parts.push(g);
    });
    if (!parts.length) continue;
    geoOf[n] = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  }

  /* ---- layout ------------------------------------------------------------ */
  /* corridor runs along z, 2 tiles wide; rooms are 3 tiles deep each side */
  const CZ0 = -20, CZ1 = 14;            /* corridor ends */
  const CORR = TILE;                     /* half corridor width = 2 m */
  const ROOM_D = 3 * TILE;               /* 6 m deep rooms */
  const X0 = -(CORR + ROOM_D), X1 = CORR + ROOM_D;

  const blockers = [];                   /* {x0,x1,z0,z1} in world XZ */
  const addBlocker = (cx, cz, w, d) => blockers.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });

  const instances = {};                 /* name -> Matrix4[] */
  const place = (name, x, y, z, ry = 0, s = 1) => {
    if (!geoOf[name]) return null;
    const m = new THREE.Matrix4();
    m.compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
      new THREE.Vector3(s, s, s)
    );
    (instances[name] = instances[name] || []).push(m);
    return { name };
  };

  /* floor + ceiling over a rectangle, on the 2 m grid */
  const paveFloor = (x0, x1, z0, z1, y, alt = false) => {
    for (let x = x0; x < x1 - 0.01; x += TILE) {
      for (let z = z0; z < z1 - 0.01; z += TILE) {
        place(alt && ((Math.round(x / TILE) + Math.round(z / TILE)) % 2) ? 'floor_tile_2' : 'floor_tile_1',
          x + TILE / 2, y, z + TILE / 2);
        place('ceiling_tile', x + TILE / 2, y + FH, z + TILE / 2);
      }
    }
  };

  /* a run of wall tiles along z (wall along x is the same with ry) */
  const wallRunZ = (x, z0, z1, y, kind = 'tile_wall') => {
    for (let z = z0; z < z1 - 0.01; z += TILE) {
      place(kind, x, y, z + TILE / 2, Math.PI / 2);
      addBlocker(x, z + TILE / 2, 0.2, TILE);
    }
  };
  const wallRunX = (z, x0, x1, y, kind = 'tile_wall') => {
    for (let x = x0; x < x1 - 0.01; x += TILE) {
      place(kind, x + TILE / 2, y, z);
      addBlocker(x + TILE / 2, z, TILE, 0.2);
    }
  };

  /* one storey: corridor, rooms both sides with doorways, outer walls */
  const buildStorey = (y, { rooms, bays, name }) => {
    /* corridor + rooms floor and ceiling */
    paveFloor(-CORR, CORR, CZ0, CZ1, y, false);
    paveFloor(X0, -CORR, CZ0, CZ1, y, true);
    paveFloor(CORR, X1, CZ0, CZ1, y, true);

    /* outer walls */
    wallRunZ(X0, CZ0, CZ1, y);
    wallRunZ(X1, CZ0, CZ1, y);
    wallRunX(CZ0, X0, X1, y);
    wallRunX(CZ1, X0, X1, y, 'tile_window');

    /* corridor walls with a doorway every two bays */
    const baysN = Math.floor((CZ1 - CZ0) / (2 * TILE));
    for (let i = 0; i < baysN; i++) {
      const zc = CZ0 + i * 2 * TILE + TILE;
      for (const side of [-1, 1]) {
        const x = side * CORR;
        if (i % 2 === 0) {
          place('tile_doorway_1', x, y, zc, Math.PI / 2);
          addBlocker(x, zc - TILE / 2, 0.2, TILE * 0.55);
          addBlocker(x, zc + TILE / 2, 0.2, TILE * 0.55);
          /* the leaf, standing open into the room */
          place('door_1', x + side * 0.55, y, zc, side * 1.1);
        } else {
          wallRunZ(x, zc - TILE, zc + TILE, y);
        }
        /* partition between rooms */
        const rz = zc + TILE;
        for (let x2 = CORR; x2 < CORR + ROOM_D - 0.01; x2 += TILE) {
          place('tile_wall', side * (x2 + TILE / 2), y, rz, 0);
        }
        addBlocker(side * (CORR + ROOM_D / 2), rz, ROOM_D, 0.2);
      }
    }

    /* room dressing: beds, cabinets, chairs, IV stands */
    let bedIndex = 0;
    for (let i = 0; i < baysN; i += 2) {
      const zc = CZ0 + i * 2 * TILE + TILE;
      for (const side of [-1, 1]) {
        const rx = side * (CORR + ROOM_D * 0.55);
        place('bed', rx, y, zc, side > 0 ? 0 : Math.PI);
        place('cabinet_2', side * (CORR + ROOM_D * 0.85), y, zc - TILE * 0.8);
        place('IV_Bag_holder', side * (CORR + 0.9), y, zc + 0.6);
        if (bedIndex % 3 === 0) place('wheel_chair', side * (CORR + ROOM_D * 0.7), y, zc + TILE * 0.9, side * 0.6);
        if (bedIndex % 2 === 0) place('chair', side * (CORR + 1.6), y, zc - TILE * 0.9, side > 0 ? -1.2 : 1.2);
        bedIndex++;
      }
    }

    /* corridor ceiling lights every 3 bays, and a green exit sign at the end */
    for (let i = 0; i < baysN; i += 3) {
      const z = CZ0 + i * 2 * TILE + TILE;
      place('ceiling_light', 0, y + FH - 0.06, z);
    }
    place('Exit_sign', 0, y + 2.05, CZ1 - 0.35);

    return { y, name };
  };

  progress(0.5, 'hospital');
  const ground = buildStorey(0, { name: 'reception + emergency' });
  const ward = buildStorey(FH, { name: 'ward floor' });
  const theatre = buildStorey(2 * FH, { name: 'theatre floor' });

  /* ---- reception: desk and seating in the south lobby -------------------- */
  for (let i = 0; i < 3; i++) place('cabinet_1', -1.2 + i * 1.25, 0, 11.2);
  place('table', 3.6, 0, 11.0);
  for (let i = 0; i < 4; i++) place('chair', -3.0 + i * 1.1, 0, 8.6, Math.PI);
  place('bench', -5.2, 0, 9.4, Math.PI / 2);
  place('Magazine1', -1.1, 1.02, 11.2);
  place('pillar', 2.2, 0, 6.0);
  place('pillar', -2.2, 0, 6.0);

  /* ---- lift: shaft in the north-east corner, car on the ground floor ----- */
  const lift = { x0: 2.0, x1: 6.0, z0: -20.0, z1: -16.0, floors: 2 };
  for (let f = 0; f < 2; f++) {
    const y = f * FH;
    wallRunZ(lift.x0, lift.z0, lift.z1, y);
    wallRunZ(lift.x1, lift.z0, lift.z1, y);
    wallRunX(lift.z0, lift.x0, lift.x1, y);
    place('door_2', (lift.x0 + lift.x1) / 2, y, lift.z1, 0);
  }
  const car = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 3.4),
    new THREE.MeshStandardMaterial({ color: 0xa9b0b3, roughness: 0.45, metalness: 0.5 }));
  car.position.set((lift.x0 + lift.x1) / 2, 1.1, (lift.z0 + lift.z1) / 2);
  root.add(car);

  /* ---- stairs: straight run up the north-west corner --------------------- */
  /* two straight flights: ground to ward, ward to theatre, with a landing between */
  const stairs = { x0: X0, x1: X0 + 3 * TILE, z0: CZ0, z1: CZ0 + 4 * TILE, from: 0, to: FH * 2 };
  /* one continuous flight from the ground floor to the theatre floor: 40 steps over
     the run, so the walkable height is a single ramp with no floor state to track */
  const STEPS = 40;
  const runZ = (stairs.z1 - stairs.z0) / STEPS;
  for (let i = 0; i < STEPS; i++) {
    const h = (FH * 2 / STEPS) * (i + 1);
    place('floor_tile_1', (stairs.x0 + stairs.x1) / 2, h - 0.05, stairs.z0 + runZ * (i + 0.5));
  }
  place('floor_tile_1', (stairs.x0 + stairs.x1) / 2, FH * 2 - 0.05, stairs.z1 + TILE / 2);

  /* ---- his medical device, textured, beside the emergency bays ----------- */
  let medDev = null;
  try {
    const g = await loader.loadAsync(base + 'meddev.glb');
    medDev = g.scene;
    medDev.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = true;
      if (o.material && o.material.map) o.material.map.anisotropy = 4;
    });
    for (const [x, z, ry] of [[-3.4, 9.2, 0.35], [3.4, 5.2, -0.5]]) {
      const d = medDev.clone(true);
      d.position.set(x, 0, z);
      d.rotation.y = ry;
      root.add(d);
    }
  } catch (e) { console.warn('[hospital] meddev missing', e && e.message); }

  /* ---- one instanced draw call per kit piece ----------------------------- */
  const drawCalls = [];
  for (const n of Object.keys(instances)) {
    const g = geoOf[n];
    const mats = new THREE.MeshStandardMaterial({
      color: TINT[n],
      roughness: n.startsWith('floor') ? 0.55 : 0.82,
      metalness: (n.startsWith('wheel') || n === 'IV_Bag_holder') ? 0.45 : 0.04,
      emissive: n === 'Exit_sign' ? 0x1d6b41 : 0x000000,
      emissiveIntensity: n === 'Exit_sign' ? 0.9 : 0,
    });
    const im = new THREE.InstancedMesh(g, mats, instances[n].length);
    for (let i = 0; i < instances[n].length; i++) im.setMatrixAt(i, instances[n][i]);
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    im.receiveShadow = true;
    im.castShadow = false;
    root.add(im);
    drawCalls.push({ name: n, count: instances[n].length, tris: (g.index ? g.index.count : g.attributes.position.count) / 3 });
  }
  window.__hospDraw = drawCalls;

  /* ---- chapter two dialogue ---------------------------------------------
     Lines 7 to 14 of the script (chapter-two-script.md). Positions are in this
     layout's own coordinates and move with the plan when the geometry is rebuilt.
     Line 9 is his own recording, played at the light switch. Line 12 is the
     mother's voicemail, played as if off Emma's phone speaker. */
  const LINES = [
    { file: 'ch2_07_emma.mp3', text: "It's open.", at: [0, 0, 12.0], r: 3.0, y: 0 },
    { file: 'ch2_08_emma.mp3', text: 'You signed in. You were here.', at: [0, 0, 10.4], r: 3.0, y: 0 },
    { file: 'emma_why_wont_it_turn_on.wav', text: "Why won't it turn on?", at: [-1.6, 0, 6.0], r: 2.4, y: 0 },
    { file: 'ch2_10_emma.mp3', text: 'Hello?', at: [0, 0, 0.0], r: 3.2, y: 0 },
    { file: 'ch2_11_emma.mp3', text: 'This is hers.', at: [0, FH, 0.0], r: 3.0, y: FH },
    { file: 'ch2_12_mother.mp3', text: "Emma, love, I'm fine. I'll be home before you're up. Don't wait up for me.", at: [0, FH, 0.0], r: 3.0, y: FH, delay: 10.0, afterFile: 'ch2_11_emma.mp3', opts: { phone: true, gain: 0.9 } },
    { file: 'ch2_13_emma.mp3', text: "You said you'd be home.", at: [0, FH, 0.0], r: 3.0, y: FH, delay: 12.0, afterFile: 'ch2_12_mother.mp3' },
    { file: 'ch2_14_emma.mp3', text: 'Mum. If you can hear me...', at: [0, 2 * FH, -18.0], r: 3.4, y: 2 * FH },
  ];
  const beats = makeBeats(audioRef || { loadVoice: async () => false, playVoice: () => 0, voiceBusy: () => false },
    LINES, { seq: true, say: (t, s2) => { if (window.__say) window.__say(t, s2); } });
  beats.preload().catch(() => {});

  /* ---- lights ------------------------------------------------------------ */
  const lights = [];
  const flickerLights = [];
  for (let f = 0; f < 3; f++) {
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xcfe0e8, 5.5, 11, 2);
      l.position.set(0, f * FH + 2.2, CZ0 + 4 + i * 11);
      root.add(l);
      lights.push(l);
      if (i === 1) flickerLights.push(l);
    }
  }
  const wardLight = new THREE.PointLight(0xe6eef2, 7.5, 9, 2);
  wardLight.position.set(0, FH + 2.15, 1.0);
  root.add(wardLight);
  flickerLights.push(wardLight);

  /* ---- walkable height and collision ------------------------------------ */
  const groundHeight = (x, z) => {
    if (x >= stairs.x0 && x <= stairs.x1 && z >= stairs.z0 && z <= stairs.z1) {
      return (FH * 2) * ((z - stairs.z0) / (stairs.z1 - stairs.z0));
    }
    if (x >= stairs.x0 && x <= stairs.x1 && z > stairs.z1 && z < stairs.z1 + TILE) return FH * 2;
    /* the ward floor everywhere else once you are up there: the caller passes no y,
       so height is decided by the stairs only; the lift and the landing are flat */
    return 0;
  };

  const blocked = (x, z) => {
    for (let i = 0; i < blockers.length; i++) {
      const b = blockers[i];
      if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return true;
    }
    return false;
  };

  /* ---- first person player -----------------------------------------------
     menu.js hands movement to the scene when the scene is first person, so the
     scene owns the player and the camera here, the same way the house does. */
  const camera = opts.camera;
  const EYE = 1.62;
  const player = { x: 0, z: 12.0, yaw: Math.PI, pitch: 0 };

  progress(1, 'hospital');
  let t = 0;
  return {
    id: 'hospital',
    firstPerson: true,
    root,
    player: null,
    groundHeight,
    blocked,
    bounds: { x0: X0 + 0.6, x1: X1 - 0.6, z0: CZ0 + 0.6, z1: CZ1 - 0.6 },
    playSpawn: { pos: [0, 0, 12.0], yaw: Math.PI, camPos: [0, 1.7, 13.6], camLook: [0, 1.3, 12.0] },
    menuCam: {
      from: [0.0, 1.75, 13.4], to: [0.0, 1.75, 10.4],
      lookFrom: [0, 1.5, 4.0], lookTo: [0, 1.5, 1.0],
    },
    exposure: { menu: 1.05, play: 1.22 },
    floors: 3,
    floorAt: (y) => Math.max(0, Math.min(2, Math.round(y / FH))),
    stairs,
    lift,
    lights,
    showPlayer() {},
    update(dt) { t += dt; },
    step(dt, input) {
      const run = input.run ? 2.2 : 1.0;
      const sp = 2.5 * run * dt;
      let fx = input.strafe || 0, fz = -(input.forward || 0);
      if (input.touchX) fx += input.touchX;
      if (input.touchZ) fz += input.touchZ;
      player.yaw = input.yaw;
      player.pitch = input.pitch;
      if (fx || fz) {
        const l = Math.hypot(fx, fz) || 1;
        const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
        const dx = (fx / l) * cos - (fz / l) * sin;
        const dz = (fx / l) * sin + (fz / l) * cos;
        if (!blocked(player.x + dx * sp, player.z)) player.x += dx * sp;
        if (!blocked(player.x, player.z + dz * sp)) player.z += dz * sp;
      }
      const gy = groundHeight(player.x, player.z);
      if (camera) {
        camera.position.set(player.x, gy + EYE, player.z);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(player.pitch, player.yaw, 0);
      }
      beats.update({ x: player.x, y: gy, z: player.z }, performance.now() / 1000);
    },
    beats: (pos, now) => beats.update(pos, now),
    setLocomotion() {},
    placeProp() {},
    flicker(now) {
      for (let i = 0; i < flickerLights.length; i++) {
        const l = flickerLights[i];
        const v = 0.45 + 0.55 * Math.abs(Math.sin(now * (5.7 + i * 1.3) + i));
        l.intensity = (i === flickerLights.length - 1 ? 7.5 : 5.5) * v;
      }
    },
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        if (o.isMesh) { o.geometry.dispose(); if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material.dispose(); }
      });
    },
    raw: { root, kit, stairs, lift, lights, blockers, ground, ward },
  };
}
