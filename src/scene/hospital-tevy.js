/* =============================================================================
   HOSPITAL  -  chapter two, built from the tevy.dev CC0 modular set.

   Grid: 4.00 m corridor bays on 3.60 m storeys (measured, see TEVY_LAYOUT.md).
   Floor plan comes from ./hospital-plan.js so the arithmetic is in one place.

   Same scene contract as the tile-kit version (./CONTRACT.md), plus:
     floors, floorAt(y), stairs, lift, blocked(x, z), beats(pos, now)

   The GLBs are Meshopt + KTX2 compressed, so both decoders are registered here.
   ========================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeBeats } from './beats.js';
import { makeMonster } from './monster.js';
import { FH, BAY, HALF, Z0, Z1, BAYS, corridor, room, stairCore, hall, HALL } from './hospital-plan.js';

const ROOT = (typeof document !== 'undefined') ? new URL('./assets/hosp2/', document.baseURI).href : './assets/hosp2/';
const BASE = ROOT;
const EYE = 1.62;
const STOREYS = 3;

/* the plan per floor: which rooms hang off which bay, and on which side */
const FLOORS = [
  { name: 'reception + emergency', rooms: [['hospital-ward', 2, 1], ['hospital-operating-theatre', 4, 1], ['hospital-ward', 3, -1]] },
  { name: 'ward floor', rooms: [['hospital-ward', 2, 1], ['hospital-ward', 3, -1], ['hospital-ward', 6, 1], ['hospital-ward', 7, -1]] },
  { name: 'theatre floor', rooms: [['hospital-operating-theatre', 3, 1], ['hospital-operating-theatre', 5, -1], ['hospital-ward', 1, 1]] },
];

/* The hospital's files are the second half of the load: they are fetched when the
   player presses Play, with the ring filling, so the chapter swap later is instant. */
const ASSETS = {};
const ASSET_NAMES = ['hospital-corridor-straight', 'hospital-corridor-end-doors', 'hospital-ward',
  'hospital-operating-theatre', 'school-stair-core', 'abandoned-hospital-gurney', 'abandoned-iv-stand',
  'torn-hospital-privacy-screen', 'tipped-over-steel-cabinet', 'abandoned-instrument-trolley'];

function makeLoader(renderer) {
  const l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const ktx = new KTX2Loader().setTranscoderPath('./assets/hosp2/basis/');
  if (renderer) ktx.detectSupport(renderer);
  return l.setKTX2Loader(ktx);
}

export async function preloadHospital(renderer, onProgress) {
  const loader = makeLoader(renderer);
  let done = 0;
  for (const n of ASSET_NAMES) {
    if (!ASSETS[n]) {
      const g = await loader.loadAsync(ROOT + n + '.glb');
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        if (o.material && o.material.map) o.material.map.anisotropy = 4;
      });
      ASSETS[n] = g.scene;
    }
    done++;
    if (onProgress) onProgress(done / ASSET_NAMES.length, n);
  }
  /* Upload the chapter's textures two at a time across frames instead of letting the
     first render push all of them in one burst. That burst is the single moment a 3 GB
     phone is most likely to give up its WebGL context, and a lost context here is a
     white screen. Two per frame keeps the loop responsive and spreads the peak. */
  const texs = new Set();
  for (const n of ASSET_NAMES) {
    const s = ASSETS[n];
    if (!s || !s.traverse) continue;
    s.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => {
        if (!m) return;
        for (const k in m) { const v = m[k]; if (v && v.isTexture) texs.add(v); }
      });
    });
  }
  let i = 0;
  const nextFrame = () => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));
  for (const t of texs) {
    try { renderer.initTexture(t); } catch (e) { /* a texture that will not upload is skipped, not fatal */ }
    i++;
    if (i % 2 === 0) await nextFrame();
    if (onProgress && i % 4 === 0) onProgress(1, 'textures ' + i + '/' + texs.size);
  }
  if (typeof window !== 'undefined') window.__texStaged = { count: i };
  return done;
}

import { makeViewmodel } from './viewmodel.js';
import { burnPass } from './burn.js';

export async function buildHospitalTevy(scene, opts = {}) {
  const progress = opts.progress || (() => {});
  const audio = opts.audio;
  const camera = opts.camera;

  /* The torch: the only light she has until the breakers go back in. It lives on the
     camera so it always points where she looks, and it is the thing that holds the
     monster still. */
  /* he arrives with no light: the torch is hers to take out, not something that is
     already in her hand when the chapter opens. Hand at rest until she takes it. */
  let torchOn = false;
  const torch = new THREE.SpotLight(0xfff0d8, 0, 13, 0.40, 0.55, 1.5);
  torch.position.set(0.10, -0.14, 0);
  torch.target.position.set(0.10, -0.30, -1);
  torch.castShadow = false;
  if (camera) { camera.add(torch); camera.add(torch.target); }
  progress(0.05, 'hospital');

  /* THE HANDS NEED THEIR OWN SCENE AND THEIR OWN PASS, exactly as the house does: an arm
     drawn in the world clips into the walls it is standing next to. The hospital passed no
     vm scene at all, so makeViewmodel crashed on a null and the chapter swap failed. */
  const vmScene = new THREE.Scene();
  const vmCamera = new THREE.PerspectiveCamera(62, (window.innerWidth || 1280) / (window.innerHeight || 720), 0.02, 3.0);
  vmCamera.position.set(0, 0, 0);
  if (typeof window !== 'undefined') { window.__hospVmScene = vmScene; window.__hospVmCamera = vmCamera; }

  const loader = makeLoader(opts.renderer);

  /* her hands and the torch in them, hanging off the camera */
  const vm = makeViewmodel(camera, {
    base: (typeof document !== 'undefined') ? new URL('./assets/vm/', document.baseURI).href : './assets/vm/',
    GLTFLoader: loader,
    handsGlb: true,          /* the proper hands-and-torch grip */
    vmScene,                 /* the second pass: arms and their own lights only */
  });
  vm.load().catch(() => {});
  /* the hand hangs down until she actually takes the torch out */
  try { if (vm.lower) vm.lower(true); } catch (e) {}
  /* the hands are lit by the torch and read as pale props in a black corridor. Put them
     on the viewmodel's own light layer once the meshes exist, drop every specular and
     metalness value, and darken the albedo once - guarded so a second pass cannot keep
     darkening the same material. */
  const lockHands = () => {
    try {
      /* the holster has to be re-applied here: the first call happens before the arms
         exist, and startPlay resets the viewmodel, which is why the frame showed both
         hands raised with the torch already in them. */
      if (vm && vm.lower) vm.lower(!torchOn);
      /* the lowered pose is applied inside the viewmodel's per-frame update, and in this
         chapter it is not being driven, so the arms still came up holding the torch. Until
         she takes it out there is nothing in her hands at all: hide them outright. */
      if (vm && vm.group) vm.group.visible = !OPEN.done || !!torchOn;
      /* the skinned arms are not under vm.group: they hang off the camera as their own
         baked-arms node, which is why the first pass missed them and the hands stayed
         lit by the torch. Walk the camera instead, and the scene's skinned meshes. */
      const roots = [];
      if (camera) roots.push(camera);
      if (vm && vm.group) roots.push(vm.group);
      if (typeof window !== 'undefined' && window.__three && window.__three.scene) roots.push(window.__three.scene);
      const seen = new Set();
      const all = [];
      roots.forEach((r) => r.traverse((o) => { if (o.isMesh && !seen.has(o)) { seen.add(o); all.push(o); } }));
      all.filter((o) => {
        let p = o, under = false, inMonster = false;
        while (p) {
          if (p.name === 'viewmodel' || p.name === 'baked-arms') under = true;
          /* the creature is a skinned mesh too: it must never be touched. Its own baked
             texture and eyes are off limits, and an earlier version of this pass caught
             it by accident because it only looked at isSkinnedMesh. */
          if (p.name === 'new_thin_zombie' || p.name === 'monster') inMonster = true;
          p = p.parent;
        }
        return under && !inMonster;
      }).forEach((o) => {
        if (!o.isMesh) return;
        o.layers.set(2);
        if (o.name === 'Old_Key') o.visible = false;   /* she has not picked a key up */
        /* the arms are a baked model: their lighting is painted into the albedo, and the
           light-layer trick does not hold the torch off them in this renderer. Make them
           literally unlit - same map, dusty multiplier - so nothing in the room can
           brighten them again. That is what "a grubby hand in the dark" means here. */
        if (!o.userData.__unlit) {
          const src = Array.isArray(o.material) ? o.material[0] : o.material;
          if (src && src.map) {
            o.material = new THREE.MeshBasicMaterial({
              map: src.map, color: 0xa89a8e, side: src.side,
              transparent: !!src.transparent, opacity: src.opacity === undefined ? 1 : src.opacity,
              depthWrite: src.depthWrite === undefined ? true : src.depthWrite,
            });
            o.userData.__unlit = true;
            return;
          }
        }
        /* the torch modelled into the arms is three flat greys: give it a colour and a
           bit of its own light so it reads as an object in her hand, not a black lump */
        if (!o.userData.__torchPaint && !o.material.map) {
          const mm = Array.isArray(o.material) ? o.material[0] : o.material;
          const lum = mm && mm.color ? (mm.color.r + mm.color.g + mm.color.b) / 3 : 1;
          if (mm && lum < 0.30) {
            mm.color.setHex(0x2c3550);
            if (mm.emissive) { mm.emissive.setHex(0x2b3b57); mm.emissiveIntensity = 1; }
            if (typeof mm.roughness === 'number') mm.roughness = 0.5;
            if (typeof mm.metalness === 'number') mm.metalness = 0.35;
            mm.needsUpdate = true;
            o.userData.__torchPaint = true;
          }
        }
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => {
          if (!m) return;
          if (typeof m.roughness === 'number') m.roughness = 1;
          if (typeof m.metalness === 'number') m.metalness = 0;
          if (m.emissive) { m.emissive.setHex(0x0b0906); m.emissiveIntensity = 1; }
          /* the arms are a BAKED model: their lighting is painted into the albedo, so
             no light change can darken them - the only lever is the albedo itself. Set
             it to a dusty brown-grey once, which is what makes them read as a grubby
             hand in the dark instead of a pale prop. */
          if (m.color && !m.userData.__dirtied) { m.color.setRGB(0.30, 0.25, 0.21); m.userData.__dirtied = true; }
          m.needsUpdate = true;
        });
      });
    } catch (e) {}
  };
  setTimeout(lockHands, 400); setTimeout(lockHands, 2000); setTimeout(lockHands, 5000);

  /* ---- the panels stop glowing when the mains are dead ---------------------
     The kit's ceiling strips carry their own emissive, so killing the point lights left
     a corridor with bright white panels floating in it. A dead building does not glow:
     drop the emissive on the light materials with the mains. The flicker lights are
     separate objects and still come on by themselves, which keeps the corridor readable. */
  const killPanelGlow = () => {
    try {
      scene.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => {
          if (!m || !m.emissive) return;
          /* screens too: the ward monitors and the theatre gear carry a white emissive
             at 1.5, so in a dead building they glow like they are switched on and light
             nothing. He spotted exactly that. With the mains dead, nothing glows. */
          if (!/light|screen/i.test(m.name || '')) return;
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
          m.needsUpdate = true;
        });
      });
    } catch (e) {}
  };
  setTimeout(killPanelGlow, 700); setTimeout(killPanelGlow, 2600); setTimeout(killPanelGlow, 6000);

  const root = new THREE.Group();
  root.name = 'hospital';
  scene.add(root);

  /* ---- the opening beat ---------------------------------------------------
     She arrives with no light. One prompt: try the switch. It does nothing, she
     says so, and only then is the torch hers to take. The mains stay dead until
     the switch is tried, so the room is the torch's until she gives up on it. */
  const OPEN = { pressed: false, done: false, t: 0, clicks: 0, said: false, prompt: false, jolt: 0 };
  const say = (text, secs) => { try { if (typeof window !== 'undefined' && window.__say) window.__say(text, secs); } catch (e) {} };
  let opEl = null;
  if (typeof document !== 'undefined') {
    opEl = document.createElement('div');
    opEl.id = 'openingPrompt';
    opEl.style.cssText = 'position:fixed;left:0;right:0;bottom:92px;text-align:center;z-index:64;font:600 13px/1.5 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:rgba(232,224,210,.86);text-shadow:0 2px 10px #000;pointer-events:none;transition:opacity .5s ease';
    opEl.textContent = 'tap to try the light switch';
    opEl.style.opacity = '0';   /* it comes up after she has given up on the torch */
    document.body.appendChild(opEl);
  }
  /* the mains no longer drop to nothing: the corridor keeps a standing level so the
     tile, the doors and the floor always read, and the beat only takes it brighter */
  const setMains = (on) => { for (const l of mains) l.intensity = on ? 30 : 4.2; };
  const trySwitch = () => {
    if (OPEN.pressed || !OPEN.prompt) return;
    OPEN.pressed = true;
    if (typeof window !== 'undefined') window.__openPressed = true;
    if (opEl) opEl.style.opacity = '0';
    /* the plate moves, the light clicks and flickers and refuses her, and only then does
       the body beat run - so the press is visible even with no animation in the slot */
    try {
      if (SWITCH.rocker) {
        SWITCH.rocker.rotation.x = -0.30;             /* the rocker tips under her thumb */
        setTimeout(() => { if (SWITCH.rocker) SWITCH.rocker.rotation.x = -0.22; }, 90);
      }
      clickSound();
      const was = mains.map((l) => l.intensity);
      setMains(true);                                  /* a fifth of a second of hope */
      setTimeout(() => { for (let i = 0; i < mains.length; i++) mains[i].intensity = was[i]; }, 160);
    } catch (e) {}
    runLightBeat();
    /* the hand goes down to the switch, takes it, and nothing happens. The arm is on
       screen for it, and it comes back up empty: that is the whole beat he described. */
    if (vm && vm.lower) vm.lower(true);
    /* no subtitle for a sound effect: "click" was printing the torch switch as if it were a line */
    setTimeout(() => { if (vm && vm.lower) vm.lower(false); }, 1500);
    setTimeout(() => { say('there is nobody here.', 2.6); }, 2200);
    /* it is in the building while she is at the switch: a line from down the corridor,
       before she has any light to see it with */
    setTimeout(() => { try { if (typeof monster !== 'undefined' && monster && monster.say) monster.say('far'); } catch (e) {} }, 3200);
    setTimeout(() => { say('take the torch.', 3.2); OPEN.done = true; if (typeof window !== 'undefined') window.__openDone = true; }, 5400);
  };
  /* ---- THE SWITCH ITSELF -------------------------------------------------
     He asked for a switch she can reach, a light that refuses her, and a slot where his own
     filmed reaction can play later. Until now there was only a prompt and a lowered arm, so
     the game said "nothing happened" without ever showing her pressing anything. This puts
     a real plate on the wall in front of her, and it moves when she presses it.
     The light does not come on: it clicks, flickers for a fifth of a second and stays dark,
     so the refusal is legible on screen before any animation plays. */
  const SWITCH = { mesh: null, rocker: null, at: null, placed: false };
  const placeSwitch = () => {
    if (SWITCH.placed || typeof document === 'undefined') return;
    try {
      const from = camera.getWorldPosition(new THREE.Vector3());
      const dir = camera.getWorldDirection(new THREE.Vector3());
      const ray = new THREE.Raycaster(from, dir, 0.2, 3.2);
      const hits = ray.intersectObject(root, true).filter((h) => h.object.isMesh);
      if (!hits.length) return;
      const h = hits[0];
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate();
      const g = new THREE.Group();
      g.position.copy(h.point).addScaledVector(n, 0.012);
      g.lookAt(g.position.clone().add(n));
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.13, 0.012),
        new THREE.MeshStandardMaterial({ color: 0xd9d3c6, roughness: 0.75, metalness: 0.05 }));
      plate.name = 'light-switch-plate';
      g.add(plate);
      const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.075, 0.010),
        new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.6, metalness: 0.05 }));
      rocker.name = 'light-switch-rocker';
      rocker.position.set(0, 0, 0.010);
      g.add(rocker);
      root.add(g);
      SWITCH.mesh = g; SWITCH.rocker = rocker; SWITCH.at = g.position.clone(); SWITCH.placed = true;
      if (typeof window !== 'undefined') window.__switchAt = SWITCH.at.toArray().map((v) => +v.toFixed(2));
      console.log('[switch] plate placed at ' + window.__switchAt.join(','));
    } catch (e) { console.warn('[switch] could not place', e && e.message); }
  };
  /* a short click: a filtered noise burst, no audio file, no synthesised voice */
  /* PLACEHOLDER_AUDIO: this click is generated in code - filtered noise, no recording.
     It is not a sound the game may ship with. The owner's rule is realistic audio, no
     echo, and a synthesised click will not pass. It exists so the beat has a sound to
     hang on until a recorded switch replaces it. build-house.mjs refuses to stay quiet
     about it and lists it in window.__PLACEHOLDERS at boot. */
  const PLACEHOLDER_AUDIO = 'switch-click: code-generated, needs a recorded light switch';
  const clickSound = () => {
    if (typeof window !== 'undefined') {
      window.__PLACEHOLDERS = window.__PLACEHOLDERS || [];
      if (!window.__PLACEHOLDERS.includes(PLACEHOLDER_AUDIO)) {
        window.__PLACEHOLDERS.push(PLACEHOLDER_AUDIO);
        console.warn('[placeholder audio] ' + PLACEHOLDER_AUDIO);
      }
    }
    try {
      const ctx = (typeof window !== 'undefined' && window.__audio && window.__audio.ctx) || null;
      if (!ctx) return false;
      const n = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
      const d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6);
      const src = ctx.createBufferSource(); src.buffer = n;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 1.2;
      const gain = ctx.createGain(); gain.gain.value = 0.5;
      src.connect(bp); bp.connect(gain); gain.connect(ctx.destination); src.start();
      return true;
    } catch (e) { return false; }
  };
  /* ---- THE ANIMATION SLOT -------------------------------------------------
     Nothing is invented here. If a clip is registered, it is played and the player is held
     for its length; if not, the placeholder is the arm dropping to the switch and coming
     back, which is what already shipped. Register with:
       window.__lightBeat.clip = { duration: 2.4, play: (onDone) => { ... onDone(); } }
     or point window.__lightBeat.url at a GLB/JSON of bone tracks and the mixer path that
     already retargets the walk can drive it. */
  if (typeof window !== 'undefined') {
    window.__lightBeat = {
      clip: null,
      url: null,
      state: 'idle',
      lastAt: 0,
      release() { this.state = 'idle'; if (typeof window !== 'undefined') window.__lightBeatHeld = false; },
    };
  }
  const runLightBeat = () => {
    const B = (typeof window !== 'undefined') ? window.__lightBeat : null;
    if (!B) return;
    if (B.state === 'playing') return;
    if (B.clip && typeof B.clip.play === 'function') {
      B.state = 'playing';
      window.__lightBeatHeld = true;
      const dur = Math.max(0.2, +B.clip.duration || 2.0);
      const done = () => { B.state = 'idle'; window.__lightBeatHeld = false; };
      try { B.clip.play(done); } catch (e) { done(); }
      setTimeout(() => { if (B.state === 'playing') done(); }, (dur + 0.4) * 1000);
      console.log('[beat] light switch: playing the registered clip (' + dur + 's)');
      return;
    }
    /* placeholder: clearly labelled, no invented acting */
    B.state = 'placeholder';
    window.__lightBeatHeld = true;
    console.log('[beat] light switch: PLACEHOLDER reaction - no clip registered (window.__lightBeat.clip)');
    if (vm && vm.lower) vm.lower(true);
    setTimeout(() => { if (vm && vm.lower) vm.lower(false); }, 1500);
    setTimeout(() => { B.state = 'idle'; window.__lightBeatHeld = false; }, 1600);
  };
  if (typeof document !== 'undefined') {
    /* NOT once: a tap before the prompt is up (there are several in the first ten
       seconds) would eat the listener and the scene would stall on its own prompt */
    const onTap = () => { if (OPEN.prompt) { trySwitch(); document.removeEventListener('pointerdown', onTap); } };
    document.addEventListener('pointerdown', onTap);
  }

  const cache = ASSETS;   /* filled by preloadHospital on the Play press */
  const load = async (name) => {
    if (cache[name]) return cache[name];
    const g = await loader.loadAsync(BASE + name + '.glb');
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = true;
      if (o.material && o.material.map) o.material.map.anisotropy = 4;
    });
    cache[name] = g.scene;
    return g.scene;
  };

  const put = (proto, x, y, z, ry) => {
    const o = proto.clone(true);
    o.position.set(x, y, z);
    o.rotation.y = ry || 0;
    root.add(o);
    return o;
  };

  /* ---- geometry ---------------------------------------------------------- */
  const walkRects = [];        /* {x0,x1,z0,z1,y} walkable floor patches */
  const placeRoom = (name, bay, side, y) => {
    const p = room(name, bay, side, y);
    put(cache[name], p.x, p.y, p.z, p.ry);
    const cz = p.z, cx = p.x;
    if (name === 'hospital-ward') {
      const x0 = side > 0 ? HALF - 0.05 : cx - 3.0;
      const x1 = side > 0 ? cx + 3.0 : -(HALF - 0.05);
      walkRects.push({ x0, x1, z0: cz - 3.95, z1: cz + 3.95, y });
    } else {
      const x0 = side > 0 ? HALF - 0.05 : cx - 2.95;
      const x1 = side > 0 ? cx + 2.95 : -(HALF - 0.05);
      walkRects.push({ x0, x1, z0: cz - 2.95, z1: cz + 2.95, y });
    }
  };

  const names = new Set(['hospital-corridor-straight', 'hospital-corridor-end-doors', 'hospital-ward', 'hospital-operating-theatre', 'school-stair-core']);
  await Promise.all([...names].map(load));
  progress(0.45, 'hospital');

  /* ---- the corridor doors -------------------------------------------------
     Every bay opening with no room behind it gets a real door: frame, jambs,
     architrave, two shut leaves with a vision panel, kick plate, push plate,
     lever, hinges. Primitives only, merged per material, so the whole set is
     four instanced draw calls however many openings there are. */
  const DOOR = (() => {
    const g = { leaf: [], frame: [], glass: [], steel: [] };
    const B = (k, w, h, d, x, y, z) => {
      const b = new THREE.BoxGeometry(w, h, d);
      b.translate(x, y, z);
      g[k].push(b);
    };
    const OW = 1.50, OH = 2.10;                 /* the opening in the module */
    B('frame', 0.16, OH, 0.05, 0, OH / 2, -(OW / 2 - 0.025));
    B('frame', 0.16, OH, 0.05, 0, OH / 2, OW / 2 - 0.025);
    B('frame', 0.16, 0.05, OW, 0, OH - 0.025, 0);
    B('frame', 0.02, OH + 0.06, 0.09, 0.09, OH / 2, -(OW / 2 - 0.045));
    B('frame', 0.02, OH + 0.06, 0.09, 0.09, OH / 2, OW / 2 - 0.045);
    B('frame', 0.02, 0.09, OW, 0.09, OH - 0.045, 0);
    for (const s of [-1, 1]) {
      const cz = s * 0.35, T = 0.045;
      B('leaf', T, 1.15, 0.68, 0, 0.575, cz);
      B('leaf', T, 0.27, 0.68, 0, 1.885, cz);
      B('leaf', T, 0.60, 0.215, 0, 1.45, cz + s * 0.2325);
      B('leaf', T, 0.60, 0.215, 0, 1.45, cz - s * 0.2325);
      B('glass', 0.008, 0.60, 0.25, 0, 1.45, cz);
      B('steel', 0.006, 0.20, 0.66, T / 2 + 0.003, 0.16, cz);
      B('steel', 0.006, 0.25, 0.15, T / 2 + 0.003, 1.10, cz - s * 0.20);
      B('steel', 0.012, 0.05, 0.05, T / 2 + 0.006, 1.02, cz - s * 0.24);
      B('steel', 0.02, 0.02, 0.13, T / 2 + 0.012, 1.02, cz - s * 0.30);
      B('steel', 0.03, 0.10, 0.02, T / 2 + 0.004, OH - 0.08, cz + s * 0.32);
      B('steel', 0.03, 0.10, 0.02, T / 2 + 0.004, 0.05, cz + s * 0.32);
    }
    const out = {};
    for (const k of Object.keys(g)) out[k] = mergeGeometries(g[k], false);
    return out;
  })();
  const doorSlots = [];

  for (let f = 0; f < STOREYS; f++) {
    const y = f * FH;
    for (const p of corridor(y)) put(cache[p.name], p.x, p.y, p.z, p.ry);
    walkRects.push({ x0: -1.0, x1: 1.0, z0: Z0 + 0.15, z1: Z1 - 0.15, y });
    const sc = stairCore(0, y);
    put(cache['school-stair-core'], sc.x, sc.y, sc.z, sc.ry);
    walkRects.push({ x0: sc.x - 1.95, x1: -HALF + 0.05, z0: sc.z - 2.6, z1: sc.z + 2.6, y });
    for (const [n, bay, side] of FLOORS[f].rooms) placeRoom(n, bay, side, y);
    /* every opening either has a room behind it or a door in it: the corridor modules
       are symmetric, so any bay without a room is a hole onto nothing */
    {
      const have = new Set(FLOORS[f].rooms.map(([, b, sd]) => b + ':' + sd));
      let sealed = 0;
      for (let b = 0; b < BAYS; b++) {
        for (const side of [-1, 1]) {
          if (have.has(b + ':' + side)) continue;
          if (b === 0 && side === -1) continue;          /* the stair core is behind this one */
          const cz = Z0 + BAY * b + BAY / 2;
          doorSlots.push({ x: side * (HALF + 0.03), y, z: cz, ry: side > 0 ? Math.PI : 0 });
          sealed++;
        }
      }
      if (typeof window !== 'undefined') window.__sealed = (window.__sealed || 0) + sealed;
    }
  }

  /* the door set, four instanced draws */
  {
    const mats = {
      leaf: new THREE.MeshStandardMaterial({ color: 0x8b9391, roughness: 0.72, metalness: 0.04 }),
      frame: new THREE.MeshStandardMaterial({ color: 0x6e757a, roughness: 0.78, metalness: 0.05 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x2f3a3c, roughness: 0.12, metalness: 0.0, transparent: true, opacity: 0.55 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xb6bdc2, roughness: 0.32, metalness: 0.85 }),
    };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const k of Object.keys(DOOR)) {
      if (!DOOR[k]) continue;
      const im = new THREE.InstancedMesh(DOOR[k], mats[k], doorSlots.length);
      for (let i = 0; i < doorSlots.length; i++) {
        const s = doorSlots[i];
        q.setFromEuler(new THREE.Euler(0, s.ry, 0));
        v.set(s.x, s.y, s.z);
        m4.compose(v, q, one);
        im.setMatrixAt(i, m4);
      }
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      im.receiveShadow = true;
      im.castShadow = false;
      im.userData.keep = true;
      root.add(im);
    }
    if (typeof window !== 'undefined') window.__doorCount = doorSlots.length;
  }

  /* ---- the reception hall -------------------------------------------------
     The one open space in the building, and the room the chase runs through.
     Plain PBR for now: the burn pass is what puts real surface on it. */
  const H = hall(0);
  const hallMat = (color, rough, metal) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal || 0 });
  /* the floor carries the old hospital's treatment: the two floor tints, low
     roughness, a trace of metalness, so the cool mains streak on it */
  const mFloor = hallMat(0x767d77, 0.45, 0.04);
  const mWall = hallMat(0x686c70, 0.88, 0.0);
  const mCeil = hallMat(0x2b2e31, 0.95, 0.0);
  const box = (p, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.w || p.s || 1, p.h || 1, p.d || p.s || 1), mat);
    m.position.set(p.x, p.y, p.z);
    m.receiveShadow = true;
    m.userData.keep = true;      /* not part of the static merge: own materials */
    root.add(m);
    return m;
  };
  box(H.floor, mFloor);
  /* the exit door itself: a pale slab in the gap, so the way out reads as a door */
  const mDoor = hallMat(0x8d9298, 0.7, 0.0);
  box({ x: H.exit.x, y: 1.05, z: HALL.z1 - 0.14, w: 1.7, h: 2.1, d: 0.08 }, mDoor);
  box(H.ceil, mCeil);
  for (const w of H.walls) box(w, mWall);
  for (const c of H.cols) box({ x: c.x, y: c.y, z: c.z, w: c.s, h: c.h, d: c.s }, mWall);
  walkRects.push(H.walk);
  /* the hall's own dead mains, and one emergency strip by the doors */
  const hallLights = [];
  for (const [x, z] of [[-3.5, HALL.z0 + 3], [3.5, HALL.z0 + 3], [0, HALL.z1 - 3]]) {
    const l = new THREE.PointLight(0xd8e6ee, 2.2, 13, 2);
    l.position.set(x, HALL.h - 0.4, z);
    root.add(l);
    hallLights.push(l);
  }
  const emer = new THREE.PointLight(0xff3a1e, 0.22, 3.2, 2);
  emer.position.set(0, HALL.h - 0.5, HALL.z0 + 1.2);
  root.add(emer);

  /* ---- dressing: the horror state, and his own machine beside a bed ------- */
  const props = {};
  await Promise.all(['abandoned-hospital-gurney', 'abandoned-iv-stand', 'torn-hospital-privacy-screen',
    'tipped-over-steel-cabinet', 'abandoned-instrument-trolley', 'abandoned-folding-wheelchair'].map(async (n) => { props[n] = await load(n); }));
  /* his rubbish bags: the thing that makes a dead corridor read as dead is what people
     left behind. Scattered, not one hero placement: varied rotation and scale down the
     corridor and through the ward floor. */
  const bags = await load('trashbag').catch(() => null);
  if (bags) {
    const SPOTS = [[0.72, 0, 6.4, 0.4, 1.0], [-0.78, 0, 1.1, 2.1, 0.85], [0.6, 0, -3.6, 3.6, 1.15],
      [-0.7, FH, -9.2, 1.2, 0.95], [0.75, FH, 3.9, 4.4, 1.05], [-0.6, 2 * FH, -12.6, 5.2, 0.9],
      [4.4, 0, HALL.z0 + 3.2, 0.8, 1.2], [-4.1, 0, HALL.z1 - 5.0, 2.7, 1.0]];
    for (const [x, y, z, ry, s] of SPOTS) {
      const b = bags.clone(true);
      b.position.set(x, y, z);
      b.rotation.y = ry;
      b.scale.setScalar(s);
      b.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      root.add(b);
    }
  }
  put(props['abandoned-folding-wheelchair'], 0.72, FH, -10.4, 0.45);
  put(props['abandoned-folding-wheelchair'], -5.8, 0, HALL.z1 - 4.6, 1.2);
  put(props['abandoned-hospital-gurney'], -0.42, 0, 2.0, 0.06);
  put(props['abandoned-hospital-gurney'], -0.42, FH, -6.0, -0.06);
  put(props['abandoned-iv-stand'], -0.78, 0, -8.0, 0);
  put(props['torn-hospital-privacy-screen'], 0.78, FH, 6.0, -0.08);
  put(props['tipped-over-steel-cabinet'], -0.62, 0, 10.0, 0.05);
  put(props['abandoned-instrument-trolley'], 0.5, FH, 0.0, 0.2);
  /* the hall is not empty: it is the room the chase runs through, so everything is
     pushed to the walls and the middle is left as the run line */
  put(props['abandoned-hospital-gurney'], -5.2, 0, HALL.z0 + 2.6, 0.5);
  put(props['abandoned-hospital-gurney'], 5.2, 0, HALL.z1 - 3.4, -0.6);
  put(props['torn-hospital-privacy-screen'], 6.0, 0, HALL.z0 + 4.4, -0.2);
  put(props['abandoned-instrument-trolley'], -4.6, 0, HALL.z1 - 2.4, 0.9);
  put(props['tipped-over-steel-cabinet'], 4.9, 0, HALL.z0 + 1.6, 0.1);
  put(props['abandoned-iv-stand'], -6.0, 0, HALL.z0 + 5.6, 0);
  put(props['abandoned-iv-stand'], 6.2, 0, HALL.z1 - 1.8, 0);
  /* the fire started at the electrics: soot, charred timber, a fallen panel */
  /* the soot decals are held back until the plume reads as soot: shipping mottled
     patches would be worse than a clean wall. Floor, walls, timber and no haze are in. */
  burnPass(THREE, root, HALL, { y: 0, corridor: true, half: HALF, z0: Z0 + 2, z1: HALL.z0 - 2, soot: true });

  /* ---- derelict pass -------------------------------------------------------
     The shell is painted boxes, and painted boxes read as new because nothing has
     happened to them. What makes a corridor look long abandoned is the damage and
     the rubbish: water coming through the ceiling, paint going, and what people
     dropped on their way out. All of it is three instanced meshes, not sixty meshes,
     and none of it stands on the walk line. */
  {
    let seed = 20261212;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const cv = (w, h, fn) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      fn(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    /* damp: soft dark blots with real alpha, so the wall under them stays visible */
    const dampTex = cv(128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        const x = rnd() * w, y = h * 0.25 + rnd() * h * 0.75, r = 5 + rnd() * 20;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, 'rgba(12,10,8,' + (0.40 + rnd() * 0.30).toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(24,20,15,0)');
        g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
      }
    });
    const paperTex = cv(64, 64, (g, w, h) => {
      g.fillStyle = '#cfc9bb'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 220; i++) {
        g.fillStyle = 'rgba(96,90,74,' + (rnd() * 0.3).toFixed(2) + ')';
        g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2);
      }
    });
    const dampMat = new THREE.MeshStandardMaterial({ map: dampTex, transparent: true, depthWrite: false, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    const paperMat = new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x50545a, roughness: 0.95, metalness: 0 });

    const floors = [0, FH, 2 * FH];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();

    /* water coming through: on both walls of every floor, low and mid, never the
       full height, so it reads as rising damp and not as a paint job */
    const stains = [];
    /* where the wall actually is, measured, not assumed: the shell is a glb and its
       inner face is not where the plan grid says. Cast from the centre line outward at
       the height the stain will sit, and put the stain just inside whatever we hit. */
    const rc = new THREE.Raycaster();
    const dir = new THREE.Vector3();
    const from = new THREE.Vector3();
    const wallAt = (side, y, z) => {
      from.set(0, y, z); dir.set(side, 0, 0);
      rc.set(from, dir);
      const hits = rc.intersectObject(root, true);
      for (const h of hits) { if (h.distance > 0.3) return h.distance; }
      return 1.02;
    };
    for (const y of floors) {
      for (let z = Z0 + 3; z < Z1 - 3; z += 2.6 + rnd() * 2.2) {
        for (const side of [-1, 1]) {
          if (rnd() < 0.35) continue;
          const h = 0.9 + rnd() * 1.5;
          const d = wallAt(side, y + 0.9, z + rnd() * 0.6);
          stains.push([side * 0.80, y + 0.5 + rnd() * 1.1, z + rnd() * 0.6, side > 0 ? -Math.PI / 2 : Math.PI / 2, 1.1 + rnd() * 1.6, h]);
        }
      }
    }
    const stainGeo = new THREE.PlaneGeometry(1, 1);
    const stainMesh = new THREE.InstancedMesh(stainGeo, dampMat, Math.max(1, stains.length));
    stains.forEach(([x, yy, z, ry, w, h], i2) => {
      e.set(0, ry, 0); q.setFromEuler(e); v.set(x, yy, z); sc.set(w, h, 1);
      m4.compose(v, q, sc); stainMesh.setMatrixAt(i2, m4);
    });
    stainMesh.instanceMatrix.needsUpdate = true;
    stainMesh.receiveShadow = true; stainMesh.castShadow = false;
    stainMesh.frustumCulled = false; stainMesh.userData.keep = true;
    stainMesh.renderOrder = 1;
    root.add(stainMesh);

    /* the ceiling has let go in places: a hole, and the tile that came out of it
       lying where it fell, not neatly under the hole */
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x07080a });
    /* the ceiling is not where the storey height says either: measure it the same way */
    const ceilAt = (y, z) => {
      from.set(0.2, y + 1.5, z); dir.set(0, 1, 0);
      rc.set(from, dir);
      const hits = rc.intersectObject(root, true);
      for (const h of hits) { if (h.distance > 0.5) return y + 1.5 + h.distance; }
      return y + FH;
    };
    for (const [y, z, x] of [[0, Z0 + 9.4, 0.55], [FH, Z0 + 5.2, -0.5], [FH, Z1 - 6.0, 0.3], [2 * FH, Z0 + 12.0, -0.45]]) {
      const cy = ceilAt(y, z) - 0.03;
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.9 + rnd() * 0.5, 0.9 + rnd() * 0.5), holeMat);
      hole.rotation.x = Math.PI / 2; hole.position.set(x, cy, z);
      hole.userData.keep = true; root.add(hole);
      /* two wires hanging out of it */
      for (let k = 0; k < 2; k++) {
        const wire = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.25 + rnd() * 0.35, 0.012), holeMat);
        wire.position.set(x + (rnd() - 0.5) * 0.4, cy - 0.16, z + (rnd() - 0.5) * 0.4);
        wire.rotation.z = (rnd() - 0.5) * 0.5; wire.userData.keep = true; root.add(wire);
      }
      /* the fallen tile, flat, a little way off */
      const fell = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshStandardMaterial({ color: 0x8e8e86, roughness: 0.9 }));
      fell.rotation.x = -Math.PI / 2; fell.rotation.z = rnd() * 3;
      fell.position.set(x + (rnd() - 0.5) * 1.2, y + 0.012, z + (rnd() - 0.5) * 1.4);
      fell.receiveShadow = true; fell.userData.keep = true; root.add(fell);
    }

    /* what people dropped: paper along the walls, rubble where the ceiling came in */
    const papers = [], rubble = [];
    for (const y of floors) {
      for (let z = Z0 + 2.5; z < Z1 - 2.5; z += 1.1 + rnd() * 1.6) {
        const x = (rnd() < 0.5 ? -1 : 1) * (HALF - 0.25 - rnd() * 0.55);
        papers.push([x, y + 0.025, z, rnd() * 3.14, 0.2 + rnd() * 0.26]);
        if (rnd() < 0.3) rubble.push([x * 0.8, y + 0.05, z + 0.3, rnd() * 3.14, 0.8 + rnd() * 0.7]);
      }
    }
    const paperMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), paperMat, papers.length);
    papers.forEach(([x, y, z, ry, s], i) => {
      e.set(-Math.PI / 2, 0, ry); q.setFromEuler(e); v.set(x, y, z); sc.set(s, s * 0.8, 1);
      m4.compose(v, q, sc); paperMesh.setMatrixAt(i, m4);
    });
    paperMesh.instanceMatrix.needsUpdate = true;
    paperMesh.receiveShadow = true; paperMesh.castShadow = false;
    paperMesh.frustumCulled = false; paperMesh.userData.keep = true;
    root.add(paperMesh);

    const rubbleMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.07, 0.11), rubbleMat, Math.max(1, rubble.length));
    rubble.forEach(([x, y, z, ry, s], i) => {
      e.set(0, ry, 0); q.setFromEuler(e); v.set(x, y, z); sc.set(s, s * 0.7, s);
      m4.compose(v, q, sc); rubbleMesh.setMatrixAt(i, m4);
    });
    rubbleMesh.instanceMatrix.needsUpdate = true;
    rubbleMesh.receiveShadow = true; rubbleMesh.castShadow = false;
    rubbleMesh.frustumCulled = false; rubbleMesh.userData.keep = true;
    root.add(rubbleMesh);
    if (typeof window !== 'undefined') { window.__derelict = { stains: stains.length, papers: papers.length, rubble: rubble.length }; window.__derelictMeshes = { stainMesh, paperMesh, rubbleMesh }; }
  }

  /* ---- things she can get over -------------------------------------------
     A gurney, a tipped cabinet and a trolley are all low enough to climb over, and
     they are what the chase is run through. Each one is a rectangle on a floor.
     The vault itself is two presses: hands on it, then over it. */
  const VAULTS = [
    { x: -0.42, z: 2.0, y: 0, rx: 0.45, rz: 1.0 },   /* gurney, ground floor */
    { x: -0.42, z: -6.0, y: FH, rx: 0.45, rz: 1.0 }, /* gurney, ward floor */
    { x: -0.62, z: 10.0, y: 0, rx: 0.55, rz: 1.0 },  /* tipped cabinet */
    { x: 0.5, z: 0.0, y: FH, rx: 0.45, rz: 0.7 },    /* instrument trolley */
    { x: -5.2, z: HALL.z0 + 2.6, y: 0, rx: 0.55, rz: 1.0 },  /* hall gurney */
    { x: 5.2, z: HALL.z1 - 3.4, y: 0, rx: 0.55, rz: 1.0 },   /* hall gurney */
    { x: 4.9, z: HALL.z0 + 1.6, y: 0, rx: 0.6, rz: 0.9 },    /* hall cabinet */
  ];


  /* ---- merge the static geometry -----------------------------------------
     Every module is static and the same files repeat along each floor, so the
     whole building is baked down to one mesh per material instead of one per
     module: this is what keeps the draw calls on a phone sane. */
  /* KHR_mesh_quantization leaves positions as normalised int16. Applying a world
     matrix straight onto that attribute writes integers back into an int16 array and
     collapses every piece to a 1 m cube, so dequantise to float first. */
  const dequantise = (g) => {
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name];
      if (!a || !a.normalized || !a.array) continue;
      const ctor = a.array.constructor;
      if (ctor === Float32Array || ctor === Uint32Array) continue;
      const n = a.itemSize;
      const max = ctor === Int16Array ? 32767 : ctor === Uint16Array ? 65535 : ctor === Int8Array ? 127 : 255;
      const out = new Float32Array(a.count * n);
      for (let i = 0; i < a.count * n; i++) {
        let v = a.array[i] / max;
        if (ctor === Int16Array || ctor === Int8Array) v = Math.max(v, -1);
        out[i] = v;
      }
      g.setAttribute(name, new THREE.BufferAttribute(out, n));
    }
    return g;
  };

  /* One shared material for the whole static building, with the kit's tints baked
     into vertex colours. The kit only varies colour and roughness per piece, so
     this costs nothing visually and takes the material count - and with it the
     draw calls per spatial chunk - down by an order of magnitude. */
  const MERGE_STATIC = true;
  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const mergeStatic = (parent) => {
    /* OFF until the merged shell renders correctly: on a phone the merged corridor
       comes out as exploded shards, while the same modules unmerged render as a clean
       corridor. Draw calls cost more this way, but a corridor he can stand in beats a
       cheap one he cannot see. Turn back on once the merge is proven. */
    if (!MERGE_STATIC) return;
    const groups = new Map();
    const doomed = [];
    const _v = new THREE.Vector3();
    const _c = new THREE.Color();
    parent.updateMatrixWorld(true);
    parent.traverse((o) => {
      if (!o.isMesh || !o.geometry || o.userData.keep) return;
      if (Array.isArray(o.material)) return;                        /* multi-material pieces stay as they are */
      if (o.material && o.material.emissive && o.material.emissive.getHex() !== 0) return;  /* lit signs keep their own glow */
      const attrs = Object.keys(o.geometry.attributes).sort().join(',');
      /* chunk by space, so the camera can cull: 10 m slices along the corridor,
         one slice per storey. A loose bounding box is the same as no culling. */
      o.getWorldPosition(_v);
      const cell = Math.floor((_v.z + 24) / 10) + '_' + Math.floor(_v.y / FH);
      const gk = attrs + '|' + (o.geometry.index ? 'i' : 'n') + '|' + cell;
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(o);
    });
    for (const [, list] of groups) {
      const geos = [];
      for (const o of list) {
        const g = dequantise(o.geometry.clone());
        g.applyMatrix4(o.matrixWorld);
        const n = g.attributes.position.count;
        const col = new Float32Array(n * 3);
        if (o.material && o.material.color) _c.copy(o.material.color); else _c.setRGB(1, 1, 1);
        for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, staticMat);
      m.receiveShadow = true;
      m.castShadow = false;
      parent.add(m);
      for (const o of list) doomed.push(o);
    }
    for (const o of doomed) if (o.parent) o.parent.remove(o);
    if (typeof window !== 'undefined') {
      let live = 0;
      parent.traverse((o) => { if (o.isMesh) live++; });
      window.__merge = { inMeshes: doomed.length + live, merged: doomed.length, groups: groups.size, liveMeshes: live };
    }
  };
  /* the pack ships every surface at 2048 square: seven of those alone are 116 MB decoded,
     and on a 3 GB phone that is enough to lose the WebGL context while the chapter loads.
     Nothing here is seen closer than a metre, so cap every map at 1024 before it reaches
     the GPU. The map is redrawn into a smaller canvas and the old one is dropped. */
  {
    const cap = (tex, max) => {
      if (!tex || !tex.image) return tex;
      const im = tex.image;
      const w = im.width, h = im.height;
      if (!w || !h || Math.max(w, h) <= max) return tex;
      const k = max / Math.max(w, h);
      try {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * k));
        cv.height = Math.max(1, Math.round(h * k));
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        tex.image = cv;
        tex.needsUpdate = true;
      } catch (e) { /* a tainted or exotic image stays as it is */ }
      return tex;
    };
    let capped = 0;
    const capAll = () => {
      root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => {
          if (!m) return;
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'].forEach((k) => {
            const t = m[k];
            if (t && t.image && Math.max(t.image.width || 0, t.image.height || 0) > 1024) { cap(t, 1024); capped++; }
          });
        });
      });
      if (typeof window !== 'undefined') window.__texCap = capped;
    };
    capAll();
    /* the room modules and props arrive after this point, so run it again once they are in */
    if (typeof setTimeout !== 'undefined') { setTimeout(capAll, 0); setTimeout(capAll, 1200); setTimeout(capAll, 3000); }
  }
  /* Recovery probe: ?gloss=1 keeps the kit's own materials, so the floor can be seen and
     photographed as the kit shipped it. Never set by the shipped page. */
  const KEEP_GLOSS = typeof location !== 'undefined' && /[?&]gloss=1/.test(location.search);
  if (KEEP_GLOSS) {
    root.traverse((o) => { if (o.isMesh && o.material && o.material.roughnessMap) o.userData.keep = true; });
  }
  /* the corridor modules ship with a polished floor that mirrors like marble: lift every
     glossy surface in the set to a dull vinyl sheen before the merge */
  if (!KEEP_GLOSS) {
    let touched = 0;
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => {
        if (typeof m.roughness === 'number' && m.roughness < 0.85) { m.roughness = 0.9; touched++; }
        if (typeof m.metalness === 'number' && m.metalness > 0.1) m.metalness = 0.0;
        m.needsUpdate = true;
      });
    });
    if (typeof window !== 'undefined') window.__matFix = touched;
  }
  mergeStatic(root);

  /* ---- lighting: fixtures first, then a few real lights -------------------
     Every point light is paid for per pixel, so the look comes from emissive tube
     geometry and only four lights do the work of putting pools on the floor. Most
     tubes are lit low, one in five is dead, and one will not hold still. */
  let flickerMat = null;
  const fixtureSlots = [];
  for (let f = 0; f < STOREYS; f++) {
    for (let z = Z0 + 3; z <= Z1 - 3; z += 4) fixtureSlots.push([0, f * FH + FH - 0.20, z]);
  }
  {
    const housing = new THREE.BoxGeometry(0.22, 0.10, 1.30);
    const tubeGeo = new THREE.BoxGeometry(0.14, 0.06, 1.15);
    const housMat = new THREE.MeshStandardMaterial({ color: 0x4a4f52, roughness: 0.75, metalness: 0.2 });
    const litMat = new THREE.MeshStandardMaterial({ color: 0x9aa6a8, roughness: 0.6, metalness: 0.15, emissive: 0xdff0ff, emissiveIntensity: 1.3 });
    const deadMat = new THREE.MeshStandardMaterial({ color: 0x2a2d2e, roughness: 0.5, metalness: 0.3, emissive: 0x0a0c0d, emissiveIntensity: 0.25 });
    const lit = [], dead = [];
    fixtureSlots.forEach((s, i) => (i % 5 === 3 ? dead : lit).push(s));
    const mk = (geo, mat, slots) => {
      if (!slots.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, slots.length);
      const m4 = new THREE.Matrix4();
      slots.forEach((s, i) => { m4.makeTranslation(s[0], s[1], s[2]); im.setMatrixAt(i, m4); });
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      im.userData.keep = true;
      root.add(im);
      return im;
    };
    mk(housing, housMat, fixtureSlots);
    mk(tubeGeo, litMat, lit);
    mk(tubeGeo, deadMat, dead);
    /* the one that will not hold still, on the ward floor */
    flickerMat = new THREE.MeshStandardMaterial({ color: 0x9aa6a8, roughness: 0.6, metalness: 0.15, emissive: 0xcfe6ff, emissiveIntensity: 1.0 });
    const flick = new THREE.Mesh(tubeGeo, flickerMat);
    flick.position.set(0, FH + FH - 0.20, -2.0);
    flick.userData.keep = true;
    root.add(flick);
    fixtureSlots.push([0, FH + FH - 0.20, -2.0]);
    if (typeof window !== 'undefined') window.__fixtures = { total: fixtureSlots.length, lit: lit.length, dead: dead.length };
  }

  const lights = [];
  /* the hall's mains join the building's mains once they exist */
  for (const l of hallLights) lights.push(l);
  const flickerLights = [];
  /* four real lights, one per lit stretch, so the floor carries the pools */
  const POOLS = [[0, 0, 8], [0, 0, -12], [0, FH, -6.0], [0, 2 * FH, -14.0]];
  /* THE CORRIDOR WAS A VOID, NOT A HORROR CHOICE. Every main was built at intensity 0
     and only came up after the opening beat, so a player walking the corridor before
     that saw black walls and a black floor. They run at a standing level now: cool
     ceiling light, falling off down the run, so the tile, the doors and the floor all
     read, and the dark is shadow rather than missing geometry. */
  const mains = [];
  for (const [x, y, z] of POOLS) {
    const l = new THREE.PointLight(0xd8e6ee, 4.2, 22, 2);
    mains.push(l);
    l.position.set(x, y + 2.75, z);
    root.add(l);
    lights.push(l);
  }
  /* one light that flickers on each floor, and one that comes on by itself */
  for (let f = 0; f < STOREYS; f++) {
    const l = new THREE.PointLight(0xcfe0e8, 2.6, 10, 2);
    l.position.set(0, f * FH + 2.9, Z0 + 8);
    root.add(l);
    lights.push(l);
    flickerLights.push(l);
  }
  const ambient = new THREE.HemisphereLight(0x3d4a56, 0x14181c, 0.38);
  root.add(ambient);

  /* ---- the old hospital's floor ------------------------------------------
     The corridor floor is one material inside the merged shell, so its own
     roughness map cannot survive that merge. The floor is therefore its own
     surface: one merged plane per storey, tiled in the two old floor tints
     (0xb9bfb6 / 0x9aa39c) at roughness 0.45 and metalness 0.04, which is what
     makes the ceiling strips and the cool mains streak along it. One extra
     draw call per storey. */
  const floorTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = '#b9bfb6'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#9aa39c';
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) g.fillRect(i * 128, j * 128, 128, 128);
    g.strokeStyle = 'rgba(38,42,40,.6)'; g.lineWidth = 2;
    for (let i = 0; i <= 2; i++) {
      g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 256); g.stroke();
      g.beginPath(); g.moveTo(0, i * 128); g.lineTo(256, i * 128); g.stroke();
    }
    for (let k = 0; k < 110; k++) {
      g.fillStyle = 'rgba(26,29,27,' + (0.03 + Math.random() * 0.1).toFixed(3) + ')';
      g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 24, 0, 6.2832); g.fill();
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if ('SRGBColorSpace' in THREE) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  })();
  floorTex.repeat.set((HALF * 2) / 2, (Z1 - Z0) / 2);
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, color: 0x7b817b, roughness: 0.45, metalness: 0.04 });
  const floorGeo = new THREE.PlaneGeometry(HALF * 2 - 0.12, Z1 - Z0 - 0.12);
  for (let f = 0; f < STOREYS; f++) {
    const fm = new THREE.Mesh(floorGeo, floorMat);
    fm.rotation.x = -Math.PI / 2;
    fm.position.set(0, f * FH + 0.016, (Z0 + Z1) / 2);
    fm.receiveShadow = true;
    fm.userData.keep = true;
    root.add(fm);
  }

  /* ---- walkable height, floor state, collision --------------------------- */
  const STAIR = stairCore(0, 0);
  let floorY = 0;
  /* DEV HOOK, same as the house and road ones: a walkthrough has to reach the top floor
     without climbing three storeys of stairs in a headless browser. Position and floor only. */
  if (typeof window !== 'undefined') {
    window.__setHospitalPlayer = (x, z, floor) => {
      player.x = x; player.z = z;
      if (typeof floor === 'number') floorY = floor * FH;
      return { x: player.x, z: player.z, floorY };
    };
  }
  let inStairPrev = false;

  const inRect = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  const onStair = (x, z) => x > STAIR.x - 1.95 && x < -HALF + 0.05 && z > STAIR.z - 2.6 && z < STAIR.z + 2.6;
  const walkable = (x, z) => {
    for (let i = 0; i < walkRects.length; i++) {
      const r = walkRects[i];
      if (Math.abs(r.y - floorY) < 0.6 && inRect(r, x, z)) return true;
    }
    return onStair(x, z);
  };

  const groundHeight = (x, z) => {
    if (onStair(x, z)) {
      const t = Math.max(0, Math.min(1, (z - (STAIR.z - 2.6)) / 5.2));
      return floorY + t * FH;
    }
    return floorY;
  };

  const blocked = (x, z) => !walkable(x, z);

  /* ---- first person player ---------------------------------------------- */
  const player = { x: 0, z: 12.0, yaw: Math.PI, pitch: 0 };
  /* two-stage vault: press once to put her hands on the obstacle, press again to go over.
     One press alone leaves her leaning on it, which is what he asked for. */
  const vault = { phase: 'none', t: 0, target: null, from: null, to: null, held: false };
  let vaultLift = 0;
  let vaultPresses = 0;
  let powerOn = false;
  let escaped = false;
  const vaultAt = (x, z, y) => {
    for (const v of VAULTS) {
      if (Math.abs(y - v.y) > 0.6) continue;
      if (Math.abs(x - v.x) < v.rx + 0.55 && Math.abs(z - v.z) < v.rz + 0.55) return v;
    }
    return null;
  };

  /* ---- chapter two dialogue --------------------------------------------- */
  const LINES = [
    { file: 'ch2_07_emma.mp3', text: "It's open.", at: [0, 0, 12.0], r: 3.0, y: 0 , when: () => !!window.__openDone },
    { file: 'ch2_08_emma.mp3', text: 'You signed in. You were here.', at: [0, 0, 10.4], r: 3.0, y: 0 , when: () => !!window.__openDone },
    { file: 'emma_why_wont_it_turn_on.wav', text: "Why won't it turn on?", at: [-1.4, 0, 6.0], r: 2.4, y: 0 },
    { file: 'ch2_10_emma.mp3', text: 'Hello?', at: [0, 0, 0.0], r: 3.2, y: 0 },
    { file: 'ch2_11_emma.mp3', text: 'This is hers.', at: [2.4, FH, 2.0], r: 3.0, y: FH },
    { file: 'ch2_12_mother.mp3', text: "Emma, love, I'm fine. I'll be home before you're up. Don't wait up for me.", at: [2.4, FH, 2.0], r: 3.0, y: FH, delay: 10.0, afterFile: 'ch2_11_emma.mp3', opts: { phone: true, gain: 0.9 } },
    { file: 'ch2_13_emma.mp3', text: "You said you'd be home.", at: [2.4, FH, 2.0], r: 3.0, y: FH, delay: 12.0, afterFile: 'ch2_12_mother.mp3' },
    { file: 'ch2_14_emma.mp3', text: 'Mum. If you can hear me...', at: [0, 2 * FH, -14.0], r: 3.4, y: 2 * FH },
  ];
  const beats = makeBeats(audio || { loadVoice: async () => false, playVoice: () => 0, voiceBusy: () => false },
    LINES, { seq: true, say: (t, s2) => { if (window.__say) window.__say(t, s2); } });
  beats.preload().catch(() => {});

  /* the thing that lives here. A silhouette for now: his recorded lines drop into
     house/assets/voice/monster/ and it speaks them on the triggers in monster.js. */
  /* Where it starts is drawn, not scripted: any bay of the corridor on any of the three
     floors, as long as it is more than fourteen metres from where she comes in. Close
     enough to be a threat on a second visit, never close enough to be standing in the
     door when she arrives, and never twice in the same place, so the player cannot learn
     a spawn and walk the same route safely every time. */
  const SPAWN_START = [0, 0, 12.0];
  const SPAWN_POINTS = [];
  for (let f = 0; f < STOREYS; f++) {
    for (let z = Z0 + 3; z <= Z1 - 3; z += 3) SPAWN_POINTS.push([0, f * FH, z]);
  }
  const SPAWN_FAR = SPAWN_POINTS.filter((p) => Math.hypot(p[0] - SPAWN_START[0], p[1] - SPAWN_START[1], p[2] - SPAWN_START[2]) > 14);
  const SPAWN_PICK = (SPAWN_FAR.length ? SPAWN_FAR : SPAWN_POINTS)[Math.floor(Math.random() * (SPAWN_FAR.length || SPAWN_POINTS.length))];
  if (typeof window !== 'undefined') window.__monsterHome = SPAWN_PICK.slice();
  const monster = makeMonster(THREE, { home: SPAWN_PICK, audio, speed: 0.5 });
  root.add(monster.group);
  /* the creature itself; if it is missing the box figure stays */
  /* ?safe=1 skips the zombie: it is the heaviest single asset in the chapter (a 41-bone
     skinned mesh with a 2048 paint map), so loading without it is both a diagnostic for
     the context loss and the low-memory fallback if the phone cannot take the full set */
  const SAFE = typeof location !== 'undefined' && /[?&]safe=1/.test(location.search);
  if (!SAFE) monster.loadModel(ROOT + 'thin_zombie.glb', loader);
  else if (typeof window !== 'undefined') window.__safeMode = true;

  progress(1, 'hospital');
  let t = 0;
  let flickerOn = 0;
  /* the chapter's own end: she reaches the top floor's far corridor, and the card follows.
     PROVISIONAL BEAT - the real ending of chapter one in the hospital is the user's to set;
     this is the wiring, so the chapter has an end at all instead of being a room. */
  let exitFn = null, exitFired = false;

  return {
    id: 'hospital',
    firstPerson: true,
    /* owns the frame so the hands can be drawn in a second pass on a cleared depth buffer */
    ownsRender: true,
    root,
    player: null,
    /* capture/audit hook: the player state, so a still can be taken anywhere in the building */
    playerRef: player,
    groundHeight,
    blocked,
    floors: STOREYS,
    floorAt: (y) => Math.max(0, Math.min(STOREYS - 1, Math.round(y / FH))),
    stairs: { core: STAIR, from: 0, to: STOREYS * FH },
    lift: null,
    bounds: { x0: -6.6, x1: 6.6, z0: Z0 + 0.5, z1: HALL.z1 - 0.4 },
    setHands(v) { if (vm) vm.show(v); },
    playSpawn: { pos: [0, 0, 12.0], yaw: Math.PI, camPos: [0, 1.7, 13.6], camLook: [0, 1.3, 12.0] },
    menuCam: { from: [0, 1.75, 13.4], to: [0, 1.75, 10.4], lookFrom: [0, 1.5, 4.0], lookTo: [0, 1.5, 1.0] },
    exposure: { menu: 1.05, play: 1.2 },
    lights,
    showPlayer() {},
    objectives() {
      const top = (typeof floorY === 'number' ? floorY : 0) >= (STOREYS - 1) * FH - 0.1;
      return [
        { text: 'Climb to the top floor', done: top },
        { text: 'Find Ward 4', done: exitFired },
      ];
    },
    onChapterEnd(fn) { exitFn = fn; },
    setLocomotion() {},
    placeProp() {},
    update(dt) {
      t += dt;
      /* the tube on the ward floor that will not hold still */
      if (flickerMat) {
        const v = Math.abs(Math.sin(t * 2.7) * Math.sin(t * 9.3) * Math.sin(t * 0.7));
        flickerMat.emissiveIntensity = 0.15 + 1.7 * v * v;
      }
      /* a light comes on by itself about every five minutes of play */
      if (t > flickerOn + 300) {
        flickerOn = t;
        const l = flickerLights[Math.floor(Math.random() * flickerLights.length)];
        if (l) l.intensity = 4.0;
      }
    },
    render(dt) {
      const r = opts.renderer;
      if (!r) return;
      r.render(scene, camera);
      /* the frame's cost is the world PLUS the hands, and renderer.info only ever holds
         the LAST render call - so with the hands pass on top the overlay read "0 calls
         0 tris" for a frame that was drawing the whole ward. Count the world, add the
         hands, and put the sum back so every readout tells the truth. */
      const wCalls = r.info.render.calls, wTris = r.info.render.triangles;
      if (vm && vm.shown) {
        try {
          const prevAuto = r.autoClear;
          r.autoClear = false;
          r.setRenderTarget(null);
          r.clearDepth();
          r.render(vmScene, vmCamera);
          r.autoClear = prevAuto;
        } catch (e) { console.error('[vm] pass', e && e.message); }
      }
      r.info.render.calls = wCalls + r.info.render.calls;
      r.info.render.triangles = wTris + r.info.render.triangles;
      if (typeof window !== 'undefined') window.__hospPerf = { calls: r.info.render.calls, tris: r.info.render.triangles, pr: r.getPixelRatio() };
    },
    setSize(w, h) { vmCamera.aspect = (w || 1) / (h || 1); vmCamera.updateProjectionMatrix(); },
    flicker(now) {
      for (let i = 0; i < flickerLights.length; i++) {
        const l = flickerLights[i];
        if (l.intensity <= 0.01) continue;
        l.intensity = 3.2 + 2.4 * Math.abs(Math.sin(now * (5.1 + i * 1.7) + i));
      }
    },
    step(dt, input) {
      /* the switch is placed from where she is actually looking, once the camera is in her
         head and the ward geometry exists */
      if (!SWITCH.placed) placeSwitch();
      /* ---- the opening scene ------------------------------------------------
         She is standing in the dead corridor with the torch already in her hand and
         it does not work: three clicks, nothing, and she says so. Only then is the
         switch offered, and only after that does the torch answer her. The hands are
         on screen for all of it, because she is holding the thing. */
      if (!OPEN.done) {
        /* wall clock, not frame time: on a slow phone the clamped dt would stretch a
           nine-second beat into a minute, which is how the scene never started in my
           own capture at two frames a second */
        /* the chapter can be rebuilt underneath us (the boot flow swaps once more), and a
           rebuild used to restart the whole opening. The clock and the pressed flag live
           on window so a rebuilt scene carries on where the player was, not from zero. */
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        if (typeof window !== 'undefined') {
          if (!window.__openT0) window.__openT0 = now;
          OPEN.t0 = window.__openT0;
          if (window.__openPressed) OPEN.pressed = true;
          if (window.__openDone) OPEN.done = true;
        } else if (OPEN.t0 === undefined) OPEN.t0 = now;
        OPEN.t = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - OPEN.t0) / 1000;
        if (vm && vm.group) { vm.group.visible = true; if (vm.lower) vm.lower(false); }
        if (OPEN.t > 1.6 && OPEN.clicks === 0) { OPEN.clicks = 1; OPEN.jolt = 0.10; }
        if (OPEN.t > 2.9 && OPEN.clicks === 1) { OPEN.clicks = 2; OPEN.jolt = 0.10; }
        if (OPEN.t > 4.2 && OPEN.clicks === 2) { OPEN.clicks = 3; OPEN.jolt = 0.10; }
        if (OPEN.t > 5.6 && !OPEN.said) { OPEN.said = true; say('why doesn\'t the torch work?', 3.0); }
        if (OPEN.pressed) OPEN.prompt = true;
        if (OPEN.t > 9.0 && !OPEN.prompt && !OPEN.pressed) {
          OPEN.prompt = true;
          if (opEl) { opEl.textContent = 'tap to try the light switch'; opEl.style.opacity = '1'; }
        }
        if (OPEN.jolt > 0 && vm && vm.group) {
          OPEN.jolt = Math.max(0, OPEN.jolt - dt);
          vm.group.rotation.x = -OPEN.jolt * 0.6;   /* the little jolt of a dead switch */
        }
      }
      /* ---- the end of the chapter -------------------------------------------
         Top floor, far end of the corridor. Provisional, see the note on exitFn. */
      if (!exitFired && exitFn && floorY >= (STOREYS - 1) * FH - 0.1 && player.z <= Z0 + 2.5) {
        exitFired = true;
        setTimeout(exitFn, 900);
      }
      /* ---- the vault -------------------------------------------------------
         Press once: she puts her hands on the obstacle and leans on it, movement
         slows right down. Press again inside a second: she pushes over to the far
         side. Press once and wait: it lets go. No single press ever jumps. */
      vault.t += dt;
      const press = !!input.vault;
      if (press) vaultPresses++;
      if (press && !vault.held) {
        if (vault.phase === 'none') {
          const v = vaultAt(player.x, player.z, floorY);
          if (v) {
            vault.phase = 'ready'; vault.t = 0; vault.target = v;
            /* the far side is the side she is not on */
            const away = (player.z < v.z ? 1 : -1);
            vault.to = { x: v.x, z: v.z + away * (v.rz + 0.45) };
            vault.from = { x: player.x, z: player.z };
          }
        } else if (vault.phase === 'ready') {
          vault.phase = 'over'; vault.t = 0;
        }
      }
      vault.held = press;
      if (vault.phase === 'ready' && vault.t > 1.1) { vault.phase = 'none'; vault.target = null; }
      if (vault.phase === 'over') {
        const k = Math.min(1, vault.t / 0.45);
        player.x = vault.from.x + (vault.to.x - vault.from.x) * k;
        player.z = vault.from.z + (vault.to.z - vault.from.z) * k;
        /* up and over: the eye line rises onto the obstacle and drops off the far side */
        vaultLift = Math.sin(k * Math.PI) * 0.55;
        if (k >= 1) { vault.phase = 'none'; vault.target = null; vaultLift = 0; }
        const gv = groundHeight(player.x, player.z);
        if (camera) {
          camera.position.set(player.x, gv + EYE + vaultLift, player.z);
          camera.rotation.order = 'YXZ';
          camera.rotation.set(player.pitch - Math.sin(k * Math.PI) * 0.22, player.yaw, 0);
        }
        vm.update(dt, 0);
        beats.update({ x: player.x, y: gv, z: player.z }, performance.now() / 1000);
        return;
      }
      const run = input.run ? 2.2 : 1.0;
      /* leaning on an obstacle: she can shuffle, not sprint */
      const sp = 2.5 * run * (vault.phase === 'ready' ? 0.28 : 1.0) * dt;
      let fx = input.strafe || 0, fz = -(input.forward || 0);
      if (input.touchX) fx += input.touchX;
      if (input.touchZ) fz += input.touchZ;
      player.yaw = input.yaw;
      player.pitch = input.pitch;
      if (fx || fz) {
        const l = Math.hypot(fx, fz) || 1;
        const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
        /* right = (cos, -sin), forward = (-sin, -cos); fz is already -forward, so the
           world delta is fx*right - fz*forward. The old form rotated by -yaw, which
           mirrored every direction: strafe went the other way and forward drifted. */
        const dx = (fx / l) * cos + (fz / l) * sin;
        const dz = -(fx / l) * sin + (fz / l) * cos;
        if (!blocked(player.x + dx * sp, player.z)) player.x += dx * sp;
        if (!blocked(player.x, player.z + dz * sp)) player.z += dz * sp;
      }
      /* the stair core carries her between floors: crossing its top edge adds a
         storey, crossing the bottom edge takes one away */
      const now = onStair(player.x, player.z);
      if (inStairPrev && !now) {
        if (player.z > STAIR.z + 2.2 && floorY + FH <= (STOREYS - 1) * FH + 0.01) floorY += FH;
        else if (player.z < STAIR.z - 2.2 && floorY > 0.01) floorY -= FH;
      }
      inStairPrev = now;
      const gy = groundHeight(player.x, player.z);
      const lean = vault.phase === 'ready' ? 0.20 : 0;
      const leanLift = vault.phase === 'ready' ? -0.16 : 0;
      if (camera) {
        camera.position.set(player.x, gy + EYE + leanLift, player.z);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(player.pitch - lean, player.yaw, 0);
      }
      vm.update(dt, (fx || fz) ? (input.run ? 5.5 : 2.6) : 0);
      beats.update({ x: player.x, y: gy, z: player.z }, performance.now() / 1000);
      monster.update(dt, { x: player.x, y: gy, z: player.z }, { yaw: player.yaw, torch: !!torchOn });
      if (monster.armed() && !escaped) this.tryExit();
    },
    beats: (pos, now) => beats.update(pos, now),
    dispose() {
      if (monster && monster.dispose) monster.dispose();
      scene.remove(root);
      root.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else if (o.material) o.material.dispose();
        }
      });
    },
    monster,
    setPos(x, z, y) { player.x = x; player.z = z; if (y !== undefined) floorY = y; },
    debugVault: () => ({ presses: vaultPresses, at: vaultAt(player.x, player.z, floorY), floorY, n: VAULTS.length, pos: [player.x, player.z] }),
    vaultState: () => ({ phase: vault.phase, at: vault.target ? [vault.target.x, vault.target.z] : null }),
    /* power: the mains come back, which is the reward and the scare */
    power(on) {
      powerOn = !!on;
      for (const l of lights) l.intensity = on ? 6.5 : 0;
      if (on) monster.arm();
      return powerOn;
    },
    caught: () => monster.caught(),
    /* the way out of the chase: she reaches the door at the end of the hall */
    escaped: () => escaped,
    tryExit() {
      const dx = player.x - H.exit.x, dz = player.z - H.exit.z;
      if (escaped || Math.hypot(dx, dz) > H.exit.r) return false;
      escaped = true;
      monster.hide();
      return true;
    },
    clearEscaped() { escaped = false; },
    /* caught: she is not killed, she is put back at the hall doors and the thing goes
       back where it started. A phone horror game that restarts is one nobody finishes. */
    resetAfterCaught() {
      monster.reset();
      player.x = HALL.spawn ? HALL.spawn.x : 0;
      player.z = HALL.z0 + 2.0;   /* back at the hall doors, not next to it */
      floorY = 0;
      return true;
    },
    setTorch(on) { torchOn = !!on; torch.intensity = torchOn ? 22 : 0; if (vm && vm.lower) vm.lower(!torchOn); if (vm && vm.group) vm.group.visible = !!torchOn; },
    getTorch() { return torchOn; },
    onPower: () => monster.arm(),
    setMains,
    raw: { root, cache, walkRects, lights, floor: () => floorY, monster, vm, mains, open: OPEN },
  };
}
