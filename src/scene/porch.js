import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const DECK = { x0: -2.2, x1: 2.2, z0: -2.9, z1: 0.5, top: 0.24 };
export const STEP = { x0: -2.2, x1: 2.2, z0: 0.5, z1: 0.94, top: 0.12 };

export function groundHeight(x, z) {
  if (x > DECK.x0 && x < DECK.x1) {
    if (z > DECK.z0 && z < DECK.z1) return DECK.top;
    if (z > STEP.z0 && z < STEP.z1) return STEP.top;
  }
  return 0;
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

export function b64ToBuf(b64) {
  const bin = atob(b64);
  const n = bin.length;
  const u8 = new Uint8Array(n);
  for (let i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

/* Assets arrive one of two ways, and the scene does not care which:
   - inline build: window.ASSETS[name] holds base64 bytes
   - folder build: the same file sits next to the page and is fetched by relative URL */
function load(name) {
  const inline = window.ASSETS && window.ASSETS[name];
  if (inline) return new Promise((res, rej) => loader.parse(b64ToBuf(inline), '', res, rej));
  const base = window.ASSET_BASE || './assets/';
  const url = base + name + (window.ASSET_EXT || '.glb');
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error('asset ' + url + ' -> HTTP ' + r.status);
    return r.arrayBuffer();
  }).then((buf) => new Promise((res, rej) => loader.parse(buf, base, res, rej)));
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.position.set(x, y, z);
  return m;
}

const DOOR_W = 1.0;
const DOOR_H = 2.14;
const WALL_Z = -2.95;

function makeGlow(color, size) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,235,200,1)');
  grd.addColorStop(0.25, 'rgba(255,200,140,0.55)');
  grd.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: t, color: color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const sp = new THREE.Sprite(m);
  sp.scale.setScalar(size);
  return sp;
}

function makeGroundTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#2c2823';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26000; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 0.3 + Math.random() * 2.4;
    const v = Math.random();
    g.fillStyle = 'rgba(' + (18 + v * 44 | 0) + ',' + (16 + v * 40 | 0) + ',' + (14 + v * 34 | 0) + ',0.5)';
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 10 + Math.random() * 44;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(9,11,13,0.9)');
    grd.addColorStop(0.7, 'rgba(9,11,13,0.35)');
    grd.addColorStop(1, 'rgba(9,11,13,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export async function buildPorch(scene) {
  const [emmaG, doorG, firG, lampG, torchG] = await Promise.all([
    load('emma'), load('door'), load('fir'), load('lamp'), load('torch'),
  ]);

  const world = new THREE.Group();
  scene.add(world);

  /* yard floor: the library ground ships with a pure-black albedo, so this is mine */
  const gtex = makeGroundTexture();
  const yard = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 70),
    /* THE SHINY GROUND. roughness 0.6 with metalness 0.08 is a wet-looking surface: the
       torch beam and the sky both lay a broad sheen across 70 metres of it, and the
       grass showed through underneath. Dirt and grass are matte: metalness 0, roughness
       1.0, no reflection. */
    new THREE.MeshStandardMaterial({ map: gtex, roughness: 1.0, metalness: 0.0, color: 0xffffff })
  );
  yard.rotation.x = -Math.PI / 2;
  yard.receiveShadow = true;
  world.add(yard);

  /* house shell: built here, not project assets */
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x2b2621, roughness: 0.95 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x211d19, roughness: 0.93 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.9 });
  const roomMat = new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.95, side: THREE.BackSide });

  // wall in three pieces so the doorway is a real opening
  const half = DOOR_W / 2 + 0.06;
  world.add(box(6.0 - half, 3.1, 0.32, wallMat, -(half + (6.0 - half) / 2), 1.55, WALL_Z));
  world.add(box(6.0 - half, 3.1, 0.32, wallMat, half + (6.0 - half) / 2, 1.55, WALL_Z));
  world.add(box(DOOR_W + 0.24, 3.1 - DOOR_H, 0.32, wallMat, 0, DOOR_H + (3.1 - DOOR_H) / 2, WALL_Z));


  // interior room behind the wall, so the doorway has depth and warm light
  const room = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.0, 4.2), roomMat);
  room.position.set(0, 1.5, WALL_Z - 2.1);
  room.receiveShadow = true;
  world.add(room);
  const roomFloor = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.2), new THREE.MeshStandardMaterial({ color: 0x241c15, roughness: 0.9 }));
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.set(0, 0.02, WALL_Z - 2.1);
  roomFloor.receiveShadow = true;
  world.add(roomFloor);

  const roomLight = new THREE.PointLight(0xffb877, 12, 8, 2.0);
  roomLight.position.set(0.1, 1.9, WALL_Z - 1.4);
  world.add(roomLight);

  // porch deck, step, roof, posts
  world.add(box(DECK.x1 - DECK.x0, DECK.top, DECK.z1 - DECK.z0, deckMat, 0, DECK.top / 2, (DECK.z0 + DECK.z1) / 2));
  world.add(box(STEP.x1 - STEP.x0, STEP.top, STEP.z1 - STEP.z0, deckMat, 0, STEP.top / 2, (STEP.z0 + STEP.z1) / 2));
  world.add(box(5.6, 0.2, 4.4, roofMat, 0, 3.05, -1.2));
  for (const px of [-2.4, 2.4]) world.add(box(0.14, 3.0, 0.14, roofMat, px, 1.5, 0.78));

  /* door */
  const door = doorG.scene;
  door.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  door.position.set(0, DECK.top, WALL_Z + 0.2);
  world.add(door);
  const leaf = door.getObjectByName('door_leaf');
  if (leaf) leaf.rotation.y = -0.62;

  /* pipe lamp, shade opening down, on the wall right of the door */
  const lamp = lampG.scene;
  lamp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  lamp.rotation.x = Math.PI;
  lamp.position.set(1.05, 2.44, WALL_Z + 0.3);
  world.add(lamp);

  const lampLight = new THREE.PointLight(0xffb066, 7, 10, 2.0);
  lampLight.position.set(1.05, 2.06, WALL_Z + 0.46);
  world.add(lampLight);

  const lampSpot = new THREE.SpotLight(0xffb877, 8.5, 14, 0.9, 0.8, 1.6);
  lampSpot.position.set(1.05, 2.06, WALL_Z + 0.48);
  lampSpot.target.position.set(0.45, 0, -0.5);
  lampSpot.castShadow = true;
  lampSpot.shadow.mapSize.set(1024, 1024);
  lampSpot.shadow.bias = -0.0012;
  lampSpot.shadow.camera.near = 0.2;
  lampSpot.shadow.camera.far = 14;
  world.add(lampSpot, lampSpot.target);

  // broad, soft porch lift so the deck, the door and Emma all read
  const porchFill = new THREE.PointLight(0xffc48c, 6.2, 15, 1.7);
  porchFill.position.set(0.3, 2.5, -0.9);
  world.add(porchFill);

  const porchBounce = new THREE.PointLight(0xffb877, 6, 9, 1.6);
  porchBounce.position.set(0.6, 0.5, -0.4);
  world.add(porchBounce);

  const bulbGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd8a0 })
  );
  bulbGlow.position.copy(lampLight.position);
  world.add(bulbGlow);
  const lampGlow = makeGlow(0xffc890, 0.75);
  lampGlow.position.copy(lampLight.position);
  world.add(lampGlow);

  /* spill out of the open doorway */
  const doorSpill = new THREE.SpotLight(0xffc98d, 12, 9, 1.05, 0.7, 1.5);
  doorSpill.position.set(0, 1.4, WALL_Z + 0.05);
  doorSpill.target.position.set(-0.2, 0, 0.4);
  world.add(doorSpill, doorSpill.target);

  /* dim porch ceiling bulb */
  const ceilBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe3b8 })
  );
  ceilBulb.position.set(-1.6, 2.92, -1.6);
  world.add(ceilBulb);
  const ceilLight = new THREE.PointLight(0xffd6a0, 5, 9, 2.0);
  ceilLight.position.copy(ceilBulb.position);
  world.add(ceilLight);

  /* fir + a dark treeline of clones */
  const fir = firG.scene;
  fir.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material;
      if (m) { m.alphaTest = 0.42; m.transparent = false; m.side = THREE.DoubleSide; m.roughness = 0.95; }
    }
  });
  fir.position.set(-5.6, 0, -2.8);
  fir.rotation.y = 0.7;
  fir.scale.setScalar(0.86);
  world.add(fir);

  const clones = [
    [6.0, -5.4, 1.05, 1.9], [-7.6, -4.6, 1.15, 3.1], [9.0, 1.4, 0.95, 0.4],
    [-9.4, 2.8, 1.1, 2.2], [3.0, -10.2, 1.2, 4.0], [-1.8, -11.6, 1.1, 1.1],
  ];
  for (const [x, z, s, r] of clones) {
    const f = fir.clone(true);
    f.position.set(x, 0, z);
    f.rotation.y = r;
    f.scale.setScalar(s);
    world.add(f);
  }

  /* night ambient */
  /* the outdoor sky light was flooding the interior: dimmed so the torch is the light you navigate by */
  scene.add(new THREE.HemisphereLight(0x3d5c7e, 0x10141a, 0.62));
  const moon = new THREE.DirectionalLight(0xa8c2e0, 0.95);
  moon.position.set(-8, 10, 6);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -16; moon.shadow.camera.right = 16;
  moon.shadow.camera.top = 16; moon.shadow.camera.bottom = -16;
  moon.shadow.camera.far = 45;
  moon.shadow.bias = -0.0015;
  scene.add(moon);

  /* Emma */
  const emma = emmaG.scene;
  emma.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
  });
  emma.position.set(0, 0, 3.0);
  emma.rotation.y = Math.PI;
  world.add(emma);

  const mixer = new THREE.AnimationMixer(emma);
  const clips = {};
  for (const c of emmaG.animations) clips[c.name] = c;
  const walkAction = clips.walk ? mixer.clipAction(clips.walk) : null;
  const runAction = clips.run ? mixer.clipAction(clips.run) : null;
  if (walkAction) { walkAction.play(); walkAction.setEffectiveWeight(1); }
  if (runAction) { runAction.play(); runAction.setEffectiveWeight(0); }

  /* torch in the right hand */
  const torch = torchG.scene;
  torch.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const hand = emma.getObjectByName('RightHand');
  const torchPivot = new THREE.Group();
  torchPivot.add(torch);
  world.add(torchPivot);

  const torchLight = new THREE.PointLight(0xffe0b0, 8, 12, 2.0);
  torchLight.position.set(0, 0, 0.16);
  torchPivot.add(torchLight);

  const torchGlow = makeGlow(0xffd9a8, 0.22);
  torchGlow.position.set(0, 0, 0.14);
  torchPivot.add(torchGlow);

  const torchAim = new THREE.Object3D();
  torchAim.position.set(0, 0, 1.0);
  torchPivot.add(torchAim);
  const torchSpot = new THREE.SpotLight(0xffdcae, 16, 14, 0.55, 0.7, 1.6);
  torchSpot.position.set(0, 0, 0.16);
  torchSpot.target = torchAim;
  torchPivot.add(torchSpot);

  return {
    world, emma, mixer, walkAction, runAction, clips,
    torch, torchPivot, hand, torchLight, torchSpot, lampLight, porchFill, doorLight: roomLight, ceilLight, leaf, fir,
  };
}
