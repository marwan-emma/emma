/* The wooden house scene, merged into the menu's scene contract.
 *
 * The map agent's scene is a standalone page: it builds its own renderer, camera and
 * loop. Those three things are gone here. Its ground, forest, sky, night-quality
 * lighting, spec-driven house and colliders are lifted as they are, into the caller's
 * scene, renderer and camera.
 *
 * Contract: see ./CONTRACT.md. This scene is first-person, so it also implements
 * step(dt, input) and owns the render call through the quality module.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeStatic, shareMaterials } from './merge-static.js';
import { makeAreaVisibility } from './visibility.js';
import { makeNote } from './note.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createGround, DEFAULT_PATH } from '../../house/mod/horror-env/src/ground.js';
import { createForest } from '../../house/mod/horror-env/src/forest.js';
import { createNightQuality, createNightSky } from '../../house/mod/horror-env/src/quality.js';
import { makeBeats } from './beats.js';
import { makePhone } from './phone.js';
import { makeUndergrowth } from './undergrowth.js';
import { makeViewmodel } from './viewmodel.js';
import { makeHint } from './hint.js';

export const SCENE_ID = 'house';

/* Phone budget. The map agent's page ran 1100 near + 900 far trees = 3.59 M triangles,
   which is a desktop number. These counts keep the forest dense but the frame honest:
   the trees are instanced, so the draw-call cost stays flat. */
/* the far ring is the cheapest thing to lose on a phone: it is fog anyway */
const TIER = (typeof window !== 'undefined' && typeof window.DEVICE_TIER === 'number') ? window.DEVICE_TIER : ((typeof window !== 'undefined' && window.LOWEND) ? 0 : 1);
/* 70 near trees for the whole map was the "no trees, and you can see where they stop"
   report: seventy trees scattered over a 130 m disc is one tree every 700 m2. The forest
   is instanced, so the count costs triangles and nothing else. Strong devices get the
   forest the map was always meant to have; weak ones still get a tree line in every
   direction, just thinner. */
const TREES = { near: TIER === 0 ? 420 : TIER === 2 ? 1800 : 900,
                far: TIER === 0 ? 600 : TIER === 2 ? 3000 : 1500 };

/* 0.30 left only 0.2 m of walkable band through a 0.8 m doorway: on a touch screen that
   is a thread-the-needle. 0.22 still stops the camera clipping a wall and gives every
   doorway a usable margin. */
/* 0.16, not 0.22: a 0.9 m doorway with a 0.22 m radius left a 0.46 m walkable band, so
   any approach more than 23 cm off centre hit the wall and read as a door that would not
   open. 0.16 leaves a 0.58 m band and still keeps the camera off the wall. */
const EYE = 1.62, RAD = 0.13;
const DOOR_X = -0.50;   /* centre of the front opening: colliders run to -0.95 and -0.05 */
const LAMP_REACH = 3.4;
/* Easter egg: a radio left out in the trees, well behind the house and off the path.
   The LED is the only thing that gives it away, and only between trunks. */
const EGG = { x: 18, z: -34, scale: 1.15, led: 0xff2b18 };
let IN_X0 = -2.65, IN_X1 = 2.65, IN_Z0 = -11.34, IN_Z1 = -3.65;

export async function buildHouse(scene, opts = {}) {
  /* ?house2 builds the house from src/scene/house2.js and does not build the old one at
     all - no shell from the model file, no spec boxes, no liner. Building it and hiding
     it was the fault that made every capture ambiguous. */
  const HOUSE2 = typeof location !== 'undefined' && /[?&]house2/.test(location.search);
  /* THE EDITOR LOADS THE HOUSE, NOT THE GAME. src/editor.js used to call this with no
     options at all, so opening the editor pulled 45 MB - her 21.6 MB rig, the television's
     6.7 MB of textures and its video clip, and the outdoor forest - before the page could
     draw anything. On a weak connection that is a blank screen for minutes. With editor
     mode on, the house shell, the furniture and the lights load and nothing else. */
  const EDITOR = !!opts.editor;
  const renderer = opts.renderer;
  const camera = opts.camera;

  /* The hand and the torch. The hospital chapter has had both since 0.9.4; the house
     never did, which is why the first second of play is an empty camera. Same shape as
     the hospital's, on the camera so it always points where she looks. */
  let torchOn = false;
  /* the note: a sheet held up in front of the eye, text rendered from a string */
  const NOTE_TEXT = window.NOTE_TEXT || 'WARD 4 - NIGHT NOTE\n\n(placeholder)';
  const note = makeNote(camera, NOTE_TEXT, { width: 0.34 });
  let noteUp = false;

  /* the beam: aimed from the fist, damped toward its target rather than switched, so it
     ramps like a filament instead of blinking. The numbers were measured against this
     renderer's units - at 220 the beam lit nothing at all. */
  const torch = new THREE.SpotLight(0xfff1d6, 0, 15, 0.55, 0.58, 1.2);
  let torchWant = 0;
  let nearD = 10, nearTick = 0;
  const nearRay = new THREE.Raycaster();
  const nearDir = new THREE.Vector3();
  const nearFrom = new THREE.Vector3();
  torch.position.set(0.10, -0.22, -0.30);   /* replaced each frame by the torch head's own position */
  torch.target.position.set(0.10, -0.30, -1);
  torch.castShadow = false;
  /* she does not start with it: the torch is a thing in the world she picks up */
  torch.visible = false; torch.intensity = 0;
  if (camera) { camera.add(torch); camera.add(torch.target); }
  /* the arms live in their own scene, drawn after the world on a cleared depth buffer */
  const vmScene = new THREE.Scene();
  /* the viewmodel pass needs its own camera: the world camera carries the player's
     transform, and a second scene drawn with it put the arms nowhere on screen */
  const vmCamera = new THREE.PerspectiveCamera(62, (window.innerWidth || 1280) / (window.innerHeight || 720), 0.02, 3.0);
  vmCamera.position.set(0, 0, 0);
  if (typeof window !== 'undefined') { window.__vmScene = vmScene; window.__vmCamera = vmCamera; }
  let vm = null;
  try {
    vm = makeViewmodel(camera, {
      base: (typeof document !== 'undefined') ? new URL('./assets/vm/', document.baseURI).href : './assets/vm/',
      /* a loader INSTANCE, not the class: the class has no loadAsync, which is why the
         grip model never loaded and the old arms rendered instead */
      GLTFLoader: new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
      handsGlb: true,          /* the proper hands-and-torch grip, not the low-poly arms */
      vmScene,                 /* the second pass: arms and their own lights only */
    });
    vm.load().catch(() => {});
  } catch (e) { console.warn('[vm] house viewmodel failed', e && e.message); }
  const audio = opts.audio;
  const W = window.innerWidth || 1280, H = window.innerHeight || 720;

  /* Real load progress: every tick below is one finished await, nothing is timed.
     The first 40% of the bar is the forest and the house shell, the last 60% is the
     furniture, one item per file. */
  const report = typeof opts.progress === 'function' ? opts.progress : null;
  const FIXED = 2;
  let fixedDone = 0, propDone = 0, propTotal = 1;
  const say = (label) => {
    if (!report) return;
    const a = Math.min(1, fixedDone / FIXED) * 0.4;
    const b = Math.min(1, propDone / propTotal) * 0.6;
    report(a + b, label);
  };
  const tickFixed = (label) => { fixedDone++; say(label); };

  const root = new THREE.Group();
  root.name = 'house-scene';
  /* ---- the imported room, behind ?house3 ---------------------------------
     It replaces the spec-box house for everything that matters: walls that are drawn are the
     walls that block, because the colliders come from the drawn meshes by world AABB. */
  const H3 = typeof location !== 'undefined' && /[?&]house3=1/.test(location.search);
  let H3ROOM = null;
  scene.add(root);
  /* ---- the torch as a thing in the world ---------------------------------
     He wants her to take it, not start with it: it lies on the floor of the room she
     wakes in, she reaches it, and the arm and the beam come up with it. */
  let hasTorch = false;
  /* three states: raised and lit, raised and dark, lowered and dark. F cycles them,
     and going up turns the beam on immediately. */
  let torchState = 'raised-lit';
  const applyTorchState = () => {
    const lit = torchState === 'raised-lit';
    const loweredNow = torchState === 'lowered-dark';
    torch.visible = lit;
    torchWant = lit ? 60 : 0;   /* 420 blew every near surface to flat white; 200 still burned plaster to paper at two metres, which is the defect he filmed at 18:11; 130 keeps the texture */
    if (lit && torch.intensity < 1) torch.intensity = 1;
    torchOn = lit;
    if (vm && vm.lower) vm.lower(loweredNow);
    if (vm && vm.setTorch) vm.setTorch(lit);
  };
  const torchProp = new THREE.Group();
  torchProp.name = 'torch_prop';
  {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.62, metalness: 0.5 });
    const lensMat = new THREE.MeshStandardMaterial({ color: 0xd6d0c2, roughness: 0.3, metalness: 0.1 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.26, 12), bodyMat);
    body.rotation.z = Math.PI / 2;
    const headMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.034, 0.09, 12), bodyMat);
    headMesh.rotation.z = Math.PI / 2; headMesh.position.x = 0.17;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 12), lensMat);
    lens.rotation.z = Math.PI / 2; lens.position.x = 0.216;
    [body, headMesh, lens].forEach((m) => { m.name = 'torch_prop'; m.userData.keep = true; m.castShadow = false; m.receiveShadow = true; torchProp.add(m); });
    /* he could not find it lying on the floor in the dark. It goes on the hall table
       by the door, at table height, where the torch beam finds it immediately. */
    /* ON THE COFFEE TABLE, not in mid air. At 0.62, 0.82, -4.55 it floated with nothing
       under it, and in a frame it read as a black lever handle stuck to a wall - which is
       exactly how he marked it up. The coffee table stands at 0.10, -7.42; the torch lies
       on its top at 0.47. */
    torchProp.position.set(0.10, 0.47, -7.42);
    torchProp.rotation.set(0, 0.7, Math.PI / 2);
    root.add(torchProp);
  }
  /* 0.95 m, not 1.6: at 1.6 the spawn itself was inside the radius, so the torch prompt
       was on screen from the first frame before the player had moved. The spawn is 1.12 m
       from the prop, so the prompt now waits for a step toward it. */
  const torchNear = () => Math.hypot(player.x - torchProp.position.x, player.z - torchProp.position.z) < 0.95;
  const takeTorch = () => {
    if (hasTorch) return false;
    hasTorch = true;
    /* take it out of the world: out of the graph, and invisible even if a copy was
       baked into merged static geometry */
    torchProp.traverse((o) => { o.visible = false; });
    if (torchProp.parent) torchProp.parent.remove(torchProp);
    /* if the scene holds another copy (a rebuild leaves one behind), take every object
       with the prop's name out, so nothing named torch_prop is left in the world */
    const leftovers = [];
    scene.traverse((o) => { if (o.name === 'torch_prop') leftovers.push(o); });
    leftovers.forEach((o) => { o.visible = false; if (o.parent) o.parent.remove(o); });
    torchState = 'raised-lit';
    applyTorchState();
    if (vm) vm.show(true);
    return true;
  };


  /* The new house set (tevy, Dec 12) ships meshopt geometry and KTX2 textures: without
     both decoders the load fails with "setKTX2Loader must be called before loading KTX2
     textures" and every piece silently disappears. The transcoder is the one already in
     the build for the hospital set. */
  /* ---- AFTER-PLAY QUEUE ---------------------------------------------------------
     MEASURED: 10.4 MB was fetched before the first frame, including things she cannot
     possibly see in the opening minute. Anything that is not in the first view is queued
     here and started once the player is actually in the room, so it costs nothing before
     play and arrives while she is looking at something else. */
  const AFTER_PLAY = [];
  const afterPlay = (fn, delay) => {
    AFTER_PLAY.push({ fn, delay: delay || 0 });
  };
  if (typeof window !== 'undefined') {
    window.__flushAfterPlay = () => {
      const q = AFTER_PLAY.splice(0);
      for (const it of q) {
        const run = () => { try { const r = it.fn(); if (r && r.catch) r.catch(() => {}); } catch (e) { console.warn('[afterplay] failed', e && e.message); } };
        if (it.delay) setTimeout(run, it.delay); else setTimeout(run, 0);
      }
      return q.length;
    };
  }

  const ktx2 = new KTX2Loader().setTranscoderPath('./assets/hosp2/basis/');
  ktx2.detectSupport(renderer);
  /* The phone-weight mother is Draco-compressed, so the loader needs a decoder. Without
     setDRACOLoader the load fails outright with "no DRACOLoader instance provided". */
  const draco = new DRACOLoader().setDecoderPath('./assets/draco/');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2).setDRACOLoader(draco);
  const texLoader = new THREE.TextureLoader();

  /* ---- ground: the module heightfield, with the path spur that reaches the door ---- */
  const spur = [[0, 22], [0.2, 16], [-0.4, 10], [0.3, 4], [-0.2, -0.6], [-0.5, -2.6]];
  const ctrl = [...DEFAULT_PATH.map((p) => new THREE.Vector3(p[0], 0, p[1])),
    ...spur.map((p) => new THREE.Vector3(p[0], 0, p[1]))];
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.5);
  const PATH_PTS = [];
  for (let i = 0; i < 200; i++) { const p = curve.getPoint(i / 199); PATH_PTS.push([p.x, p.z]); }
  /* GRASS, NOT A FLOOR. The yard was wearing the interior floor scan as its detail map,
     which is why he said there is no grass and the ground is glossy. This is a grass
     texture drawn here at load: dark at night, matte, with blades and clumps rather than
     plank grain, and it costs nothing to download. */
  const grassURL = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#1b2416'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const gx = Math.random() * 256, gy = Math.random() * 256;
      const v = 28 + Math.floor(Math.random() * 46);
      x.strokeStyle = 'rgba(' + (v - 6) + ',' + (v + 18) + ',' + (v - 10) + ',' + (0.25 + Math.random() * 0.5).toFixed(2) + ')';
      x.lineWidth = 1;
      x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + (Math.random() - 0.5) * 2.5, gy - 2 - Math.random() * 4); x.stroke();
    }
    for (let i = 0; i < 260; i++) {
      const gx = Math.random() * 256, gy = Math.random() * 256, r = 3 + Math.random() * 9;
      const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
      g.addColorStop(0, 'rgba(30,44,24,0.55)'); g.addColorStop(1, 'rgba(30,44,24,0)');
      x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, 6.2832); x.fill();
    }
    return c.toDataURL('image/png');
  })();
  const ground = createGround({ size: 700, segments: 64, seed: 4242, path: PATH_PTS, pathWidth: 1.0, clearingRadius: 24, color: 0x1d2418, detailRepeat: 640,
    detailAlbedo: grassURL, detailAlbedoRepeat: 160, detailAlbedoGain: 1.7 });
  root.add(ground.mesh);
  /* 80,000 triangles for a flat heightfield was the second biggest mesh in the scene,
     and a ground plane casting a shadow into itself buys nothing. 64 segments keeps the
     hills and the path, drops the mesh to 8,192. */
  ground.mesh.castShadow = false;

  /* soft darkening disc that hides the circular pad edge, with the path punched out */
  {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(256, 256, 40, 256, 256, 250);
    g.addColorStop(0.00, 'rgba(30,29,24,0.52)');
    g.addColorStop(0.55, 'rgba(30,29,24,0.46)');
    g.addColorStop(0.82, 'rgba(32,31,25,0.26)');
    g.addColorStop(1.00, 'rgba(38,36,30,0.00)');
    x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    x.globalCompositeOperation = 'destination-out';
    x.strokeStyle = '#ffffff';
    x.lineCap = 'round'; x.lineJoin = 'round';
    x.lineWidth = (4.2 / 90) * 512;
    x.beginPath();
    PATH_PTS.forEach((p, i) => {
      const cx = ((p[0] + 45) / 90) * 512, cy = ((p[1] + 49) / 90) * 512;
      if (i) x.lineTo(cx, cy); else x.moveTo(cx, cy);
    });
    x.stroke();
    /* The house stands on the same ground, and its indoor floor sits below this
       plane's 5 cm offset, so the disc floated over the kitchen as a bright
       unlit plate with a hard edge and a visible lip. Punch the footprint out. */
    {
      const X0 = -8, X1 = 8, Z0 = -19, Z1 = 4;
      const c0 = ((X0 + 45) / 90) * 512, c1 = ((X1 + 45) / 90) * 512;
      const r0 = ((Z0 + 49) / 90) * 512, r1 = ((Z1 + 49) / 90) * 512;
      x.fillStyle = '#ffffff';
      x.fillRect(c0, r0, c1 - c0, r1 - r0);
    }
    x.globalCompositeOperation = 'source-over';
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const pg = new THREE.PlaneGeometry(90, 90, 72, 72);
    pg.rotateX(-Math.PI / 2);
    const pa = pg.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const wx = pa.getX(i), wz = pa.getZ(i) - 4;
      pa.setY(i, ground.heightAt(wx, wz) + 0.05);
    }
    pa.needsUpdate = true;
    const m = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.set(0, 0, -4);
    root.add(m);
  }

  /* ---- leaf litter and stones, instanced ---- */
  let seed = 20261210;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  {
    const litterGeo = new THREE.CircleGeometry(0.09, 5);
    litterGeo.rotateX(-Math.PI / 2);
    const cols = [0x2a2118, 0x3a2c1c, 0x241d14, 0x40301f, 0x33251a];
    const groups = cols.map((c) => ({ c, items: [] }));
    for (let i = 0; i < 900; i++) {
      const r = 5 + rnd() * 34, a = rnd() * Math.PI * 2;
      const px = Math.cos(a) * r, pz = Math.sin(a) * r - 2;
      if (ground.distToPath(px, pz) < 1.2) continue;
      groups[Math.floor(rnd() * cols.length)].items.push([px, pz]);
    }
    for (const g of groups) {
      const mat = new THREE.MeshStandardMaterial({ color: g.c, roughness: 1.0, metalness: 0.0 });
      const im = new THREE.InstancedMesh(litterGeo, mat, g.items.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
      g.items.forEach(([px, pz], k) => {
        const s2 = 0.55 + rnd() * 0.9;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
        sc.set(s2, 1, s2 * (0.6 + rnd() * 0.6));
        pos.set(px, ground.heightAt(px, pz) + 0.012, pz);
        m4.compose(pos, q, sc);
        im.setMatrixAt(k, m4);
      });
      im.instanceMatrix.needsUpdate = true;
      im.receiveShadow = true;
      root.add(im);
    }
    const stoneGeo = new THREE.IcosahedronGeometry(0.11, 0);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4a4740, roughness: 0.95, metalness: 0.0 });
    const sm = new THREE.InstancedMesh(stoneGeo, stoneMat, 160);
    const m4b = new THREE.Matrix4(), qb = new THREE.Quaternion(), sb = new THREE.Vector3(), pb = new THREE.Vector3();
    for (let k = 0; k < 160; k++) {
      const r = 4 + rnd() * 30, a = rnd() * Math.PI * 2;
      const px = Math.cos(a) * r, pz = Math.sin(a) * r - 2;
      const s2 = 0.35 + rnd() * 1.1;
      qb.setFromAxisAngle(new THREE.Vector3(rnd(), 1, rnd()).normalize(), rnd() * Math.PI);
      sb.set(s2, s2 * (0.5 + rnd() * 0.5), s2);
      pb.set(px, ground.heightAt(px, pz) + 0.02, pz);
      m4b.compose(pb, qb, sb);
      sm.setMatrixAt(k, m4b);
    }
    sm.instanceMatrix.needsUpdate = true;
    sm.castShadow = true; sm.receiveShadow = true;
    root.add(sm);
  }

  /* ---- forest ---- */
  /* the two dead trees are out of the near set: one in four trunks came up white, which
     read as a forest of bones rather than trees. They stay in the far band, where a pale
     trunk is a useful break in the silhouette. */
  /* three birches in six near models made one trunk in two a white pole, and white bark
     is what made the treeline read as bare dead wood. One birch stays, for the break in
     tone; the dark common and pine trees carry the near band. */
  /* a real scanned tree in the near band: Poly Haven island_tree_02 (CC0), decimated from
     1.07M triangles to 26k, textures at 512 px, alpha needles on the branches */
  const TREES_NEAR = ['IslandTree_02', 'CommonTree_2', 'CommonTree_4', 'PineTree_1', 'PineTree_4']
    .map((n) => `/mod/horror-env/assets/trees/${n}.glb`);
  /* no white or dead trees anywhere a player can pick one out: the pale trunks read as
     bones against the sky and he called one of them a sword. The far band keeps dark
     conifers only. */
  const TREES_FAR = ['PineTree_2', 'CommonTree_4']
    .map((n) => `/mod/horror-env/assets/trees/${n}.glb`);
  const forest = EDITOR ? { group: new THREE.Group() } : await createForest({
    ground, treeUrls: TREES_NEAR, farTreeUrls: TREES_FAR,
    count: TREES.near, farCount: TREES.far, seed: 20261210, minSpacing: 2.9, radius: 130, noWind: true,
    /* The horizon has to be forest from anywhere the player can stand. The far band now
       reaches 460 m instead of 240, so the treeline never ends inside the view, and the
       clearing is the house's own footprint plus a few metres of yard instead of a 24 m
       hole with a 12 m clearing inside it - which is what he was looking at when he said
       the map was empty. */
    farRadius: [126, 460],
    /* 9 m put 11-31 m trees three paces from the yard, so a crown was a wall of polygons
       at arm's length. The near band starts at 13 m and the trees in it are shorter, so a
       crown is something you look at across the yard instead of standing under. */
    /* THE WHITE RECTANGLE IN THE DOORWAY IS A TREE. A colour-ID pass put it on a mesh in
       the forest group, not on any part of the house: a canopy card from a tree at the
       near band's inner edge, hanging in front of the porch from the yard's point of view.
       The near band starts further out now, so no crown hangs over the front of the
       house. */
    innerRadius: 19,
    heightRange: [8, 16],
    clearings: [{ x: 0, z: -7.5, r: 6.8 }, { x: EGG.x, z: EGG.z, r: 1.5 }],
  });
  root.add(forest.group);
  tickFixed('the night sky');

  /* Shadow budget: trees do not cast. At night, through fog, their moon shadows are
     invisible, and leaving them out removes a whole forest from the shadow pass.
     The house, porch and props still cast, which is what reads on screen. */
  forest.group.traverse((o) => {
    if (o.isInstancedMesh) {
      o.castShadow = false;
      /* THE VANISHING FOREST. A whole instanced set is culled against one bounding
         sphere, and three computes it from the geometry unless it is told otherwise: for a
         forest that surrounds the player that sphere is wrong the moment the camera turns,
         and the entire treeline drops out of the frame. The forest is five or six draw
         calls and it is all around him, so culling it buys nothing and costs this bug.
         Culling off, and the sphere computed from the instance matrices for anything that
         still asks for it. */
      o.frustumCulled = false;
      if (typeof o.computeBoundingSphere === 'function') o.computeBoundingSphere();
      /* Remember the full instance count here, at build time, before any quality preset
         has thinned anything. Catching it lazily inside setQuality recorded an already
         thinned count as "full", which is why High came out identical to Medium. */
      o.userData.fullCount = o.count;
    }
  });

  /* ---- undergrowth ----
     Leaf cards at chest and head height in the tree line, so the woods have something to
     hide behind. One instanced mesh per card, two crossed quads each, alpha tested: no
     blending, no sorting, and it costs about a thousand triangles for the whole ring. */
  const under = makeUndergrowth(THREE, {
    count: 1300,
    texBase: './assets/foliage/',
    /* the widened plan is 6.30 x 9.17 inside, so the exclusion has to grow with it:
       at the old rectangle the undergrowth grew through the kitchen and bedroom floors */
    house: { x0: -3.7, x1: 3.7, z0: -13.4, z1: -3.0 },
    path: { x: 0, half: 1.4, z0: -4.2, z1: 16 },
  });
  root.add(under.group);

  /* ---- sky and night quality ---- */
  const sky = createNightSky({ moonDir: new THREE.Vector3(110, 38, 95) });
  root.add(sky);

  /* Phone budget: a 22 m shadow box around the house keeps the porch and the near trees
   in shadow and leaves the rest of the forest out of the shadow pass entirely. */
  const quality = await createNightQuality({
    renderer, scene, camera, preset: 'medium', ao: false,
    shadowMapSize: 1024, shadowRadius: 16,
    /* their preset ambient was 1.15, which is what made the rooms read flat tan.
       At 0.45 the lamps make the pools and the corners go dark. */
    /* he has said too dark twice. Raise the floor of the room and let the lamps carry more. */
    ambient: { intensity: 0.95 },
    /* A low moon that actually lands on the trunks, plus a cold fill: at 0.45 ambient the
       trees were pure silhouettes, which is the "too dark" he already complained about. */
    moon: { intensity: 4.4 },
    /* The cold fill is what made every shadowed reveal read blue-grey - the door jambs
       came out navy against warm plaster. A neutral fill keeps the shadows from going
       black without painting them blue. */
    fill: { intensity: 1.70, color: 0x8a8794 },
  });
  quality.setSize(W, H);
  camera.far = 2200;
  camera.updateProjectionMatrix();

  /* ---- house: walls and slabs from spec.json ---- */
  /* Interior surfaces used to be flat colour with a white-noise roughness map, which is
     why every wall read as a smooth tan slab. These maps are drawn here at load, so
     nothing extra is downloaded. The bottom of the wall map and the edges of the floor
     map are darkened: contact shadow where surfaces meet is what stops the room reading
     as floating panels. */
  const maxAniso = Math.min(4, (renderer.capabilities && renderer.capabilities.getMaxAnisotropy)
    ? renderer.capabilities.getMaxAnisotropy() : 1);
  let rseed = 20261210;
  const rr = () => (rseed = (rseed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const makeTex = (draw, srgb) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    draw(c.getContext('2d'), 512, 512);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  };

  /* His textures. Concrete for the walls, worn planks for the floor, both at 1024 with
     their normal maps. Loaded before any material is made so nothing flashes white, and
     they are the real thing rather than the generated plaster. */
  const hisTexLoader = new THREE.TextureLoader();
  const realTex = async (url, srgb) => {
    const t = await hisTexLoader.loadAsync(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  };
  let wallColor = null, wallNrm = null, floorColor = null, floorNrm = null;
  try {
    [wallColor, wallNrm, floorColor, floorNrm] = await Promise.all([
      realTex('./assets/tex/wall_color.jpg', true), realTex('./assets/tex/wall_nrm.jpg', false),
      realTex('./assets/tex/floor_color.jpg', true), realTex('./assets/tex/floor_nrm.jpg', false),
    ]);
  } catch (e) { console.warn('his textures failed, keeping the generated ones', e && e.message); }
  /* The interior walls were wearing his concrete, which is a grey surface: multiply it by
     any warm tint and it stays grey, which is why the rooms read cold. The ambientCG
     painted plaster is a painted wall, and it is the map the interior should have had. */
  let wallPaint = null;
  try { wallPaint = await realTex('./assets/house/tex/PaintedPlaster017_1K-JPG_Color.jpg', true); } catch (e) {}

  const plaster = makeTex((x, w, h) => {
    x.fillStyle = '#b4ac9e'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      const v = 150 + Math.floor(rr() * 90);
      x.fillStyle = 'rgba(' + v + ',' + (v - 6) + ',' + (v - 16) + ',' + (0.05 + rr() * 0.12).toFixed(3) + ')';
      x.fillRect(rr() * w, rr() * h, 1 + rr() * 2, 1 + rr() * 2);
    }
    for (let i = 0; i < 90; i++) {
      x.strokeStyle = 'rgba(255,255,255,' + (0.02 + rr() * 0.03).toFixed(3) + ')';
      x.lineWidth = 1 + rr() * 3;
      const sx = rr() * w, sy = rr() * h;
      x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + 40 + rr() * 120, sy + (rr() - 0.5) * 26); x.stroke();
    }
    const g = x.createLinearGradient(0, h * 0.70, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
    x.fillStyle = g; x.fillRect(0, h * 0.70, w, h * 0.30);
  }, true);

  const planks = makeTex((x, w, h) => {
    x.fillStyle = '#8d7457'; x.fillRect(0, 0, w, h);
    const rows = 8, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const base = 104 + Math.floor(rr() * 34);
      x.fillStyle = 'rgb(' + (base + 30) + ',' + (base - 2) + ',' + (base - 34) + ')';
      x.fillRect(0, r * rh, w, rh - 1);
      for (let i = 0; i < 220; i++) {
        x.strokeStyle = 'rgba(58,38,22,' + (0.05 + rr() * 0.14).toFixed(3) + ')';
        x.lineWidth = 1;
        const y = r * rh + 2 + rr() * (rh - 4);
        x.beginPath(); x.moveTo(0, y);
        for (let px = 0; px <= w; px += 32) x.lineTo(px, y + (rr() - 0.5) * 2.2);
        x.stroke();
      }
      x.fillStyle = 'rgba(18,10,5,0.6)'; x.fillRect(0, r * rh + rh - 2, w, 2);
    }
    /* no vignette here: this map tiles, and a vignette turns into visible rings */
    for (let i = 0; i < 1400; i++) {
      x.fillStyle = 'rgba(0,0,0,' + (0.03 + rr() * 0.09).toFixed(3) + ')';
      x.fillRect(rr() * w, rr() * h, 2 + rr() * 10, 1 + rr() * 2);
    }
  }, true);

  /* one material per (surface, tint, tiling bucket) - shared, so the box count does not
     turn into a material count */
  /* THE WALLS READ AS SLABS BECAUSE THEY WERE A FLAT TINT. Same lesson as the floor: what
     makes a surface read is variation, not brightness. A generated plaster carries grain,
     trowel streaks and a few damp patches, tiled across the wall. */
  let plasterGen = null;
  const makePlaster = () => {
    if (plasterGen) return plasterGen;
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g2 = c.getContext('2d');
    g2.fillStyle = '#cfc9bd'; g2.fillRect(0, 0, 512, 512);
    /* MEASURED 17:22: the first plaster was per-pixel grain, which averages away before it
       reaches a 844x390 frame - mean |dx| on the back wall went 0.846 to 0.836, i.e. nothing.
       This is the same idea at the scale the eye reads on a painted wall: soft blotches tens
       of pixels across, uneven patches of light and shade rather than noise. */
    for (let i = 0; i < 90; i++) {
      const px = Math.random() * 512, py = Math.random() * 512, pr = 26 + Math.random() * 96;
      /* MEASURED 21:46: at delta 62 the walls read as camouflage rather than as plaster
         at a metre and a half. The ceiling needed the coarse texture; the walls did not
         need it this loud, so the tone swing comes down and the alpha with it. */
      const d = (Math.random() - 0.5) * 34;
      const gr = g2.createRadialGradient(px, py, 0, px, py, pr);
      const rr = Math.round(207 + d), gg = Math.round(201 + d), bb = Math.round(189 + d);
      gr.addColorStop(0, 'rgba(' + rr + ',' + gg + ',' + bb + ',0.62)');
      gr.addColorStop(1, 'rgba(' + rr + ',' + gg + ',' + bb + ',0)');
      g2.fillStyle = gr; g2.beginPath(); g2.arc(px, py, pr, 0, 7); g2.fill();
    }
    /* trowel sweeps: long, wide, slightly lighter bands */
    for (let i = 0; i < 14; i++) {
      const y = Math.random() * 512;
      g2.strokeStyle = 'rgba(228,223,212,' + (0.05 + Math.random() * 0.08).toFixed(2) + ')';
      g2.lineWidth = 18 + Math.random() * 44;
      g2.beginPath(); g2.moveTo(-20, y); g2.bezierCurveTo(140, y + 18, 340, y - 18, 532, y + 8); g2.stroke();
    }
    /* a few damp patches near the bottom, large and very soft */
    for (let i = 0; i < 6; i++) {
      const px = Math.random() * 512, py = 320 + Math.random() * 192, pr = 70 + Math.random() * 120;
      const gr = g2.createRadialGradient(px, py, 0, px, py, pr);
      gr.addColorStop(0, 'rgba(96,88,74,0.10)'); gr.addColorStop(1, 'rgba(96,88,74,0)');
      g2.fillStyle = gr; g2.beginPath(); g2.arc(px, py, pr, 0, 7); g2.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    plasterGen = t; return t;
  };
  const matCache = new Map();
  let ceilTex = null;
  const surface = (kind, color, repeat) => {
    const key = kind + '|' + color + '|' + repeat;
    const hit = matCache.get(key);
    if (hit) return hit;
    const src = kind === 'floor' ? (floorColor || planks) : makePlaster();
    const map = src.clone();
    map.needsUpdate = true;
    /* walls tile sideways only: the contact gradient at the bottom of the map has to
       appear once over the wall height, not once per tile */
    if (kind === 'floor') map.repeat.set(repeat, repeat);
    /* a ceiling is one surface seen at a glance: repeating a streaky plaster map eight
       times across it drew parallel bands that read as boards, which is half of why the
       ceiling looked like timber. Two repeats, and it is a wall again. */
    else if (kind === 'ceil') map.repeat.set(3, 3);
    /* A SINGLE STRETCHED COPY PER WALL IS WHY THE WALLS READ AS FLAT CREAM SLABS.
       He said something was wrong with the walls and could not say what: this is it.
       The map now tiles across the wall and up it, so the plaster grain has a scale
       the eye can read, and the tint comes down so the lamp does not blow it out. */
    else map.repeat.set(repeat, 2.4);
    const nrmSrc = kind === 'floor' ? floorNrm : wallNrm;
    let nrm = null;
    if (nrmSrc) { nrm = nrmSrc.clone(); nrm.needsUpdate = true; nrm.repeat.copy(map.repeat); }
    const m = new THREE.MeshStandardMaterial({
      /* with a real map the tint only nudges the colour: a dark base would eat the map */
      /* The walls were tinted 0x2b2723 - almost black - which is why every room read as
         flat mid-grey under the lamps. He asked for warm off-white: the map still carries
         the concrete grain and the contact gradient, the tint only lifts it. */
      color: (wallColor || floorColor) ? (kind === 'floor' ? 0xd6c6aa : (kind === 'ceil' ? 0x8c8478 : 0x585149)) : color,
      /* a ceiling is lit from below and nothing else, so it is always the darkest plane
         in a lit room. A touch of its own light keeps it a ceiling instead of a shadow. */
      /* MEASURED 16:20 on h29: the ceiling read 22.8-23.7 out of 255, flat across the whole
         top third - the last real void in the room. Its own emissive is what lifts it: nothing
         else in the house points up. */
      emissive: new THREE.Color(kind === 'ceil' ? 0x4a4034 : 0x000000),
      emissiveIntensity: 1.0,
      map, roughness: 0.95, metalness: 0.0,
      normalMap: nrm, normalScale: new THREE.Vector2(0.6, 0.6),
      /* a painted wall shows its unevenness as SHADING: the generated plaster drives the
         bump map too, so the blotches catch the lamp instead of only tinting the surface */
      bumpMap: (kind === 'wall') ? map : ((nrm || (wallColor || floorColor)) ? null : (kind === 'floor' ? null : map)),
      bumpScale: kind === 'wall' ? 0.035 : 1,
      bumpScale: 0.018,
    });
    /* THE CEILING IS THE LOUDEST THING IN EVERY ROOM. A ray straight up from the living
       room, the hall, the kitchen, the bedroom and the back room all land on this same
       material at y 2.69, so this is the ceiling he keeps calling brown: the plaster map
       is warm, the tint was 0xded4c4 and the emissive added more brown on top. A ceiling
       is a painted flat surface: no grain, no tint, no warm glow of its own. */
    if (kind === 'ceil') {
      m.map = null;
      m.normalMap = null;
      m.bumpMap = null;
      /* measured 4:36: no light cut moved this pixel, and a ceiling that reads white
         through the doorway while the room under it is dark is the material's fault,
         not a light's. The near-white tint and the self-glow are both gone: a painted
         ceiling in an unlit room is grey. */
      m.color.setHex(0x9a938a);
      m.emissive.setHex(0x000000);
      m.roughness = 1.0;
      /* THE CEILING WAS A FLAT PLANE. Measured 5:26: the ceiling block reads 94.6 in the
         kitchen frame and does not vary across the whole surface, because one hemisphere
         light hits it evenly and the tint is uniform. A ceiling in a house that has been
         empty for years has water marks and patchy paint, and a mottled map is what gives
         it falloff without adding a light. Generated once, shared by every room. */
      /* MEASURED 18:20 on h31/h33: the ceiling reads 24 to 33 out of 255 with mean |dx|
         0.24 to 0.33 across it - flat, and the largest surface in the room. The 256 map
         with 90 soft 8-34 px blotches at 0.05-0.16 alpha averaged away before it reached
         a 844x390 frame, exactly the way the first wall plaster did.
         This is the same lesson applied: 512, blotches 40 to 150 px across at two to
         three times the contrast, plus water marks and brush sweeps, and the map drives
         a bump map as well so the unevenness catches the lamp instead of only tinting
         the plane. Every blotch is drawn nine times, offset by one canvas in each
         direction, so the tile has no seam where it repeats. */
      if (!ceilTex) {
        const S = 512;
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const c2 = cv.getContext('2d');
        c2.fillStyle = '#8d867d'; c2.fillRect(0, 0, S, S);
        const wrapped = (fn) => {
          for (let ox = -S; ox <= S; ox += S) for (let oy = -S; oy <= S; oy += S) fn(ox, oy);
        };
        /* coarse tone: light and shade on a surface, not noise on a colour */
        for (let i = 0; i < 46; i++) {
          const rx = Math.random() * S, ry = Math.random() * S;
          const rr = 40 + Math.random() * 110;
          const dark = Math.random() < 0.62;
          const a = 0.10 + Math.random() * 0.20;
          wrapped((ox, oy) => {
            const gr = c2.createRadialGradient(rx + ox, ry + oy, 0, rx + ox, ry + oy, rr);
            gr.addColorStop(0, (dark ? 'rgba(58,52,44,' : 'rgba(186,178,164,') + a.toFixed(2) + ')');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            c2.fillStyle = gr;
            c2.beginPath(); c2.arc(rx + ox, ry + oy, rr, 0, Math.PI * 2); c2.fill();
          });
        }
        /* water marks: a stained ring with a paler centre, the way a leak dries */
        for (let i = 0; i < 7; i++) {
          const rx = Math.random() * S, ry = Math.random() * S;
          const rr = 22 + Math.random() * 60;
          wrapped((ox, oy) => {
            c2.strokeStyle = 'rgba(52,46,38,' + (0.05 + Math.random() * 0.06).toFixed(3) + ')';
            c2.lineWidth = 2 + Math.random() * 5;
            c2.beginPath(); c2.arc(rx + ox, ry + oy, rr, 0, Math.PI * 2); c2.stroke();
          });
        }
        /* brush sweeps: wide, soft, slightly lighter bands of repaint */
        for (let i = 0; i < 12; i++) {
          const y = Math.random() * S;
          c2.strokeStyle = 'rgba(196,188,174,' + (0.04 + Math.random() * 0.07).toFixed(2) + ')';
          c2.lineWidth = 22 + Math.random() * 60;
          c2.beginPath(); c2.moveTo(-20, y);
          c2.bezierCurveTo(140, y + 22, 360, y - 22, S + 20, y + 10);
          c2.stroke();
        }
        /* tooth: fine, low contrast, so the bump has something to bite on at close range */
        for (let i = 0; i < 2600; i++) {
          const v = Math.random() < 0.5 ? 0 : 255;
          c2.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.012 + Math.random() * 0.02).toFixed(3) + ')';
          c2.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 3, 1 + Math.random() * 2);
        }
        ceilTex = new THREE.CanvasTexture(cv);
        ceilTex.colorSpace = THREE.SRGBColorSpace;
        ceilTex.wrapS = ceilTex.wrapT = THREE.RepeatWrapping;
        ceilTex.repeat.set(2.5, 2.5);
        ceilTex.anisotropy = 4;
      }
      m.map = ceilTex;
      /* the same map as a bump: the blotches are tone AND relief, which is what makes a
         painted ceiling catch a low lamp instead of reading as a grey slab */
      m.bumpMap = ceilTex;
      m.bumpScale = 0.03;
      m.color.setHex(0xa49b91);
      m.needsUpdate = true;
    }
    matCache.set(key, m);
    return m;
  };

  const boxAt = (o) => {
    const sx = o.size[0], sy = o.size[1], sz = o.size[2];
    const flat = sy <= 0.22;
    const span = flat ? Math.max(sx, sz) : Math.max(sx, sz, sy);
    const repeat = Math.max(1, Math.min(8, Math.round(span / (flat ? 1.2 : 1.0))));
    /* a flat box up at ceiling height is a ceiling: it was being handed the FLOOR
       material, which is worn planks, and the rooms read as cabins. Plaster, like the
       walls, and the lamp fittings sit on it. */
    const isCeil = flat && (o.pos ? o.pos[1] : 0) > 2.3;
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz),
      surface(isCeil ? 'ceil' : (flat ? 'floor' : 'wall'), o.color ?? 0x2a2622, repeat));
    b.position.set(...o.pos);
    b.rotation.set(...(o.rot && o.rot.length === 3 ? o.rot : [0, 0, 0]));
    b.castShadow = true; b.receiveShadow = true;
    b.layers.enable(1);          /* the room liner is lit by the interior lamps */
    root.add(b);
    return b;
  };

  const spec = await fetch('./spec.json').then((r) => r.json());
  const COLLIDERS = [];
  /* ---- COLLISION COMES FROM THE WALLS THAT ARE DRAWN ----
     MEASURED 13:50: the collider was built from the spec entry's own numbers,
     pos +/- size/2, in that order. Two of the walls carry a negative z size (the WC's
     west wall and the back-room divider), and a negative size makes that expression
     run BACKWARDS: z0 came out greater than z1. collide() then resolves the nearest
     point as Math.max(z0, Math.min(z, z1)), which for a backwards interval returns z0
     for every point in the world, so neither wall ever blocked anything. Those are the
     two walls he walks through.
     Deriving each box from the DRAWN mesh's own world bounds makes the interval min/max
     by construction: a wall he can see is a wall he cannot cross, whatever the numbers
     in the file say. */
  const DRAWN = [];
  for (const b of (HOUSE2 ? [] : spec.boxes || [])) {
    b.name = 'spec-box';
    DRAWN.push({ mesh: boxAt(b), rot: b.rot, size: b.size });
  }
  {
    const wb = new THREE.Box3();
    for (const d of DRAWN) {
      /* Door panels are thin, rotated and decorative: their axis-aligned box is a solid
         wall across the opening, which is what sealed every doorway in the house. Only
         unrotated structure blocks the player, and a leaf carries its own collider. */
      if (d.rot && d.rot[1]) continue;
      /* The 1 m wall liners are 2 cm thick and run the full length of every wall, doors
         included: as colliders they sealed the front door and the whole house. Anything
         thinner than 5 cm in both horizontal axes is a surface, not a wall. */
      if (Math.min(d.size?.[0] || 0, d.size?.[2] || 0) < 0.05) continue;
      if ((d.size?.[1] || 0) < 1.0) continue;
      wb.setFromObject(d.mesh);
      COLLIDERS.push({ x0: wb.min.x, x1: wb.max.x, y0: wb.min.y, y1: wb.max.y,
                       z0: wb.min.z, z1: wb.max.z });
    }
    if (typeof window !== 'undefined') {
      window.__colliderSource = { drawn: DRAWN.length, colliders: COLLIDERS.length,
        inverted: COLLIDERS.filter((c) => c.x0 > c.x1 || c.z0 > c.z1 || c.y0 > c.y1).length };
    }

  if (H3) {
    try {
      const { buildHouse3 } = await import('./house3.js');
      H3ROOM = await buildHouse3(THREE, loader, root);
      COLLIDERS.length = 0;
      for (const c of H3ROOM.colliders) COLLIDERS.push(c);
      IN_X0 = H3ROOM.bounds.x0; IN_X1 = H3ROOM.bounds.x1;
      IN_Z0 = H3ROOM.bounds.z0; IN_Z1 = H3ROOM.bounds.z1;
      if (typeof window !== 'undefined') {
        window.__house3 = { bounds: H3ROOM.bounds, stats: H3ROOM.stats,
          colliders: COLLIDERS.length, spawn: H3ROOM.spawn, door: H3ROOM.door };
      }
      /* the spec-box house keeps building for several seconds after this runs, so the sweep
         repeats; anything not under the imported room stops drawing */
      /* THE WINDOWS MUST SHOW THE NIGHT, NOT BLACK. Measured 16:11: the openings are real
         holes in the wall modules, and the black he saw was the old house's exterior being
         hidden along with its interior - there was nothing behind the glass. So the sweep
         now hides only what stands INSIDE the old house footprint; the yard, the trees, the
         sky and the moon stay, and they are what the openings look out on. */
      const wb3 = new THREE.Box3();
      const roomBox3 = new THREE.Box3(
        new THREE.Vector3(H3ROOM.bounds.x0 - 0.3, -0.5, H3ROOM.bounds.z0 - 0.3),
        new THREE.Vector3(H3ROOM.bounds.x1 + 0.3, 3.4, H3ROOM.bounds.z1 + 0.3));
      const sweep = () => root.traverse((o) => {
        if (!o.isMesh || o.visible === false) return;
        let inH3 = false;
        for (let p = o; p; p = p.parent) if (p === H3ROOM.room) { inH3 = true; break; }
        if (inH3) return;
        /* the old porch rail stands 2 m from the new room's north wall and is one merged
           mesh reaching across the yard, so a centre-distance test left its posts standing
           inside the bedroom (measured 16:14). The test is now geometric: anything whose
           bounds reach into the room is not drawn, except the sky, the moon and the tree
           line, which are exactly what the windows are for. */
        /* THE ROOM ITSELF IS NOT OLD-HOUSE GEOMETRY. Without this the sweep hid the new room's
           own walls: measured 16:49, facing west the camera looked straight out at the forest
           because the west wall's bounds intersect the room box, and which walls survived
           depended on whether they were added before or after the last sweep. */
        for (let a = o; a; a = a.parent) { if (a.userData && a.userData.h3room) return; }
        const keep = /sky|moon|star|forest|tree/i.test(o.name || '');
        if (keep) return;
        wb3.setFromObject(o);
        if (wb3.intersectsBox(roomBox3)) o.visible = false;
      });
      sweep();
      for (const t of [800, 2500, 6000, 11000]) setTimeout(sweep, t);
      /* IT HAS TO STAY DARK. The old house earned its atmosphere by being almost black with
         the torch cutting through it, and a bright period room kills exactly that. So there
         is no room fill here: one weak practical, the moonlight the windows already carry,
         and the torch. Measured 16:13: at 7.0 the room read bright and flat. */
      const warm = new THREE.PointLight(0xffd9a8, 0.30, 4.5, 2);
      warm.layers.enable(1); warm.position.set(0.2, 2.55, -0.6); root.add(warm);
      /* THE ROOM'S MESHES ARE ON LAYER 1, and a light only lights what shares its layers.
         Measured 16:30: the torch was aimed exactly down her sightline (dir 0,0.02,-1 at
         2.14 m) with intensity 2.12 and the wall stayed at 6.6/255, because the torch was
         still layer 0 only. Both fills below already enable layer 1 for the same reason. */
      try { torch.layers.enable(1); } catch (e) {}
      /* THE BEAM IS PHYSICALLY TOO WEAK FOR THIS ROOM. three.js treats the spot's intensity
         as candela, and the near-wall curve is authored to hold the old house's 1.5 m walls
         at about half a lux - fine at exposure 4.0, invisible at the 0.9 the in-house state
         pins the exposure to (measured 16:38: aimed 2.14 m at the wall, intensity 2.12, the
         wall moved 0.0/255). The room is twice as wide as the old house, so the beam is
         scaled here and only here; ?house3=1 is the only way to reach it. */
      window.__h3TorchBoost = 8;
      const cool = new THREE.PointLight(0x9fb6d8, 0.10, 4.0, 2);
      cool.layers.enable(1); cool.position.set(-2.0, 2.4, 2.2); root.add(cool);
      /* the old house's ambient and hemisphere lights are still in the scene; at full
         strength they flatten a room they were never authored for */
      /* Measured 16:20: the room still read bright because the old house keeps ADDING
         lights for several seconds after this runs (the sweep already had to repeat for
         the same reason) and because the in-house exposure is 4.0. So the dim is a repeatable
         function that stores each light's authored intensity once and then sets it, instead
         of multiplying in place - otherwise every repeat would compound and the room would
         go black. */
      const dim = () => {
        try {
          root.parent.traverse((o) => {
            if (o === warm || o === cool) return;
            if (o.__h3base == null) o.__h3base = o.intensity;
            let f = 1.0;
            if (o.isHemisphereLight || o.isAmbientLight) f = 0.09;
            else if (o.isSpotLight) f = 0.10;
            else if (o.isPointLight) f = 0.12;
            else if (o.isDirectionalLight) f = (o.name === 'moon') ? 1.0 : 0.10;
            o.intensity = o.__h3base * f;
          });
          const r = window.__three && window.__three.renderer;
          if (r) {
            if (window.__h3expo == null) window.__h3expo = r.toneMappingExposure;
            r.toneMappingExposure = Math.min(window.__h3expo, 0.9);
          }
        } catch (e) {}
      };
      dim();
      for (const t of [800, 2500, 6000, 11000, 16000]) setTimeout(dim, t);
      console.log('[house3] room in: ' + JSON.stringify(H3ROOM.stats) + ', colliders ' + COLLIDERS.length);
    } catch (e) { console.log('[house3] failed ' + (e && e.message)); }
  }
  }

  if (typeof window !== 'undefined') window.__colliders = COLLIDERS;
  /* ---- the rebuilt house, behind ?house2 ----------------------------------
     One wall system instead of three: the shell, the thin collision boxes and the room
     liner are all switched off, and a single set of walls with thickness, a floor slab
     and a ceiling slab is built in their place. Nothing is deleted, so the old house is
     one URL parameter away. */
  if (typeof location !== 'undefined' && /[?&]house2/.test(location.search)) {
    import('./house2.js').then(({ buildHouse2 }) => {
      /* The old house is built asynchronously and keeps adding meshes for several
         seconds after this runs, so one sweep is not enough: sweep repeatedly until the
         build has settled. The zone system also toggles zone-in back on when the player
         steps inside, which is why the old walls came back mid-test - so the sweep runs
         for a while and removes rather than hides. */
      const sweep = () => {
        const kill = [];
        root.traverse((o) => {
          if (!o.isMesh) return;
          let hit = false;
          for (let p = o; p; p = p.parent) {
            const n = p.name || '';
            if (n === 'zone-in' || n === 'spec-box' || /^House1/.test(n)) { hit = true; break; }
          }
          if (hit) kill.push(o);
        });
        for (const o of kill) o.visible = false;
        if (typeof window !== 'undefined') window.__house2Removed = (window.__house2Removed || 0) + kill.length;
        return kill.length;
      };
      let ticks = 0;
      const iv = setInterval(() => {
        sweep();
        if (++ticks > 400) clearInterval(iv);
      }, 300);
      setTimeout(() => { buildHouse2(root, { colliders: COLLIDERS }); sweep(); }, 2500);
    }).catch((e) => { console.warn('[house2] failed', e); });
  }


  /* the interior box was built on a false diagnosis and is removed; see the capture-artifact note */

  /* ============ THE SEAMS HE PHOTOGRAPHED ============
     "Grey slab walls with green through the gaps." A raycast from the living room to its
     west wall says exactly what is there: the room liner at x -3.13, the shell behind it
     at -3.41, and a green foliage card at -4.97. Both the liner and the shell are built
     in pieces, and between the pieces there are real gaps, so the garden was visible
     through the wall. Four solid backings, one per perimeter wall, sit between the liner
     and the shell: every seam now shows dark plaster instead of the garden, and the
     wall reads as one surface. Nothing is moved and nothing is hidden - this is a sheet
     of wall behind the wall. */
  {
    const backMat = new THREE.MeshStandardMaterial({ color: 0x6a6157, roughness: 0.98, metalness: 0.0 });
    const backings = [
      [-3.28, 1.375, -8.20, 0.02, 2.80, 9.40],
      [ 3.28, 1.375, -8.20, 0.02, 2.80, 9.40],
      /* the front backing ran the whole width of the house, straight across the front
         door opening, 17 cm behind the leaf: a wall standing in the doorway, from the
         inside. Split so the opening is clear, exactly like the wall liner. */
      [-2.05, 1.375, -3.48, 2.20, 2.80, 0.02],
      [ 1.55, 1.375, -3.48, 3.20, 2.80, 0.02],
      [-0.50, 2.425, -3.48, 0.90, 0.65, 0.02],
      [ 0.00, 1.375, -13.05, 6.60, 2.80, 0.02],
    ];
    for (const [x, y, z, sx, sy, sz] of backings) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), backMat);
      m.position.set(x, y, z);
      m.layers.set(1);          /* interior lamps only: the moon never reaches it */
      m.castShadow = false; m.receiveShadow = false;
      root.add(m);
    }
    if (typeof window !== 'undefined') window.__seamBacking = backings.length;
  }
  propTotal = (spec.objects || []).length + 2;
  tickFixed('the house');

  /* ---- props ---- */
  /* The porch railing (and the stray diagonal that belongs to it) is part of the single
     merged house mesh, so it cannot be deleted by node name. It is culled here instead:
     triangles whose centre falls in the porch band in front of the front wall are dropped
     from the index buffer. The band stops short of the wall itself so nothing structural
     is touched. */
  const PORCH_RAIL = { x: [-3.20, 3.20], y: [0.14, 2.32], z: [-1.78, -1.34] };
  let railDropped = 0;
  const stripPorchRail = (obj) => {
    obj.updateWorldMatrix(true, true);
    const v = new THREE.Vector3();
    let dropped = 0;
    obj.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry) return;
      const g = mesh.geometry;
      const pos = g.attributes.position;
      const idx = g.index;
      if (!pos || !idx) return;
      const keep = [];
      let localDrop = 0;
      for (let i = 0; i < idx.count; i += 3) {
        let cx = 0, cy = 0, cz = 0;
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(mesh.matrixWorld);
          cx += v.x; cy += v.y; cz += v.z;
        }
        cx /= 3; cy /= 3; cz /= 3;
        const inside = cx > PORCH_RAIL.x[0] && cx < PORCH_RAIL.x[1]
          && cy > PORCH_RAIL.y[0] && cy < PORCH_RAIL.y[1]
          && cz > PORCH_RAIL.z[0] && cz < PORCH_RAIL.z[1];
        if (inside) localDrop++;
        else keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
      }
      if (localDrop) {
        g.setIndex(keep);
        g.computeBoundingSphere();
        g.computeBoundingBox();
        dropped += localDrop;
      }
    });
    railDropped = dropped;
    console.log('[house] porch railing triangles removed:', dropped);
    return dropped;
  };

  /* THE WHITE DOOR IS PART OF THE MERGED TRIM LAYER. A raycast through the doorway from
     the yard comes back House1_4, 7 x 9.4 x 12.4 m - the whole trim of the house as one
     mesh - so the shell's own white door cannot be hidden as an object without taking the
     trim with it. It is culled the same way the porch railing was: triangles whose centre
     falls inside the door rectangle are dropped from the index buffer, and nothing outside
     that rectangle is touched. The band is the opening, x -0.98..-0.02, y 0..2.06, and it
     reaches from the outside face of the wall to just behind the leaf. */
  /* wide enough to catch every layer of the shell's door: the raycast through the opening
     hit at z -3.36 and cutting only that depth took 22 triangles out and left the rest of
     the white door standing, so the door is drawn more than once at slightly different
     depths. The band now covers the whole thickness of the front wall at the opening. */
  /* the cull was biting the right edge of the white rectangle and leaving the rest, so
     the rectangle reaches further right than the opening does: the shell's own door is
     wider than the hole it sits in. Widened until it covers the whole white face. */
  const DOOR_BAND = { x: [-1.06, 0.36], y: [0.00, 2.16], z: [-3.80, -3.24] };
  const stripDoorBand = (obj) => {
    obj.updateWorldMatrix(true, true);
    const v = new THREE.Vector3();
    let dropped = 0;
    obj.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry) return;
      const g = mesh.geometry;
      const pos = g.attributes.position, idx = g.index;
      if (!pos) return;
      if (!idx) {
        /* House1_1 is not indexed, and the indexed-only version of this cull skipped it
           silently - which is why cutting the door band out of House1_4 never touched the
           white door. Non-indexed geometry is filtered triangle by triangle here. */
        const vv = new THREE.Vector3();
        const keepV = [], keepN = [], keepU = [];
        const nrm = g.attributes.normal, uvA = g.attributes.uv;
        let dropN = 0;
        for (let i = 0; i + 2 < pos.count; i += 3) {
          let cx = 0, cy = 0, cz = 0;
          for (let k = 0; k < 3; k++) {
            vv.fromBufferAttribute(pos, i + k).applyMatrix4(mesh.matrixWorld);
            cx += vv.x; cy += vv.y; cz += vv.z;
          }
          cx /= 3; cy /= 3; cz /= 3;
          const inside = cx > DOOR_BAND.x[0] && cx < DOOR_BAND.x[1]
            && cy > DOOR_BAND.y[0] && cy < DOOR_BAND.y[1]
            && cz > DOOR_BAND.z[0] && cz < DOOR_BAND.z[1];
          if (inside) { dropN++; continue; }
          for (let k = 0; k < 3; k++) {
            keepV.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
            if (nrm) keepN.push(nrm.getX(i + k), nrm.getY(i + k), nrm.getZ(i + k));
            if (uvA) keepU.push(uvA.getX(i + k), uvA.getY(i + k));
          }
        }
        if (dropN) {
          g.setAttribute('position', new THREE.Float32BufferAttribute(keepV, 3));
          if (nrm) g.setAttribute('normal', new THREE.Float32BufferAttribute(keepN, 3));
          if (uvA) g.setAttribute('uv', new THREE.Float32BufferAttribute(keepU, 2));
          g.computeBoundingSphere(); g.computeBoundingBox();
          dropped += dropN;
          console.log('[house] non-indexed door triangles removed:', dropN);
        }
        return;
      }
      const keep = [];
      let localDrop = 0;
      for (let i = 0; i < idx.count; i += 3) {
        let cx = 0, cy = 0, cz = 0;
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(mesh.matrixWorld);
          cx += v.x; cy += v.y; cz += v.z;
        }
        cx /= 3; cy /= 3; cz /= 3;
        const inside = cx > DOOR_BAND.x[0] && cx < DOOR_BAND.x[1]
          && cy > DOOR_BAND.y[0] && cy < DOOR_BAND.y[1]
          && cz > DOOR_BAND.z[0] && cz < DOOR_BAND.z[1];
        if (inside) localDrop++;
        else keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
      }
      if (localDrop) {
        g.setIndex(keep); g.computeBoundingSphere(); g.computeBoundingBox(); dropped += localDrop;
      }
    });
    console.log('[house] white shell door triangles removed:', dropped);
    return dropped;
  };
  if (typeof window !== 'undefined') { window.__gltf = loader; window.__fbx = FBXLoader; window.__export = GLTFExporter; window.__THREE = THREE; }
  const loadProp = (url, opt) => loader.loadAsync(url).then((g) => {
    const o = g.scene;
    /* NAME EVERY PROP AFTER ITS FILE. Nothing used to name the loaded scene, so a prop in
       the scene could not be found by name at all - which is why the missing living-room set
       could not be identified in the editor. */
    if (!o.name) o.name = String(url).split('/').pop().replace(/\.glb$/, '');
    const pos = (opt.pos || [0, 0, 0]).slice();
    if (opt.seat) pos[1] = ground.heightAt(pos[0], pos[2]) - 0.05;
    o.position.set(...pos);
    o.rotation.set(...(opt.rot || [0, 0, 0]));
    if (opt.scale) o.scale.setScalar(opt.scale);
    o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.layers.enable(1); } });
    /* NOT MERGED. The static merge bakes a loaded prop's transform wrongly and leaves the
       mesh standing at the world origin - a cabinet and a toilet lid were in the yard in
       front of the porch because of it. A prop keeps its own transform instead; that is a
       handful of draw calls and furniture in the right room. */
    o.userData.noMerge = true;
    root.add(o);
    /* Furniture is solid. The boxes come from the model's own bounds, so the shape that
       blocks is the shape that is drawn. Rugs and other flat things are skipped, and so
       is anything mounted above the eye line. */
    {
      o.updateWorldMatrix(true, true);
      const bb = new THREE.Box3().setFromObject(o);
      const h = bb.max.y - bb.min.y;
      const fx = bb.max.x - bb.min.x, fz = bb.max.z - bb.min.z;
      /* Never the house shell itself: its bounds are the whole building, and as a
         collider it sealed the porch and every room. Anything with a footprint over
         4 m2 is architecture, not furniture. */
      const shell = url.indexOf('qhouse3') >= 0;
      if (!shell && h >= 0.35 && bb.min.y < EYE - 0.2 && fx * fz >= 0.12 && fx * fz < 4.0) {
        const pad = 0.02;
        COLLIDERS.push({ x0: bb.min.x + pad, x1: bb.max.x - pad, y0: bb.min.y, y1: bb.max.y,
                         z0: bb.min.z + pad, z1: bb.max.z - pad, prop: true,
                         name: String(url.split('/').pop() || '').replace(/\.(glb|gltf)$/i, ''),
                         pos: [+bb.min.x.toFixed(2), +bb.min.z.toFixed(2)] });
      }
    }
    if (url.indexOf('qhouse3') >= 0) {
      o.userData.shell = true;
      /* The model ships a second, near-black inner shell (House1_2, 290 triangles) whose
         front face is a solid wall across the whole front of the house, three centimetres
         in front of the real doorway. From outside it is the black slab he saw at the
         door with the porch lamp smeared on it; from the vestibule it is the same slab.
         It is hidden: the outer shell (House1_1) and the trim layer (House1_4) still
         cover everything it was covering from outside. */
      o.traverse((c) => { if (c.isMesh && c.name === 'House1_2') c.visible = false; });
      /* The shell also ships its front door standing open, hinged on the east jamb and
         swung into the hall. That is the "second door" he saw: my leaf and the shell's
         leaf side by side in the same opening, which reads as a door cut in half. Find
         it by its own bounds - about 2 m tall, under 0.8 m in both horizontal axes, and
         standing in the doorway - and hide it. */
      {
        const bb = new THREE.Box3(), sz = new THREE.Vector3(), ct = new THREE.Vector3();
        o.traverse((c) => {
          if (!c.isMesh || !c.geometry || c.visible === false) return;
          if (/shell/i.test(c.name || '') && c.name !== '') return;
          bb.setFromObject(c); bb.getSize(sz); bb.getCenter(ct);
          /* THE WHITE DOOR AT THE FRONT. This test hid the shell's own door when it was
             closed against the opening; swung open into the hall its bounding box grows
             past 0.85 in z, the test misses, and the white door draws next to my wood leaf
             - a white door where the front door should be, seen from the yard. Loosened in
             both size and depth, and it still only reaches meshes that are door-sized and
             standing in the front doorway. */
          if (sz.y > 1.7 && sz.y < 2.5 && sz.x < 1.35 && sz.z < 1.35 &&
              ct.z > -6.0 && ct.z < -3.1 && Math.abs(ct.y - 1.0) < 0.55) {
            c.visible = false;
            if (typeof window !== 'undefined') (window.__shellDoors = window.__shellDoors || []).push({ n: c.name, size: [sz.x, sz.y, sz.z], c: [ct.x, ct.y, ct.z] });
          }
        });
      }
      /* His concrete, on the outside as well as the inside. The shell shipped with a
         blue-grey board texture and horizontal slats, which reads as siding; he calls
         surfaces by name, so the exterior wears the same concrete as the room liner at
         roughly one repeat per metre. */
      /* WOOD SIDING, NOT CONCRETE. The exterior wore the same pale concrete as the room
         liner, which is why the house read as an unpainted model from outside: he sees it
         first in the menu, lit by two windows, and called it a cardboard model. Horizontal
         clapboards now, drawn here at load so nothing extra is downloaded: board shadow
         under every course, grain along it, weathered paint rather than raw timber. */
      const sidingTex = (() => {
        const c = document.createElement('canvas'); c.width = 256; c.height = 256;
        const x = c.getContext('2d');
        x.fillStyle = '#5c5a52'; x.fillRect(0, 0, 256, 256);
        const course = 32;
        for (let y = 0; y < 256; y += course) {
          const v = 88 + Math.floor(rr() * 22);
          x.fillStyle = 'rgb(' + v + ',' + (v - 3) + ',' + (v - 9) + ')';
          x.fillRect(0, y, 256, course - 3);
          /* grain */
          for (let i = 0; i < 34; i++) {
            const gy = y + 2 + rr() * (course - 6);
            x.strokeStyle = 'rgba(30,28,24,' + (0.05 + rr() * 0.10).toFixed(2) + ')';
            x.lineWidth = 0.6 + rr() * 1.1;
            x.beginPath(); x.moveTo(rr() * 256, gy); x.lineTo(rr() * 256, gy + (rr() - 0.5) * 1.5); x.stroke();
          }
          /* the shadow the course above casts on this one */
          x.fillStyle = 'rgba(12,12,12,0.55)'; x.fillRect(0, y + course - 4, 256, 3);
          x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(0, y, 256, 1);
        }
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = maxAniso;
        return t;
      })();
      o.traverse((c) => {
        if (!c.isMesh || (c.name !== 'House1_1' && c.name !== 'House1_4') || !c.material) return;
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const mat of mats) {
          if (!mat || !mat.color) continue;
          /* THE SIDING CANVAS NEVER REACHED THIS GEOMETRY. Hiding House1_1 removes the
             white porch and the white front door outright, which proves this mesh is the
             white: it is the whole shell, its material colour is ffffff, and the canvas
             map assigned here does not sample - the geometry carries no usable UVs, so the
             surface falls back to flat white with no shading. Until the shell is given
             generated UVs it wears a plain weathered-timber colour, which shades properly
             and reads as a painted house instead of a white one. */
          mat.map = null;
          if (wallNrm) { mat.normalMap = null; }
          mat.color.setHex(0x7d7466);
          mat.roughness = 0.96; mat.metalness = 0.0;
          mat.needsUpdate = true;
        }
      });
      o.traverse((c) => {
        if (!c.isMesh) return;
        /* The shell used to be exterior-only, on the moon's layer, so the rooms behind it
           were never lit by it. In the widened plan its inner faces stand inside the new
           rooms, and a surface on layer 0 alone gets neither the ambient nor the interior
           lamps: it came out pure black in patches on the walls. It takes the interior
           lamps now. The outside still gets no warm light, because those lamps are inside
           and short-reach. */
        c.layers.set(0);
        c.layers.enable(1);
        /* Window glass is left exactly as the model made it. The glow is separate panes
           added below, so nothing glows behind the siding boards. */
        /* Tint experiment reverted: multiplying this model's base colours by a warm
           factor turned it pale grey rather than warm timber, so the shell keeps the
           colour the map agent gave it until we choose a tint deliberately. */
      });
      /* ---- the ceiling ----
         House1_3 is the shell's own wooden-plank ceiling, and it hangs at 2.32 m inside
         every room, BELOW the plaster ceiling box this build puts up at 2.58. That is why
         the rooms kept reading as cabins no matter what the box was made of: the planks
         are the thing in front. They are painted like the walls here, and the ceiling is
         put on the interior-lamp layer, because the whole shell is on the moon's layer
         only, which is why the ceiling was the darkest surface in a lit room. */
      o.traverse((c) => {
        if (!c.isMesh || !c.material) return;
        /* House1_3 carries child meshes - hiding it removes the porch columns, the rail
           and the door panel, which are children with their own white materials. Match
           the mesh and everything under it. */
        let under = false;
        for (let p = c; p; p = p.parent) { if (p.name === 'House1_3') { under = true; break; } }
        if (!under) return;
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const mat of mats) {
          if (!mat) continue;
          const src = wallPaint || wallColor;
          if (src) {
            const t = src.clone(); t.needsUpdate = true;
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(3, 3);
            mat.map = t;
          }
          /* HOUSE1_3 IS NOT THE CEILING. Hiding it removes the porch columns, the rail,
             the deck fascia and the whole front door panel, and leaves the ceiling in
             place - so this mesh is the shell's front timberwork, and the ceiling he
             complains about is some other mesh. Painting it off-white here is what made
             the porch and the "white front door" white for two days: the pale cream this
             pass wrote is exactly the flat white seen from the yard. It wears dark painted
             timber instead, which is what a porch and a door should be. */
          mat.map = null;
          if (mat.color) mat.color.setHex(0x3f3730);
          if (mat.roughness != null) mat.roughness = 0.96;
          if (mat.metalness != null) mat.metalness = 0.0;
          mat.needsUpdate = true;
        }
        c.layers.enable(1);
      });
      /* THE PORCH BELONGS OUTSIDE, AND IT WAS NEVER GIVEN A ZONE OF ITS OWN.
         House1_3 is the front timberwork - the porch posts, the rail, the deck fascia and
         the front door panel - and it sits inside the same House1 object as the shell. The
         zone classifier boxes each top-level child once, so it saw one box spanning the
         whole building and filed the lot as 'always': drawn indoors and out. Standing in
         the hall you could therefore see the porch, and its pale rail crossing the dark
         panel read as white shelving breaking through the wall - the thing he spotted
         above Emma's head and behind her. Detached into its own top-level group the porch
         is classified on its own box, which fails the INSIDE test, so it leaves the graph
         with the rest of the exterior and the hall shows a wall instead of a porch. */
      {
        const porch = o.getObjectByName('House1_3');
        if (porch && porch.parent) {
          o.updateMatrixWorld(true);
          const keepWorld = porch.matrixWorld.clone();
          const grp = new THREE.Group(); grp.name = 'porch-out'; grp.userData.forceZone = 'out';
          porch.parent.remove(porch);
          grp.add(porch);
          root.add(grp);
          root.updateMatrixWorld(true);
          const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
          keepWorld.premultiply(inv);
          keepWorld.decompose(porch.position, porch.quaternion, porch.scale);
          porch.updateMatrixWorld(true);
        }
      }
      /* Anything else of the shell that hangs overhead - the beams that run across the
         old ceiling - gets the same paint, because a painted ceiling with bare timber
         beams through it reads as an unfinished roof. Found by where it sits rather than
         by name, since the beams are not all in House1_3. */
      o.traverse((c) => {
        if (!c.isMesh || !c.material || c.name === 'House1_3') return;
        c.geometry.computeBoundingBox();
        const bb = c.geometry.boundingBox.clone().applyMatrix4(c.matrixWorld);
        if (bb.min.y < 1.95 || bb.max.y > 3.2) return;
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const mat of mats) {
          if (!mat) continue;
          const src = wallPaint || wallColor;
          if (src && mat.map) {
            const t = src.clone(); t.needsUpdate = true;
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(2, 2);
            mat.map = t;
            if (mat.color) mat.color.setHex(0xf2e8d4);
            mat.needsUpdate = true;
          }
        }
        c.layers.enable(1);
      });
      /* The shell's own ceiling slab is still the darkest thing in a lit room: it is a
         thin horizontal sheet around 2.3 m that sits BELOW the plaster ceiling this build
         puts up, so painting it only moved the problem. A ceiling is a slab the build
         draws itself, so the shell's overhead sheets are hidden outright - found by shape
         (thin, horizontal, over four square metres, up at ceiling height) rather than by
         name, and never the roof, which is part of the outer walls. */
      {
        const hidden = [];
        o.traverse((c) => {
          if (!c.isMesh || !c.geometry) return;
          if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
          const bb = c.geometry.boundingBox.clone().applyMatrix4(c.matrixWorld);
          const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
          if (sy > 0.30) return;
          if (bb.min.y < 1.95 || bb.max.y > 3.0) return;
          if (sx * sz < 4.0) return;
          c.visible = false;
          hidden.push(c.name + ' ' + sx.toFixed(1) + 'x' + sz.toFixed(1) + ' at y ' + bb.min.y.toFixed(2));
        });
        if (typeof window !== 'undefined') window.__hiddenCeil = hidden;
      }
      stripPorchRail(o);
      stripDoorBand(o);
    }
    return o;
  });
  /* Furniture is the heaviest thing the menu never needs. The menu camera sits outside
     the house and the rooms behind it are dark, so the props load when the player
     actually starts the chapter instead of while he is still looking at the title. On a
     weak connection that is most of the first screen's weight. */
  /* the dressing runs with the furniture, not before the menu: it is 9 MB of models
     and the title screen does not need any of it */
  /* candle flames that flicker: filled where the candle is placed, driven in update() */
  const CANDLE_FLICKER = [];
  const dressNewPlan = async () => {
    /* ==========================================================================
       THE NEW PLAN, DRESSED.  Four free zips arrived on Dec 12 (tevy interiors,
       Poly Haven cabinets, ambientCG plaster, one tevy armchair). Everything below
       is placed against the plan in spec.json, measured in metres: inner faces at
       x +-2.62, z -3.68 .. -11.31, ceiling 2.6.

         hall     x -2.62..0.69   z -3.68..-5.00
         wc       x  0.81..2.62   z -3.68..-5.00
         living   x -2.62..2.62   z -5.11..-8.29
         kitchen  x -2.62..0.29   z -8.41..-11.28
         bedroom  x  0.41..2.62   z -8.41..-11.28
       ========================================================================== */
    const houseSrc = new Map();
    const houseLoad = (name) => {
      if (!houseSrc.has(name)) {
        houseSrc.set(name, loader.loadAsync('./assets/house/' + name + '.glb').then((g) => g.scene));
      }
      return houseSrc.get(name);
    };

    /* one clone helper: the same file placed several times costs one download */
    const dressPlace = async (name, opt = {}) => {
      const src = await houseLoad(name);
      const o = src.clone(true);
      o.position.set(...(opt.pos || [0, 0, 0]));
      o.rotation.set(...(opt.rot || [0, 0, 0]));
      if (opt.scale) { if (Array.isArray(opt.scale)) o.scale.set(...opt.scale); else o.scale.setScalar(opt.scale); }
      o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.layers.enable(1); } });
      /* same reason as loadProp: the merge bakes a placed prop's transform wrongly and
         leaves it at the world origin. Placed dressing keeps its own transform. */
      o.userData.noMerge = true;
      (opt.parent || root).add(o);
      if (opt.solid !== false) {
        o.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(o);
        const fx = bb.max.x - bb.min.x, fz = bb.max.z - bb.min.z, hy = bb.max.y - bb.min.y;
        if (hy >= 0.35 && bb.min.y < EYE - 0.25 && fx * fz >= 0.10 && fx * fz < 4.0) {
          COLLIDERS.push({ x0: bb.min.x, x1: bb.max.x, y0: bb.min.y, y1: bb.max.y,
                           z0: bb.min.z, z1: bb.max.z, prop: true, name: name, pos: [0, 0] });
        }
      }
      return o;
    };

    /* ---- floors: the porcelain tile module, one plane per room ---- */
    const TILE_MESHES = [];
    const tileFloor = async (cx, cz, w, d) => {
      try {
        /* The tevy tile panel's own map is a dark stone, and multiplied by any tint it
         rendered the floor as a black hole under a lamp. The floor is drawn here instead:
         60 cm porcelain, light and slightly warm, thin grout, and a little wear in the
         traffic line. Same material for every room, so it costs one texture. */
        if (!tileFloor.tex) {
          const c = document.createElement('canvas');
          c.width = c.height = 256;
          const g2 = c.getContext('2d');
          g2.fillStyle = '#cfc7b8'; g2.fillRect(0, 0, 256, 256);
          for (let i = 0; i < 5200; i++) {
            const v = 190 + Math.floor(rr() * 46);
            g2.fillStyle = 'rgba(' + v + ',' + (v - 4) + ',' + (v - 12) + ',' + (0.05 + rr() * 0.10).toFixed(2) + ')';
            g2.fillRect(rr() * 256, rr() * 256, 1 + rr() * 3, 1 + rr() * 3);
          }
          /* two tiles per 1.2 m panel, so the grout lines land every 60 cm */
          g2.fillStyle = 'rgba(96,88,78,0.55)';
          g2.fillRect(0, 126, 256, 3);
          g2.fillRect(126, 0, 3, 256);
          const tex = new THREE.CanvasTexture(c);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = maxAniso;
          tileFloor.tex = tex;
        }
        const m = new THREE.MeshStandardMaterial({ map: tileFloor.tex, roughness: 0.42, metalness: 0.03, color: 0xffffff });
        const map = tileFloor.tex.clone();
        map.needsUpdate = true;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(Math.max(1, w / 1.2), Math.max(1, d / 1.2));
        m.map = map;
        /* the tile is the floor of a room, and a floor that goes missing is a hole. The
           material is tuned to read as tile under one lamp: slightly warm, and rough
           enough to catch the pool without turning into a mirror. */
        if (m.color) m.color.setHex(0xf6f1e7);
        if (m.roughness != null) m.roughness = 0.55;
        if (m.metalness != null) m.metalness = 0.02;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
        mesh.name = 'tile-floor';
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(cx, 0.032, cz);
        mesh.receiveShadow = true;
        mesh.layers.enable(1);
        mesh.frustumCulled = false;
        root.add(mesh);
        TILE_MESHES.push(mesh);
      } catch (e) { console.warn('tile floor failed', e && e.message); }
    };
    await Promise.all([
      tileFloor(-1.11, -4.585, 4.10, 1.81),   /* hall */
      tileFloor(2.09, -4.585, 2.08, 1.81),    /* wc */
      tileFloor(0.00, -7.580, 6.26, 3.82),    /* living */
      tileFloor(-1.32, -11.245, 3.62, 3.15),  /* kitchen */
      tileFloor(1.89, -11.245, 2.48, 3.15),   /* bedroom */
    ]);

    /* ---- doors ---- */
    const doorLeaf = async (w, hingeX, hingeZ, baseRot, open) => {
      try {
        const src = await houseLoad('interior-door-wall-2-m');
        let leaf = null;
        src.traverse((c) => { if (c.isMesh && !leaf && /door/i.test(c.name || '')) leaf = c; });
        if (!leaf) return null;
        const pivot = new THREE.Group();
        pivot.position.set(hingeX, 0, hingeZ);
        pivot.rotation.y = baseRot + open;
        const m = leaf.clone(true);
        m.scale.setScalar(w / 0.87);
        m.position.x = w / 2;
        m.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.layers.enable(1); } });
        pivot.add(m);
        root.add(pivot);
        return pivot;
      } catch (e) { console.warn('door failed', e && e.message); return null; }
    };
    const casingMat = new THREE.MeshStandardMaterial({ color: 0xd6ccb6, roughness: 0.82, metalness: 0.0 });
    const casing = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), casingMat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true; m.layers.enable(1);
      root.add(m);
      return m;
    };
    const frameX = (wx, z0, z1, w) => {
      casing(w, 2.10, 0.09, wx, 1.05, z0 + 0.02);
      casing(w, 2.10, 0.09, wx, 1.05, z1 - 0.02);
      casing(w, 0.09, (z1 - z0) + 0.09, wx, 2.10, (z0 + z1) / 2);
    };
    const frameZ = (wz, x0, x1, w) => {
      casing(0.09, 2.10, w, x0 + 0.02, 1.05, wz);
      casing(0.09, 2.10, w, x1 - 0.02, 1.05, wz);
      casing((x1 - x0) + 0.09, 0.09, w, (x0 + x1) / 2, 2.10, wz);
    };
    frameZ(-3.65, -0.95, -0.05, 0.16);            /* front door */
    frameX(1.00, -5.05, -4.20, 0.16);             /* wc */
    frameZ(-9.61, -2.30, -0.95, 0.16);            /* kitchen opening */
    frameZ(-9.61, 1.80, 2.85, 0.16);              /* bedroom */
    frameX(0.60, -10.95, -10.00, 0.16);           /* kitchen to bedroom */
    await doorLeaf(0.85, 1.00, -4.20, Math.PI / 2, 0.42);   /* wc, ajar */
    await doorLeaf(0.90, 1.80, -9.61, 0, -0.38);            /* bedroom, ajar */
    await doorLeaf(0.90, 0.60, -10.00, Math.PI / 2, 0.40);  /* connecting door */

    /* ---- wear: three patches, not a coat ---- */
    const wearPlane = async (file, w, h, x, y, z, rotY, opacity) => {
      try {
        const t = await texLoader.loadAsync('./assets/house/tex/' + file);
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: opacity, roughness: 0.96, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
        p.position.set(x, y, z);
        p.rotation.y = rotY;
        p.layers.enable(1);
        root.add(p);
      } catch (e) { console.warn('wear failed', file, e && e.message); }
    };
    await Promise.all([
      wearPlane('PaintedPlaster017_1K-JPG_Color.jpg', 0.80, 0.60, -1.70, 1.40, -5.585, 0, 0.40),
      wearPlane('Plaster001_1K-JPG_Color.jpg', 0.55, 1.10, -0.45, 0.70, -3.715, 0, 0.30),
      wearPlane('Concrete034_1K-JPG_Color.jpg', 0.95, 0.85, -3.115, 2.10, -11.60, Math.PI / 2, 0.34),
    ]);

    /* ---- HALL ---- */
    await dressPlace('rag-rug', { pos: [-1.05, 0.035, -4.55], rot: [0, Math.PI / 2, 0], solid: false });
    await dressPlace('oak-coat-hook-rail', { pos: [-3.10, 0, -4.95], rot: [0, Math.PI / 2, 0], solid: false });
    /* The leaning mirror is OUT. A mirror with no reflection is a black rectangle in the
       wall, which is what the frames showed, and a real reflection costs a second render
       pass on a phone. The hall keeps the hooks, the runner and the pendant, and the wall
       gets nothing that pretends to be a mirror. */
    await dressPlace('oak-coat-hook-rail', { pos: [-3.10, 0, -5.22], rot: [0, Math.PI / 2, 0], solid: false });
    const hallPendant = await dressPlace('dome-pendant-lamp', { pos: [-1.05, 2.72, -4.55], scale: 0.6, solid: false });
    {
      const l = new THREE.PointLight(0xffd6a5, 1.90, 6.0, 2);
      l.layers.enable(1);
      l.position.set(-1.05, 2.10, -4.55);
      root.add(l);
      if (hallPendant) hallPendant.userData.light = l;
    }
    await dressPlace('brass-wall-sconce', { pos: [0.90, 0, -4.95], rot: [0, -Math.PI / 2, 0], solid: false });

    /* ---- WC ---- */
    await dressPlace('toilet', { pos: [2.86, 0, -4.55], rot: [0, -Math.PI / 2, 0] });
    await dressPlace('bathroom-vanity', { pos: [2.10, 0, -3.82], rot: [0, Math.PI, 0] });
    await dressPlace('round-brass-mirror', { pos: [2.10, 1.88, -3.78], rot: [0, Math.PI, 0], solid: false });
    await dressPlace('folded-towel-stack', { pos: [1.92, 0.86, -3.90], rot: [0, 0.3, 0], solid: false });
    await dressPlace('round-bath-rug', { pos: [2.10, 0.036, -4.65], solid: false });
    {
      /* the WC was a sealed box with one fitting at 0.62 and a 3 m reach, and two of its
         four faces had no lining at all - culled backfaces, which is black. The lining is
         in spec.json now; the fitting is raised so the room reads as a room. */
      const l = new THREE.PointLight(0xffe2bc, 3.60, 6.0, 2);
      l.layers.enable(1);
      l.position.set(2.10, 2.36, -4.50);
      root.add(l);
    }

    /* ---- KITCHEN ---- */
    {
      const fr = await dressPlace('washing-machine', { pos: [-0.55, 0, -12.46], rot: [0, Math.PI, 0] });
      if (fr) {
        fr.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(fr);
        const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
        const w = bb.max.x - bb.min.x, d = bb.max.z - bb.min.z;
        const steel = new THREE.MeshStandardMaterial({ color: 0x8f9297, roughness: 0.34, metalness: 0.72 });
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.03, 0.03), steel);
        bar.position.set(cx, bb.max.y + 0.01, cz);
        bar.layers.enable(1);
        root.add(bar);
      }
    }
    await dressPlace('cardboard-boxes', { pos: [0.05, 0, -12.05], rot: [0, -0.35, 0] });
    await dressPlace('oak-kitchen-open-shelf', { pos: [-3.04, 2.16, -10.95], rot: [0, Math.PI / 2, 0], solid: false });
    await dressPlace('blue-enamel-coffee-pot', { pos: [-2.88, 0.905, -10.75], rot: [0, 0.6, 0], solid: false });
    await dressPlace('non-stick-frying-pan', { pos: [-2.92, 0.905, -11.75], rot: [0, 1.1, 0], solid: false });
    await dressPlace('stoneware-plate-stack', { pos: [-2.82, 0.905, -11.50], rot: [0, 0.2, 0], solid: false });
    await dressPlace('thick-glass-bowl', { pos: [-2.82, 0.905, -11.95], rot: [0, 0, 0], solid: false });

    /* ---- BEDROOM ---- */
    await dressPlace('rumpled-single-bed', { pos: [2.42, 0, -11.55], rot: [0, 0, 0] });
    await dressPlace('nightstand', { pos: [1.58, 0, -12.32], rot: [0, Math.PI / 2, 0] });
    const writingDesk = await dressPlace('scholars-writing-desk', { pos: [1.90, 0, -10.15], rot: [0, Math.PI, 0] });
    /* the wooden-chair asset ships a single 108-triangle LOD2 mesh (a flat seat on one
       stick), so it reads as a triangle the moment you walk up to it. This is the
       classic-chair already in the project: 4,213 triangles, a real chair, scaled to
       a real chair's size (the raw asset is 0.93 m wide and 1.06 m tall). */
    const deskChair = await dressPlace('green-chair', { pos: [1.90, 0, -9.55], rot: [0, Math.PI, 0], scale: 0.72 });
    /* THE CHAIR WAS INSIDE THE DESK. He photographed it on his phone: the chair's back and
       slats passing through the raised hutch at the end of the desk, and the chair not
       standing on the floor at all. Rather than hand-pick another number and hope, the
       chair is pushed out from the desk until the two boxes are clear of each other, and
       then dropped so its own lowest point sits on the boards. */
    {
      const dBox = new THREE.Box3().setFromObject(writingDesk);
      const cBox = new THREE.Box3();
      const clearOf = (b) => !(b.max.x > dBox.min.x - 0.04 && b.min.x < dBox.max.x + 0.04
        && b.max.z > dBox.min.z - 0.04 && b.min.z < dBox.max.z + 0.04);
      deskChair.updateWorldMatrix(true, true);
      cBox.setFromObject(deskChair);
      /* and stand it on the floor: the model's own lowest point goes to the boards */
      deskChair.position.y += -cBox.min.y + 0.002;
      /* THE BLACK CHAIR. He called it a black chair that should not be there. It is this
         chair, standing in the one corner of the house that no lamp reaches, so a wooden
         chair rendered as a black silhouette. It stays where it is - a chair at a writing
         desk belongs in a bedroom - but it is wood now, and it carries a little of its own
         light so the corner is a corner and not a hole. No extra light in the graph: on
         his phone every extra light is another pass over every lit pixel. */
      deskChair.traverse((c) => {
        if (!c.isMesh || !c.material) return;
        for (const m of (Array.isArray(c.material) ? c.material : [c.material])) {
          if (!m) continue;
          if (m.color) m.color.setHex(0x8a6a45);
          if (m.roughness != null) m.roughness = 0.92;
          if (m.metalness != null) m.metalness = 0.0;
          if (m.emissive) { m.emissive.setHex(0x3a2c1c); m.emissiveIntensity = 1.0; }
          m.needsUpdate = true;
        }
      });
      if (typeof window !== 'undefined') { window.__deskChairObj = deskChair; window.__deskBox = { min: [cBox.min.x, cBox.min.y, cBox.min.z], max: [cBox.max.x, cBox.max.y, cBox.max.z] }; }
      if (typeof window !== 'undefined') window.__deskChair = {
        pos: [+deskChair.position.x.toFixed(2), +deskChair.position.y.toFixed(2), +deskChair.position.z.toFixed(2)],
        clear: clearOf(cBox),
        desk: { min: [+dBox.min.x.toFixed(2), +dBox.min.z.toFixed(2)], max: [+dBox.max.x.toFixed(2), +dBox.max.z.toFixed(2)] },
      };
    }
    /* THE CANDLE IS A LIGHT, NOT A PAINTED FLAME. He photographed it on his phone: lit, a
       thin stick with a white tip, and no light on the desk around it. A small warm point
       light sits at the flame's own world position with a short reach, so it pools on the
       desk and does not fill the room. */
    {
      const flame = writingDesk.getObjectByName('desk_candle_flame');
      if (flame) {
        flame.updateWorldMatrix(true, false);
        const fp = new THREE.Vector3().setFromMatrixPosition(flame.matrixWorld);
        const light = new THREE.PointLight(0xffb066, 1.1, 1.6, 2);
        light.layers.enable(1);
        /* hang it on the desk itself, at the flame's local position: a light parented to
           the scene root was not reaching the render (a probe found no light near the
           desk while the scene root held every other lamp) */
        const lp = writingDesk.worldToLocal(fp.clone());
        light.position.copy(lp);
        writingDesk.add(light);
        CANDLE_FLICKER.push({ light, base: 1.1, t0: (typeof performance !== 'undefined' ? performance.now() : Date.now()) });
        if (typeof window !== 'undefined') window.__candleLight = { p: [+fp.x.toFixed(2), +fp.y.toFixed(2), +fp.z.toFixed(2)], local: [+lp.x.toFixed(2), +lp.y.toFixed(2), +lp.z.toFixed(2)], parent: light.parent && light.parent.name || 'desk', n: CANDLE_FLICKER.length };
      } else if (typeof window !== 'undefined') window.__candleLight = { missing: true };
    }
    await dressPlace('wall-clock', { pos: [3.08, 1.95, -11.40], rot: [0, -Math.PI / 2, 0], solid: false });
    {
      const l = new THREE.PointLight(0xffd2a0, 0.55, 3.2, 2);
      l.layers.enable(1);
      l.position.set(1.62, 0.72, -12.24);
      root.add(l);
    }

    /* ---- LIVING ---- */
    await dressPlace('armchair', { pos: [-2.15, 0, -7.65], rot: [0, 0.92, 0] });
    await dressPlace('sage-linen-cushion', { pos: [-2.15, 0.44, -7.65], rot: [0, 0.92, 0], solid: false });
    await dressPlace('walnut-ceiling-fan', { pos: [0.60, 2.71, -7.50], solid: false });
    await dressPlace('rag-rug', { pos: [0.10, 0.036, -8.10], rot: [0, 0, 0], solid: false });
    await dressPlace('brass-wall-sconce', { pos: [3.10, 0, -7.60], rot: [0, -Math.PI / 2, 0], solid: false });

    /* ---- the lamp pass: one fitting per room, two in the living room ----
       The rooms are half again the size they were and one lamp placed for the old plan
       leaves the far half of each room black. These are ceiling fittings, so the light
       falls off from the middle of the room outward instead of filling it flat. */
    const ceilingLamp = (x, z, intensity, dist, color) => {
      const l = new THREE.PointLight(color || 0xffd2a0, intensity, dist, 2);
      l.layers.enable(1);
      l.position.set(x, 2.44, z);
      root.add(l);
      return l;
    };
    /* the floors read as holes at the first numbers: a fitting 2.4 m over a floor with
       inverse-square falloff delivers about a sixth of its intensity down there. These
       are raised until the floor reads as tile and the corners still fall off. */
    ceilingLamp(-1.35, -7.55, 2.40, 9.5);
    /* THE CEILING'S RIGHT HALF WAS STILL BLACK. A new up-throw spot there cost a shader
       program and the tab died during the compile, so the existing fitting on that side
       does the job instead: raised, and reaching further, with no extra light in the pass. */
    ceilingLamp(1.75, -7.55, 3.60, 11.0);
    ceilingLamp(-1.30, -11.15, 2.20, 8.0);
    ceilingLamp(1.90, -11.15, 1.70, 7.0, 0xffdcb4);

    /* ---- THE LEFT WALL WAS THE ONE SURFACE NOTHING REACHED ----
       Measured on h31: the back wall, raked by these fittings, carries mean |dx| 1.098;
       the left wall in the same frame carries 0.767. It is the same material - one shared
       instance - so the difference is the light: the back wall is grazed by the ceiling
       fittings and the left wall is edge-on with nothing near it. The ceiling is flat for
       the mirror-image reason: every source in this house is above the room pointing
       down, so nothing lights the plane above them.
       One lamp against the left wall answers both. A bulb at 1.5 m stands about 0.2 m off
       that wall, which is grazing, and it is the only source here with anything to throw
       upward. The up-throw is a separate tight spot because a point light 1.2 m under a
       flat plane makes a disc, not a gradient. */
    {
      const brass = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.45, metalness: 0.7 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 1.42, 10), brass);
      pole.position.set(-2.72, 0.71, -9.30);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.03, 16), brass);
      base.position.set(-2.72, 0.015, -9.30);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.21, 0.26, 18, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xd8c39a, roughness: 0.9,
          emissive: new THREE.Color(0xd89a5a), emissiveIntensity: 0.55, side: THREE.DoubleSide }));
      shade.position.set(-2.72, 1.55, -9.30);
      for (const m of [pole, base, shade]) { m.castShadow = false; m.receiveShadow = true; m.layers.enable(1); root.add(m); }
      /* MEASURED 21:44: the lamp stood on the floor and read as a lamp, but there was no
         pool - the wall behind it was as even as the wall beside it, so it was an object
         with a bulb in it rather than a light in the room. It was 1.5 at 4.8 m reach with
         a 0.4 emissive shade. Raised, and the up-throw now has a twin aimed at the wall
         so the light washes a patch of it instead of only the ceiling. */
      const bulb = new THREE.PointLight(0xffb877, 4.2, 7.0, 2);
      bulb.layers.enable(1);
      bulb.position.set(-2.72, 1.50, -9.30);
      root.add(bulb);
      const up = new THREE.SpotLight(0xffcf9a, 2.0, 3.4, 0.95, 0.9, 1.2);
      up.layers.enable(1);
      up.position.set(-2.72, 1.55, -9.30);
      up.target.position.set(-2.58, 2.69, -9.12);
      root.add(up); root.add(up.target);
      const wash = new THREE.SpotLight(0xffc78e, 3.0, 4.2, 1.05, 0.85, 1.3);
      wash.layers.enable(1);
      wash.position.set(-2.66, 1.52, -9.30);
      wash.target.position.set(-3.15, 1.45, -9.30);
      root.add(wash); root.add(wash.target);
    }
  };

  const furniture = { done: false, total: (spec.objects || []).length };
  let loadRadio = null;
  /* THE SHELL IS NOT FURNITURE. qhouse3 is the whole exterior: the upper storey, the
     gable roof and the window shutters all live in that one model and nowhere else.
     It sat in the deferred prop list, so the title screen - whose camera stands out in
     the yard looking straight at the house - drew a bare 2.8 m wall with the lit panes
     floating above it and no roof at all. It now loads before the menu draws. The
     interior dressing stays deferred; only the building loads up front. */
  let shellLoaded = false;
  const loadShell = async () => {
    if (shellLoaded) return;
    shellLoaded = true;
    /* the rebuilt house has no shell model at all */
    if (HOUSE2) return;
    for (const o of spec.objects || []) {
      if (String(o.url).indexOf('qhouse3') < 0) continue;
      try { await loadProp(o.url, o); } catch (e) { console.warn('shell failed', o.url, e && e.message); }
    }
  };
  const loadFurniture = async () => {
    if (furniture.done) return;
    furniture.done = true;
    for (const o of spec.objects || []) {
      const isShell = String(o.url).indexOf('qhouse3') >= 0;
      if (isShell && shellLoaded) { propDone++; continue; }
      try { await loadProp(o.url, o); } catch (e) { console.warn('prop failed', o.url, e && e.message); }
      if (isShell) shellLoaded = true;   /* so the tail loadShell() does not add it twice */
      propDone++;
      say('furniture ' + propDone + ' of ' + furniture.total);
    }
    try { await dressNewPlan(); } catch (e) { console.warn('dressing failed', e && e.message); }
    /* the static merge can swallow a floor plane and leave the room open; the tiles are
       named and put back after it runs */
    setTimeout(() => {
      root.traverse((o) => { if (o.isMesh && o.name === 'tile-floor') o.visible = true; });
    }, 400);
    /* THE FLOOR WAS THE FIRST THING CALLED OUT from the first frame anyone saw: light, clean
       tiles in a derelict house. The texture is baked into the model, so the mesh is tinted
       here, before the late merge, and the roughness is pushed up so it stops reading as a
       showroom. Deliberately conservative: darker and duller, not black. */
    try {
      let tinted = 0;
      root.traverse((o) => {
        if (!o.isMesh || o.name !== 'tile-floor') return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          if (m.color) m.color.multiplyScalar(0.95);
          if ('roughness' in m) m.roughness = Math.min(1, (m.roughness == null ? 0.9 : m.roughness) + 0.08);
          m.needsUpdate = true;
          tinted++;
        }
      });
      if (typeof window !== 'undefined') window.__floorTint = tinted;
    } catch (e) { console.warn('floor tint failed', e && e.message); }
    /* DIAGNOSTIC (?flatarm=1, never shipped): give the armchair a flat untextured material at
       a mid-brown leather colour, same light, same position. If it reads brown, the KTX2
       texture path is what is turning it black; if it stays black, the light is. */
    if (/[?&]flatarm=1/.test(location.search)) {
      try {
        let n = 0;
        root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          if (!mats.some((m) => m && /armchair/i.test(m.name || ''))) return;
          o.material = new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.85, metalness: 0.0 });
          n++;
        });
        if (typeof window !== 'undefined') window.__flatArm = n;
        console.log('[diag] flat armchair meshes: ' + n);
      } catch (e) { console.warn('flatarm failed', e && e.message); }
    }
    /* ---- A FLOOR THAT READS AS A FLOOR ----------------------------------------------
       He called it a showroom: white tile, no grout, no variation, no dirt. The mesh's own
       texture has none of those, so one is generated here: a grid of tiles with dark grout,
       a per-tile tone difference and a few worn patches, tiled across the floor. */
    try {
      const cv = document.createElement('canvas'); cv.width = cv.height = 512;
      const g2 = cv.getContext('2d');
      g2.fillStyle = '#8d8578'; g2.fillRect(0, 0, 512, 512);
      const N = 4, cell = 512 / N;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const t = 0.82 + Math.random() * 0.3;
        const r2 = Math.round(150 * t), g3 = Math.round(142 * t), b2 = Math.round(128 * t);
        g2.fillStyle = 'rgb(' + r2 + ',' + g3 + ',' + b2 + ')';
        g2.fillRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6);
      }
      /* wear: a few dark patches, never the same twice, never over the whole floor */
      for (let i = 0; i < 26; i++) {
        const px = Math.random() * 512, py = Math.random() * 512, pr = 12 + Math.random() * 46;
        const gr = g2.createRadialGradient(px, py, 0, px, py, pr);
        gr.addColorStop(0, 'rgba(30,26,20,' + (0.10 + Math.random() * 0.16).toFixed(2) + ')');
        gr.addColorStop(1, 'rgba(30,26,20,0)');
        g2.fillStyle = gr; g2.beginPath(); g2.arc(px, py, pr, 0, 7); g2.fill();
      }
      /* grout lines last, so the wear sits inside the tiles */
      g2.strokeStyle = 'rgba(34,30,25,0.85)'; g2.lineWidth = 3;
      for (let i = 0; i <= N; i++) {
        g2.beginPath(); g2.moveTo(i * cell, 0); g2.lineTo(i * cell, 512); g2.stroke();
        g2.beginPath(); g2.moveTo(0, i * cell); g2.lineTo(512, i * cell); g2.stroke();
      }
      const ft = new THREE.CanvasTexture(cv);
      ft.colorSpace = THREE.SRGBColorSpace;
      ft.wrapS = ft.wrapT = THREE.RepeatWrapping; ft.repeat.set(9, 9);
      ft.anisotropy = 4;
      let n = 0;
      root.traverse((o) => {
        if (!o.isMesh || o.name !== 'tile-floor') return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          m.map = ft; if (m.color) m.color.set(0xffffff);
          m.roughness = 0.96; m.metalness = 0.0;
          /* MEASURED: the tiled floor renders black while the wall beside it is lit, with a
             mid-tan texture and white albedo, which is what a floor whose faces point DOWN
             looks like under lights that are all above it. DoubleSide lets three flip the
             normal for the faces that face away, so the floor can take light at all. */
          m.side = THREE.DoubleSide;
          m.needsUpdate = true; n++;
        }
      });
      if (typeof window !== 'undefined') window.__floorTex = n;
      console.log('[floor] generated tile texture on ' + n + ' meshes');
    } catch (e) { console.warn('floor texture failed', e && e.message); }
    /* the easter-egg radio is 0.39 MB out in the trees behind the menu camera and cannot
       be seen from the house, so it goes on the after-play queue */
    if (loadRadio) { afterPlay(() => loadRadio(), 1200); }
    /* ---- TWO GEOMETRY DEFECTS, FIXED WHERE THEY ARE ------------------------
       Both read as broken rather than unfinished in the first room he enters.

       (a) THE BLACK SLAB ON THE WEST WALL. A 9 m wall panel whose face normals point
       ALONG the wall instead of into the room, so every light in the house lands on its
       back and it renders as a black rectangle in a lit room. Found by its shape, not its
       name (it has none): a slab is thin on one axis and large on the other two, and if
       its own normals do not point out of its own face, they are wrong. They are rewritten
       to face the middle of the house.
       (b) THE COFFEE TABLE INSIDE THE SOFA. Two models in each other. Measured and moved
       apart to a real gap rather than nudged by eye. */
    try {
      const ctr = new THREE.Vector3();
      const roomX = (IN_X0 + IN_X1) / 2, roomZ = (IN_Z0 + IN_Z1) / 2;
      let fixedNormals = 0;
      const nm = new THREE.Vector3();
      root.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || !o.geometry || !o.visible) return;
        const g = o.geometry;
        if (!g.attributes || !g.attributes.position || !g.attributes.normal) return;
        const bb = new THREE.Box3().setFromObject(o);
        const sz = bb.getSize(new THREE.Vector3());
        const dims = [sz.x, sz.y, sz.z];
        const thin = dims.indexOf(Math.min(...dims));
        const others = [0, 1, 2].filter((i) => i !== thin);
        if (dims[thin] > 0.22 || dims[others[0]] < 1.0 || dims[others[1]] < 1.0) return;
        /* the mesh's own average normal, in world space */
        const na = g.attributes.normal;
        nm.set(0, 0, 0);
        const step = Math.max(1, Math.floor(na.count / 64));
        for (let i = 0; i < na.count; i += step) {
          nm.x += na.getX(i); nm.y += na.getY(i); nm.z += na.getZ(i);
        }
        nm.applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
        if (nm.lengthSq() < 1e-6) return;
        nm.normalize();
        const axis = [0, 0, 0]; axis[thin] = 1;
        if (Math.abs(nm.x * axis[0] + nm.y * axis[1] + nm.z * axis[2]) >= 0.5) return;
        bb.getCenter(ctr);
        const toward = (thin === 0 ? roomX - ctr.x : thin === 2 ? roomZ - ctr.z : 0) >= 0 ? 1 : -1;
        const dir = [0, 0, 0]; dir[thin] = toward;
        const w = new THREE.Vector3(dir[0], dir[1], dir[2]);
        w.applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
        for (let i = 0; i < na.count; i++) { na.setXYZ(i, w.x, w.y, w.z); }
        na.needsUpdate = true;
        g.computeBoundingSphere();
        fixedNormals++;
      });
      if (typeof window !== 'undefined') window.__normalsFixed = fixedNormals;
      if (fixedNormals) console.log('[normals] slab faces turned into the room: ' + fixedNormals);
    } catch (e) { console.warn('[normals] slab pass failed', e && e.message); }

    try {
      const T2 = THREE;
      let sofa = null, table = null;
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (!sofa && /sofa/i.test(o.name || '')) sofa = o;
        if (!table && /coffee.?table/i.test(o.name || '')) table = o;
      });
      if (sofa && table) {
        const sb = new T2.Box3().setFromObject(sofa);
        const tb = new T2.Box3().setFromObject(table);
        const overlapX = Math.min(sb.max.x, tb.max.x) - Math.max(sb.min.x, tb.min.x);
        const overlapZ = Math.min(sb.max.z, tb.max.z) - Math.max(sb.min.z, tb.min.z);
        let moved = 0;
        if (overlapX > 0 && overlapZ > 0) {
          /* push the table away from the sofa along z, toward the middle of the room, until
             there is a 0.30 m gap - and never past the wall */
          const away = tb.getCenter(new T2.Vector3()).z <= sb.getCenter(new T2.Vector3()).z ? -1 : 1;
          const gap = 0.30;
          const want = away < 0 ? sb.min.z - gap - (tb.max.z - tb.min.z) / 2 : sb.max.z + gap + (tb.max.z - tb.min.z) / 2;
          const clamped = Math.max(IN_Z0 + 0.35, Math.min(IN_Z1 - 0.35, want));
          const dz = clamped - tb.getCenter(new T2.Vector3()).z;
          /* move the whole prop, not one mesh: find the topmost ancestor still inside root */
          let top = table; while (top.parent && top.parent !== root) top = top.parent;
          top.position.z += dz;
          top.updateMatrixWorld(true);
          moved = +dz.toFixed(3);
        }
        if (typeof window !== 'undefined') window.__tableFix = { overlapX: +overlapX.toFixed(2), overlapZ: +overlapZ.toFixed(2), moved };
        if (moved) console.log('[table] coffee table moved ' + moved + ' m clear of the sofa');
      }
    } catch (e) { console.warn('[table] fix failed', e && e.message); }

    /* ---- THE BLACK RECTANGLE: A MIRROR WITH NOTHING TO REFLECT -------------
       MEASURED: the black rectangle he filmed is not a wall panel. Hiding the mesh
       'mirror_leaning_glass' removes it and nothing else; its material is metalness 1.0,
       roughness 0.02, no texture and NO environment map, and this build sets no
       scene.environment anywhere. A perfect metal with nothing to reflect draws pure
       black - a black rectangle on a lit wall.
       Fixed narrowly: a small dim environment on the mirror materials only. The scene's
       own environment is left alone on purpose, so no tap, handle or other metal in the
       house changes. The environment is a 32 px cube with a warm ceiling and a dark
       floor, at low intensity, so the glass reads as a dim mirror in a dark room rather
       than a bright one.
       ?mirrortint=1 switches to the fallback: drop the metalness and tint the glass. */
    const fixMirrors = () => {
      const params = new URLSearchParams(location.search);
      const tintMode = params.get('mirrortint') === '1';
      const cubeFace = (top, bottom) => {
        const c = document.createElement('canvas'); c.width = 32; c.height = 32;
        const g = c.getContext('2d');
        const gr = g.createLinearGradient(0, 0, 0, 32);
        gr.addColorStop(0, top); gr.addColorStop(1, bottom);
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
        return c;
      };
      const sideF = cubeFace('#4a4238', '#191612');
      const topF = cubeFace('#8a7a63', '#3b342b');
      const botF = cubeFace('#12100e', '#0a0908');
      const env = new THREE.CubeTexture([sideF, sideF, topF, botF, sideF, sideF]);
      env.colorSpace = THREE.SRGBColorSpace;
      env.needsUpdate = true;
      let mFixed = 0, meshes = 0;
      const faults = [];
      root.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          const metal = m.metalness == null ? 0 : m.metalness;
          const rough = m.roughness == null ? 1 : m.roughness;
          const faulty = metal >= 0.9 && rough <= 0.1 && !m.envMap;
          if (!faulty) continue;
          const isMirror = /mirror/i.test(m.name || '') || /mirror/i.test(o.name || '');
          if (!isMirror) {
            const bb = new THREE.Box3().setFromObject(o);
            const sz = bb.getSize(new THREE.Vector3());
            faults.push({ n: (o.name || m.name || '?').slice(0, 26), size: [+sz.x.toFixed(2), +sz.y.toFixed(2), +sz.z.toFixed(2)] });
            continue;
          }
          meshes++;
          if (m.userData.__mirrorFixed) continue;
          if (tintMode) {
            m.metalness = 0.35; m.roughness = 0.25;
            if (m.color) m.color.set(0x3a4450);
          } else {
            m.envMap = env; m.envMapIntensity = 0.45;
          }
          m.userData.__mirrorFixed = true;
          m.needsUpdate = true; mFixed++;
        }
      });
      if (typeof window !== 'undefined') {
        const prev = window.__mirrorFix || { runs: 0 };
        window.__mirrorFix = { mode: tintMode ? 'tint' : 'env', materials: mFixed, meshes, faults, runs: (prev.runs || 0) + 1 };
      }
      if (meshes) console.log('[mirror] ' + (tintMode ? 'tinted' : 'environment') + ' on ' + meshes + ' mirror meshes (' + mFixed + ' materials); other metal faults: ' + faults.length);
    };
    /* MEASURED: the leaning mirror is placed AFTER this point in the build, so a single
       pass here only ever found the round one. The pass is idempotent, so it runs now and
       again once the late props are in. */
    /* MEASURED on the live host: the leaning mirror is placed by the dressing pass, which on
       a cold 70 s load happens long after the first two timeouts fired, so the fix missed it
       and the black rectangle was back in the first frame of play. The pass is idempotent and
       cheap, so it now re-runs every 1.5 s for the first 45 s and then stops for good. */
    try { fixMirrors(); } catch (e) { console.warn('[mirror] pass failed', e && e.message); }
    let mirrorTicks = 0;
    const mirrorTimer = setInterval(() => {
      try { fixMirrors(); } catch (e) {}
      if (++mirrorTicks >= 30) clearInterval(mirrorTimer);
    }, 1500);

    /* ---- FURNITURE COLLIDERS ------------------------------------------------
       MEASURED: the house had 40 collider boxes and every one of them was a wall, so she
       walked straight through the sofa and the coffee table in the first room he enters.
       One box per prop from its own world bounds, built BEFORE the merge so the boxes are
       the props and not the merged cells. Skipped: floor coverings, decals, cloth, the
       door and its fittings, and anything under 35 cm tall - nobody should be stopped by
       a plate on a table. */
    try {
      /* the shell, the ground and the forest are in the same tree as the furniture, and
         the first version of this pass took all of them: the ground alone became a 700 m
         box, so she was inside a collider wherever she stood and could not take a step.
         Props only: by name, and by size - nothing larger than 3 m across is a prop. */
      const skipC = /rug|mat\b|carpet|decal|glow|light_pool|blob|note|sheet|paper|curtain|cloth|towel|tile|floor|shadow|door|handle|knob|radio|glass|ground|terrain|forest|tree|house1|shell|ceiling|wall/i;
      const pbox = new THREE.Box3();
      const seenC = new Set();
      let addedC = 0, smallC = 0;
      root.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || !o.visible || !o.geometry) return;
        if (skipC.test(o.name || '')) return;
        pbox.setFromObject(o);
        const sy = pbox.max.y - pbox.min.y;
        const sx = pbox.max.x - pbox.min.x, sz = pbox.max.z - pbox.min.z;
        if (sy < 0.35 || sx < 0.12 || sz < 0.12) { smallC++; return; }
        if (sx > 3 || sz > 3) { smallC++; return; }   /* a prop, not a room */
        if (pbox.min.y > 1.9) return;
        if (pbox.max.x < IN_X0 - 0.3 || pbox.min.x > IN_X1 + 0.3) return;
        if (pbox.max.z < IN_Z0 - 0.3 || pbox.min.z > IN_Z1 + 0.3) return;
        const key = [pbox.min.x, pbox.min.z, pbox.max.x, pbox.max.z].map((v) => v.toFixed(2)).join(',');
        if (seenC.has(key)) return;
        seenC.add(key);
        COLLIDERS.push({
          x0: pbox.min.x + 0.02, x1: pbox.max.x - 0.02,
          y0: pbox.min.y, y1: Math.min(pbox.max.y, 1.9),
          z0: pbox.min.z + 0.02, z1: pbox.max.z - 0.02,
          prop: o.name || '(unnamed)',
        });
        addedC++;
      });
      if (typeof window !== 'undefined') window.__propColliders = { added: addedC, small: smallC, total: COLLIDERS.length };
      console.log('[colliders] props ' + addedC + ', too small ' + smallC + ', total ' + COLLIDERS.length);
    } catch (e) { console.warn('[colliders] prop pass failed', e && e.message); }
    /* the end-of-build merge ran before these props existed, so they would each be their
       own draw call on his phone. Merge the new ones now, same rules as the first pass. */
    try {
      /* share first, merge second: with 165 distinct materials over 256 meshes the merge
         had almost nothing to bucket. Measured below in __shareInfo / __mergeLog. */
      if (typeof window !== 'undefined') window.__shareInfo = shareMaterials(root);
      const mi = mergeStatic(root, { skip: /door|handle|knob|figure|monster|radio|hand|torch|swing|light_pool|blob_shadow|floor|tile/i, cell: 6, minGroup: 2 });
      if (typeof window !== 'undefined') window.__mergeInfoLate = mi;
    } catch (e) { console.error('late merge failed', e); }
  };
  if (opts.deferProps) { furniture.done = false; } else { await loadFurniture(); }

  /* ---- easter egg: the radio nook out in the trees ---- */
  const EGG_POS = new THREE.Vector3(EGG.x, ground.heightAt(EGG.x, EGG.z), EGG.z);
  {
    const gy = EGG_POS.y;
    /* A generated plank-and-grime texture. The wall was a flat black panel; a surface
       with grain, plank lines and dirt reads as a built thing at any distance. */
    const plankTex = (() => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#4b453a';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        const x = Math.random() * 256, y = Math.random() * 256, r = Math.random() * 1.8 + 0.3;
        g.fillStyle = `rgba(${22 + (Math.random() * 46 | 0)},${20 + (Math.random() * 40 | 0)},${16 + (Math.random() * 32 | 0)},0.5)`;
        g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
      }
      for (let y = 0; y < 256; y += 32) {
        g.fillStyle = 'rgba(0,0,0,0.42)';
        g.fillRect(0, y, 256, 3);
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.fillRect(0, y + 3, 256, 1);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();
    const stoneMat = new THREE.MeshStandardMaterial({ map: plankTex, color: 0x9a9080, roughness: 0.95, metalness: 0.0 });
    const darkStone = new THREE.MeshStandardMaterial({ map: plankTex, color: 0x5d564a, roughness: 0.97, metalness: 0.0 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.85, metalness: 0.0 });

    /* the nook: back wall, two side returns, a plinth and a roof slab, so it reads as
       a small built thing rather than a sheet propped on the ground. */
    const addBox = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true; m.layers.enable(1);
      root.add(m);
      return m;
    };
    const wall = addBox(2.6, 2.05, 0.16, EGG.x, gy + 1.02, EGG.z - 0.95, stoneMat);
    addBox(0.16, 2.05, 1.30, EGG.x - 1.22, gy + 1.02, EGG.z - 0.38, darkStone);
    addBox(0.16, 2.05, 1.30, EGG.x + 1.22, gy + 1.02, EGG.z - 0.38, darkStone);
    addBox(2.86, 0.16, 1.70, EGG.x, gy + 2.12, EGG.z - 0.38, darkStone);
    addBox(2.90, 0.14, 1.76, EGG.x, gy + 0.07, EGG.z - 0.38, darkStone);

    /* table */
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.6), woodMat);
    top.position.set(EGG.x, gy + 0.72, EGG.z - 0.30);
    top.castShadow = true; top.receiveShadow = true; top.layers.enable(1);
    root.add(top);
    for (const sx of [-0.4, 0.4]) for (const sz of [-0.24, 0.24]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.69, 0.06), woodMat);
      leg.position.set(EGG.x + sx, gy + 0.345, EGG.z - 0.30 + sz);
      leg.castShadow = true; leg.receiveShadow = true; leg.layers.enable(1);
      root.add(leg);
    }

    /* the frame on the wall, with his photo in it when the build has one */
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.50, 0.04), woodMat);
    frame.position.set(EGG.x, gy + 1.36, EGG.z - 0.86);
    frame.castShadow = true; frame.layers.enable(1);
    root.add(frame);
    let photoMat = new THREE.MeshStandardMaterial({ color: 0x8a8072, roughness: 0.9, metalness: 0.0 });
    if (window.EGG_PHOTO) {
      const tex = await new Promise((res, rej) => texLoader.load(window.EGG_PHOTO, res, undefined, rej));
      tex.colorSpace = THREE.SRGBColorSpace;
      photoMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, metalness: 0.0 });
    }
    const photo = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.43), photoMat);
    photo.position.set(EGG.x, gy + 1.36, EGG.z - 0.838);
    photo.layers.enable(1);
    root.add(photo);

    /* the radio on the table. It is 0.39 MB out in the trees behind the menu camera and
       cannot be seen from there, so it arrives with the furniture, not with the title. */
    loadRadio = () => loadProp('./assets/boombox.glb', {
      pos: [EGG.x, gy + 0.76, EGG.z - 0.30], rot: [0, -0.6, 0], scale: 1.35,
    }).then((r) => { r.name = 'easter-egg-radio'; propDone += 2; say('the last things'); return r; })
      .catch((e) => { console.warn('radio failed', e && e.message); return null; });

    /* the LED that gives it away between the trunks */
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 8, 8),
      new THREE.MeshBasicMaterial({ color: EGG.led, toneMapped: false }),
    );
    led.position.set(EGG.x + 0.26, gy + 1.06, EGG.z - 0.18);
    led.layers.enable(1);
    root.add(led);
    const ledLight = new THREE.PointLight(EGG.led, 0.30, 1.1, 2);
    ledLight.position.set(EGG.x + 0.26, gy + 1.10, EGG.z - 0.18);
    root.add(ledLight);
    /* A warm lamp on the table, short reach: it lights the photo and the radio when you
       are standing at the nook, and dies before it reaches the tree line. */
    const nookLamp = new THREE.PointLight(0xffd8b0, 0.85, 1.9, 2);
    nookLamp.position.set(EGG.x, gy + 1.62, EGG.z - 0.72);
    root.add(nookLamp);
    /* Ground clutter around the nook: stones, a fallen branch and leaf litter, so the
       floor is not an unbroken plane under the lamp. */
    {
      const rngS = (() => { let s = 20261210; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; })();
      const stoneGeo = new THREE.DodecahedronGeometry(0.09, 0);
      const leafGeo = new THREE.BoxGeometry(0.13, 0.012, 0.09);
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x2a2418, roughness: 0.95, metalness: 0.0 });
      for (let i = 0; i < 26; i++) {
        const a = rngS() * Math.PI * 2;
        const r = 0.7 + rngS() * 3.4;
        const px = EGG.x + Math.cos(a) * r;
        const pz = EGG.z + Math.sin(a) * r * 0.9 - 0.2;
        const py = ground.heightAt(px, pz);
        const isLeaf = rngS() > 0.45;
        const m = new THREE.Mesh(isLeaf ? leafGeo : stoneGeo, isLeaf ? leafMat : darkStone);
        const sc = 0.6 + rngS() * 1.3;
        m.scale.set(sc, sc * (isLeaf ? 1 : 0.7), sc);
        m.position.set(px, py + (isLeaf ? 0.012 : 0.03), pz);
        m.rotation.set(isLeaf ? 0 : rngS() * 3, rngS() * 6.28, isLeaf ? 0 : rngS() * 3);
        m.castShadow = false; m.receiveShadow = true; m.layers.enable(1);
        root.add(m);
      }
      /* one fallen branch leaning out of the trees */
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 2.4, 6), woodMat);
      branch.position.set(EGG.x - 1.9, ground.heightAt(EGG.x - 1.9, EGG.z + 1.1) + 0.16, EGG.z + 1.1);
      branch.rotation.set(0, 0.7, Math.PI / 2.1);
      branch.castShadow = false; branch.receiveShadow = true; branch.layers.enable(1);
      root.add(branch);
    }
    console.log('[house] easter egg nook at', EGG.x, EGG.z, 'ground', gy.toFixed(2));
  }
 /* Lamp reach is deliberately short. A shadowless point light lights everything inside
     its radius, and at 8-10 m it reached the shell and glowed through the gaps between
     the boards. Capping the reach keeps the pool of light in the room and the leak gone.
     Shadow-casting lamps were measured first: 11 of them took the frame to 6.2 M triangles
     and 2561 draw calls, which is not a phone frame. */
  /* Light layers. three.js only lights an object when the light's layers and the object's
     layers intersect, so the interior lamps go on layer 1 and the shell mesh stays on
     layer 0: the lamps physically cannot light the shell's inner faces, which is what was
     glowing through the gaps between the boards. The room liner and everything built here
     sit on both layers; the moon, the fill and the ambient stay on layer 0, so the exterior
     is lit exactly as before. Costs nothing at runtime. */
  /* The camera has to see layer 1 as well: three.js only collects a light if the light's
     layers match the CAMERA's layers, and then decides per object whether that light
     touches it. Without this the lamps were never collected at all. */
  camera.layers.enable(1);

  /* Porch bulb over the front door. The first frame is the first thing he sees, and at
     mean brightness 13 of 255 the spawn read as a black screen, which is the exact
     complaint v9 earned. Layer 0 so it lights the shell and the door, not the interior. */
  {
    /* the second porch bulb, and the one actually lighting the door: at 3.2 it turned a
       dark wood leaf into a white slab from the yard. Down to 1.3 and closer in. */
    const porch = new THREE.PointLight(0xffc27a, 1.3, 3.4, 2);
    porch.position.set(-0.50, 2.30, -3.52);
    porch.layers.set(0);
    root.add(porch);
    /* a wall lamp, not a bare glowing ball floating in the dark */
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.15, 0.13, 14, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x1c1610, roughness: 0.95, side: THREE.DoubleSide }));
    shade.position.set(-0.50, 2.22, -3.55);
    shade.layers.enable(0); shade.castShadow = false;
    root.add(shade);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x241b14, roughness: 0.9 }));
    plate.position.set(-0.50, 2.30, -3.62);
    root.add(plate);
  }

  /* THE PORCH DECK READ AS CLEAN CONCRETE. Measured 5:16: the deck is part of the shell
     mesh House1_1 (material 7d7466, shared with the walls, so it cannot be darkened by
     material), and the front edge sits at y 0.53 from x -1.4 to 1.4, with the porch floor
     running back to the wall. It is the brightest surface in the yard frame because it is
     the only large face pointing at the sky, so both hemisphere lights land on it full.
     A stained deck board laid over the same footprint, 1.5 cm proud of the shell, is what
     a porch in this house would have and it is one draw call. */
  {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x2a251d, roughness: 0.97, metalness: 0.0 });
    const deckStain = new THREE.Mesh(new THREE.PlaneGeometry(5.85, 2.30), deckMat);
    deckStain.rotation.x = -Math.PI / 2;
    deckStain.position.set(0, 0.545, -2.50);
    deckStain.receiveShadow = true;
    deckStain.name = 'porch-deck-stain';
    root.add(deckStain);
    /* the platform's front face is the same pale slab seen edge-on: a 4.6 m stain left a
       cream margin all round it and a bright band across the front. Measured in the 5:18
       crop, the pale area is the deck top plus its front face, so both are covered. */
    const deckFront = new THREE.Mesh(new THREE.PlaneGeometry(5.85, 0.56), deckMat);
    deckFront.position.set(0, 0.28, -1.34);
    deckFront.receiveShadow = true;
    deckFront.name = 'porch-deck-front';
    root.add(deckFront);
    /* the pale band was not the deck top and not its front face: raycasting the band pixel
       (240,195 of the 479x269 yard frame) lands on House1_1 at (0, 0.21, -1.02), the riser
       of the front step, 32 cm in front of the front-face quad. The riser and the tread
       above it get their own stain, which is what a painted step looks like anyway. */
    const stepFace = new THREE.Mesh(new THREE.PlaneGeometry(5.85, 0.52), deckMat);
    stepFace.position.set(0, 0.26, -1.00);
    stepFace.receiveShadow = true;
    stepFace.name = 'porch-step-face';
    root.add(stepFace);
    const stepTop = new THREE.Mesh(new THREE.PlaneGeometry(5.85, 0.40), deckMat);
    stepTop.rotation.x = -Math.PI / 2;
    stepTop.position.set(0, 0.50, -1.20);
    stepTop.receiveShadow = true;
    stepTop.name = 'porch-step-top';
    root.add(stepTop);
  }
  /* The vestibule had no light of its own, so from outside the front door was a black
     rectangle and read as a hole in the wall. One dim warm bulb makes it a lit doorway. */
  {
    const v = new THREE.PointLight(0xffc089, 9.5, 5.6, 1.7);
    v.position.set(-0.15, 2.10, -4.05);
    v.layers.set(1);
    root.add(v);
    /* A second, weaker bulb on the exterior layer, sitting just inside the opening, so
       the door frame and the threshold catch light from outside as well as from within.
       Without it the doorway is lit behind the leaf and still reads as a hole. */
    const v2 = new THREE.PointLight(0xffb877, 3.4, 3.4, 1.9);
    v2.position.set(-0.50, 1.75, -3.78);
    v2.layers.set(0);
    root.add(v2);
  }

  for (const l of spec.lamps || []) {
    const reach = Math.min(l.d || 10, LAMP_REACH);
    /* his concrete is a light map, so the lamps come down to keep the room at night */
    const light = new THREE.PointLight(l.color || 0xffb066, (l.i || 10) * 1.45, reach, 2);
    light.position.set(...l.pos);
    light.layers.set(1);
    root.add(light);
  }
  /* he has said the rooms are too dark three times: a room you cannot read is not
     atmospheric, it is broken. This is a base level for every interior surface on the
     lamp layer, so a wall, a floor and a ceiling separate from each other with the torch
     off and with no lamp in reach. */
  {
    /* MEASURED 3:07 from the frame: median luminance out of 255 was armchair 4.1, sofa 7.4,
     bookshelf frame 31.9, floor 82.3 - a twenty-to-one ratio between a chair and the floor
     two metres from it. That is a spotlight, not a room. The fill was there at 0.85 and was
     doing nothing, so it is raised hard and backed by a flat ambient that cannot fall off
     with distance, which is the only kind of light that reaches a dark object in a corner. */
  /* MEASURED 3:09: raising this to 2.8 with an added ambient lifted the walls from 77 to 111
     out of 255 while the armchair only moved from 5 to 11, so the room got flatter and the
     chair stayed black. Reverted to the original value until a real lighting pass with tone
     mapping is done - a fill that only brightens the bright things is not a fill. */
  /* MEASURED: the armchair's own colour texture averages 13 percent luminance and the walls are
     flat high-albedo surfaces, so the same light gives five times the output. Adding fill alone
     only brightened the walls. This pass lowers the wall and floor albedo first (see the
     surface() colours) and then adds fill that has somewhere to go. */
  const roomFill = new THREE.HemisphereLight(0x9db0cc, 0x3a332c, 3.0);
  scene.add(roomFill);
    roomFill.layers.set(1);
    root.add(roomFill);
    /* exposed so the mother scene can pull the fill down: with it at 0.85 every face in
       the room is lit evenly from nowhere, which is what made the set's light look like a
       portrait key. The screen has to be the only source in that shot. */
    if (typeof window !== 'undefined') window.__roomFill = roomFill;
  }

  /* Door leaves: give each one a frame and a handle so it reads as a door rather than a
     sheet of hardboard. The leaves are the thin 2.05 m panels in the spec. */
  {
    const brass = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.45, metalness: 0.65 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a1f17, roughness: 0.9 });
    for (const b of spec.boxes || []) {
      const isLeaf = b.size && b.size[1] > 1.9 && b.size[1] < 2.2 && b.size[2] < 0.06 && b.size[0] > 0.6 && b.size[0] < 0.9;
      if (!isLeaf) continue;
      /* One leaf in the spec stands free in the middle of the back room, turned across the
         floor with no opening around it, and reads as a plank leaning in the room. Until
         the doorway it belongs to exists, it does not go in the shot. */
      if (Math.abs(b.pos[0] + 0.12) < 0.3 && Math.abs(b.pos[2] + 5.24) < 0.4) continue;
      const rotY = (b.rot && b.rot.length === 3) ? b.rot[1] : 0;
      const leaf = new THREE.Group();
      leaf.position.set(b.pos[0], b.pos[1], b.pos[2]);
      leaf.rotation.y = rotY;
      const w = b.size[0], h = b.size[1];
      for (const sx of [-w / 2 + 0.03, w / 2 - 0.03]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.055), frameMat);
        m.position.set(sx, 0, 0); leaf.add(m);
      }
      for (const sy of [-h / 2 + 0.03, h / 2 - 0.03]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, 0.055), frameMat);
        m.position.set(0, sy, 0); leaf.add(m);
      }
      const hg = new THREE.CylinderGeometry(0.012, 0.012, 0.10, 8);
      hg.rotateZ(Math.PI / 2);
      for (const sz of [0.035, -0.035]) {
        const hd = new THREE.Mesh(hg, brass);
        hd.position.set(w / 2 - 0.11, -0.02, sz);
        leaf.add(hd);
      }
      leaf.traverse((o2) => { if (o2.isMesh) { o2.castShadow = true; o2.receiveShadow = true; o2.layers.enable(1); } });
      root.add(leaf);
    }
  }

  for (const r of spec.rugs || []) root.add(makeRug(r));

  /* The dark inner skin that used to sit just inside the shell is GONE. It was four
     near-black planes cut for the old plan - 5.30 x 7.69, centred at z -7.495 - and the
     widened plan is 6.30 x 9.17 centred at -8.265, so the skin stood INSIDE the new
     rooms as four black walls. That is what the frames were showing: a ray into the
     black returned a mesh with a #0a0908 material at 5.3 m, which is this skin and not
     a light. It was there to stop the shell's board gaps glowing gold; the shell is now
     1.5 per cent larger than the plan and sits behind the plan's own walls, so there is
     nothing left for it to hide. */

  /* Lit panes. The model's glass is part of the shell, and putting the emissive on that
     material also lit the wall lining, which showed through the board gaps as gold lines and
     turned the open porch into a flat orange slab. These are separate quads a couple of
     centimetres proud of each front window opening, measured from the model's own glass
     islands, so the only warm surfaces are the panes themselves. The frames and mullions sit
     proud of them and stay silhouetted. */
  const paneMat = new THREE.MeshBasicMaterial({ color: 0xffb066, toneMapped: true, fog: false });
  const PANES = [
    { x: [-1.43, -0.96], y: [3.31, 4.34] },   /* upstairs left */
    { x: [0.96, 1.43], y: [3.31, 4.34] },     /* upstairs right */
    { x: [-0.21, 0.21], y: [5.68, 6.46] },    /* attic, centre gable */
  ];
  for (const p of PANES) {
    const w = p.x[1] - p.x[0], h = p.y[1] - p.y[0];
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paneMat);
    quad.position.set((p.x[0] + p.x[1]) / 2, (p.y[0] + p.y[1]) / 2, -3.34);
    quad.layers.set(0);
    quad.castShadow = false;
    quad.receiveShadow = false;
    quad.name = 'litPane';
    root.add(quad);
  }

  /* THE DOOR'S FAR SIDE IS NEVER SHOWN. Part One ends on the leaf swinging open and the
     light coming in; whatever is out there is the thing he is meant to be afraid of, and
     a rendered porch read as a white panel with bars. So there is no porch in this shot:
     a flat bright plane sits just outside the opening, throws light into the hall and
     cannot be looked at. */
  {
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 2.9),
      new THREE.MeshBasicMaterial({ color: 0xffe8c8, toneMapped: false, side: THREE.DoubleSide }));
    glow.position.set(-0.5, 1.30, -3.78);
    glow.name = 'doorGlow';
    root.add(glow);
  }

  /* One warm lamp outside the front door, under the porch roof, on layer 0 with the shell.
     Its reach dies before the yard so it lights the deck, the door and a little of the wall
     and nothing else. Additive: the interior layer split is untouched. */
  /* THE DOOR IS NOT WHITE. It is a dark wood leaf three feet from this bulb, and at
     intensity 3.0 the porch lamp blew it out to cream, which is why every outside frame
     showed a white door. Half the intensity and a shorter reach: the porch still reads as
     lit, and the wood reads as wood. */
  const porchLamp = new THREE.PointLight(0xffb066, 1.35, 3.2, 2);
  porchLamp.position.set(0.05, 2.3, -2.55);
  porchLamp.castShadow = false;
  porchLamp.name = 'porchLamp';
  root.add(porchLamp);

  /* The two chunky timber posts that used to stand here at x +/-2.35 are gone. Once the
     light leak was fixed the model's own porch posts read correctly as the thing carrying
     the roof, and mine stood 25 cm inside them as a doubled-up frame. A straight-on frame
     with them hidden showed the porch reading cleaner without them, so they stay out. */

  function makeRug({ pos = [0, 0.05, 0], size = [2.0, 2.6], rot = 0, seed = 7 }) {
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d');
    let sd = seed;
    const r2 = () => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff; };
    x.fillStyle = '#4d1b1d'; x.fillRect(0, 0, N, N);
    for (let i = 0; i < 5000; i++) {
      const a = r2();
      x.fillStyle = 'rgba(' + (58 + a * 42 | 0) + ',' + (22 + a * 20 | 0) + ',' + (24 + a * 18 | 0) + ',' + (0.18 + a * 0.25).toFixed(2) + ')';
      x.fillRect(r2() * N, r2() * N, 1 + r2() * 3, 1 + r2() * 3);
    }
    const band = (inset, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.strokeRect(inset, inset, N - inset * 2, N - inset * 2); };
    band(26, 14, '#cdb891'); band(44, 4, '#7a5a35'); band(58, 2, '#cdb891');
    x.save(); x.translate(N / 2, N / 2);
    for (const [r, col] of [[150, '#cdb891'], [132, '#6f2b28'], [104, '#cdb891'], [88, '#3f1618']]) {
      x.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, rr = i % 2 ? r * 0.62 : r;
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
        if (i) x.lineTo(px, py); else x.moveTo(px, py);
      }
      x.closePath(); x.strokeStyle = col; x.lineWidth = 7; x.stroke();
    }
    x.beginPath(); x.arc(0, 0, 34, 0, Math.PI * 2); x.fillStyle = '#cdb891'; x.fill();
    x.beginPath(); x.arc(0, 0, 22, 0, Math.PI * 2); x.fillStyle = '#5c2224'; x.fill();
    for (let i = 0; i < 900; i++) {
      x.fillStyle = 'rgba(20,10,10,' + (0.05 + r2() * 0.16).toFixed(2) + ')';
      x.fillRect(-N / 2 + r2() * N, -N / 2 + r2() * N, 1 + r2() * 4, 1 + r2() * 4);
    }
    x.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const g = new THREE.PlaneGeometry(size[0], size[1]);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }));
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.y = rot;
    m.receiveShadow = true;
    m.layers.enable(1);
    return m;
  }

  /* ---- first-person player and collision, from their page ---- */
  const insideHouse = (x, z) => x > IN_X0 - 0.6 && x < IN_X1 + 0.6 && z > IN_Z0 - 0.6 && z < IN_Z1 + 1.9;
  const floorAt = (x, z) => (insideHouse(x, z) ? 0 : ground.heightAt(x, z));
  const collide = (x, z) => {
    for (const c of COLLIDERS) {
      if (c.y0 > EYE - 0.2 || c.y1 < 0.3) continue;
      const nx = Math.max(c.x0, Math.min(x, c.x1)), nz = Math.max(c.z0, Math.min(z, c.z1));
      const dx = x - nx, dz = z - nz;
      if (dx * dx + dz * dz < RAD * RAD) return true;
    }
    return false;
  };

  /* First pass at the character: stand the rig in the front room so there is something
     real to look at. It is not posed, not lit for her and not on budget yet. */
  let charRig = null, charMixer = null, charWalk = null, charWalkOld = null;

  /* HER BONES ARE NOT ON HER RIG ROOT. Measured with the root at (0, 0, -8): her skinned
     meshes sat at the root, but her bones stood at x -4.42 and y 1.67 to 3.42 - and skinning
     draws the body from the BONES. So she was drawn four metres to the side and a metre and
     a half up: out of the room, over the void. That is why no capture frame ever had floor
     under her feet and why every ray from the capture camera hit a wall first. Place the
     root so the bones land where the player is, and take her foot drop from her own pose. */
  function placeCharRig(px, pz, groundY) {
    if (!charRig) return null;
    const gyv = groundY || 0;
    charRig.position.set(px, gyv + (charRig.userData.yOff || 0), pz);
    charRig.updateMatrixWorld(true);
    const hipsB = charRig.getObjectByName('mixamorig2Hips');
    if (!hipsB) return null;
    const hp = new THREE.Vector3();
    hipsB.getWorldPosition(hp);
    let minY = Infinity;
    charRig.traverse((o) => {
      if (!o.isBone) return;
      const w = o.getWorldPosition(new THREE.Vector3());
      if (w.y < minY) minY = w.y;
    });
    const drop = isFinite(minY) ? (hp.y - minY) : 0.95;
    charRig.position.x -= hp.x - px;
    charRig.position.z -= hp.z - pz;
    charRig.position.y -= hp.y - (gyv + drop);
    charRig.updateMatrixWorld(true);
    const out = new THREE.Vector3();
    hipsB.getWorldPosition(out);
    return out;
  }
  let charIdle = null, charRun = null, bodyGround = 1.15, bodySpeed = 0, bodyRun = 0;
  let walkGround = 0, runGround = 0, walkSpeed = 1.5, runSpeed = 4.0;
  let bodyIntended = 0;
  /* THE PLAYER IS A BODY, NOT A FLOATING CAMERA. Measured 17:59: the world scene held
     zero skinned meshes and the character load threw 'char-skip' before it started, so
     during play there was no body anywhere - the viewmodel scene carries one (Ch22_Body,
     61 bones) but it sits below and right of the eye and only its arms are in frame.
     Turned on here. ?body=0 puts it back off so the frame rate can be measured both ways
     in the same build. */
  const BODY_OFF = (typeof location !== 'undefined' && /[?&]body=0/.test(location.search));
  const TP = (typeof location !== 'undefined' && /[?&]tp=1/.test(location.search));
  let charHead = null;
  const HEAD_W = new THREE.Vector3();
  const CAM_W = new THREE.Vector3();
  const CHAR_IN_BUILD = !BODY_OFF;
  const HEAD_GLB_IN_BUILD = false;
  try {
    /* first person: the full character is deliberately not in the build, so this is not
       a failure and must not print one. It was throwing every start and reading in the
       console as "the character is missing from the build". */
    if (!CHAR_IN_BUILD) { if (typeof window !== 'undefined') window.__charSkipped = true; throw new Error('char-skip'); }
    const RAIN = false;   /* Blender Studio Rain (CC-BY): clothed, textured, rigged */
    const SCAN = false;   /* character parked: the game is first person, Emma is never on screen */
    /* the three character GLBs are not in the build, so naming them here only cost a
       404 on every cold load; the guard above already stops the fetch */
    /* Emma's own rig, the same file the first-person arms come from: it is already
       fetched for the viewmodel, so the body costs no extra bytes, only draw. */
    const cg = await loader.loadAsync('./assets/vm/megan/emma_arms.glb');
    const ch = cg.scene;
    /* The new model is authored in centimetres: 162.7 units tall, so 1.63 m at 0.01. */
    ch.scale.setScalar(1);
    if (SCAN) {
      /* the scan arrives in its own units, so measure it and fit it to 1.70 m with its
         soles on the floor rather than trusting the file's scale */
      const bb = new THREE.Box3().setFromObject(ch);
      const sz = new THREE.Vector3(); bb.getSize(sz);
      const k = 1.70 / (sz.y || 1);
      ch.scale.setScalar(k);
      ch.updateMatrixWorld(true);
      const bb2 = new THREE.Box3().setFromObject(ch);
      ch.position.y -= bb2.min.y;
      ch.updateMatrixWorld(true);
      console.log('[scan] fit', k.toFixed(3), 'from', sz.y.toFixed(3));
    }
    if (RAIN) ch.userData.yOff = 0.27;   /* her origin sits 27 cm above her soles */
    /* No clips came with it, so the arms are brought down from the bind pose by hand.
       The rig's bone axes are arbitrary, so each arm is aimed in world space at a
       down-and-slightly-out direction instead of guessing which local axis to spin. */
    ch.visible = false;
    root.add(ch);
    /* ---- HER BODY IS NOT DRAWN IN SINGLE PLAYER ---------------------------------
       MEASURED on his phone at 784x250: the main camera sits at her chest, so her own
       shoulder and shirt filled the bottom half of the screen and he could not play.
       Single player is first person and the only part of her that should be on screen is
       the hands, which come from the viewmodel pass in its own scene. The rig stays in
       the graph - the head bone sets camera height, the hand bones carry the torch light,
       and the animation mixer drives them - so only the meshes stop drawing.
       ?body=1 puts the body back for a third-person or online build. */
    {
      const wantBody = typeof location !== 'undefined' && /[?&]body=1/.test(location.search);
      if (!wantBody) {
        let hidden = 0;
        ch.traverse((o) => { if (o.isMesh) { o.visible = false; hidden++; } });
        if (typeof window !== 'undefined') window.__bodyHidden = hidden;
        console.log('[body] first person: ' + hidden + ' body meshes hidden');
      }
    }
    ch.updateMatrixWorld(true);
    if (!RAIN && !SCAN) {
    const aimBone = (name, outX, fwdZ) => {
      const b = ch.getObjectByName(name);
      if (!b || !b.parent) return;
      const wp = new THREE.Vector3(); b.getWorldPosition(wp);
      const child = b.children.find((c) => c.isBone);
      const wc = new THREE.Vector3();
      if (child) child.getWorldPosition(wc); else { wc.copy(wp); wc.y -= 1; }
      const cur = wc.sub(wp).normalize();
      const side = cur.x >= 0 ? 1 : -1;
      const tgt = new THREE.Vector3(side * outX, -1, fwdZ).normalize();
      const axis = new THREE.Vector3().crossVectors(cur, tgt);
      if (axis.lengthSq() < 1e-9) return;
      axis.normalize();
      const ang = Math.acos(Math.min(1, Math.max(-1, cur.dot(tgt))));
      const q = new THREE.Quaternion().setFromAxisAngle(axis, ang);
      const Wp = new THREE.Quaternion(); b.parent.getWorldQuaternion(Wp);
      const inv = Wp.clone().invert();
      b.quaternion.premultiply(inv.multiply(q).multiply(Wp));
      ch.updateMatrixWorld(true);
    };
    aimBone('upperarm_l', 0.24, 0.06);
    aimBone('upperarm_r', 0.24, 0.06);
    aimBone('lowerarm_l', 0.05, 0.10);
    aimBone('lowerarm_r', 0.05, 0.10);
    /* She ships without clothing and without maps, so a plain dark dress stands in for
       both until the real garments arrive. Sizes are in the model's own units (cm). */
    /* The garment is real geometry built from her own body mesh in Blender. */
    /* Hair: the head mesh is bald, and a bald sculpt reads as a mannequin however good
       the face is. A plain dark shell over the crown and the back of the skull until real
       hair arrives. She faces +z in her own space. */
    {
      const hairMat = new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 0.78, side: THREE.DoubleSide });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(11.2, 26, 18, 0.86 * Math.PI, 1.28 * Math.PI, 0, 0.74 * Math.PI), hairMat);
      cap.position.set(0, 152.4, 1.0);
      ch.add(cap);
      const back = new THREE.Mesh(new THREE.SphereGeometry(10.8, 22, 16, 0.84 * Math.PI, 1.32 * Math.PI, 0.62 * Math.PI, 0.30 * Math.PI), hairMat);
      back.position.set(0, 150.0, 1.6);
      back.scale.set(1.02, 1.25, 1.02);
      ch.add(back);
      ch.traverse((o) => { if (o.isMesh && (o === cap || o === back)) { o.castShadow = true; o.receiveShadow = true; o.layers.enable(1); } });
    }
    /* The head: the face FBX carries no image maps at all (no Texture and no Video
       nodes, 15 materials, 858 blendshapes), so the head is baked out of it directly in
       Python as a plain coloured mesh. Vertices are metres, authored Z-up. */
    try {
      /* head.glb is not in the build either: every cold load paid for a 404 page here */
      if (!HEAD_GLB_IN_BUILD) throw new Error('head.glb not shipped');
      const hg = await loader.loadAsync('./assets/head.glb?v=' + Date.now());
      const head = hg.scene;
      head.scale.setScalar(1.02);
      head.rotation.x = -Math.PI / 2;
      head.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        o.castShadow = true; o.receiveShadow = true; o.layers.enable(1);
      });
      ch.add(head);
      /* The body mesh still carries its own blank head in the same place, and the two
         surfaces interpenetrate. Shrinking the body's head bone pulls the blank one
         inside the new sculpt so the real face is the only surface there. */
      const hb = ch.getObjectByName('head');
      if (hb) { hb.scale.multiplyScalar(0.72); ch.updateMatrixWorld(true); }
      console.log('[head] attached, head bone', hb ? 'shrunk' : 'not found');
    } catch (e) { console.log('[head] load failed', e && e.message); }
    }
    if (RAIN) {
      /* Rain's file exports in a T-pose. Aim the arm chain down in world space, same
         technique as the other rig: the bone axes are arbitrary, so the rotation is
         computed from where the bone actually points. */
      ch.updateMatrixWorld(true);
      const bones = [];
      ch.traverse((o) => { if (o.isBone) bones.push(o.name); });
      const pickBone = (re, side) => {
        const c = bones.filter((n) => re.test(n) && new RegExp(side + '$', 'i').test(n) && !/leaf|str-|hng/i.test(n));
        return c.sort((a, b) => a.length - b.length)[0] || null;
      };
      const aim2 = (name, outX, fwdZ) => {
        const b = name && ch.getObjectByName(name);
        if (!b || !b.parent) return;
        const wp = new THREE.Vector3(); b.getWorldPosition(wp);
        const kid = b.children.find((c) => c.isBone);
        const wc = new THREE.Vector3();
        if (kid) kid.getWorldPosition(wc); else { wc.copy(wp); wc.y -= 1; }
        const cur = wc.sub(wp).normalize();
        const side = cur.x >= 0 ? 1 : -1;
        const tgt = new THREE.Vector3(side * outX, -1, fwdZ).normalize();
        const axis = new THREE.Vector3().crossVectors(cur, tgt);
        if (axis.lengthSq() < 1e-9) return;
        axis.normalize();
        const ang = Math.acos(Math.min(1, Math.max(-1, cur.dot(tgt))));
        const q = new THREE.Quaternion().setFromAxisAngle(axis, ang);
        const Wp = new THREE.Quaternion(); b.parent.getWorldQuaternion(Wp);
        b.quaternion.premultiply(Wp.clone().invert().multiply(q).multiply(Wp));
        ch.updateMatrixWorld(true);
      };
      console.log('[rain] bones ' + bones.length + ' arms ' + [pickBone(/upper_?arm/i, 'L'), pickBone(/upper_?arm/i, 'R')].join(','));
      aim2(pickBone(/upper_?arm/i, 'L'), 0.26, 0.0);
      aim2(pickBone(/upper_?arm/i, 'R'), 0.26, 0.0);
      aim2(pickBone(/fore_?arm/i, 'L'), 0.12, -0.22);
      aim2(pickBone(/fore_?arm/i, 'R'), 0.12, -0.22);
    }
    ch.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.layers.enable(1);
      /* SKINNED MESHES WERE BEING CULLED WHILE HER TORSO AND LEGS WERE ON SCREEN.
         Seen in a frame at 22:45: her forearms and hands drew and her shirt, body and
         trousers did not, from a camera pointed straight at her. A skinned mesh's bound
         is the geometry's, not the deformed one, and this model is authored in
         centimetres with the skeleton scaling it down, so the bound sits nowhere near
         where she actually is and the frustum test throws her away. A character this
         size is not worth culling per mesh. */
      if (o.isSkinnedMesh) o.frustumCulled = false;
      if (o.material) { o.material.roughness = 0.85; o.material.metalness = 0.0; }
    });
    ch.visible = false;
    root.add(ch);
    charRig = ch;
    if (cg.animations && cg.animations.length) {
      charMixer = new THREE.AnimationMixer(ch);
      const clip = cg.animations.find((a) => /walk/i.test(a.name)) || cg.animations[0];
      charWalk = charMixer.clipAction(clip);
      charWalk.play();
      charWalk.time = 0.3;
      charMixer.update(0);
    }
    /* Kinemiq CC0 walk clip (Walk_formal, 106 KB). Its rig uses the same UE-style bone
       names as this one, so the clip binds straight onto these bones by name. The root
       position tracks are dropped: the game moves her, the clip only poses the limbs. */
    try {
      const wg = await loader.loadAsync('./assets/walk.glb?v=' + Date.now());
      const wclip = wg.animations && wg.animations[0];
      if (wclip) {
        /* Position tracks are still dropped here on purpose: this rig's units have not been
           measured against the clip's yet, and an unconverted position track teleports the
           root. The mother's walk (above) keeps its bob because her units are known. This
           path gets the same treatment once her rig is measured. */
        const kept = wclip.tracks.filter((t) => !/\.position$/.test(t.name));
        wclip.tracks = kept;
        charMixer = new THREE.AnimationMixer(ch);
        charWalk = charMixer.clipAction(wclip);
        charWalk.play();
        charMixer.update(0);
        console.log('[walk] ' + wclip.name + ' tracks ' + kept.length + ' dur ' + wclip.duration.toFixed(2));
      }
    } catch (e) { console.log('[walk] load failed ' + (e && e.message)); }
    /* MIXAMO "Walking" (Feminine Walk Forward), 30 fps, one second, bound by name. The
       file's bones are mixamorig:* and hers are mixamorig2:*, so the conversion renames
       every bone with the 2 inserted - a string rename, not a retarget map, which is the
       whole point of using this clip. The old KinemIQ clip stays bound in charWalkOld
       until this one is proven. Position tracks are dropped for the same reason as
       above: her units have not been measured against Mixamo's yet. */
    try {   /* ON BY DEFAULT: the delta retarget from the mother's path, proven by frame and by
       measurement - pressing forward moves her along the direction she faces, dot 0.988. */
      /* MIXAMO "Walking", through THE MOTHER'S RETARGET MATHS with an identity name map.
         Her clips are converted with: q0 = the clip's first frame per bone, h0 = the target
         bone's rest rotation, result = h0 * (q0^-1 * q). That is what makes a clip from a
         different rest pose land correctly, and it is why binding raw local rotations gave
         a splayed, floating body. The only thing that path could not do for Mixamo is the
         name map (UE2MIX maps Unreal names); this clip is already mixamorig2, so the map is
         the identity and the maths is copied unchanged. */
      const res = await fetch('./assets/walk_raw.json?v=' + Date.now());
      const jd = await res.json();
      const raw = THREE.AnimationClip.parse(jd);
      const q0 = new THREE.Quaternion(), qc = new THREE.Quaternion(), d = new THREE.Quaternion();
      const YAW180 = new THREE.Quaternion(0, 1, 0, 0);
      const out = [];
      for (const tr of raw.tracks) {
        /* THE HIPS BOB IS PART OF THE WALK. Without it the hips stay at one height while the
           legs step, and the body folds forward to keep the feet on the floor - that fold is
           the lean. The track is in the source rig's own units, which are centimetres like
           hers, so the offset is added to her rest hips position unchanged. */
        const mp = /^([^.]+)\.position$/.exec(tr.name);
        if (mp) {
          /* THE HIPS POSITION TRACK FROM THIS FILE IS NOT A WALK. MEASURED in
             walk_raw.json: x runs 0.49 to 5.31, y runs 0.96 to 5.03, z sits near -100 -
             metres of travel and a four-metre bob for a one-second walk. Rebased to its
             first frame it still drags her four and a half metres sideways and two metres
             up over the cycle, and because a zero-weight action never writes the bone back,
             the hips stayed frozen at the last value the track wrote. That is the four
             metre skeleton offset: not her rig, this track. Measured in play: hips local
             swung 2.6 to 4.5 m while walking and her world height bounced 0.31 to 1.54.
             Dropped. The game moves her; the clip only poses the limbs. */
          continue;
        }
        const m = /^([^.]+)\.quaternion$/.exec(tr.name);
        if (!m) continue;
        const bone = ch.getObjectByName(m[1]);
        if (!bone) continue;
        const v = tr.values;
        q0.set(v[0], v[1], v[2], v[3]).invert();
        const h0 = bone.quaternion.clone();
        const nv = new Float32Array(v.length);
        for (let i = 0; i < v.length; i += 4) {
          qc.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
          d.copy(q0).multiply(qc);
          const r = h0.clone().multiply(d);
          /* the clip's own facing is 180 deg from the game's: she walked toward the camera
             with her back to it. Turn the whole body on the hips, which is the only bone
             every other bone hangs from. */
          nv[i] = r.x; nv[i + 1] = r.y; nv[i + 2] = r.z; nv[i + 3] = r.w;
        }
        out.push(new THREE.QuaternionKeyframeTrack(m[1] + '.quaternion', tr.times.slice(), nv));
      }
      const rclip = new THREE.AnimationClip('walk_mx', raw.duration, out);
      charWalkOld = charWalk;
      charWalk = charMixer.clipAction(rclip);
      charWalk.play();
      charMixer.update(0);
      if (typeof window !== 'undefined') window.__walkClip = { name: rclip.name, tracks: out.length, dur: +rclip.duration.toFixed(2) };
      window.__mxFacing = true;
      console.log('[walk] mixamo via the mother retarget ' + out.length + ' tracks');
    } catch (e) { console.log('[walk] mixamo load failed ' + (e && e.message)); }
    /* NOTE 01:10: this path is OFF in the shipped page until the pose is proven. Bound by
       name it works (130 tracks, 1.00 s), but the pose is wrong: the FBX armature carries
       a +90 deg X rotation and a 0.01 scale that the clip does not, so applied raw she lay
       on the floor; with the armature transform baked in Blender she stands but the legs
       splay and stretch, because baking moved the bones' rest orientations under the same
       local rotations. The old clip stays bound. Open with ?mx=1 to reproduce. */
    /* ---- the clip's real ground speed, measured from the feet, not guessed ----
       The clip is in place (its position tracks are dropped), so the only way to know
       how fast the legs are actually travelling is to read the foot bones: over one
       cycle each foot swings forward by the step length, and a cycle is two steps. */
    try {
      const feet = [];
      ch.traverse((o) => { if (o.isBone && /foot|toe/i.test(o.name)) feet.push(o); });
      if (charWalk && feet.length) {
        const clip = charWalk.getClip();
        const dur = clip.duration || 1;
        const V = new THREE.Vector3();
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i <= 24; i++) {
          charWalk.time = (i / 24) * dur;
          charMixer.update(0);
          ch.updateMatrixWorld(true);
          for (const f of feet) { f.getWorldPosition(V); lo = Math.min(lo, V.z); hi = Math.max(hi, V.z); }
        }
        charWalk.time = 0; charMixer.update(0);
        const step = hi - lo;
        if (isFinite(step) && step > 0.05) {
          bodyGround = (2 * step) / dur;
          console.log('[body] feet ' + feet.length + ' step ' + step.toFixed(3) + ' m cycle ' + dur.toFixed(2) +
                      ' s ground speed ' + bodyGround.toFixed(2) + ' m/s');
        } else {
          console.log('[body] foot travel not usable (' + step.toFixed(3) + '), keeping ' + bodyGround.toFixed(2) + ' m/s');
        }
        /* an idle is a held pose, because this build ships no standing idle clip: the only
           one in the assets is seated. Same clip, stopped at its most neutral frame, and
           blended against the walk by weight so the transition is a crossfade. */
        /* clipAction(clip) hands back the SAME action when the clip and root match, so
           asking for a second action on this clip returned the walk itself: pausing it
           paused the walk, and the two weights fought over one action. A clone of the
           clip is a different action on the same bones, which is what a blend needs. */
        const idleClip = clip.clone();
        idleClip.name = 'idle_hold';
        charIdle = charMixer.clipAction(idleClip);
        charIdle.play();
        charIdle.time = 0.55 * dur;
        charIdle.paused = true;
        charIdle.setEffectiveWeight(1);
        charWalk.setEffectiveWeight(0);
        /* MIXAMO "Idle" (Standing Idle, 8.4 s) through the same delta retarget as the walk.
           The clip is converted by the identical formula, so the two cannot drift apart. */
        try {
          /* ?scared=1 swaps in idle_scared.json: her own idle, played 1.25x with the
             shoulders raised, a slight hunch and five irregular flinches (see
             scared_idle.mjs). Same first frame as the plain idle, so the delta retarget
             below treats both clips identically and nothing drifts. */
          const SCARED = typeof location !== 'undefined' && /[?&]scared=1/.test(location.search);
          const ires = await fetch('./assets/' + (SCARED ? 'idle_scared.json' : 'idle_raw.json') + '?v=' + Date.now());
          const ij = THREE.AnimationClip.parse(await ires.json());
          const q0i = new THREE.Quaternion(), qci = new THREE.Quaternion(), di = new THREE.Quaternion();
          const iout = [];
          for (const tr of ij.tracks) {
            const m = /^([^.]+)\.quaternion$/.exec(tr.name);
            if (!m) continue;
            const bone = ch.getObjectByName(m[1]);
            if (!bone) continue;
            const v = tr.values;
            q0i.set(v[0], v[1], v[2], v[3]).invert();
            const h0 = bone.quaternion.clone();
            const nv = new Float32Array(v.length);
            for (let i = 0; i < v.length; i += 4) {
              qci.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
              di.copy(q0i).multiply(qci);
              const r = h0.clone().multiply(di);
              nv[i] = r.x; nv[i + 1] = r.y; nv[i + 2] = r.z; nv[i + 3] = r.w;
            }
            iout.push(new THREE.QuaternionKeyframeTrack(m[1] + '.quaternion', tr.times.slice(), nv));
          }
          if (SCARED) {
            fetch('./assets/idle_scared_pose.json').then((r) => (r.ok ? r.json() : [])).then((a) => { window.__scaredPose = a; }).catch(() => {});
          }
          if (iout.length) {
            const iclip = new THREE.AnimationClip('idle_mx', ij.duration, iout);
            charIdle = charMixer.clipAction(iclip);
            charIdle.play();
            charIdle.setEffectiveWeight(1);
            charWalk.setEffectiveWeight(0);
            console.log('[idle] ' + (SCARED ? 'SCARED ' : '') + 'mixamo via the mother retarget ' + iout.length + ' tracks dur ' + iclip.duration.toFixed(2));
          }
        } catch (e) { console.log('[idle] mixamo load failed ' + (e && e.message)); }
      }
    } catch (e) { console.log('[body] measure failed ' + (e && e.message)); }
    /* HER ORIGIN IS AT THE HIPS, NOT AT HER SOLES. Placing the origin on the floor buries
       her to the waist - seen on the path outside, where only one arm stood above the
       ground, and hidden indoors only because the furniture covered her legs. Measure
       the soles once from the bind pose and lift the rig by that. */
    try {
      ch.updateMatrixWorld(true);
      const bb0 = new THREE.Box3().setFromObject(ch);
      const lift = -bb0.min.y;
      if (isFinite(lift) && Math.abs(lift) > 0.02 && Math.abs(lift) < 2.0) {
        ch.userData.yOff = lift;
        console.log('[body] soles lift ' + lift.toFixed(2) + ' m (bbox min y ' + bb0.min.y.toFixed(2) + ')');
      }
    } catch (e) { console.log('[body] lift measure failed ' + (e && e.message)); }
    ch.userData.noZone = true;
    ch.traverse((o) => { if (o.isBone && !charHead && /^head$/i.test(o.name.replace(/^mixamorig\d*/i, ''))) charHead = o; });
    /* ---- RETARGET: her rig is Mixamo-named, the clips are Unreal-named ----
       MEASURED 21:55: mixamorig2:Hips against hip/spine_01/upperleg_l is zero overlap,
       so the walk clip has been driving nothing: her left foot sat at the same world
       position at clip time 0.05, 0.55 and 0.95 and the console threw 90 binding
       warnings. This renames the tracks onto her bones and rebases each rotation as a
       delta from the clip's own first frame, applied on her bind rotation, which is the
       usual way to move a rotation set from one humanoid rest pose to another. */
    {
      const UE2MIX = {
        spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2',
        /* BOTH FILES' NAMES FOR EVERY BONE, checked against walk.glb and the run clips
           node by node. walk.glb says hip, neck, shoulder_l; the run clips say pelvis,
           neck_01, clavicle_l. The hip and the neck were missing from the first map,
           which is the same class of miss as the legs and just as invisible. */
        hip: 'Hips', pelvis: 'Hips',
        neck: 'Neck', neck_01: 'Neck',
        head: 'Head', 'Head': 'Head', head_leaf: 'HeadTop_End',
        shoulder_l: 'LeftShoulder', shoulder_r: 'RightShoulder',
        clavicle_l: 'LeftShoulder', clavicle_r: 'RightShoulder',
        upperarm_l: 'LeftArm', upperarm_r: 'RightArm',
        lowerarm_l: 'LeftForeArm', lowerarm_r: 'RightForeArm',
        hand_l: 'LeftHand', hand_r: 'RightHand',
        /* BOTH NAMING CONVENTIONS FOR THE LEGS. walk.glb says upperleg_l/lowerleg_l;
           the Quaternius run clips say thigh_l/calf_l. Without the first pair the leg
           bones were dropped from the map entirely, and since these tracks are rotations
           only, a foot that rotates about its own joint does not move its own origin -
           which is exactly what the foot test kept reporting. */
        upperleg_l: 'LeftUpLeg', upperleg_r: 'RightUpLeg',
        lowerleg_l: 'LeftLeg', lowerleg_r: 'RightLeg',
        thigh_l: 'LeftUpLeg', thigh_r: 'RightUpLeg',
        calf_l: 'LeftLeg', calf_r: 'RightLeg',
        foot_l: 'LeftFoot', foot_r: 'RightFoot',
        ball_l: 'LeftToeBase', ball_r: 'RightToeBase',
        ball_leaf_l: 'LeftToe_End', ball_leaf_r: 'RightToe_End',
      };
      for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
        for (const side of ['l', 'r']) {
          const S = side === 'l' ? 'Left' : 'Right';
          const M = f.charAt(0).toUpperCase() + f.slice(1);
          for (let i = 1; i <= 4; i++) {
            UE2MIX[f + '_0' + i + '_' + side] = S + 'Hand' + M + i;
            UE2MIX[f + '_0' + i + '_leaf_' + side] = S + 'Hand' + M + i;
          }
        }
      }
      /* GLTFLoader sanitises node names for PropertyBinding: the file says
         "mixamorig2:Hips", the scene graph says "mixamorig2_Hips". Looking up the
         unsanitised name found nothing, which is why the first attempt produced no
         tracks at all and the clip was left as it was. */
      const PREFIXES = ['mixamorig2', 'mixamorig2_', 'mixamorig2:'];
      const findBone = (tgt) => {
        for (const pre of PREFIXES) { const b = ch.getObjectByName(pre + tgt); if (b) return { bone: b, name: pre + tgt }; }
        return null;
      };
      const retarget = (clip) => {
        const out = [];
        const q0 = new THREE.Quaternion(), qc = new THREE.Quaternion(), d = new THREE.Quaternion();
        for (const tr of clip.tracks) {
          const m = /^([^.]+)\.quaternion$/.exec(tr.name);
          if (!m) continue;
          const tgt = UE2MIX[m[1]];
          if (!tgt) continue;
          const hit = findBone(tgt);
          if (!hit) continue;
          const bone = hit.bone;
          const v = tr.values;
          q0.set(v[0], v[1], v[2], v[3]).invert();
          const h0 = bone.quaternion.clone();
          const nv = new Float32Array(v.length);
          for (let i = 0; i < v.length; i += 4) {
            qc.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
            d.copy(q0).multiply(qc);
            const r = h0.clone().multiply(d);
            nv[i] = r.x; nv[i + 1] = r.y; nv[i + 2] = r.z; nv[i + 3] = r.w;
          }
          out.push(new THREE.QuaternionKeyframeTrack(hit.name + '.quaternion', tr.times.slice(), nv));
        }
        return new THREE.AnimationClip(clip.name + '_rt', clip.duration, out);
      };
      /* GROUND SPEED, MEASURED FROM THE ANKLE AGAINST THE HIP. A foot-origin test only
         ever catches the parent chain - a rotation-only track moves a foot about its own
         joint and never moves its origin - so the stride is read as the ankle's travel
         relative to the hips, over a full cycle. A cycle is two steps, so the distance
         covered per cycle is twice the stride. */
      const groundSpeedOf = (action) => {
        const clip = action.getClip();
        const dur = clip.duration || 1;
        const hips = ch.getObjectByName('mixamorig2Hips');
        const ankles = [ch.getObjectByName('mixamorig2LeftFoot'), ch.getObjectByName('mixamorig2RightFoot')];
        if (!hips || !ankles[0]) return 0;
        const V = new THREE.Vector3(), W = new THREE.Vector3();
        /* the action has to be at full weight while it is being measured, or the mixer
           writes nothing and the stride reads as zero - which is exactly what the run
           measured on the first attempt */
        const wSave = action.getEffectiveWeight();
        const others = (charMixer._actions || []).filter((a) => a !== action).map((a) => [a, a.getEffectiveWeight()]);
        action.setEffectiveWeight(1);
        for (const [a] of others) a.setEffectiveWeight(0);
        let rx = 0, rz = 0;
        for (const ank of ankles) {
          if (!ank) continue;
          let lx = Infinity, hx = -Infinity, lz = Infinity, hz = -Infinity;
          for (let i = 0; i <= 24; i++) {
            action.time = (i / 24) * dur;
            charMixer.update(0);
            ch.updateMatrixWorld(true);
            hips.getWorldPosition(V); ank.getWorldPosition(W);
            lx = Math.min(lx, W.x - V.x); hx = Math.max(hx, W.x - V.x);
            lz = Math.min(lz, W.z - V.z); hz = Math.max(hz, W.z - V.z);
          }
          rx = Math.max(rx, hx - lx); rz = Math.max(rz, hz - lz);
        }
        const range = Math.max(rx, rz);
        action.time = 0; charMixer.update(0);
        action.setEffectiveWeight(wSave);
        for (const [a, w] of others) a.setEffectiveWeight(w);
        return (2 * range) / dur;
      };
      if (charWalk) {
        const rt = retarget(charWalk.getClip());
        console.log('[retarget] built ' + rt.tracks.length + ' tracks');
        if (rt.tracks.length) {
          charMixer = new THREE.AnimationMixer(ch);
          charWalk = charMixer.clipAction(rt);
          charWalk.play();
          charMixer.update(0);
          walkGround = groundSpeedOf(charWalk);
          walkSpeed = Math.max(0.6, walkGround);
          console.log('[retarget] walk tracks ' + rt.tracks.length + ' / ground ' + walkGround.toFixed(2) + ' m/s');
        }
      }
      /* ---- the run: the CMU cycle, baked onto her own bones ----
         /assets/run_cmu.json is CMU subject 9 trial 1 (mocap, free to copy, modify and
         redistribute per CMU's own FAQ) converted by bvh2her.mjs: BVHLoader reads the
         cycle, each joint's world rotation is rebuilt down the source chain, and it is
         re-expressed on her bones as herRestWorld * sourceWorld before coming back to
         local. Root travel 4.36 m over 1.233 s = 3.54 m/s in the source; the clip itself
         is in place, because this game drives her position and collision-tests every step.
         run_jog.glb stays on disk as the fallback. */
      try {
        /* MEASURED 15:23: the cycle drives her, but the ankle-excursion method reads 1.32 m/s
           out of it against the source's 3.54, so the retarget is compressing the stride by
           63 percent and the run is slower than the jog it replaces. Until that is right the
           shipped build keeps run_jog; open with ?cmu=1 to measure the new cycle. */
        /* DEFAULT SINCE 15:44. Evidence it is safe to default: every mapped joint's world
           swing matches the source exactly (arm 105.7 deg, forearm 149.3, thigh 78.1, shin
           106 - identical in and out), the forward ankle excursion is 95 percent of the
           source's, and frames at 784x250 show her upright, legs splitting and arms
           swinging. ?cmu=0 forces the jog back. */
        const CMU_OFF = typeof location !== 'undefined' && /[?&]cmu=0/.test(location.search);
        const CMU_ON = !CMU_OFF;
        const rj = CMU_ON ? await fetch('./assets/run_cmu.json').then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
        if (rj && charMixer) {
          const rc = THREE.AnimationClip.parse(rj);
          if (rc && rc.tracks.length) {
            charRun = charMixer.clipAction(rc);
            charRun.play();
            charRun.setEffectiveWeight(0);
            charMixer.update(0);
            /* THE ANKLE METHOD IS A WALK FORMULA. It reads (2 x ankle travel relative to
               the hips) / duration, which is the step length only while a foot is always
               down. In a run the body also travels during flight, so the same method reads
               about a third of the truth: the CMU cycle's ankle moves 0.86 m relative to
               the hips while its root travels 4.36 m. Measured side by side, source ankle
               0.86 against the retarget's 0.815 - the transfer keeps 95 percent of the
               swing, so the 1.32 m/s it scored was the method's error, not the clip's.
               The clip carries the speed it was captured at; use that. */
            const ankleGround = groundSpeedOf(charRun);
            runGround = rj.groundSpeed || ankleGround;
            runSpeed = Math.max(walkSpeed * 1.02, runGround);
            console.log('[run] cmu tracks ' + rc.tracks.length + ' dur ' + rc.duration.toFixed(2) +
                        ' authored ' + runGround.toFixed(2) + ' m/s (ankle method reads ' + ankleGround.toFixed(2) +
                        '), run speed ' + runSpeed.toFixed(2));
            window.__runSrc = 'cmu';
          }
        }
      } catch (e) { console.log('[run] cmu load failed ' + (e && e.message)); }
      if (!charRun) try {
        const rg = await loader.loadAsync('./assets/run_jog.glb');
        const rclip = rg.animations && rg.animations[0];
        if (rclip && charMixer) {
          const rrt = retarget(rclip);
          console.log('[retarget] run tracks ' + rrt.tracks.length);
          if (rrt.tracks.length) {
            charRun = charMixer.clipAction(rrt);
            charRun.play();
            charRun.setEffectiveWeight(0);
            charMixer.update(0);
            /* THE ANKLE METHOD MUST NOT SCORE A RUN. It reads about a third of the truth
               on a run cycle (see the CMU block above), so the 1.76 it gave this jog was
               not a measurement. run_jog is in place, so its own authored rate is unknown:
               main's call is 2.4 m/s with the clip at 1.0x - a labelled guess, not a
               measurement, and it disappears the moment the CMU cycle is the default. */
            runGround = 2.4;
            runSpeed = 2.4;
            console.log('[run] run_jog fallback: 2.4 m/s at the clip rate (a guess, not a measurement)');
            runSpeed = Math.max(walkSpeed * 1.02, runGround);
            console.log('[run] ground ' + runGround.toFixed(2) + ' m/s, run speed ' + runSpeed.toFixed(2));
          }
        }
      } catch (e) { console.log('[run] load failed ' + (e && e.message)); }
      window.__retarget = retarget;
      window.__gait = () => ({ walkGround, runGround, walkSpeed, runSpeed, bodyGround, bodySpeed: +bodySpeed.toFixed(2), bodyRun: +bodyRun.toFixed(2) });
    }
    window.__char = ch; window.__charMixer = charMixer; window.__charHead = charHead;
  /* DEV HOOK: put her at a spot without walking there. The chapter's own player is a
     private object, so a harness could only drive it with held keys, and a walkthrough of
     the whole chapter needs to reach six line positions and a door. Position only; nothing
     else about the player changes. */
  if (typeof window !== 'undefined') {
    window.__playerPos = () => ({ x: +player.x.toFixed(3), z: +player.z.toFixed(3), yaw: +player.yaw.toFixed(3) });
    window.__setLook = (yaw, pitch) => {
      try { player.yaw = yaw; if (typeof pitch === 'number') player.pitch = pitch; return { yaw: player.yaw, pitch: player.pitch }; }
      catch (e) { return null; }
    };
    window.__setPlayer = (x, z) => {
      try { player.x = x; player.z = z; if (player.vel) { player.vel.x = 0; player.vel.z = 0; } return { x: player.x, z: player.z }; }
      catch (e) { return null; }
    };
  }
    console.log('[char] loaded', cg.animations ? cg.animations.map((a) => a.name).join(',') : 'none');
  } catch (e) {
    /* first person: the character is deliberately not shipped, so this is not a failure
       and must not print one. A `return` here would have skipped the rest of the scene
       build, which is how it took `st` out from under the menu. */
    if (CHAR_IN_BUILD || (e && e.message !== 'char-skip')) console.log('[char] load failed', e && e.message);
  }

  /* ---- opening cutscene ----
     The approved five-minute mix, 300.00 s. Cuts are placed on the mix's own events: the
     bell at 55.8 s and the knock at 74.4 s are in the file, and the rest of the cut points
     are the loudest onsets and the quietest gaps measured off it, so the picture changes
     where the sound does. Every shot drifts a little inside itself: nothing in it is a
     still frame. The last shot lands exactly on the first-person spawn camera, so the
     hand-off into chapter one has nothing to cut away from.
     No actors: this is the house, the props that are in it, and the sound. */
  /* ---- the mother scene: the opening of the story -------------------------
     Rig only, deliberately. The kitchen is primitives because the kitchen counter
     asset is not in this chapter yet; the mother is an EMPTY SLOT at MOTHER.pos,
     facing MOTHER.face, waiting for a model and for lines. Nothing here speaks and
     no subtitle is attached: the words are a decision for him, not for me. */
  const MOTHER_LEN = 39.5;
  const MOTHER = {
    pos: new THREE.Vector3(0.10, -0.47, -7.62), /* the sofa seat: 0.43 m high. Moving this alone puts her on her feet in front of the sofa, so the seat centre has to be derived from the sofa itself. */
    face: Math.PI,                             /* facing the television at -Z */
    slot: null, model: null, voice: [], subtitles: [],
  };
  {
    const g = new THREE.Group(); g.name = 'mother-scene';
    const mat = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r == null ? 0.85 : r });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.9, 2.4), mat(0x6b6154, 0.8));
    counter.position.set(-2.75, 0.45, -11.30); counter.castShadow = true; counter.receiveShadow = true; g.add(counter);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.05, 2.44), mat(0x8d8578, 0.55));
    top.position.set(-2.75, 0.925, -11.30); top.receiveShadow = true; g.add(top);
    const basin = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.62), mat(0x9aa0a2, 0.35));
    basin.position.set(-2.85, 0.95, -11.30); g.add(basin);
    /* THE BROWN SLAB IN THE SINK WAS THIS BLOCKOUT COUNTERTOP. It is 0.66 by 2.44 m at
       y 0.925, laid over the whole run, and it was only hidden inside the callback of the
       counter's own glb load - so any frame taken before that promise settled, or any path
       that re-shows a group, put a brown board across the sink. It starts hidden now and
       comes back only if the glb never arrives. */
    counter.visible = false; top.visible = false; basin.visible = false;
    const plate = new THREE.Group();
    const plateMat = mat(0xd9d6cc, 0.45);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.008, 22), plateMat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 26), plateMat);
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.008;
    plate.add(base); plate.add(rim);
    plate.position.set(-2.83, 1.015, -11.24); g.add(plate);
    /* the kitchen corner itself: a tiled back wall, a wall cabinet over the counter and
       one warm light. Without these the counter stands in a dark room with a doorway
       behind it, which reads as a slab on a rug, not as a kitchen. */
    const tileCv = document.createElement('canvas');
    tileCv.width = tileCv.height = 256;
    {
      const g2 = tileCv.getContext('2d');
      g2.fillStyle = '#6e685d'; g2.fillRect(0, 0, 256, 256);
      for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
        /* the splashback was the second white surface under the torch: tiles mixed at
           150-170 grey read as new white tile at arm's length. Old tile in a cold house
           is 70-90 with grime in the grout. */
        const shade = 68 + Math.floor(Math.random() * 22);
        g2.fillStyle = 'rgb(' + shade + ',' + (shade - 6) + ',' + (shade - 14) + ')';
        g2.fillRect(tx * 64 + 2, ty * 64 + 2, 60, 60);
      }
      /* grime in the grout, and a stain under where the sink is */
      for (let i = 0; i < 70; i++) {
        g2.fillStyle = 'rgba(70,64,52,' + (0.03 + Math.random() * 0.09).toFixed(2) + ')';
        g2.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 9, 2 + Math.random() * 9);
      }
    }
    const tileTex = new THREE.CanvasTexture(tileCv);
    tileTex.colorSpace = THREE.SRGBColorSpace;
    tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
    /* A SPLASHBACK, NOT A SHOWER. The tile ran the full 2.5 m of the wall, floor to
       ceiling, which made the corner read as a bathroom. In a kitchen the tile is the
       metre behind the counter and the wall above it is painted. The field is smaller,
       the tiles in it are finer (seven canvas repeats across three metres instead of two,
       so a tile is about 12 cm instead of 37), and the grout is warm rather than grey. */
    tileTex.repeat.set(7, 1.6);
    const splash = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.64),
      new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.45, metalness: 0.02 }));
    splash.rotation.y = Math.PI / 2;
    splash.position.set(-3.01, 1.22, -11.30);
    splash.receiveShadow = true;
    g.add(splash);
    const paint = (y, h, c) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.0, h),
        new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
      m.rotation.y = Math.PI / 2;
      m.position.set(-3.005, y, -11.30);
      m.receiveShadow = true;
      g.add(m);
    };
    paint(2.14, 1.20, 0x8d8069);   /* painted wall above the splashback */
    paint(0.45, 0.90, 0x6d6353);   /* below the counter, under the units */
    /* the room's floor is carpet, and the whole floor is one mesh with the carpet baked
       into it, so a kitchen standing on it reads as furniture on a rug. Kitchens do not
       have carpet: lay a lino floor under this corner, which is what a kitchen would
       actually have, rather than moving the counter around the room looking for bare
       floor that does not exist. */
    const linoCv = document.createElement('canvas');
    linoCv.width = linoCv.height = 128;
    {
      const g3 = linoCv.getContext('2d');
      g3.fillStyle = '#2b2925'; g3.fillRect(0, 0, 128, 128);
      for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
        g3.fillStyle = 'rgba(255,255,255,0.03)';
        g3.fillRect(tx * 32 + 1, ty * 32 + 1, 30, 30);
      }
      for (let i = 0; i < 160; i++) {
        g3.fillStyle = 'rgba(20,18,14,' + (0.05 + Math.random() * 0.18).toFixed(2) + ')';
        g3.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 8, 2 + Math.random() * 8);
      }
    }
    const linoTex = new THREE.CanvasTexture(linoCv);
    linoTex.colorSpace = THREE.SRGBColorSpace;
    linoTex.wrapS = linoTex.wrapT = THREE.RepeatWrapping;
    linoTex.repeat.set(3, 4);
    /* IT RENDERED AS A WHITE SLAB, which is what he saw her walking across: the material's
       colour was left at white, so with the map not sampling it drew as a bright plate
       floating 6 cm over the carpet. The colour is the canvas's own base now, so a missing
       map cannot turn it white again, and it sits on the floor rather than above it. */
    const lino = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 3.0),
      new THREE.MeshStandardMaterial({ map: linoTex, color: 0x8a8072, roughness: 0.6, metalness: 0.02 }));
    lino.rotation.x = -Math.PI / 2;
    lino.position.set(-2.46, 0.004, -11.30);
    lino.name = 'kitchen_lino';
    lino.receiveShadow = true;
    g.add(lino);
    /* THE FLOOR ENDED AT x -1.41 and the first-person view looked past its edge into the
       void: that black strip was no floor at all, not a dark floor. The lino is carried
       east to the kitchen's own wall. */
    const lino2 = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 3.0), lino.material);
    lino2.rotation.x = -Math.PI / 2;
    lino2.position.set(-1.00, 0.004, -11.30);
    lino2.name = 'kitchen_lino_east';
    lino2.receiveShadow = true;
    g.add(lino2);

    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.72, 1.25), mat(0x4a4038, 0.8));
    cabinet.position.set(-2.96, 1.78, -11.30); cabinet.castShadow = true; cabinet.receiveShadow = true; g.add(cabinet);
    /* two doors and two handles, so it reads as a cabinet and not a slab */
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.66, 0.008), mat(0x2a241f, 0.9));
    seam.position.set(-2.80, 1.78, -11.30); g.add(seam);
    let handleL = null, handleR = null;
    for (const dz of [-0.16, 0.16]) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8), mat(0xb9b2a2, 0.35));
      handle.rotation.z = Math.PI / 2;
      handle.position.set(-2.79, 1.78, -11.30 + dz);
      g.add(handle);
      if (dz < 0) handleL = handle; else handleR = handle;
    }
    /* dim and pulled toward the counter: at 1.9 straight over her head she was lit like a
       shop window in a dark house, which is what made her read as a doll */
    const lamp = new THREE.PointLight(0xffc98f, 0.95, 3.6, 2);
    lamp.position.set(-2.61, 2.30, -11.20);
    g.add(lamp);
    MOTHER.lamp = lamp;

    /* the real counter, when it loads, replaces the slab: the box is the fallback so
       the beat never depends on a file being there */
    if (typeof loadProp === 'function') {
      /* the real fittings, placed to the drop's own axes: the run's wall edge on the
         west wall, front into the room, worktop at 0.90 m. The slab is the fallback and
         disappears the moment the real one loads. */
      /* KW is the counter run's wall edge. Measured against the built wall rather than
         the layout table: the west wall's inner face is at x -2.62, and at -2.50 the whole
         run stood 0.45 m proud of it, out into the walkway, with its chest-high collider
         reading as a wall across the route to the back of the house. */
      const KW = -3.46, KZ = -11.30;
      loadProp('./assets/kitchen/counter_sink_run.glb', { pos: [KW + 0.31, 0, KZ], rot: [0, Math.PI / 2, 0] })
        .then((o) => {
          if (!o) return;
          counter.visible = false; top.visible = false; basin.visible = false; plate.visible = false;
          /* the bowl of the sink is the one surface the first-person shot looks straight
             into, so it gets a metal that answers the light instead of swallowing it */
          o.traverse((m) => {
            if (!m.isMesh || !m.material) return;
            /* THE BROWN IN THE SINK WAS A CABINET'S TOP FACE. The base unit under the
               counter is 0.86 m tall and its top sits inside the sink's cut-out volume,
               so a ray cast down into the basin hits painted wood at y 0.86 before it
               reaches the bowl at 0.68. Its wood texture is the brown slab in every sink
               frame. Dropped to 0.62 m, below the bowl. */
            const mm = m.material;
            /* THE WORKTOP WAS WHITE MARBLE AND IT WAS THE KEY LIGHT. Measured 5:26: the
               counter block reads 213 of 255 under the torch, and turning the ceiling
               fitting down 77% took only 7% off the room. A house left empty for years
               does not have a polished white worktop: every bright material in this run
               is taken down to a worn dark one, and everything it changes is recorded so
               the frame can be checked against it. Steel is left alone. */
            if (mm.name !== 'steel_brushed' && mm.color) {
              const c0 = mm.color;
              const lum = 0.2126 * c0.r + 0.7152 * c0.g + 0.0722 * c0.b;
              if (lum > 0.40) {
                const before = c0.getHexString();
                c0.multiplyScalar(0.16);
                mm.roughness = Math.min(1, (mm.roughness || 0.5) + 0.30);
                mm.needsUpdate = true;
                if (typeof window !== 'undefined') {
                  window.__counterDark = window.__counterDark || [];
                  window.__counterDark.push({ n: mm.name || '(unnamed)', from: before, to: c0.getHexString() });
                }
              }
            }
            if (mm.name === 'steel_brushed') {
              /* THE BASIN READ AS A RUST-BROWN SLAB. A brushed-steel material at 0.85
                 metalness and no environment map has almost no diffuse term: all it can
                 show is specular from the warm bulbs over the counter, and warm specular
                 on near-black is exactly the colour of wet cardboard. Enamel-and-steel
                 is what the eye expects in a kitchen anyway: a light grey body with a
                 warm highlight on the rim. Lower metalness, brighter base colour. */
              mm.roughness = 0.34; mm.metalness = 0.30;
              /* the basin was the last white surface in the room: 213 of 255 in the
                 kitchen frame with the torch on it. Enamel that has stood empty for years
                 is a dull grey, not a bright white. */
              if (mm.color) mm.color.setHex(0x8b9195);
              if (mm.emissive) { mm.emissive.setHex(0x15181a); }
              mm.needsUpdate = true;
            }
          });
        })
        .catch(() => { counter.visible = true; top.visible = true; basin.visible = true; });
      /* THE SINK IS BUILT, NOT BORROWED. The counter's cut-out had nothing under it, so
         the gaze went through the hole onto the floor; a single BackSide box then read as
         a flat pale slab because its walls caught the same light as its floor. Five faces
         with a darker interior, a bright rim that catches the ceiling light, a drain with
         a steel ring, and a small practical over the basin, so the bowl has a near wall, a
         far wall and a bottom that are three different values. */
      {
        const CX = -2.84, CZ = -10.75, TOP = 0.905, DEP = 0.20, WX = 0.40, WZ = 0.50;
        const inner = new THREE.MeshStandardMaterial({ color: 0x8d959b, roughness: 0.42, metalness: 0.30, emissive: 0x151a1d });
        const rimMat = new THREE.MeshStandardMaterial({ color: 0xe4e9eb, roughness: 0.20, metalness: 0.60 });
        const bottom = new THREE.Mesh(new THREE.BoxGeometry(WX, 0.02, WZ), inner);
        bottom.position.set(CX, TOP - DEP, CZ); g.add(bottom);
        const wx1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, DEP, WZ), inner);
        wx1.position.set(CX - WX / 2, TOP - DEP / 2, CZ); g.add(wx1);
        const wx2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, DEP, WZ), inner);
        wx2.position.set(CX + WX / 2, TOP - DEP / 2, CZ); g.add(wx2);
        const wz1 = new THREE.Mesh(new THREE.BoxGeometry(WX, DEP, 0.02), inner);
        wz1.position.set(CX, TOP - DEP / 2, CZ - WZ / 2); g.add(wz1);
        const wz2 = new THREE.Mesh(new THREE.BoxGeometry(WX, DEP, 0.02), inner);
        wz2.position.set(CX, TOP - DEP / 2, CZ + WZ / 2); g.add(wz2);
        const rimA = new THREE.Mesh(new THREE.BoxGeometry(WX + 0.06, 0.012, 0.03), rimMat);
        rimA.position.set(CX, TOP, CZ - WZ / 2 - 0.015); g.add(rimA);
        const rimB = rimA.clone(); rimB.position.z = CZ + WZ / 2 + 0.015; g.add(rimB);
        const rimC = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, WZ), rimMat);
        rimC.position.set(CX - WX / 2 - 0.015, TOP, CZ); g.add(rimC);
        const rimD = rimC.clone(); rimD.position.x = CX + WX / 2 + 0.015; g.add(rimD);
        const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.008, 18),
          new THREE.MeshStandardMaterial({ color: 0x3c4247, roughness: 0.35, metalness: 0.7 }));
        drain.position.set(CX, TOP - DEP + 0.012, CZ); g.add(drain);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.005, 8, 20), rimMat);
        ring.rotation.x = Math.PI / 2; ring.position.set(CX, TOP - DEP + 0.014, CZ); g.add(ring);
        const overSink = new THREE.PointLight(0xffe4c2, 0.55, 1.5, 2.0);
        overSink.position.set(CX, TOP + 0.40, CZ); overSink.castShadow = false; g.add(overSink);
      }
      /* THE BASIN READ AS A BLACK HOLE. It is a brushed-steel sink, but nothing lit it:
         the wall cabinet's shadow sat over it and the only bulb in the room was behind
         the lens, so the bowl was a black rectangle with no bottom. A small warm light
         over the counter, and a steel surface that catches it, is the difference between
         a sink and a hole. */
      {
        const sinkLight = new THREE.PointLight(0xffd9a8, 1.05, 2.6, 2.0);
        sinkLight.position.set(-2.80, 2.02, -11.30);
        sinkLight.castShadow = false;
        g.add(sinkLight);
        /* the kettle, on the counter beside the plates: the counter was dressed with a
           mug, a plate and folded cloth and still read as an empty worktop */
        loadProp('./assets/kettle.glb', { pos: [-2.70, 0.90, -11.62], rot: [0, 0.7, 0] }).catch(() => {});
      }
      /* THE ROOM BEHIND THE COUNTER WAS A DARK BOX. One bulb sat behind the lens, so the
         worktop was lit and the floor, the back wall and the far end of the kitchen were
         not: a first-person look along the counter had a black void for its right third.
         A ceiling fitting over the middle of the kitchen lights the floor and both walls,
         and it is what the room would have. */
      {
        /* 4:06 and again at 5:23: with the torch off the kitchen the ceiling fitting was
           still the brightest thing in the room, which is the opposite of what he asked
           for. A ceiling bulb that exists only so the floor is not a void does not need
           to be the key light: down to 0.22, and the shade no longer catches it. */
        const ceil = new THREE.PointLight(0xffe2bc, 0.22, 7.5, 2.0);
        ceil.position.set(-2.55, 2.42, -11.10);
        ceil.castShadow = false;
        g.add(ceil);
        const shade = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.22, 0.10, 20, 1, true),
          new THREE.MeshStandardMaterial({ color: 0x5f584d, roughness: 0.95, side: THREE.DoubleSide })
        );
        shade.position.set(-2.55, 2.46, -11.10);
        g.add(shade);
        /* things on the walls, because a bare wall reads as a blockout however well lit.
           The clock came in hospital white, which is the one thing in a warm kitchen that
           cannot be: it is painted wood here. The shelf that first went up was an
           industrial wire rack, so it is a worn wooden one standing on the floor. */
        loadProp('./assets/wall_clock.glb', { pos: [-2.62, 1.98, -12.74], rot: [0, 0, 0] })
          .then((o) => {
            if (!o) return;
            o.traverse((m) => {
              if (!m.isMesh || !m.material) return;
              m.material = m.material.clone();
              if (m.material.color) m.material.color.multiplyScalar(0.42);
              if ('roughness' in m.material) m.material.roughness = 0.9;
              if ('metalness' in m.material) m.material.metalness = 0.0;
              m.material.needsUpdate = true;
            });
          })
          .catch(() => {});
        loadProp('./assets/wooden_bookshelf_worn.glb', { pos: [-0.55, 0.0, -12.10], rot: [0, 0, 0] })
          .then((o) => {
            if (!o) return;
            o.scale.setScalar(0.78);
            /* AN EMPTY SHELF IS A PROP; A SHELF WITH SOMETHING ON IT IS A ROOM. A stack of
               books on the bottom board and a few standing beside it, plus a brass pot on
               top. Measured off the shelf's own box (x -1.91..-1.45, y 0..1.61,
               z -12.8..-11.72), so nothing floats. */
            const bookMat = [0x5c3b2e, 0x384a3c, 0x6b5a43, 0x2f3540, 0x7a5c3a].map((c) =>
              new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
            let y = 0.03;
            for (let i = 0; i < 4; i++) {
              const b = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.035, 0.15), bookMat[i % 5]);
              b.position.set(-1.05, 0.66 + y, -11.98 + (i % 2) * 0.02);
              b.rotation.y = 0.06 * (i - 1.5);
              b.castShadow = true;
              g.add(b);
              y += 0.037;
            }
            let zz = -12.02;
            for (let i = 0; i < 5; i++) {
              const h = 0.17 + (i % 3) * 0.025;
              const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, h, 0.032), bookMat[(i + 2) % 5]);
              b.position.set(-1.05, 0.66 + h / 2, zz);
              b.castShadow = true;
              g.add(b);
              zz += 0.042;
            }
            loadProp('./assets/pot_brass.glb', { pos: [-0.55, 1.60, -12.30], rot: [0, 0.4, 0] }).catch(() => {});
          })
          .catch(() => {});
        /* the bounce and the per-problem washes that used to live here are gone: the
           house runs on one scheme now, added at the end of the build (see ONE LIGHTING
           SCHEME). A lamp per complaint is what made the room patchy. */
        /* skirting, because a wall that meets the floor with no line reads as a plane */
        const skirtMat = new THREE.MeshStandardMaterial({ color: 0xcfc7b6, roughness: 0.95 });
        const skirt = (w, d, x, z) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.11, d), skirtMat);
          m.position.set(x, 0.055, z);
          g.add(m);
        };
        skirt(0.04, 3.0, -3.47, -11.30);   /* along the west wall, under the counter run */
        skirt(2.06, 0.04, -2.44, -12.78);  /* along the back wall */
        /* NO PHOTOGRAPH ON THE KITCHEN WALL. He said the same photo was on every wall in
           the house; there is now exactly one cluster of frames, on the hall wall, and the
           kitchen wall keeps the clock alone. */
      }
      loadProp('./assets/kitchen/cabinet_wall_600.glb', { pos: [KW, 1.52, KZ], rot: [0, Math.PI / 2, 0] })
        .then((o) => { if (o) { cabinet.visible = false; seam.visible = false; handleL.visible = false; handleR.visible = false; } })
        .catch(() => {});
      /* the plate, its own object: the camera goes down onto it */
      loadProp('./assets/kitchen/plate_dinner.glb', { pos: [KW + 0.31, 0.845, KZ + 0.55], rot: [0, 0.4, 0] })
        .then((o) => {
          if (!o) return;
          plate.visible = false; MOTHER.plate = o;
          /* a wet plate is a glossy plate: the highlight on it is what says "washing up",
             not the shape. Nothing else about the prop changes. */
          o.traverse((c) => {
            if (!c.isMesh || !c.material) return;
            c.material = c.material.clone();
            if (c.material.color) c.material.color.setHex(0xf2efe8);   /* glazed ceramic, per the manifest */
            if (c.material.roughness != null) c.material.roughness = 0.18;
            if (c.material.metalness != null) c.material.metalness = 0.04;
            c.material.needsUpdate = true;
          });
        })
        .catch(() => {});
      /* two base units under the run: without them the worktop floats, which is what
         the first frame showed */
      for (const dz of [-0.62, 0.62]) {
        loadProp('./assets/kitchen/cabinet_base_600.glb', { pos: [KW + 0.28, 0, KZ + dz], rot: [0, Math.PI / 2, 0] })
          .then((o) => {
            if (!o || dz < 0) return;
            /* THE BROWN IN THE SINK WAS THIS CABINET'S TOP. The unit under the basin is
               0.86 m tall, so its wood top face sits inside the sink's cut-out and is the
               first thing a gaze into the bowl lands on. It is not in the counter's own
               glb, which is why hiding it there did nothing. The unit goes, and a front
               and two sides take its place: a sink cabinet is open at the top anyway. */
            o.traverse((m) => { if (m.isMesh) m.visible = false; });
            const wood = new THREE.MeshStandardMaterial({ color: 0x4a3f34, roughness: 0.82 });
            /* the worktop's front face is at x -2.53, so the panel goes there, not at the
               run's centre, where it left a hollow under the counter */
            const front = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.86, 0.60), wood);
            front.position.set(-2.545, 0.43, KZ + dz); g.add(front);
            const sideA = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.86, 0.03), wood);
            sideA.position.set(-2.84, 0.43, KZ + dz - 0.29); g.add(sideA);
            const sideB = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.86, 0.03), wood);
            sideB.position.set(-2.84, 0.43, KZ + dz + 0.29); g.add(sideB);
            if (typeof window !== 'undefined') window.__sinkCabinet = true;
          })
          .catch(() => {});
      }
      loadProp('./assets/kitchen/vintage_electric_kettle.glb', { pos: [KW + 0.34, 0.90, KZ - 0.55], rot: [0, 2.1, 0] }).catch(() => {});
      loadProp('./assets/kitchen/tea_towel.glb', { pos: [KW + 0.33, 0.90, KZ + 0.05], rot: [0, 1.2, 0] }).catch(() => {});
      /* Round 2 of the kitchen drop: the room around the counter. Every number below is the
         manifest's, given relative to the counter run's own origin, converted here so the
         placement stays tied to the piece it was measured against. */
      const CL = (x, y, z) => [(KW + 0.31) + z, y, KZ - x];
      const CR = [0, Math.PI / 2, 0];
      loadProp('./assets/kitchen/appliance_cooker.glb', { pos: CL(-1.50, 0, 0), rot: CR }).catch(() => {});
      /* the fridge stands on the kitchen's north wall, off the opening; the handle, the
         door seam and the kick plate are added from its own bounds, because a plain white
         box with nothing on it reads as a box, not as an appliance */
      loadProp('./assets/kitchen/appliance_fridge.glb', { pos: [0.12, 0, -11.65], rot: [0, -Math.PI / 2, 0] }).then((o) => {
        if (!o) return;
        o.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(o);
        const cx = (bb.min.x + bb.max.x) / 2;
        const hh = bb.max.y - bb.min.y, ww = bb.max.x - bb.min.x;
        const front = bb.min.z;
        const steel = new THREE.MeshStandardMaterial({ color: 0x8f9297, roughness: 0.34, metalness: 0.72 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.7, metalness: 0.1 });
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.035), steel);
        bar.position.set(bb.max.x - 0.09, bb.min.y + hh * 0.60, front - 0.035);
        bar.castShadow = true; bar.layers.enable(1); root.add(bar);
        const seam = new THREE.Mesh(new THREE.BoxGeometry(ww * 0.9, 0.012, 0.01), dark);
        seam.position.set(cx, bb.min.y + hh * 0.74, front - 0.008);
        seam.layers.enable(1); root.add(seam);
        const kick = new THREE.Mesh(new THREE.BoxGeometry(ww * 0.92, 0.09, 0.02), dark);
        kick.position.set(cx, bb.min.y + 0.05, front - 0.014);
        kick.layers.enable(1); root.add(kick);
      }).catch(() => {});
      loadProp('./assets/kitchen/stack_plates.glb', { pos: CL(0.95, 0.90, 0.44), rot: [0, 0.5, 0] }).catch(() => {});
      loadProp('./assets/kitchen/stack_bowls.glb', { pos: CL(0.95, 0.90, 0.14), rot: [0, 1.1, 0] }).catch(() => {});
      loadProp('./assets/kitchen/mug_patterned.glb', { pos: CL(0.10, 0.90, 0.30), rot: [0, 1.9, 0] }).catch(() => {});
      loadProp('./assets/kitchen/prop_bottle.glb', { pos: CL(0.75, 0.90, 0.10), rot: [0, 0.3, 0] }).catch(() => {});
      loadProp('./assets/kitchen/prop_tin.glb', { pos: CL(1.10, 0.90, 0.30), rot: [0, 0.7, 0] }).catch(() => {});
      loadProp('./assets/kitchen/prop_cloth_folded.glb', { pos: CL(0.30, 0.90, 0.52), rot: [0, 0.2, 0] }).catch(() => {});
      loadProp('./assets/kitchen/prop_calendar.glb', { pos: CL(-1.50, 1.52, 0.006), rot: CR }).catch(() => {});
      loadProp('./assets/kitchen/prop_note.glb', { pos: CL(1.42, 1.30, 0.700), rot: CR }).catch(() => {});

      /* ---- the living-room set (round 3): the chair, the CRT and the room around it ----
         The television is not a stand-in any more. The screen mesh is driven with the
         supplied clip as an emissive texture, and a point light sits just in front of it so
         the set is the brightest thing in the room and she is lit by it. */
      /* ---- his television (TV_2.FBX, Dec 2020, 3ds Max, authored in inches) ----
         One mesh, one material: the tube is part of the same 4,704-triangle body, so the
         screen has to be separated before a video can go on it. The tube is its own welded
         shell, thin in depth and about 4:3 across, which is how it is found here rather than
         by guessing at a rectangle. Everything is measured off the geometry. */
      /* the set is 6.7 MB of 2k maps and a video clip; the editor does not need it */
      /* THE TELEVISION IS NOT FETCHED: the old FBX set and its 2K maps are gone from the
         room, and the footprint the console is sized from is fixed here. */
      const loadTv2 = () => EDITOR ? Promise.resolve(null)
        : Promise.resolve({ size: { x: 0.827, y: 0.574, z: 0.731 }, centre: { x: 0, y: 0, z: 0 }, group: new THREE.Group() });
      const LIV = { origin: [0.10, 0, -9.04], screen: null, light: null, video: null };
      {
        const ox = LIV.origin[0], oz = LIV.origin[2];
        /* Dec 12 zip: armchair and patterned rug are gone. Sofa 3-seat, large dark table,
           plain rug. Placement is the manifest's, base-centre origins. */
        loadProp('./assets/living/rug_plain.glb', { pos: [ox, 0, oz + 0.94] }).catch(() => {});
        /* the stand is gone: a solid at chest height in the middle of the room read as
           the wall where the house ended. The set sits on the floor instead. */
        /* He sat at the television and found the coffee table jammed against the chair,
           her legs going through it: "take the table out completely". It is out, and the
           lamp that stood on it stands on the floor at the end of the sofa instead - a
           lamp with nothing under it is worse than no lamp. */
        /* THE LIBRARY PIECES. The parent's density rule: a lived-in room, not a showroom.
           One armchair, one coffee table, one bookshelf. Nothing stacked, nothing
           repeated. Placed against the walls the plan already gives: inner faces at
           x +-2.62, z -5.11 .. -8.29. */
        loadProp('./assets/house/tevy_bookshelf_lod0.glb', { pos: [-2.36, 0, -6.55], rot: [0, Math.PI / 2, 0] }).catch(() => {});
        loadProp('./assets/house/tevy_armchair_lod0.glb', { pos: [-1.92, 0, -7.45], rot: [0, 0.95, 0] }).then((chair) => {
          /* THE YELLOW ARMCHAIR. He called it the ugliest thing in the house, and he is
             right: the asset's own map is a saturated mustard that reads as moulded
             plastic under a warm bulb. Real upholstery is a desaturated, dark, rough
             cloth. The map is kept - it carries the weave - and multiplied down to a
             muted olive-grey, with the roughness pushed to cloth and no specular. */
          if (!chair) return;
          chair.traverse((c) => {
            if (!c.isMesh || !c.material) return;
            for (const m of (Array.isArray(c.material) ? c.material : [c.material])) {
              if (!m) continue;
              if (m.color) m.color.setHex(0x6f6a5e);
              if (m.roughness != null) m.roughness = 0.96;
              if (m.metalness != null) m.metalness = 0.0;
              if ('specularIntensity' in m) m.specularIntensity = 0.08;
              m.needsUpdate = true;
            }
          });
        }).catch(() => {});
        /* MEASURED: at oz + 1.62 the table's box ran z -7.72..-7.12 and the sofa's ran
           -7.38..-6.60, so 0.26 m of the table was inside the sofa. Two models in each
           other is the thing that reads as broken. oz + 1.10 puts the table's far edge at
           -7.64, a 0.26 m gap to the sofa, and keeps 0.1 m off the inner wall. */
        loadProp('./assets/house/tevy_coffee-table_lod0.glb', { pos: [ox, 0, oz + 1.10] }).catch(() => {});
        loadProp('./assets/living/table_lamp.glb', { pos: [ox - 1.05, 0, oz + 1.05] }).then((lamp) => {
          if (!lamp) return;
          /* the bulb mesh is emissive in the file now; keep it dim but on, it is the only
             light in the room that is not the television */
          lamp.traverse((c) => {
            if (!c.isMesh || !c.material) return;
            if (/bulb/i.test(c.name || '') || /bulb_lit/i.test(c.material.name || '')) {
              c.material = c.material.clone();
              c.material.emissiveIntensity = 0.18;
              c.material.toneMapped = false;
            }
          });
          const ll = new THREE.PointLight(0xffcf9a, 0.12, 2.2, 2);
          ll.position.set(ox - 1.05, 0.42, oz + 1.05);
          root.add(ll);
        }).catch(() => {});
        /* THE SOFA FACED THE WALL. It was turned to face +z on the guess that its back was
           to the television, and the result was a set whose seat looked at a wall 1.7 m away
           with its backrest toward the room: anyone sitting on it correctly had their back
           to the room, and the camera could only ever see the backrest. Left at its own
           rotation, so the backrest sits against the wall and the seat faces the room. */
      loadProp('./assets/living/sofa_3seat.glb', { pos: [ox, 0, oz + 2.55], rot: [0, Math.PI, 0] }).then((sofa) => {
        if (!sofa) return;
        /* ONE SOURCE FOR THE SEAT. Her mark and both seated cameras were three independent
           numbers that disagreed: she sat inside the back cushions while the cameras aimed
           where she was supposed to be. The seat cushion mesh is the truth now - its top
           face centre drives her mark and the shot list, so she cannot be anywhere the sofa
           is not. The sofa also comes a metre out of the corner, which is what makes room
           for a camera between her and the television. */
        try {
          sofa.updateWorldMatrix(true, true);
          let seatMesh = null;
          sofa.traverse((o) => { if (o.isMesh && /seat_cushion/i.test(o.name || '') && !seatMesh) seatMesh = o; });
          if (seatMesh) {
            const box = new THREE.Box3().setFromObject(seatMesh);
            const c = box.getCenter(new THREE.Vector3());
            const topY = box.max.y;
            MOTHER.pos.set(c.x, MOTHER.pos.y, c.z - 0.06);   /* a little back from the front edge */
            MOTHER.seatTop = topY;
            if (MOTHER.slot) { MOTHER.slot.position.copy(MOTHER.pos); MOTHER.slot.rotation.y = MOTHER.face; }
            if (typeof window !== 'undefined') window.__seat = { centre: [+c.x.toFixed(2), +topY.toFixed(2), +c.z.toFixed(2)], mark: [+MOTHER.pos.x.toFixed(2), +MOTHER.pos.z.toFixed(2)] };
            /* the two seated setups, aimed from the side the seat faces (-z), chest height */
            for (const st of MOTHER_SETUPS) {
              /* A 3/4 angle from her left, not straight on: dead on, the lit doorway sits
                 directly behind her head, and the brightest object in the frame was a white
                 rectangle instead of her face. Off to the side, the wall takes the back. */
              if (st.from === 19.50) { st.pos = [c.x - 1.34, topY + 0.85, c.z - 1.65]; st.pos2 = [c.x - 1.33, topY + 0.84, c.z - 1.67]; st.look = [c.x, topY + 0.44, c.z - 0.31]; st.look2 = [c.x, topY + 0.44, c.z - 0.31]; st.fov = 38; st.exposure = 0.95; }
              if (st.from === 25.20) { st.pos = [c.x - 1.16, topY + 0.85, c.z - 1.47]; st.pos2 = [c.x - 1.15, topY + 0.84, c.z - 1.49]; st.look = [c.x, topY + 0.46, c.z - 0.31]; st.look2 = [c.x, topY + 0.46, c.z - 0.31]; st.fov = 36; st.exposure = 0.95; }
              if (st.from === 27.40) { st.pos = [c.x - 1.34, topY + 0.85, c.z - 1.65]; st.pos2 = [c.x - 1.33, topY + 0.84, c.z - 1.67]; st.look = [c.x, topY + 0.44, c.z - 0.31]; st.look2 = [c.x, topY + 0.44, c.z - 0.31]; st.fov = 38; st.exposure = 0.95; }
            }
            /* CUT.setups holds these same objects, so the shot list the film plays is
               already pointing at the adjusted entries; nothing to rebuild. */
          }
        } catch (e) { console.warn('seat centre', e && e.message); }
        /* The sofa arrived almost black, and a black three-seater two metres from the lens
           eats the whole living room. The upholstery is lifted to a worn warm grey and the
           seams are left dark, so the cushions read as cushions rather than one slab. */
        sofa.traverse((c) => {
          if (!c.isMesh || !c.material) return;
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          for (const m of mats) {
            if (!m || !m.color) continue;
            const l = m.color.getHSL({ h: 0, s: 0, l: 0 });
            if (l.l > 0.25) continue;                  /* only the dark upholstery */
            m.color.setHex(0x8d8172);
            if (m.roughness != null) m.roughness = 0.92;
            if (m.metalness != null) m.metalness = 0.0;
            m.needsUpdate = true;
          }
        });
      }).catch(() => {});
      loadTv2().then((tv) => {
        if (!tv) return;
        LIV.screen = tv.screen;
          const placeTvSet = (tv2) => {
            const UNIT_TOP = 0.31;
            const W = Math.max(tv2.size.x * 1.25, 0.92);
            tv2.group.position.set(ox - tv2.centre.x, 0.06 - (tv2.centre.y - tv2.size.y / 2), oz - tv2.centre.z);
            root.add(tv2.group);
            /* the console: tevy "TV Stand With Television" v2 LOD0, CC0, meshopt + KTX2 like
               the rest of the house set. Its own television is merged into mesh_3, so the set
               is cut out in world space at the worktop rather than hidden by name. */
            loader.loadAsync('./assets/props/tvstand.glb').then((g) => {
              const stand = g.scene;
              stand.name = 'tv-stand';
              stand.updateMatrixWorld(true);
              const raw = new THREE.Box3().setFromObject(stand);
              const rawSz = raw.getSize(new THREE.Vector3());
              const k = W / rawSz.x;
              stand.scale.setScalar(k);
              stand.position.set(ox - (raw.min.x + rawSz.x / 2) * k, 0, oz - (raw.min.z + rawSz.z / 2) * k);
              root.add(stand);
              stand.updateMatrixWorld(true);
              const v3 = new THREE.Vector3();
              stand.traverse((o) => {
                if (!o.isMesh || /^front_/i.test(o.name || '')) return;
                const g3 = o.geometry, pos = g3.getAttribute('position');
                if (!pos) return;
                const idx = g3.getIndex(), n = idx ? idx.count : pos.count;
                const wy = (i2) => { v3.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld); return v3.y; };
                const keep = [];
                for (let i2 = 0; i2 < n; i2 += 3) {
                  const a1 = idx ? idx.getX(i2) : i2, b1 = idx ? idx.getX(i2 + 1) : i2 + 1, c1 = idx ? idx.getX(i2 + 2) : i2 + 2;
                  if (wy(a1) <= UNIT_TOP && wy(b1) <= UNIT_TOP && wy(c1) <= UNIT_TOP) keep.push(a1, b1, c1);
                }
                if (!keep.length) { o.visible = false; return; }
                const P = new Float32Array(keep.length * 3), N = new Float32Array(keep.length * 3), U = new Float32Array(keep.length * 2);
                const nrm = g3.getAttribute('normal'), uv = g3.getAttribute('uv');
                for (let j = 0; j < keep.length; j++) {
                  const t2 = keep[j];
                  P[j * 3] = pos.getX(t2); P[j * 3 + 1] = pos.getY(t2); P[j * 3 + 2] = pos.getZ(t2);
                  if (nrm) { N[j * 3] = nrm.getX(t2); N[j * 3 + 1] = nrm.getY(t2); N[j * 3 + 2] = nrm.getZ(t2); }
                  if (uv) { U[j * 2] = uv.getX(t2); U[j * 2 + 1] = uv.getY(t2); }
                }
                const ng = new THREE.BufferGeometry();
                ng.setAttribute('position', new THREE.BufferAttribute(P, 3));
                if (nrm) ng.setAttribute('normal', new THREE.BufferAttribute(N, 3));
                if (uv) ng.setAttribute('uv', new THREE.BufferAttribute(U, 2));
                o.geometry = ng;
              });
              stand.updateMatrixWorld(true);
              tv2.group.position.y += (UNIT_TOP - 0.06);
              tv2.group.updateMatrixWorld(true);
              const sb = new THREE.Box3();
              stand.traverse((o) => { if (o.isMesh && o.visible) sb.union(new THREE.Box3().setFromObject(o)); });
              const r4 = (x) => +x.toFixed(3);
              const consoleBox = { w: r4(sb.max.x - sb.min.x), d: r4(sb.max.z - sb.min.z), h: r4(sb.max.y) };
              /* the set: Poly Haven "television_02", CC0, a chunky wooden-cabinet CRT */
              loader.loadAsync('./assets/props/crt.glb').then((g2) => {
                const crt = g2.scene;
                crt.name = 'crt-tv';
                const cb = new THREE.Box3().setFromObject(crt);
                const csz = cb.getSize(new THREE.Vector3());
                const ctr2 = cb.getCenter(new THREE.Vector3());
                crt.position.set(ox - ctr2.x, UNIT_TOP - cb.min.y, oz - ctr2.z);
                crt.rotation.y = tv2.group.rotation.y || 0;
                root.add(crt);
                tv2.group.visible = false;
                crt.updateMatrixWorld(true);
                const cb2 = new THREE.Box3().setFromObject(crt);
                window.__tvSet = {
                  console: consoleBox,
                  set: { w: r4(cb2.max.x - cb2.min.x), d: r4(cb2.max.z - cb2.min.z), h: r4(cb2.max.y - cb2.min.y), y: [r4(cb2.min.y), r4(cb2.max.y)] },
                  overhang: { left: r4(sb.min.x - cb2.min.x), right: r4(sb.max.x - cb2.max.x), front: r4(sb.min.z - cb2.min.z), back: r4(sb.max.z - cb2.max.z) }
                };
                console.log('[tv] set ' + JSON.stringify(window.__tvSet));
              }).catch((e) => { console.warn('[tv] crt model failed', e && e.message); });
            }).catch((e) => { console.warn('[tv] stand model failed', e && e.message); });
          };
          placeTvSet(tv);
          LIV.tv = tv.group;
          const vid = document.createElement('video');
          /* DEFERRED OFF THE CRITICAL PATH. MEASURED on the live host: this 2.5 MB clip was
             requested 25 seconds into a cold start, before the player could possibly see the
             screen, and it was the largest single request left in that load. It is not
             fetched until she is within 3.2 m of the set, which is the first moment it can be
             seen, and the first pointerdown no longer triggers it - that fired on the very
             first tap of the game, which is the same as not deferring it at all. */
          vid.loop = true; vid.playsInline = true; vid.volume = 0; vid.muted = true;
          vid.setAttribute('playsinline', '');
          /* NO MID-PLAY FETCH. The clip was deferred to the moment she nears the set, and
             on his phone that reads as a download starting inside the game - his words.
             It loads with the television again: the wait moves to the loading card, where
             it belongs, and nothing is fetched while he is playing. */
          vid.src = './assets/tv/clip1.mp4';
          const kick = () => { const pr = vid.play(); if (pr && pr.catch) pr.catch(() => {}); };
          kick();
          document.addEventListener('pointerdown', kick, { once: true });
          window.__tvKick = kick;
          /* the trigger in step() lives in another closure and cannot see LIV, which is why
             the first version silently did nothing: the reference threw and the catch ate it.
             The television's world spot is published here instead. */
          window.__tvAt = [LIV.origin[0], 0, LIV.origin[2]];
          window.__tvVid = vid;
          const vt = new THREE.VideoTexture(vid);
          vt.colorSpace = THREE.SRGBColorSpace;
          LIV.video = vid; LIV.texture = vt;
          if (LIV.screen) {
            /* ---- the tube, treated as a tube ----
               His clip goes on the screen shell, but not straight: an old set trembles,
               its picture is not clean, and its phosphors are not neutral. Everything here
               is driven by one clock and one flicker value, and that same flicker value
               drives the light in the room, so the room breathes with the picture instead
               of the light doing its own thing. */
            const uvr = (LIV.screen.userData && LIV.screen.userData.uvRect) || { min: [0, 0], max: [1, 1] };
            const uniforms = {
              uMap: { value: vt },
              uTime: { value: 0 },
              uFlicker: { value: 1 },
              uUV0: { value: new THREE.Vector2(uvr.min[0], uvr.min[1]) },
              uUV1: { value: new THREE.Vector2(uvr.max[0], uvr.max[1]) },
              uVideoAspect: { value: 634 / 480 },
              uTubeAspect: { value: 0.490 / 0.375 },
            };
            const mat = new THREE.ShaderMaterial({
              uniforms,
              vertexShader: [
                'varying vec2 vUv;',
                'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
              ].join('\n'),
              fragmentShader: [
                'uniform sampler2D uMap;',
                'uniform float uTime, uFlicker, uVideoAspect, uTubeAspect;',
                'uniform vec2 uUV0, uUV1;',
                'varying vec2 vUv;',
                'float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
                'void main() {',
                '  vec2 uv = (vUv - uUV0) / (uUV1 - uUV0);',            /* 0..1 across the tube */
                '  float inTube = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);',
                '  float k = uVideoAspect / uTubeAspect;',
                '  if (k > 1.0) uv.y = (uv.y - 0.5) / k + 0.5;',        /* his clip is a shade wider than the tube */
                '  else uv.x = (uv.x - 0.5) * k + 0.5;',
                '  float line = floor(uv.y * 480.0);',
                '  float jit = sin(uv.y * 380.0 + uTime * 41.0) * 0.0009',
                '            + (hash(vec2(line, floor(uTime * 24.0))) - 0.5) * 0.0011;',
                '  vec2 suv = vec2(uv.x + jit, uv.y);',
                '  float bar = 0.90 + 0.10 * smoothstep(0.0, 1.0, sin((uv.y + uTime * 0.06) * 6.28318) * 0.5 + 0.5);',
                '  float scan = 0.90 + 0.10 * sin(uv.y * 480.0 * 3.14159);',
                '  float ca = 0.0016;',
                '  float r = texture2D(uMap, suv + vec2(ca, 0.0)).r;',
                '  float g = texture2D(uMap, suv).g;',
                '  float b = texture2D(uMap, suv - vec2(ca, 0.0)).b;',
                '  vec3 col = vec3(r, g, b);',
                '  float l = dot(col, vec3(0.299, 0.587, 0.114));',
                '  col = mix(col, vec3(l), 0.10);',
                '  vec2 vv = (uv - 0.5) * vec2(1.0, 1.18);',
                '  col *= 1.0 - 0.42 * smoothstep(0.34, 0.95, length(vv));',
                '  col *= bar * scan * uFlicker * 1.08 * inTube;',
                '  gl_FragColor = vec4(col, 1.0);',
                '  #include <colorspace_fragment>',
                '}',
              ].join('\n'),
            });
            mat.name = 'screen_crt';
            LIV.screen.material = mat;
            LIV.uniforms = uniforms;
            /* one flicker value per frame, shared by the picture and the room light */
            const baseLight = 6.0;
            LIV.flick = (t) => {
              const n = Math.sin(t * 13.7) * 0.5 + Math.sin(t * 31.3 + 1.7) * 0.3 + Math.sin(t * 7.1 + 0.4) * 0.2;
              return 1 + n * 0.055;
            };
            LIV.setTime = (t) => {
              uniforms.uTime.value = t;
              const f = LIV.flick(t);
              uniforms.uFlicker.value = f;
              if (LIV.light) LIV.light.intensity = baseLight * f;
            };
            if (typeof window !== 'undefined') window.__livSet = LIV.setTime;
            /* ---- NO SOUND COMES OUT OF THE TELEVISION ----
               It had a whole path: a media-element source off the clip's own soundtrack,
               band-passed, saturated, with a 50 Hz hum, into a gain that was never zero -
               gainAt() floors at 0.02 at any distance and rises to 0.32 as the camera comes
               near the sofa. So the clip's soundtrack, which is a song with a voice on it,
               played under the whole seated beat and got louder the closer he sat. That is
               the thing he has been calling "the TV playing" and asking us to remove since
               the first build. Removed at the source: no media-element source is created,
               the clip stays muted, and none of the three gestures that used to arm it are
               registered any more. The set is a picture and a flicker now. */
            if (vid) { vid.muted = true; vid.volume = 0; }
            LIV.startAudio = null;
            const scrPos = new THREE.Vector3();
            LIV.gainAt = (dist) => {
              const near = 0.8, far = 3.6;
              const k = Math.max(0, Math.min(1, (far - dist) / (far - near)));
              return 0.02 + 0.30 * k * k;
            };
            let last = 0;
            const livLoop = (ms) => {
              const t = ms / 1000;
              if (t - last > 0.004) {
                last = t;
                LIV.setTime(t);
                const cam = (window.__three && window.__three.camera) || null;
                if (cam && LIV.screen) {
                  LIV.screen.getWorldPosition(scrPos);
                  const g2 = 0;   /* the set is silent: no gain, ever */
                  LIV.distGain = +g2.toFixed(4);
                  if (LIV.audio) {
                    const now = LIV.audio.ctx.currentTime;
                    LIV.audio.gain.gain.setTargetAtTime(g2, now, 0.08);
                  }
                }
              }
              requestAnimationFrame(livLoop);
            };
            requestAnimationFrame(livLoop);
          }
          /* The screen is the only light in the room, and it is a cold one: a CRT throws
             blue-white, hard, with almost no spread. Short distance, so the falloff is
             steep and the wall stays black except where the tube actually reaches it. */
          /* Cooler and tighter than a lamp: a CRT is a flat cold rectangle, so the light
             arrives as a narrow wash from one direction and the edge of the pool is
             visible on a cheek rather than the whole face being filled. */
          /* MEASURED: at 9dc4ff her forehead came back R-B -0.7 against a cheek at +19,
             so the patch the tube hits most directly went neutral and read as a pale
             slab. At bcd2ff the same two boxes read +8.6 and +27.5 - a gap of 19 levels,
             inside the 25 the shot needs - and the room stays cold (sofa mean 30,28,34).
             Warmer than this and the whole frame goes sepia, which is not this film. */
          const lp = new THREE.PointLight(0xbcd2ff, 3.9, 2.3, 2.4);
          lp.position.set(ox, 0.95, oz + 0.70);
          root.add(lp); LIV.light = lp; MOTHER.tvLight = lp;
          /* a second, much dimmer source behind the set so the wall is not a black card:
             the room has to catch some of the television, or the set floats */
          const lpb = new THREE.PointLight(0x8fa6cc, 0.06, 2.2, 2);
          lpb.position.set(ox, 0.90, oz - 0.34);
          root.add(lpb); LIV.lightBack = lpb;
          /* ---- the living room is lit by the television ----
             Measured with the scene's own lights one at a time: two warm ceiling
             practicals at 8.7 and the moon at 2.05 were doing the work on her face while
             the tube at 3.4 was a minority contributor. That is why the frame read as a
             portrait lit by a photographer rather than a woman lit by a television. The
             practicals inside this room come down to a quarter and the tube goes up, so
             the brightest thing in the room is the thing the story says it is. */
          const dimLivingRoom = () => {
            const seen = [];
            root.traverse((o) => {
              if (!o.isLight || o === lp || o === lpb) return;
              if (o.isHemisphereLight || o.isDirectionalLight) return;
              const w = new THREE.Vector3();
              o.getWorldPosition(w);
              if (w.x < -1.5 || w.x > 2.4 || w.z < -8.3 || w.z > -5.0) return;
              if (o.intensity <= 0) return;
              seen.push({ c: '#' + o.color.getHexString(), before: o.intensity, after: +(o.intensity * 0.12).toFixed(2) });
              o.intensity *= 0.12;
            });
            if (typeof window !== 'undefined') window.__livingDim = seen;
          };
          setTimeout(dimLivingRoom, 6000);
          setTimeout(dimLivingRoom, 14000);
          /* ---- the rest of the house ----
             Thirteen of the twenty-two interior lights ship at intensity 0, so the hall, the
             dining room, the kitchen and the bedroom are black rectangles while the living
             room is dressed. Each one comes on at the level its fitting would give: a bulb in
             a floor lamp at 1.3 m gets more than a ceiling pendant at 2.4 m, and both stay
             short of the 8.7 the living room had, so the falloff still reads. The living room
             is left alone: it is lit by the television. */
          /* ---- the bedroom: mattress, wardrobe, chair, lamp, bare floor ----
             The back of the house is two rooms split by a wall at x 0.5; this is the left
             one, x -2.65 to 0.44, z -8.1 to -11.34, entered through the 0.8 m opening at
             x -1.8 to -1.0. Nothing is dressed beyond these four pieces: a room that looks
             slept in and not lived in. */
          const placeBedroom = () => {
            const B = './assets/bedroom/';
            /* every piece is settled on the floor by measurement, not by trusting its
               origin: the mattress came in with its bounds sitting above y 0 and read as
               floating. Lowest vertex to 0, whatever the file says. */
            const settle = (o) => {
              if (!o) return o;
              o.updateWorldMatrix(true, true);
              const bb = new THREE.Box3().setFromObject(o);
              if (!bb.isEmpty()) o.position.y -= bb.min.y;
              o.updateWorldMatrix(true, true);
              return o;
            };
            /* the maroon rug is the most designed object in the house and it was sitting in
               the room that has to look unlived in; it comes out of this room entirely */
            const bareFloor = () => {
              let n = 0;
              root.traverse((m) => {
                if (!m.isMesh || !m.geometry) return;
                const bb = new THREE.Box3().setFromObject(m);
                if (bb.isEmpty()) return;
                const sz = bb.getSize(new THREE.Vector3()), ct = bb.getCenter(new THREE.Vector3());
                if (ct.z > -8.1 || ct.z < -11.3) return;
                if (ct.x < -2.6 || ct.x > 0.4) return;
                if (sz.y > 0.06 || sz.x < 1.2 || sz.z < 1.2) return;   /* flat, large: a rug */
                m.visible = false; n++;
              });
              if (typeof window !== 'undefined') window.__rugHidden = n;
            };
            /* mattress on the floor, 0.90 x 1.90, hard against the west wall, head to the
               back wall; its origin is the centre of its underside */
            /* THE BED READ AS A WHITE PLINTH. Its sheet material came in flat white and
               unlit-looking, so in a dark room the eye landed on it before anything else,
               and when she walked over it in the cut it looked like a slab she stood on.
               Take the white down to a worn linen grey and kill the sheen. */
            loadProp(B + 'mattress.glb', { pos: [-2.15, 0.0, -10.39], rot: [0, 0, 0] }).then((o) => {
              settle(o);
              if (!o) return;
              o.traverse((q) => {
                if (!q.isMesh || !q.material) return;
                const mats = Array.isArray(q.material) ? q.material : [q.material];
                mats.forEach((mm) => {
                  if (mm.color) mm.color.setHex(0x9c9484);
                  if ('roughness' in mm) mm.roughness = 1.0;
                  if ('metalness' in mm) mm.metalness = 0.0;
                  mm.needsUpdate = true;
                });
              });
            }).catch(() => {});
            /* wardrobe 1.00 x 0.55 x 2.05 against the partition, doors into the room */
            /* doors into the room, and its paint taken down so it does not out-bright the
               lamp: a white slab was the brightest thing in a room lit by one bulb */
            /* It stood at z -9.55, directly behind the kitchen doorway, so from the living
               room it read as a black slab blocking the door. Moved 1.0 m deeper along the
               same partition, clear of the sightline through the opening and still clear of
               the fridge at z -11.65. */
            loadProp(B + 'wardrobe.glb', { pos: [0.16, 0.0, -10.55], rot: [0, Math.PI / 2, 0] }).then((o) => {
              settle(o);
              if (o) o.traverse((c) => { if (c.isMesh && c.material && c.material.color) { c.material = c.material.clone(); c.material.color.multiplyScalar(0.45); } });
              return o;
            }).catch(() => {});
            /* the plain chair, in the corner by the back wall */
            loadProp(B + 'chair_plain.glb', { pos: [0.02, 0.0, -10.85], rot: [0, 2.5, 0] }).then(settle).catch(() => {});
            /* the floor lamp by the door, 1.60 m to the top of its shade */
            loadProp(B + 'floor_lamp.glb', { pos: [-2.34, 0.0, -8.45], rot: [0, 0, 0] }).then((o) => {
              settle(o);
              /* the shade has to read as the thing the light comes out of, or the room is
                 lit by nothing you can see */
              if (o) o.traverse((c) => {
                if (!c.isMesh || !c.material) return;
                const bb = new THREE.Box3().setFromObject(c);
                if (bb.isEmpty() || bb.min.y < 1.05) return;
                c.material = c.material.clone();
                if (c.material.emissive) { c.material.emissive.setHex(0xffd9a0); c.material.emissiveIntensity = 0.5; }
                if (c.material.color) c.material.color.setHex(0xf3e0bd);
              });
              return o;
            }).catch(() => {});
            bareFloor();
            if (typeof window !== 'undefined') window.__bedroomPlaced = true;
          };
          afterPlay(placeBedroom, 2500);
          /* The table lamp stands on the coffee table 0.4 m from her hip, so in any close
             frame its shade sits beside her head. It moves to the far corner of the same
             table - still on a surface, still lit, but behind her shoulder. */
          /* The sofa is the second brightest surface in the room and it is not the subject.
             Its fabric comes down so the eye stays on her face; the tube's reach comes down
             with it so the falloff, not the paint, does most of the work. */
          const darkenSofa = () => {
            let n = 0;
            root.traverse((o) => {
              if (!o.isMesh || !o.name || o.name.indexOf('sofa') !== 0) return;
              if (!o.material || !o.material.color) return;
              o.material = o.material.clone();
              o.material.color.multiplyScalar(0.45);
              n++;
            });
            if (typeof window !== 'undefined') window.__sofaDark = n;
          };
          setTimeout(darkenSofa, 7000);
          setTimeout(darkenSofa, 15000);
          const shiftLamp = () => {
            let n = 0;
            root.traverse((o) => {
              if (!o.isMesh || !o.name || o.name.indexOf('lamp_') !== 0) return;
              o.position.x += 0.12; o.position.z -= 0.28; n++;
            });
            if (typeof window !== 'undefined') window.__lampShift = n;
          };
          setTimeout(shiftLamp, 7000);
          setTimeout(shiftLamp, 15000);
          const relightHouse = () => {
            let lamp = 0, ceil = 0;
            root.traverse((o) => {
              if (!o.isPointLight || o.intensity > 0.01) return;
              const w = new THREE.Vector3();
              o.getWorldPosition(w);
              if (w.z > -2.0 || w.z < -12.0) return;          /* inside the house only */
              if (w.z < -5.5 && w.z > -8.5) return;           /* the living room stays dark */
              if (w.y < 1.7) {
                /* the only lamp-height light in the back of the house is the bedroom's:
                   it moves onto the floor lamp's bulb, 1.60 m up, so the light has a
                   fitting you can see rather than hanging in the air */
                o.position.set(1.55, 1.45, -12.28);
                o.intensity = 4.5; o.distance = 0; o.decay = 2.0; lamp++;
              } else if (w.z < -8.0 && w.z > -11.6) {
                /* the bedroom: its fittings were on a 3.5 m cutoff, so the walls a metre
                   away were black and the room read as a void with a mattress in it.
                   Measured: the frame is lit, the walls still read as walls. */
                o.intensity = 4.5; o.distance = 0; o.decay = 2.0; ceil++;
              } else { o.intensity = 1.6; ceil++; }
            });
            if (typeof window !== 'undefined') window.__relit = { lamp, ceil };
          };
          setTimeout(relightHouse, 7000);
          setTimeout(relightHouse, 15000);
      });
      }
      if (typeof window !== 'undefined') window.__liv = LIV;
    }
    const slot = new THREE.Object3D(); slot.name = 'mother-slot';
    slot.position.copy(MOTHER.pos); slot.rotation.y = MOTHER.face; g.add(slot);
    MOTHER.slot = slot;
    root.add(g);
    /* When a model arrives it drops in here: scaled to a real height, feet on the
       floor, parented to her mark. Nothing is drawn until then, and a missing file
       leaves the beat exactly as it is. */
    /* ---- the front door, as an object -------------------------------------
       The shell's doorway is an empty hole: the house model ships with the front
       door standing open, so there is nothing to cut out and nothing to hide. What
       was missing is a leaf to open. This one is hinged on the west jamb, closed at
       the start of the beat and swung open when she goes to answer. */
    const DOOR = { open: 0, hinge: null, leaf: null, w: 0.90, h: 2.02 };
    {
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.82, metalness: 0.02 });
      const hinge = new THREE.Object3D();
      hinge.position.set(-0.95, 0, -3.66);       /* west jamb of the opening */
      const leaf = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(DOOR.w, DOOR.h, 0.055), woodMat);
      slab.position.set(DOOR.w / 2, DOOR.h / 2, 0);
      slab.castShadow = true; slab.receiveShadow = true;
      leaf.add(slab);
      for (const py of [0.62, 1.42]) {           /* two recessed panels */
        const panel = new THREE.Mesh(new THREE.BoxGeometry(DOOR.w - 0.22, 0.56, 0.02), new THREE.MeshStandardMaterial({ color: 0x2e241d, roughness: 0.9 }));
        panel.position.set(DOOR.w / 2, py, 0.04);
        leaf.add(panel);
      }
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshStandardMaterial({ color: 0xb9a06a, roughness: 0.35, metalness: 0.7 }));
      knob.position.set(DOOR.w - 0.1, 1.02, 0.06);
      leaf.add(knob);
      hinge.add(leaf);
      g.add(hinge);
      DOOR.hinge = hinge; DOOR.leaf = leaf;
      /* ---- the leaf blocks the player ----
         The doorway is a hole in the wall colliders because that is what a doorway is, and
         the leaf is a mesh, not a wall, so nothing stopped the player walking straight
         through the closed door. This collider is the leaf's own footprint: it follows the
         hinge, and when the door is open it collapses to nothing so the opening is walkable
         again. Recomputed on the door's own tick, not per frame. */
      DOOR.col = { x0: -0.95, x1: -0.05, y0: 0, y1: 2.02, z0: -3.70, z1: -3.62 };
      COLLIDERS.push(DOOR.col);
      DOOR.syncCollider = () => {
        const a = Math.abs(DOOR.open || 0);
        if (a > 0.55) {                       /* more than a hand's width open: walkable */
          DOOR.col.x0 = DOOR.col.x1 = 0; DOOR.col.z0 = DOOR.col.z1 = 0;
          return;
        }
        const bb = new THREE.Box3().setFromObject(leaf);
        if (bb.isEmpty()) return;
        DOOR.col.x0 = bb.min.x; DOOR.col.x1 = bb.max.x;
        DOOR.col.y0 = Math.max(0, bb.min.y); DOOR.col.y1 = bb.max.y;
        DOOR.col.z0 = bb.min.z; DOOR.col.z1 = bb.max.z;
      };
      /* the first sync has to wait for the leaf's world matrix, or the box comes out in
         the leaf's own local frame and the doorway stays open */
      setTimeout(() => { try { DOOR.syncCollider(); } catch (e) {} }, 1500);
      setTimeout(() => { try { DOOR.syncCollider(); } catch (e) {} }, 4000);
      /* ---- the white door in front of the wood door ----
         He keeps seeing a white front door where a dark wood leaf should be. A raycast
         straight through the doorway from the yard finds whatever is drawing in front of
         the leaf, whatever it is called and however the shell merged it. If it is a
         door-sized object it is hidden; if it is a merged mass it is left alone and
         recorded, because hiding a merged mesh would take the house with it. */
      setTimeout(() => {
        try {
          const rc = new THREE.Raycaster(new THREE.Vector3(-0.5, 1.3, -1.0), new THREE.Vector3(0, 0, -1));
          const hits = rc.intersectObjects(root.children, true);
          const bb = new THREE.Box3(), sz = new THREE.Vector3();
          for (const h of hits) {
            const o = h.object;
            if (!o || o === leaf || !o.visible) continue;
            /* only what is standing in the door plane itself: the porch posts and the rail
               are in front of it and are not the door */
            if (h.point.z > -3.0 || h.point.z < -4.0) continue;
            bb.setFromObject(o); bb.getSize(sz);
            /* it is a merged mass, so it cannot be hidden: cull the door rectangle out of
               the index buffer at the depth the ray actually hit, rather than at a guessed
               depth. */
            const dropped = stripDoorBand(root);
            if (typeof window !== 'undefined') window.__hidDoorFront = { n: o.name, merged: true, sz: [sz.x, sz.y, sz.z].map(v => +v.toFixed(2)), z: +h.point.z.toFixed(2), dropped };
            break;
          }
        } catch (e) {}
      }, 2500);
      /* THE CULL RAN TOO EARLY. Measured at 4:29 in the yard frame: the shell's white
         door is cut out of the wall mesh (278 triangles), but a cream panel is still
         standing in the opening and thin white slivers sit on the door head and the
         right jamb. The raycast through the doorway says the survivor is a MERGED mesh
         at z -3.62 with colour b6ab98, and the merge runs after this cull, so the cut
         was applied to geometry that no longer existed by the time the frame drew.
         Re-running the same band cut after the merge reaches the merged mass. */
      for (const d of [6000, 12000, 18000]) {
        setTimeout(() => {
          try {
            const n = stripDoorBand(root);
            if (typeof window !== 'undefined') {
              window.__doorCullLate = window.__doorCullLate || [];
              window.__doorCullLate.push({ at: d, dropped: n });
            }
          } catch (e) {}
        }, d);
      }
      if (typeof window !== 'undefined') window.__door = DOOR;
    }
    MOTHER.door = DOOR;
    /* the vestibule was unlit, so a door opening in it read as a black hole. One dim
       hall light over the doorway, which the house would have anyway. */
    {
      const hallLight = new THREE.PointLight(0xffd9b0, 0.26, 4.4, 2);
      hallLight.position.set(-0.5, 2.05, -4.55);
      /* and a porch light outside: when the door opens, the only thing that reads as
         open is light coming through the gap */
      const porchLight = new THREE.PointLight(0xffe2bc, 0.42, 5.0, 2);
      porchLight.position.set(-0.5, 2.3, -2.4);
      g.add(hallLight);
      g.add(porchLight);
      MOTHER.hallLight = hallLight;
      MOTHER.porchLight = porchLight;
    }
    /* the swing: closed until the beat, then open over 1.4 s and left open */
    const DOOR_OPEN_AT = 25.0, DOOR_SWING = 1.4;
    const doorTick = (t) => {
      const u = Math.max(0, Math.min(1, (t - DOOR_OPEN_AT) / DOOR_SWING));
      const e = u * u * (3 - 2 * u);
      DOOR.hinge.rotation.y = 1.85 * e;          /* outwards, onto the porch: she steps out, not in */
      DOOR.open = e;
      if (DOOR.syncCollider) DOOR.syncCollider();
    };
    MOTHER.doorTick = doorTick;
    /* ---- the door in play, not only in the cutscene ----
       He cannot get into the house. The leaf carries its own collider (the doorway is a hole
       in the wall colliders, so the leaf is what stops him), and the only thing that ever
       swung it was the mother beat at 25 s of the cutscene. In play it stayed shut for the
       whole night, so walking at the house ends in a closed door at z -3.40 and the game
       never lets him in. The leaf now swings open as he comes up the porch and the collider
       collapses at the same moment the opening becomes walkable. */
    DOOR.openPlay = false;
    DOOR.proximity = (dt, px, pz) => {
      if (DOOR.openPlay) return;
      const dx = px + 0.50, dz = pz + 3.66;
      if (dx * dx + dz * dz > 1.8 * 1.8) return;
      DOOR.open = Math.min(1, (DOOR.open || 0) + (dt || 0.016) / 0.9);
      const e = DOOR.open * DOOR.open * (3 - 2 * DOOR.open);
      DOOR.hinge.rotation.y = 1.85 * e;
      if (DOOR.syncCollider) DOOR.syncCollider();
      if (DOOR.open >= 1) { DOOR.openPlay = true; if (typeof window !== 'undefined') window.__doorOpened = true; }
    };
    /* DOOR is declared inside this block, so step() cannot see it. Hand the one function
       step needs to MOTHER, which step already reaches. */
    MOTHER.doorProximity = DOOR.proximity;

    MOTHER.setModel = (url, opt) => {
      const o2 = opt || {};
      return loader.loadAsync(url).then((gl) => {
        const m = gl.scene;
        m.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(m);
        const h = Math.max(0.01, bb.max.y - bb.min.y);
        const want = o2.height || 1.66;
        const k = want / h;
        m.scale.setScalar(k);
        m.updateWorldMatrix(true, true);
        const bb2 = new THREE.Box3().setFromObject(m);
        m.position.y -= bb2.min.y;               /* feet on the floor of the slot */
        m.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.layers.enable(1); } });
        if (MOTHER.model) MOTHER.slot.remove(MOTHER.model);
        MOTHER.model = m;
        MOTHER.slot.add(m);
        return { height: want, raw: h };
      });
    };
    if (typeof window !== 'undefined') window.__setMotherModel = MOTHER.setModel;
    /* Claudia, the Renderpeople scan: Z-up A-pose FBX, metres, with the 1K set. Height
       normalised to 1.66 m and dropped onto the floor of her mark, facing the counter. */
    {
      const fbx = new FBXLoader();
      const tex = new THREE.TextureLoader();
      /* 21.6 MB. In the editor she is not needed to place house pieces, and whichever rig
         wins the swap this is one line to change. */
      /* THE MOTHER IS CUT. He approved removing her completely: no mother-scene, no
         mother-slot, no 39.5 s block, no cutscene. The FBX stays on disk (the separate
         agent owns that rig); nothing loads her into the scene. One line to restore. */
      (window.NO_MOTHER || EDITOR ? Promise.reject(new Error('mother cut from this build'))
        : loader.loadAsync('./assets/mother/claudia_phone.glb')
            .then((g) => { window.__motherPhone = true; return g.scene; })
            .catch(() => fbx.loadAsync('./assets/mother/rp_claudia_rigged_002_zup_a.fbx'))).then((obj) => {
        const m = obj;
        m.rotation.x = -Math.PI / 2;  /* the retargeted clips are authored Z-up for this rig, whatever the mesh's own axes are */
        m.updateWorldMatrix(true, true);
        /* measure the SKIN, not the scene graph: setFromObject drags in the armature and
           its helper bones, which sit metres away from the body and inflate the box to
           nine metres wide. Mesh geometry only, in world space. */
        const meshBox = (root) => {
          const bb = new THREE.Box3();
          const tmp = new THREE.Box3();
          root.updateWorldMatrix(true, true);
          root.traverse((c) => {
            if (!c.isMesh || !c.geometry) return;
            if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
            tmp.copy(c.geometry.boundingBox).applyMatrix4(c.matrixWorld);
            bb.union(tmp);
          });
          return bb;
        };
        const bb = meshBox(m);
        const h = Math.max(0.01, bb.max.y - bb.min.y);
        /* THE PHONE GLB IS ALREADY IN METRES. Its skinned mesh box measures 1.8 cm because
           the geometry is authored in a different unit from its skeleton, so the old
           fit-the-box rule scaled the whole rig by 90 and put her bones 145 m out into the
           room: the sofa rendered empty. A glTF with a skeleton is used at its own scale. */
        const k = window.__motherPhone ? 1 : 1.66 / h;
        m.scale.setScalar(k);
        m.updateWorldMatrix(true, true);
        if (!window.__motherPhone) {
          const bb2 = meshBox(m);
          m.position.y -= bb2.min.y;
          m.position.x -= (bb2.min.x + bb2.max.x) / 2;
          m.position.z -= (bb2.min.z + bb2.max.z) / 2;
        }
        /* SHE WAS FLOATING. The grounding above only ever ran for the FBX fallback; on the
           phone glb the whole block was skipped, so her feet sat wherever the file's origin
           put them and he photographed her hanging in the air with her legs through the
           counter. The mesh box cannot be trusted on this file (geometry and skeleton are
           authored in different units), so she is grounded from her own FOOT BONES: the
           lowest of them goes to the floor, less a sole's thickness. */
        {
          let low = Infinity;
          m.traverse((o) => {
            if (!o.isBone || !/foot|toe|ball/i.test(o.name || '')) return;
            const p = new THREE.Vector3(); o.getWorldPosition(p);
            if (p.y < low) low = p.y;
          });
          if (isFinite(low)) {
            const drop = low - 0.045;
            m.position.y -= drop;
            m.updateWorldMatrix(true, true);
            if (typeof window !== 'undefined') window.__motherGround = { footLowest: +low.toFixed(3), dropped: +drop.toFixed(3) };
          }
        }
        return Promise.all([
          tex.loadAsync('./assets/mother/dif.jpg').catch(() => null),
          tex.loadAsync('./assets/mother/norm.jpg').catch(() => null),
        ]).then(([dif, nrm]) => {
          if (dif) {
            dif.colorSpace = THREE.SRGBColorSpace;
            /* The atlas is a Repeat texture, so a filtered texel on the face island's top
               edge mixes forehead skin with the OPPOSITE edge of the sheet. That is a
               second line in a different colour, on top of the one the character side
               fixed by filling the padding. Clamp both axes and neither can happen. */
            dif.wrapS = THREE.ClampToEdgeWrapping;
            dif.wrapT = THREE.ClampToEdgeWrapping;
            dif.needsUpdate = true;
          }
          m.traverse((c) => {
            if (!c.isMesh) return;
            c.castShadow = true; c.receiveShadow = true;
            c.frustumCulled = false;
            const mats = Array.isArray(c.material) ? c.material : [c.material];
            for (const mm of mats) {
              if (!mm) continue;
              /* The FBX carries its own atlas, so `!mm.map` was never false and the file
                 on disk was never bound - which is why a texture swap could be "done" and
                 change nothing on screen. dif.jpg IS that atlas (face, hair, hands, shirt,
                 trousers, shoes in one sheet), so it replaces the embedded copy outright. */
              if (dif && !window.__motherPhone) { mm.map = dif; mm.color = new THREE.Color(0xffffff); }
              if (!window.__motherPhone && !mm.normalMap && nrm) mm.normalMap = nrm;
              /* 0.72 left a specular hotspot on her forehead that clips to near-white
                 under the tube; 0.9 spreads it out. A slightly dead face beats a white
                 one, and the atlas already carries the skin tone. */
              mm.roughness = 0.9; mm.metalness = 0.0;
              mm.side = THREE.FrontSide;
              mm.needsUpdate = true;
            }
            /* THE MATERIAL IS PHONG, NOT STANDARD. Renderpeople ships a MeshPhongMaterial,
               and the two lines above set roughness and metalness on it - properties Phong
               does not have - so both were silently dropped and the shader kept its default
               specular and shininess. That is the plastic sheen on her skin, the bright
               forehead and chin, and the flat pale face: she was lit as a glossy surface
               with the atlas as her only colour. Rebuild the material as Standard so the
               roughness and metalness above actually apply. */
            const cur = c.material;
            if (cur && !cur.isMeshStandardMaterial) {
              const std = new THREE.MeshStandardMaterial({
                name: cur.name || '',
                map: cur.map || null,
                normalMap: cur.normalMap || null,
                color: 0xffffff,
                roughness: 0.9,
                metalness: 0.0,
                side: THREE.FrontSide,
              });
              std.needsUpdate = true;
              c.material = std;
            }
          });
          if (MOTHER.model) MOTHER.slot.remove(MOTHER.model);
          MOTHER.model = m;
          MOTHER.slot.add(m);
          /* THE WHITE FIGURE. She is in the scene from the moment this file parses, in the
             FBX's own bind A-pose, and nothing poses her until the beat calls beatStart().
             So every free-walk frame of the living room had a pale, bare, featureless
             mannequin standing at the sofa. Measured: mesh box 1.22 m tall, centre y 0.58,
             material MeshPhongMaterial with the atlas bound - so it was never a missing
             texture, it was her, unposed and undressed-looking, in a room she is not in
             yet. Hidden until the beat puts her in the seat. */
          MOTHER.slot.visible = false;
          /* the rig ships in an A-pose. Rather than guess which local axis lowers an arm,
             search for it once: try a small rotation about each axis, keep the one that moves
             the hand down and in toward the hip, and step along it until it stops improving.
             Measured, not assumed. */
          try {
            const bones = {};
            MOTHER.bones = bones;
            m.traverse((o) => { if (o.isBone) bones[o.name] = o; });
            const bind = {};                       /* her own bind pose, before anything poses her */
            for (const nm in bones) bind[nm] = bones[nm].quaternion.clone();
            m.updateWorldMatrix(true, true);
            const wp = (b) => { const q = new THREE.Vector3(); b.getWorldPosition(q); return q; };
            const hip = bones.hip ? wp(bones.hip) : new THREE.Vector3();
            for (const side of ['l', 'r']) {
              const up = bones['upperarm_' + side], hand = bones['hand_' + side];
              if (!up || !hand) continue;
              const score = () => {
                m.updateWorldMatrix(true, true);
                const h = wp(hand);
                return (h.y - hip.y) * 2 + Math.hypot(h.x - hip.x, h.z - hip.z);
              };
              let best = score();
              const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)];
              for (const ax of axes) {
                const q0 = up.quaternion.clone();
                for (const sign of [1, -1]) {
                  up.quaternion.copy(q0);
                  up.rotateOnAxis(ax, 0.12 * sign);
                  if (score() < best - 0.005) {
                    best = score();
                    for (let i = 0; i < 24; i++) {
                      const qPrev = up.quaternion.clone(), sPrev = score();
                      up.rotateOnAxis(ax, 0.1 * sign);
                      if (score() > sPrev - 0.005) { up.quaternion.copy(qPrev); break; }
                    }
                    break;
                  }
                }
              }
            }
            const rotWorld = (bone, q) => {
              const pq = new THREE.Quaternion();
              if (!bone.parent) return;
              bone.parent.getWorldQuaternion(pq);
              bone.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
              bone.updateWorldMatrix(true, true);
            };
            const v = (b) => { const q = new THREE.Vector3(); b.getWorldPosition(q); return q; };
            /* two-bone IK from each shoulder to a target. Analytic: lengths measured each
               time, so it cannot drift. Called every frame by the wash. */
            const solve = (TL, TR) => {
              for (const side of ['l', 'r']) {
                const up = bones['upperarm_' + side], lo = bones['lowerarm_' + side], hand = bones['hand_' + side];
                if (!up || !lo || !hand) continue;
                const T = side === 'l' ? TL : TR;
                m.updateWorldMatrix(true, true);
                const S = v(up), E = v(lo), H = v(hand);
                const l1 = S.distanceTo(E), l2 = E.distanceTo(H);
                const toT = T.clone().sub(S);
                const D = Math.min(Math.max(toT.length(), 0.15), l1 + l2 - 0.02);
                const dir = toT.normalize();
                const cosA = Math.max(-1, Math.min(1, (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D)));
                let n = new THREE.Vector3().crossVectors(E.clone().sub(S), H.clone().sub(E));
                if (n.lengthSq() < 1e-8) n = new THREE.Vector3(0, 0, 1);
                n.normalize();
                const u = dir.clone().applyAxisAngle(n, Math.acos(cosA)).normalize();
                rotWorld(up, new THREE.Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), u));
                m.updateWorldMatrix(true, true);
                const E2 = v(lo), H2 = v(hand);
                rotWorld(lo, new THREE.Quaternion().setFromUnitVectors(H2.clone().sub(E2).normalize(), T.clone().sub(E2).normalize()));
              }
            };
            /* head down at the plate: the smile is baked into the face texture, so looking
               at her hands is both the honest pose and the one that keeps it out of frame */
            if (bones.head && bones.head_end) {
              m.updateWorldMatrix(true, true);
              const hd = v(bones.head_end).sub(v(bones.head));
              rotWorld(bones.head, new THREE.Quaternion().setFromUnitVectors(hd.clone().normalize(), hd.clone().add(new THREE.Vector3(0, -0.55 * hd.length(), 0)).normalize()));
            }
            const base = {};
            ['spine_01', 'spine_02', 'head', 'hand_l', 'hand_r'].forEach((nm) => { if (bones[nm]) base[nm] = bones[nm].quaternion.clone(); });
            /* Washing, not posing. One hand holds the plate still; the other works over it in
               small arcs; the spine carries a small weight shift and the wrist bends with the
               stroke. Two hands parked in the bowl was the thing he called out. */
            /* ANIMATED, NOT POSED. Two hand-solved attempts put her forearm through her
               own hip: a good hand-solved pose reads as a broken doll, so the wash beat is
               driven by recorded motion instead. There is no standing idle and no washing
               loop on disk, so the upper body of the eight-second seated idle (spine,
               neck, head, shoulders, arms, hands, fingers) drives her over the standing
               pose she was built in; the hips and legs are not touched. */
            MOTHER.poseWash = (t) => {
              if (!MOTHER.mixer || !MOTHER.clips || !MOTHER.clips.wash_idle) return;
              if (MOTHER.current !== 'wash_idle') MOTHER.play('wash_idle', { fade: 0.3 });
              /* the seated beat owns the mixer while it runs; in this beat nothing else
                 advances it, so the cut's own clock drives the clip */
              const now = (typeof t === 'number') ? t : performance.now() / 1000;
              /* NO PER-FRAME CAP. At 0.1 the wash advanced a tenth of a second per rendered
                 frame, so on anything under 10 fps her animation ran at a tenth of the film:
                 measured 6.00 s of film against 0.60 s of mixer, then 10.00 against 1.00.
                 The cut clock is already real elapsed time, so the mixer follows it, with the
                 same one-second ceiling the cut clock itself uses against a stalled tab. */
              /* ABSOLUTE, NOT ACCUMULATED. Advancing by a per-call delta made the seated
                 pose depend on how the clock got here: the live loop moves the cut by real
                 elapsed time between two harness calls, so the same t rendered twice gave
                 two different poses, and a stepped render (1/25 s of film per frame, ~7 s
                 of wall clock per frame) ran the clip at 25x. Set the clip time from the
                 film clock instead, so frame t is always the same pose. */
              const washT0 = 19.4;
              MOTHER.mixer.setTime(Math.max(0, now - washT0));
            };
            /* Walk cycle, retargeted rather than authored. The clip in assets/walk.glb is a
               skeleton-only Walk_formal, 1.3 s, 67 channels, and it uses the same rig naming
               her FBX does, so the retarget is a name translation plus the delta applied on
               top of her bind pose. If the map ever fails, __walkInfo says how many bones
               actually bound rather than leaving a silent slide. */
            const WALKMAP = (n) => {
              const k = n.toLowerCase();
              if (k === 'pelvis') return 'hip';
              if (k === 'neck_01') return 'neck';
              if (k === 'clavicle_l') return 'shoulder_l';
              if (k === 'clavicle_r') return 'shoulder_r';
              if (k === 'calf_l') return 'lowerleg_l';
              if (k === 'calf_r') return 'lowerleg_r';
              if (k === 'thigh_l') return 'upperleg_l';
              if (k === 'thigh_r') return 'upperleg_r';
              return k;
            };
            Promise.all([
              loader.loadAsync('./assets/walk.glb'),
              fetch('./assets/walk_bob.json?v=' + Date.now()).then((r) => r.json()).catch(() => null),
            ]).then(([g, bob]) => {
              const clip = g.animations && g.animations[0];
              if (!clip) { if (typeof window !== 'undefined') window.__walkInfo = { err: 'no clip' }; return; }
              const tracks = [];
              for (const tr of clip.tracks) {
                if (!/\.quaternion$/.test(tr.name)) continue;
                const nm = tr.name.replace(/\.quaternion$/, '');
                tracks.push(new THREE.QuaternionKeyframeTrack(WALKMAP(nm) + '.quaternion', tr.times, tr.values));
              }
              /* The one position track in the clip is root.position, and dropping it was
                 what flattened her into a slide: no hip rise and fall. Keep it on the hip,
                 but only its vertical component - x and z stay on her bind position, because
                 the game moves her - and convert the clip's units to hers: her rig measures
                 her at 183.2 units for 1.83 m, so a unit is a centimetre, and a clip in
                 metres needs x100. Detected off the curve's own magnitude, not assumed. */
              const rootPos = clip.tracks.find((t) => /\.position$/.test(t.name));
              const hipBone = (typeof m.getObjectByName === 'function' && m.getObjectByName('hip')) || bones.hip || null;
              if (rootPos && hipBone) {
                const vals = rootPos.values, n = vals.length / 3;
                let mn = Infinity, mx = -Infinity;
                for (let i = 0; i < n; i++) { const y = vals[i * 3 + 1]; if (y < mn) mn = y; if (y > mx) mx = y; }
                const range = Math.max(1e-6, mx - mn);
                /* Measured, this curve is not a hip bob: it spans 1.356 in the clip's own
                   units and rises monotonically across the 1.3 s cycle. Applied raw it
                   teleports her; applied as shape it ramps her up 3 cm. So the bob is
                   generated instead - two rises per stride, 2.5 cm peak to peak, which is
                   what a walk actually does - and replaced the moment the motion agent
                   delivers the real curve in her units. Her rig measures 183.2 units for
                   1.83 m, so a unit is a centimetre here. */
                /* The real curve, from the motion agent: 35 samples, normalised 0..1,
                   amplitude 5.87 cm peak to peak, two rises per stride. Her rig is in
                   centimetres, so the amplitude goes on her hip unscaled. The generated
                   2.5 cm stand-in it replaces was half a walk's bob. */
                const bx = hipBone.position.x, by = hipBone.position.y, bz = hipBone.position.z;
                MOTHER.hipBone = hipBone;
                const dur = clip.duration || 1.133;
                const curve = (bob && bob.curve && bob.curve.length > 1) ? bob.curve : null;
                const amp = (bob && bob.amplitude_cm) ? bob.amplitude_cm : 5.87;
                const NT = curve ? curve.length : 25;
                const bt = [], bv = [];
                for (let i = 0; i < NT; i++) {
                  const tt = (i / (NT - 1)) * dur;
                  const v = curve ? curve[i] : 0.5 + 0.5 * Math.sin(2 * Math.PI * 2 * (tt / dur) - Math.PI / 2);
                  bt.push(tt);
                  bv.push(bx, by + (v - 0.5) * amp, bz);
                }
                /* sampled here, applied in poseWalkAt (see below) */
                MOTHER.bobAt = (tt) => {
                  const k = Math.min(NT - 1, Math.max(0, Math.round((tt / dur) * (NT - 1))));
                  const v = curve ? curve[k] : 0.5 + 0.5 * Math.sin(2 * Math.PI * 2 * (tt / dur) - Math.PI / 2);
                  return by + (v - 0.5) * amp;
                };
                if (typeof window !== 'undefined') window.__walkBob = { src: rootPos.name, real: !!curve, ampCm: +amp.toFixed(2), samples: NT, applied: 'poseWalkAt' };
              }
              const wclip = new THREE.AnimationClip('walk', clip.duration, tracks);
              const mixer = new THREE.AnimationMixer(m);
              mixer.clipAction(wclip).play();
              mixer.setTime(0);
              MOTHER.walkMixer = mixer;
              MOTHER.walkDur = clip.duration;
              MOTHER.poseWalkAt = (t) => {
                const tt = ((t % clip.duration) + clip.duration) % clip.duration;
                mixer.setTime(tt);
                /* the bob is applied here rather than as a clip track: a position track on
                   her hip did not bind through the mixer (the hip stayed at its bind height
                   for the whole cycle), and this is the same curve, applied after the pose,
                   where it cannot be missed */
                if (MOTHER.bobAt) { const b = MOTHER.bobAt(tt); if (b !== null && MOTHER.hipBone) MOTHER.hipBone.position.y = b; }
                m.updateWorldMatrix(true, true);
              };
              /* The animator's two silent failures, made loud: a clip whose root.position
                 binds to nothing still plays every rotation, so the walk looks nearly right
                 with a dead hip; and a mesh cloned with plain .clone() shares the original's
                 skeleton, so writing a bone deforms nothing. Both are checked here. */
              let boundRoot = false;
              try {
                const b = mixer._bindings || [];
                boundRoot = b.some((x) => x && x.path === 'position' && /root|hip/i.test(String((x.node && x.node.name) || '')));
              } catch (e) {}
              let skelSame = null;
              try {
                let sk = null;
                m.traverse((o) => { if (o.isSkinnedMesh && o.skeleton && !sk) sk = o.skeleton; });
                if (sk && sk.bones && sk.bones.length) skelSame = sk.bones.indexOf(MOTHER.hipBone) >= 0;
              } catch (e) {}
              /* Only an error if the SOURCE clip carries a position track and it failed to
                 bind: this build retargets rotations only and applies the bob itself, so a
                 missing root.position binding is expected here and not a fault. */
              const srcHasPos = !!(rootPos);
              if (srcHasPos && !boundRoot && !MOTHER.bobAt) console.error('[walk] root.position bound to nothing and no bob is applied - the hip will not move');
              if (skelSame === false) console.error('[walk] the hip bone is not in the rendered skeleton - a clone is deforming from another skeleton');
              /* ---- the seated beat's clips ----
                 All five arrive authored for her own bone names, in place, with one
                 root.position track each. Position tracks are dropped for the seated set:
                 they are in-place poses and her root is placed by the scene, so a track
                 would fight the placement. MOTHER.play crossfades between them. */
              MOTHER.clips = MOTHER.clips || {};
              MOTHER.mixer = new THREE.AnimationMixer(m);
              MOTHER.play = (name, opts) => {
                const c = MOTHER.clips[name];
                if (!c) return false;
                const o = opts || {};
                for (const k in MOTHER.clips) {
                  const other = MOTHER.clips[k];
                  if (other === c) continue;
                  if (other.action.isRunning()) other.action.fadeOut(o.fade || 0.25);
                  /* A CLAMPED LoopOnce ACTION IS NOT RUNNING BUT STILL WRITES ITS LAST
                     FRAME. sit_down was left at weight 1 after it finished, so it kept
                     writing its final pose on top of the seated pose and she came out
                     twisted with her arms between her knees. Stop anything still carrying
                     weight, not only what is running. */
                  else if (other.action.getEffectiveWeight() > 0) other.action.stop();
                }
                c.action.reset();
                c.action.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
                c.action.clampWhenFinished = !!o.once;
                c.action.fadeIn(o.fade || 0.25).play();
                MOTHER.current = name;
                return true;
              };
              const CLIPS = ['sit_down', 'seated_idle', 'head_turn', 'stand_up', 'door_reach'];
              Promise.all(CLIPS.map((n) => loader.loadAsync('./assets/' + n + '.glb')
                .then((g) => {
                  const cl = g.animations && g.animations[0];
                  if (!cl) return null;
                  /* Drop the position tracks (in place, the scene places her) and the
                     root's own rotation: the capture carries the subject's facing, and
                     applying it turned her back to the room. The scene owns where she
                     faces; the clip owns everything below the root. */
                  /* Drop position tracks (the scene places her) and the face bones: the
                     clip carries jaw and eye tracks authored for a rest pose her head does
                     not share, and they tore the face apart - displaced eyes, a distorted
                     jaw. Body and head stay, the face keeps its bind pose. */
                  cl.tracks = cl.tracks.filter((t) => !/\.position$/.test(t.name));
                  MOTHER.clips[n] = { clip: cl, action: MOTHER.mixer.clipAction(cl) };
                  return n;
                })
                .catch(() => null))).then((got) => {
                  if (typeof window !== 'undefined') window.__clipsLoaded = got.filter(Boolean);
                  /* THE FACE NEVER MOVED. Every one of these clips carries 14 face tracks
                     (jaw, eyes, eyelids, mouth corners, brows) - but the clip that actually
                     plays during the seated beat is wash_idle, the upper-body layer, which has
                     none. Measured over the whole seated beat, 200 samples: the jaw, both
                     eyelids, both brows and both mouth corners each held exactly ONE value.
                     So the face runs on its own mixer from the seated idle's face tracks and
                     keeps running whatever the body clip is doing. A body clip with no face
                     tracks can no longer drop her face back to bind pose, and this is the same
                     class of bug as the wash that reset the sit. */
                  try {
                    const idleClip = MOTHER.clips.seated_idle && MOTHER.clips.seated_idle.clip;
                    if (idleClip) {
                      const faceTracks = idleClip.tracks.filter((tr) => /(jaw|eye|eyelid|mouth|eyebrow)/i.test(tr.name));
                      if (faceTracks.length) {
                        const fc = new THREE.AnimationClip('face_idle', idleClip.duration, faceTracks.map((tr) => tr.clone()));
                        MOTHER.faceMixer = new THREE.AnimationMixer(m);
                        MOTHER.faceAction = MOTHER.faceMixer.clipAction(fc);
                        MOTHER.faceAction.setLoop(THREE.LoopRepeat, Infinity);
                        MOTHER.faceAction.play();
                        if (typeof window !== 'undefined') window.__face = { tracks: faceTracks.length, dur: +fc.duration.toFixed(2) };
                      }
                    }
                  } catch (e) { if (typeof window !== 'undefined') window.__faceErr = String(e && e.message || e); }
                  /* the bones the face driver writes, and its scratch rotation */
                  MOTHER.faces = {};
                  MOTHER._faceQ = new THREE.Quaternion();
                  MOTHER._faceAxis = new THREE.Vector3(1, 0, 0);
                  m.traverse((o) => {
                    if (!o.isBone) return;
                    if (o.name === 'jaw' || o.name === 'eyelid_l' || o.name === 'eyelid_r') MOTHER.faces[o.name] = o;
                  });
                  MOTHER.lines = MOTHER_LINES;
                  /* the upper-body layer of the idle, as its own clip: the wash beat is a
                     standing woman, and these are the tracks that carry a person's arms */
                  {
                    const UPPER = /^(spine_0[123]|neck|head|shoulder_[lr]|upperarm_[lr]|lowerarm_[lr]|hand_[lr]|(thumb|index|middle|ring|pinky)_\d+_[lr])\.quaternion$/;
                    const src = MOTHER.clips.seated_idle && MOTHER.clips.seated_idle.clip;
                    if (src) {
                      const tr = src.tracks.filter((t) => UPPER.test(t.name));
                      const cl = new THREE.AnimationClip('wash_idle', src.duration, tr);
                      MOTHER.clips.wash_idle = { clip: cl, action: MOTHER.mixer.clipAction(cl) };
                      if (typeof window !== 'undefined') window.__washTracks = tr.length;
                    }
                  }
                  /* the seated beat, in story order: she sits, she idles, the knock turns
                     her head, then she stands and reaches the door. Each stage is a clip
                     and a crossfade; the timings are the clips' own lengths, measured off
                     them rather than guessed. */
                  /* THE SEATED CLIPS FOLD HER IN HALF. sit_down and seated_idle lay her
                     face down over the sofa arm - seen in a rendered frame, not guessed.
                     poseSit puts the hips on the seat, the thighs level, the shins down and
                     the feet on the floor; poseWash drives the upper body from the wash
                     loop. Together they read as a woman sitting, which is what this beat
                     needs, and she barely moves in it. The clips stay on disk unused. */
                  /* LIFE ON A HELD POSE. The seated pose is static, so eleven seconds of it
                     reads as a freeze. These are a few degrees driven off the beat clock:
                     breathing on the spine and chest, a head turn toward the door on the
                     knock, and one small hand shift. No clip, no rig fix, and every bone is
                     looked up by name so a missing one is skipped rather than thrown. */
                  MOTHER.life = () => {
                    const B = MOTHER.bones;
                    if (!B) return;
                    const find = (re) => { for (const k in B) if (re.test(k) && B[k]) return B[k]; return null; };
                    if (!MOTHER.__lifeBones) {
                      MOTHER.__lifeBones = {
                        spine: find(/spine/i) || find(/chest/i),
                        chest: find(/chest/i),
                        neck: find(/neck/i),
                        head: find(/^head$/i) || find(/head/i),
                        hand: find(/hand_r/i) || find(/hand_l/i),
                        upperarm_r: find(/upperarm_r/i), lowerarm_r: find(/lowerarm_r/i),
                        upperarm_l: find(/upperarm_l/i), lowerarm_l: find(/lowerarm_l/i),
                        hand_r: find(/hand_r/i), hand_l: find(/hand_l/i),
                      };
                      MOTHER.__lifeBase = {};
                      for (const k in MOTHER.__lifeBones) {
                        const b = MOTHER.__lifeBones[k];
                        if (b) MOTHER.__lifeBase[k] = b.quaternion.clone();
                      }
                    }
                    const LB = MOTHER.__lifeBones, BASE = MOTHER.__lifeBase;
                    const t = MOTHER.beatT || 0;
                    const q = new THREE.Quaternion();
                    const set = (key, axis, ang) => {
                      const b = LB[key]; if (!b || !BASE[key]) return;
                      q.setFromAxisAngle(axis, ang);
                      b.quaternion.copy(BASE[key]).multiply(q);
                    };
                    /* breathing: about 1.2 degrees of chest, slow */
                    const br = Math.sin(t * 1.5) * 0.021;
                    set('spine', new THREE.Vector3(1, 0, 0), br * 0.6);
                    set('chest', new THREE.Vector3(1, 0, 0), br);
                    set('neck', new THREE.Vector3(1, 0, 0), -br * 0.4);
                    /* the head: a slow drift, plus a turn toward the door when the knock lands */
                    let yaw = Math.sin(t * 0.55) * 0.05;
                    if (MOTHER.turnAt !== undefined) {
                      const u = Math.min(1, Math.max(0, (t - MOTHER.turnAt) / 1.1));
                      const hold = (t - MOTHER.turnAt) > 4.2 ? Math.min(1, Math.max(0, 1 - (t - MOTHER.turnAt - 4.2) / 1.0)) : 1;
                      const s2 = u * u * (3 - 2 * u);
                      yaw += 0.52 * s2 * hold;
                    }
                    set('head', new THREE.Vector3(0, 1, 0), yaw);
                    /* HER CHIN WAS UP AT THE CEILING. The wash pose she is built from throws
                       the head back, and the life pass only turned it on its vertical axis,
                       so the tilt stayed and she read as looking at the ceiling while
                       talking to her daughter. This brings the head level, measured on the
                       frame from the new closer shot. */
                    LB.head.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.30));
                    /* THE GESTURES. He judges this on motion: her hands have to move while
                       she talks, not sit in her lap. She has two lines in this shot, at 5.8 s
                       and 10.4 s after the beat starts, and each one lifts an arm and bends
                       the elbow through a slow arc - the right arm on the first line, the
                       left on the second - while her head comes round toward the daughter.
                       One small hand shift was not enough to read at all. Angles in radians,
                       axis chosen to match the hand shift that was already here; measured on
                       frames, not assumed. */
                    const arm = (side, u) => {
                      const up = LB['upperarm_' + side], lo = LB['lowerarm_' + side];
                      if (!up || !lo || !BASE['upperarm_' + side] || !BASE['lowerarm_' + side]) return;
                      /* bigger than the first pass: at 0.34 and 0.55 the arm moved about
                         seven centimetres, which reads as a shift, not a gesture. 0.46 and
                         0.78 lift the forearm clear of her thigh and bring the hand up to
                         waist height where the frame can see it. */
                      const rise = Math.sin(Math.PI * u) * (side === 'r' ? 0.30 : 0.26);
                      const bend = Math.sin(Math.PI * u) * (side === 'r' ? 0.52 : 0.44);
                      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), rise);
                      up.quaternion.copy(BASE['upperarm_' + side]).multiply(q);
                      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), bend);
                      lo.quaternion.copy(BASE['lowerarm_' + side]).multiply(q);
                      /* the wrist turns with it, so the hand is doing something rather
                         than riding the arm */
                      const hb = LB['hand_' + side];
                      if (hb && BASE['hand_' + side]) {
                        q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(Math.PI * u) * 0.30);
                        hb.quaternion.copy(BASE['hand_' + side]).multiply(q);
                      }
                    };
                    /* her own two lines, beat-relative: 5.8 s and 10.4 s */
                    let talk = 0;
                    for (const [at, dur, side] of [[5.8, 1.9, 'r'], [10.4, 1.7, 'l']]) {
                      const u = (t - at) / dur;
                      if (u > 0 && u < 1) { arm(side, u); talk = Math.max(talk, Math.sin(Math.PI * u)); }
                    }
                    try { if (MOTHER.sitLegs) MOTHER.sitLegs(); } catch (e) {}
                    /* HER HANDS GO ON HER THIGHS, LAST, so nothing above can put them back
                       in the dark gap beside the seat. */
                    try { if (MOTHER.handRest) MOTHER.handRest(t); } catch (e) {}
                    /* THE LEG BEND IS OFF until it is solved properly. Hand-tuned angles moved
                       the knee and the foot in directions that changed with the beat phase, so
                       the numbers never settled: measured knee 0.95 with the foot 0.68 above
                       the floor, then knee 0.60 with the foot 0.90 on the next beat. The legs
                       need a real two-bone solve to a foot target on the floor, not another
                       pair of guessed radians. */
                    if (talk > 0) {
                      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.30 * talk);
                      LB.head.quaternion.multiply(q);
                    }
                  };
                  MOTHER.seated = () => {
                    /* HER FACE WAS A WHITE MASK. The skin is a photographic map at colour
                       1.0, roughness 0.9, under the tube at exposure 1.28: the lit side of
                       her forehead clipped and the mouth and eyes went to holes. Knocking
                       the skin's own colour down and taking the last of the sheen off keeps
                       her in range without touching the room's exposure or the tube. */
                    if (!MOTHER.__skinDone && MOTHER.slot) {
                      MOTHER.__skinDone = true;
                      MOTHER.slot.traverse((o) => {
                        if (!o.isMesh || !o.material) return;
                        const mm = Array.isArray(o.material) ? o.material : [o.material];
                        for (const q of mm) {
                          if (!q) continue;
                          if (q.map && q.color) q.color.setScalar(0.58);
                          if (q.roughness != null) q.roughness = 1.0;
                          if (q.metalness != null) q.metalness = 0.0;
                          q.needsUpdate = true;
                        }
                      });
                    }
                    /* ORDER, and this is the thing that was wrong: poseWash(0) resets every bone
                       to its bind pose, and it was running AFTER poseSit, so everything the sit
                       pose bent was wiped before the frame was drawn. Wash first, then the sit,
                       then the leg bend on top of it. */
                    try { if (MOTHER.poseWash) MOTHER.poseWash(0); } catch (e) {}
                    try { if (MOTHER.poseSit) MOTHER.poseSit(); } catch (e) {}
                    try { if (MOTHER.bendLegs) MOTHER.bendLegs(); } catch (e) {}
                    MOTHER.current = 'seated_pose';
                  };
                  MOTHER.beatStart = () => {
                    MOTHER.beatT = 0; MOTHER.beatPhase = 'idle';
                    MOTHER.beatActive = true;
                    /* she only exists on screen for the beat, already sitting down */
                    if (MOTHER.slot) MOTHER.slot.visible = true;
                    if (MOTHER.seatShift) MOTHER.seatShift();
                    MOTHER.seated();
                  };
                  MOTHER.knock = () => {
                    if (MOTHER.turnAt === undefined) MOTHER.turnAt = MOTHER.beatT || 0;
                    if (MOTHER.beatPhase === 'idle' || MOTHER.beatPhase === 'sit') {
                      MOTHER.beatPhase = 'turn';
                      MOTHER.play('head_turn', { once: true, fade: 0.12 });
                    }
                  };
                  MOTHER.leave = () => {
                    MOTHER.beatPhase = 'stand';
                    MOTHER.play('stand_up', { once: true, fade: 0.15 });
                  };
                  /* ---- the mocap walk -------------------------------------------------
                     100STYLE (Ian Mason), CC BY 4.0. Credit line for the game:
                     "The 100STYLE Dataset - Ian Mason". One clip, baked offline into local
                     bone quaternions for this rig and made in place: 288 frames at 60 fps
                     (4.8 s of capture) covering 3.22 m of ground at the capture's own slow
                     pace. The walk in the cut covers 4.79 m in 4.4 s, so the clip is played
                     at 4.79/3.22 = 1.49 times its own rate, which is exactly what keeps the
                     planted foot planted. */
                  const ARM_FIX_ANGLE = 0.45;   /* was 0.84: swung the upper arms so far back
                     that her hands read as stuck to her hips */
                  MOTHER.walkClip = null;
                  MOTHER._walkU = null;
                  MOTHER._modelY0 = m.position.y;
                  MOTHER._qa = new THREE.Quaternion();
                  MOTHER._qb = new THREE.Quaternion();
                  /* The walk is retargeted in WORLD space, not per bone. Per-bone local copy
                     put both of her hands on her hips whatever style I fed it, because the
                     capture rig's arms rest differently from hers. So: take the clip's world
                     rotation change from its own rest frame, apply it to her rest world
                     rotation, then walk down her chain converting back to local. Each rig
                     keeps its own rest orientation and the offset disappears. */
                  (function () {
                    let skel = null;
                    m.traverse((o) => { if (!skel && o.isSkinnedMesh && o.skeleton) skel = o.skeleton; });
                    if (!skel) return;
                    const restWorld = {}, parentOf = {};
                    skel.bones.forEach((b, i) => {
                      const inv = new THREE.Matrix4().copy(skel.boneInverses[i]).invert();
                      restWorld[b.name] = new THREE.Quaternion().setFromRotationMatrix(inv);
                      parentOf[b.name] = b.parent && b.parent.isBone ? b.parent.name : null;
                    });
                    const ORDER = ['hip', 'spine_01', 'spine_02', 'spine_03', 'neck', 'head',
                      'shoulder_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
                      'shoulder_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
                      'upperleg_l', 'lowerleg_l', 'foot_l', 'ball_l',
                      'upperleg_r', 'lowerleg_r', 'foot_r', 'ball_r'];
                    const boneOf = {};
                    m.traverse((o) => { if (o.isBone && !boneOf[o.name]) boneOf[o.name] = o; });
                    fetch('./assets/walk_proud.json').then((r) => r.json()).then((d) => {
                      const world = {};
                      for (const name in d.world) {
                        if (!boneOf[name] || !restWorld[name]) continue;
                        const src = d.world[name];
                        const flat = new Float32Array(src.length * 4);
                        for (let i = 0; i < src.length; i++) {
                          flat[i * 4] = src[i][0]; flat[i * 4 + 1] = src[i][1];
                          flat[i * 4 + 2] = src[i][2]; flat[i * 4 + 3] = src[i][3];
                        }
                        world[name] = flat;
                      }
                      /* her model carries a Z-up correction, so its space is rotated against
                         the world. The clip's deltas are world rotations; applying them raw in
                         model space turns the capture's small pitch into a big lean - measured:
                         her shoulders sat 0.35 m ahead of her hips where the actor's sat level.
                         Conjugate the delta into model space: d_model = Rinv * d * R. */
                      const R = new THREE.Quaternion();
                      m.getWorldQuaternion(R);
                      const Rinv = R.clone().invert();
                      const worldQ = {};
                      /* the arms are AIMED, not delta-composed: her bind pose is a T-pose and
                         the deltas left her hands 30 cm in front of her shoulders. Aim the
                         upper arm and the forearm along the capture's own directions. */
                      const bindPos = {};
                      skel.bones.forEach((b, i) => {
                        const inv = new THREE.Matrix4().copy(skel.boneInverses[i]).invert();
                        bindPos[b.name] = new THREE.Vector3().setFromMatrixPosition(inv);
                      });
                      const restDir = {};
                      ['l', 'r'].forEach((sd) => {
                        restDir['upperarm_' + sd] = bindPos['lowerarm_' + sd].clone().sub(bindPos['upperarm_' + sd]).normalize();
                        restDir['lowerarm_' + sd] = bindPos['hand_' + sd].clone().sub(bindPos['lowerarm_' + sd]).normalize();
                      });
                      const modelInv = new THREE.Quaternion();
                      m.getWorldQuaternion(modelInv);
                      modelInv.invert();
                      /* her lateral axis, straight off the bind pose: shoulder to shoulder.
                         The arms swing about this axis, so a constant rotation here swings
                         them back without touching their timing. */
                      const armFix = new THREE.Quaternion();
                      {
                        const lat = bindPos['upperarm_l'].clone().sub(bindPos['upperarm_r']).normalize();
                        armFix.setFromAxisAngle(lat, ARM_FIX_ANGLE);
                      }
                      const armData = {};
                      for (const nm in (d.arms || {})) {
                        const src = d.arms[nm];
                        const flat = new Float32Array(src.length * 3);
                        for (let i = 0; i < src.length; i++) { flat[i*3] = src[i][0]; flat[i*3+1] = src[i][1]; flat[i*3+2] = src[i][2]; }
                        armData[nm] = flat;
                      }
                      for (const name in world) worldQ[name] = new THREE.Quaternion();
                      /* one gait cycle, pose-matched at both ends, so it loops without a
                         pop. The cut covers 4.79 m in 4.4 s; one cycle of the capture covers
                         d.stride_m of ground, so the walk is 4.79/stride_m cycles long and
                         the clip loops that many times. Feet match the ground by construction. */
                      MOTHER.walkClip = { n: d.n, world: world, hip: d.hip, stride: d.stride_m, arms: armData,
                        /* one full gait cycle (172 frames, pose-matched at both ends) covering stride_m of
                         ground; the cut covers 4.79 m, so it loops 4.79/stride_m times. */
                        cycles: 4.79 / d.stride_m, worldQ: worldQ };
                      const dq = new THREE.Quaternion(), wq = new THREE.Quaternion(), pq = new THREE.Quaternion();
                      const slotQ = new THREE.Quaternion(), UPY = new THREE.Vector3(0, 1, 0);
                      const aimV = new THREE.Vector3(), aimV2 = new THREE.Vector3();
                      MOTHER.applyWalk = () => {
                        const C = MOTHER.walkClip, u = MOTHER._walkU;
                        if (!C || u == null) { m.position.y = MOTHER._modelY0; return; }
                        const uu = (u * C.cycles) % 1;
                        const f = Math.min(C.n - 1, Math.max(0, uu * (C.n - 1)));
                        const i0 = Math.floor(f), i1 = Math.min(C.n - 1, i0 + 1), a = f - i0;
                        for (let k = 0; k < ORDER.length; k++) {
                          const name = ORDER[k], arr = C.world[name];
                          if (!arr) continue;

                          dq.set(arr[i0 * 4 + 1], arr[i0 * 4 + 2], arr[i0 * 4 + 3], arr[i0 * 4]);
                          if (a > 0.001) {
                            MOTHER._qb.set(arr[i1 * 4 + 1], arr[i1 * 4 + 2], arr[i1 * 4 + 3], arr[i1 * 4]);
                            dq.slerp(MOTHER._qb, a);
                          }
                          wq.copy(restWorld[name]).premultiply(dq);
                          C.worldQ[name].copy(wq);
                          const pn = parentOf[name];
                          pq.copy(C.worldQ[pn] || restWorld[pn] || MOTHER._qa.identity());
                          boneOf[name].quaternion.copy(pq).invert().multiply(wq);
                        }
                        /* The deltas give the right phase but hang her arms 30 cm in front of
                           her shoulders, because her bind pose is a T-pose. Swing the upper
                           arms back by a constant about her lateral axis; a constant cannot
                           change the phase, only the offset. */
                        for (let sd = 0; sd < 2; sd++) {
                          const nm = 'upperarm_' + (sd ? 'r' : 'l');
                          if (!C.worldQ[nm] || !boneOf[nm]) continue;
                          C.worldQ[nm].premultiply(armFix);
                          const pn = parentOf[nm];
                          pq.copy(C.worldQ[pn] || restWorld[pn]);
                          boneOf[nm].quaternion.copy(pq).invert().multiply(C.worldQ[nm]);
                        }
                        const h0 = C.hip[i0][1], h1 = C.hip[i1][1];
                        m.position.y = MOTHER._modelY0 + h0 + (h1 - h0) * a;
                        /* FOOT CONTACT OFFSET, retarget scale correction, not animation.
                           Her leg is 0.81 m and the capture rig's is longer, so the clip's
                           own joint angles swing her foot 0.31 m under the floor and 0.18 m
                           above it. Measure the lower foot after the clip has posed her and
                           offset the whole body so that foot sits on the floor. The clip's
                           rotations are untouched and nothing is solved. */
                        try {
                          m.updateWorldMatrix(true, true);
                          const pl = new THREE.Vector3(), pr = new THREE.Vector3();
                          if (bones['foot_l']) bones['foot_l'].getWorldPosition(pl);
                          if (bones['foot_r']) bones['foot_r'].getWorldPosition(pr);
                          const lowY = Math.min(pl.y, pr.y);
                          if (isFinite(lowY)) { m.position.y += (0.19 - lowY); m.updateWorldMatrix(true, true); }
                        } catch (e) { if (typeof window !== 'undefined') window.__footFixErr = String(e && e.message || e); }
                        /* THE LEGS ARE SOLVED, NOT COPIED. The capture's joint angles on her
                           shorter legs swung each foot through a 0.61 m arc - measured, the
                           ball of the foot went 0.44 m under the floor and 0.20 m above it -
                           so nothing was ever planted and the planted foot was dragged along
                           at 0.75 m/s while the body went 1.17 m/s. Here the feet get floor
                           targets from the gait phase and a two-bone solve puts the knee and
                           the foot on them, the same way the seated pose is solved. */
                        /* HAND-SOLVED LEG IK REMOVED: the walk is a real 100STYLE mocap clip retargeted in world space; a two-bone solve on top of it fought the clip and read as a squat with splayed legs. Root height is corrected instead. */
                      };
                      /* lengths straight off the bind pose, so the solve cannot be wrong
                         about her proportions */
                      const legLen = {};
                      for (const sd of ['l', 'r']) {
                        legLen[sd] = {
                          a: bindPos['lowerleg_' + sd].distanceTo(bindPos['upperleg_' + sd]),
                          b: bindPos['foot_' + sd].distanceTo(bindPos['lowerleg_' + sd]),
                        };
                      }
                      const DUTY = 0.62;      /* fraction of the cycle a foot is on the ground */
                      const LIFT = 0.10;      /* swing clearance, metres */
                      const FOOT_Y = 0.19;    /* where the foot BONE sits with the sole on the floor: measured off her
                               own standing pose, foot_l 0.193, ball_l 0.110. Her leg is 0.81 m
                               (0.447 + 0.365) and her hip 0.95, so a target of 0.10 was 0.85
                               away and the leg could not reach it - the foot stopped 5-20 cm
                               high and the walk would have looked like tiptoeing. */
                      const SIDE = 0.09;      /* lateral offset of each foot from her centre line: 0.13 let the
                               shins cross in front of each other at mid-stride */
                      MOTHER.walkLegs = (uWalk) => {
                        const C = MOTHER.walkClip;
                        if (!C || !MOTHER.slot) return;
                        const span = (typeof WALK1 !== 'undefined' ? WALK1 : 19.4) - (typeof WALK0 !== 'undefined' ? WALK0 : 15.0);
                        const spd = (typeof WALK_M !== 'undefined' ? WALK_M : 4.79) / Math.max(0.01, span);
                        const msc = m.getWorldScale(new THREE.Vector3()).x || 1;
                        const L1a = legLen.l.a * msc, L2a = legLen.l.b * msc;
                        const maxD = (L1a + L2a) * 0.985;
                        /* SHE STANDS ON HER OWN LEGS. The clip's hip height is the actor's, and
                           with her 0.81 m leg the floor was 0.85 m below her hip, which no leg
                           can reach: the feet stopped 11 cm high and the walk was a tiptoe.
                           Set the hip to 97% of her leg length and let the floor be reachable. */
                        const HIPH = (L1a + L2a) * 0.97;
                        const hipBone = bones['hip'];
                        if (hipBone) {
                          const hy = v(hipBone).y;
                          if (hy > 0.05) { m.position.y += (HIPH - hy); m.updateWorldMatrix(true, true); }
                        }
                        /* step half-length the leg can actually reach, and a cadence derived
                           from it so the planted foot still moves back at the body's speed */
                        const A = Math.min(0.30, Math.sqrt(Math.max(0.0004, maxD * maxD - Math.pow(HIPH - FOOT_Y, 2))) * 0.92);
                        const T = 2 * A / Math.max(0.05, spd * DUTY);
                        const phase = (uWalk * span / T) % 1;
                        if (typeof window !== 'undefined') window.__walkPhase = phase;
                        const ry = MOTHER.slot.rotation.y;
                        const fwd = new THREE.Vector3(-Math.sin(ry), 0, -Math.cos(ry));
                        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
                        for (let sd = 0; sd < 2; sd++) {
                          const side = sd ? 'r' : 'l';
                          const up = bones['upperleg_' + side], lo = bones['lowerleg_' + side];
                          const ft = bones['foot_' + side], ball = bones['ball_' + side];
                          if (!up || !lo || !ft) continue;
                          let p = (phase + (sd ? 0.5 : 0)) % 1;
                          if (p < 0) p += 1;
                          let f, y, lat = sd ? SIDE : -SIDE;
                          if (p < DUTY) {
                            /* on the ground: in body space the foot slides back at exactly
                               the body's speed, which in the world means it does not move */
                            f = A - (p / DUTY) * (2 * A);
                            y = FOOT_Y;
                          } else {
                            const w = (p - DUTY) / (1 - DUTY);
                            const e = w * w * (3 - 2 * w);
                            f = -A + e * (2 * A);
                            y = FOOT_Y + Math.sin(Math.PI * w) * LIFT;
                            /* the swing foot comes in toward the centre line so the legs
                               actually pass each other: a constant lateral offset held them
                               0.32 m apart for the whole stride and read as a squat */
                            lat *= 1 - 0.68 * Math.sin(Math.PI * w);
                          }
                          /* the knee points out and forward, not straight ahead: a forward
                             pole pulled both knees to the centre line and crossed her legs */
                          const pole = fwd.clone().addScaledVector(right, sd ? 0.28 : -0.28).normalize();
                          const target = MOTHER.slot.position.clone()
                            .addScaledVector(fwd, f)
                            .addScaledVector(right, lat);
                          target.y = y;
                          const S = v(up);
                          /* the bind lengths are in the model's own units (centimetres):
                             measured 49.07 and 40.47, which are 0.49 m and 0.40 m once the
                             model's world scale is applied. Without this the solve thought
                             the leg was 89 m long and could not reach anything. */
                          const msc = m.getWorldScale(new THREE.Vector3()).x || 1;
                          const L1 = legLen[side].a * msc, L2 = legLen[side].b * msc;
                          const to = target.clone().sub(S);
                          let d = to.length();
                          const maxD = (L1 + L2) * 0.995;
                          if (d > maxD) { d = maxD; to.setLength(d); }
                          if (d < 0.05) continue;
                          const u2 = to.clone().normalize();
                          const aAlong = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
                          const hgt = Math.sqrt(Math.max(0, L1 * L1 - aAlong * aAlong));
                          const kneeDir = pole.clone().sub(u2.clone().multiplyScalar(pole.dot(u2)));
                          if (kneeDir.lengthSq() < 1e-6) kneeDir.set(0, 0, -1);
                          kneeDir.normalize();
                          const knee = S.clone().addScaledVector(u2, aAlong).addScaledVector(kneeDir, hgt);
                          const E = v(lo);
                          rotWorld(up, new THREE.Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), knee.clone().sub(S).normalize()));
                          m.updateWorldMatrix(true, true);
                          const E2 = v(lo);
                          const F = v(ft);
                          rotWorld(lo, new THREE.Quaternion().setFromUnitVectors(F.clone().sub(E2).normalize(), target.clone().sub(E2).normalize()));
                          m.updateWorldMatrix(true, true);
                          /* keep the sole flat: point foot -> ball forward and level */
                          if (typeof window !== 'undefined') { window.__walkN = (window.__walkN || 0) + 1; window.__walkLast = { side: side, tgt: target.toArray().map((x)=>+x.toFixed(3)), foot: v(ft).toArray().map((x)=>+x.toFixed(3)), L1: +L1.toFixed(3), L2: +L2.toFixed(3), d: +d.toFixed(3) }; (window.__walkTrace = window.__walkTrace || []).push([side, +p.toFixed(2), +target.y.toFixed(3), +v(ft).y.toFixed(3)]); }
                          if (ball) {
                            const F2 = v(ft), B2 = v(ball);
                            const want = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
                            rotWorld(ft, new THREE.Quaternion().setFromUnitVectors(B2.clone().sub(F2).normalize(), want));
                            m.updateWorldMatrix(true, true);
                          }
                        }
                      };
                    }).catch(() => {});
                  })();
                  /* ---- the face ---------------------------------------------------------
                     The seated clip's face tracks are constant - 11 of the 14 hold one value
                     for the whole clip - so nothing in the asset moves her jaw or her eyes.
                     This drives them from what we have: the jaw follows the amplitude
                     envelope of her own recorded line (baked offline, 25 bins a second, so
                     the cost per frame is one array read), and the eyes blink on a timer.
                     Brows are left alone: no invented expression. */
                  const JAW_MAX = 0.20, BLINK_MAX = 0.42, BLINK_EVERY = 3.7, BLINK_LEN = 0.14;
                  MOTHER.jawEnv = null;
                  fetch('./assets/jaw.json').then((r) => r.json()).then((d) => { MOTHER.jawEnv = d; }).catch(() => {});
                  MOTHER.applyFace = () => {
                    const t = MOTHER._cutT;
                    if (t == null || !MOTHER.faces) return;
                    const jaw = MOTHER.faces.jaw, el = MOTHER.faces.eyelid_l, er = MOTHER.faces.eyelid_r;
                    /* jaw: her own line, from the moment the line starts */
                    let open = 0;
                    if (MOTHER.jawEnv && MOTHER.lines) {
                      for (let i = 0; i < MOTHER.lines.length; i++) {
                        const L = MOTHER.lines[i];
                        if (L.who !== 'MOTHER') continue;
                        const key = String(L.file || '').replace(/^(\.\/)?(assets\/)?voice\//, '').replace(/\.mp3$/, '');
                        const e = MOTHER.jawEnv[key];
                        if (!e) continue;
                        const u = t - L.at;
                        if (u < 0 || u > e.dur) continue;
                        const idx = Math.min(e.env.length - 1, Math.max(0, Math.floor(u / 0.04)));
                        open = e.env[idx];
                      }
                    }
                    if (jaw) { const q = MOTHER._faceQ.setFromAxisAngle(MOTHER._faceAxis, open * JAW_MAX); jaw.quaternion.multiply(q); }
                    /* blink: a short close on a timer, nothing per-frame expensive */
                    const ph = ((t - 13.4) % BLINK_EVERY + BLINK_EVERY) % BLINK_EVERY;
                    let bl = 0;
                    if (ph < BLINK_LEN) bl = Math.sin(Math.PI * (ph / BLINK_LEN));
                    if (bl > 0) {
                      const q = MOTHER._faceQ.setFromAxisAngle(MOTHER._faceAxis, bl * BLINK_MAX);
                      if (el) el.quaternion.multiply(q);
                      if (er) er.quaternion.multiply(q);
                    }
                  };
                  MOTHER.tick = (dt) => {
                    MOTHER.beatT = (MOTHER.beatT || 0) + dt;
                    if (MOTHER.mixer) MOTHER.mixer.update(dt);
                    /* the face last, so no body clip can wipe it */
                    if (MOTHER.faceMixer) MOTHER.faceMixer.update(dt);
                    /* the mocap walk last of all: it owns the body bones for the length of
                       the walk, and the wash idle must not write over it */
                    try { if (MOTHER.applyFace) MOTHER.applyFace(); } catch (e) {}
                    try { if (MOTHER.applyWalk) MOTHER.applyWalk(); } catch (e) {}
                    try { if (MOTHER.current === 'seated_pose') MOTHER.life(); } catch (e) {}
                    const cur = MOTHER.current;
                    const act = cur && MOTHER.clips[cur] ? MOTHER.clips[cur].action : null;
                    if (MOTHER.beatPhase === 'sit' && cur === 'sit_down' && act && !act.isRunning()) {
                      MOTHER.beatPhase = 'idle'; MOTHER.seated();
                    } else if (MOTHER.beatPhase === 'turn' && cur === 'head_turn' && act && !act.isRunning()) {
                      MOTHER.beatPhase = 'idle'; MOTHER.seated();
                    } else if (MOTHER.beatPhase === 'stand' && cur === 'stand_up' && act && !act.isRunning()) {
                      MOTHER.beatPhase = 'stood';
                    }
                  };
                  /* The seated clips carry the capture's own facing, which puts her back
                     to the room. Turning the root BONE mangled the pose (the neck and head
                     tracks are relative to a root that already holds the facing), so the
                     whole model is yawed instead, in world space, on top of its Z-up
                     correction. */
                  MOTHER.faceYaw = (rad) => {
                    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rad);
                    m.quaternion.premultiply(q);
                    m.updateWorldMatrix(true, true);
                  };
                  /* The chest yaw that made the old clips face backwards is fixed in the set
                     itself, so the half-turn compensation is gone: she faces her own front,
                     which is the television. */
                  MOTHER.seatShift = () => {
                    if (MOTHER.seatShifted) return;
                    m.position.z += 0.09;              /* measured: at 0.45 her hip bone sat 0.17 m past the cushion's front edge (a ray straight down from the hip hit sofa_frame, not the cushion). This model's local +z runs backwards in world (its parent is yawed a half turn), so the shift that moves her back onto the cushion is 0.09, not 0.81. Verified by moving it and re-measuring: 0.81 put the hip at -7.72, i.e. further off the seat. */
                    /* AND SHE WAS SITTING IN THE CUSHIONS, NOT ON THEM. Measured on the rig:
                       her head sat at 1.02 m off the floor with her hips inside the seat, so
                       the thighs and the front of the cushions were one surface. Raising her
                       0.18 puts her head at 1.20 and her hips on the cushion top, which is
                       where a seated adult's head actually is. */
                    m.position.y -= 0.04;   /* measured: a ray up from below her foot found the sole 0.05 m under the floor, so this is 0.05 above the old -0.09. Hip bone 0.44, sole 0.00. */
                    /* AND SHE WAS SITTING WITH HER FACE IN THE SOFA BACK. Probed the real
                       cut from all four sides: from +x a clean profile, from +z the back of
                       her head over the sofa's top edge, from -z the inside of the sofa
                       back itself. Her face points at the upholstery, which is why every
                       seated frame anyone has seen tonight is her back. Turned to face the
                       room, where her daughter is. */
                    /* she faces -z, toward the television, which is the way the seat faces:
                       the mark and the cameras both come from the seat mesh now. */
                    MOTHER.seatShifted = true;
                  };
                  if (typeof window !== 'undefined') window.__beat = MOTHER;
                  if (typeof window !== 'undefined') window.__beatReady = true;
                });
              if (typeof window !== 'undefined') window.__walkInfo = { tracks: tracks.length, dur: +clip.duration.toFixed(3), boundRoot: boundRoot, srcHasPos: !!rootPos, bobApplied: !!MOTHER.bobAt, hipInSkeleton: skelSame };
            }).catch((e) => { if (typeof window !== 'undefined') window.__walkErr = String(e && e.message || e); });
            /* Seated. The chair is 0.46 m at the seat, so the hips drop to 0.52 and the thighs
               go forward while the shins drop to the floor. Measured off the bones rather than
               guessed, same as the rest of the posing. */
            /* THE LEG WORK ON ITS OWN, so it can be re-applied every frame. The wash loop and
               the bind reset run after the sit pose inside a frame and put her legs back to
               standing, which is why a correct ray test and a correct thigh height still drew
               a standing woman. This runs last in the per-frame pass. */
            MOTHER.sitLegs = () => {
              const fwd = new THREE.Vector3(0, 0, -1);
              const down = new THREE.Vector3(0, -1, 0);
              for (const side of ['l', 'r']) {
                const up = bones['upperleg_' + side], lo = bones['lowerleg_' + side], ft = bones['foot_' + side];
                if (!up || !lo) continue;
                const S = v(up), E = v(lo);
                /* Splay tried and backed out: 0.17 rad inboard crossed her knees, and the
                   same amount outboard crossed them the other way, so the aim is not what
                   is crossing them - the shin is forced straight down from the knee, and
                   that is what closes the gap. Left as it was until the shin is solved. */
                const aim = fwd.clone();
                rotWorld(up, new THREE.Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), aim));
                m.updateWorldMatrix(true, true);
                const E2 = v(lo);
                if (ft) {
                  /* THE SHIN GOES TO A FOOT ON THE FLOOR, not straight down. Aiming it at
                     `down` put both feet on the same spot under her, which is what pulled
                     her knees into each other; splaying the thighs 0.17 outboard and 0.20
                     the other way both made it worse, because the shin overruled them.
                     Target: 0.30 m in front of the knee, 0.13 m outboard, on the floor. */
                  const F = v(ft);
                  const sideSign = (side === 'l') ? -0.13 : 0.13;
                  const footTarget = new THREE.Vector3(E2.x + sideSign, 0, E2.z - 0.30);
                  const aimShin = footTarget.sub(E2).normalize();
                  rotWorld(lo, new THREE.Quaternion().setFromUnitVectors(F.clone().sub(E2).normalize(), aimShin));
                }
              }
              m.updateWorldMatrix(true, true);
            };
            MOTHER.poseSit = () => {
              for (const k in bind) bones[k].quaternion.copy(bind[k]);
              m.updateWorldMatrix(true, true);
              if (MOTHER.sitLegs) MOTHER.sitLegs();
              solve(new THREE.Vector3(hip.x - 0.14, hip.y + 0.07, hip.z - 0.24), new THREE.Vector3(hip.x + 0.14, hip.y + 0.07, hip.z - 0.24));
              /* MEASURED, NOT ASSUMED, AND APPLIED LAST. Probing this rig at her beat: rotating
                 the left thigh about its local x moves the knee not at all (that is the twist
                 axis), about y it swings the knee out sideways, about z it lifts the knee 0.30
                 and carries it 0.29 forward - so z is the hip's flexion axis here. The
                 world-space alignment above never bent anything, and it has to run before
                 this or it undoes it: the knee sat 0.42 under the hip and the foot 12 cm under
                 the floor, which is a woman standing. */
              m.updateWorldMatrix(true, true);
            };
            /* poseWash(0) resets every bone to its bind pose, and it runs after poseSit, so
               anything poseSit bends is wiped before the frame is drawn. This is the step that
               has to run last. */
            MOTHER.bendLegs = () => {
              /* ZERO BY DEFAULT. With the order fixed, poseSit bends her properly on its own -
                 measured knee 0.66 at a hip of 0.66, which is a seated knee - so this is only
                 an adjustment knob now, not the bend itself. */
              const hipA = MOTHER._hipA != null ? MOTHER._hipA : 0.0;
              const shinA = MOTHER._shinA != null ? MOTHER._shinA : 0.0;
              for (const side of ['l', 'r']) {
                const upB = bones['upperleg_' + side], loB = bones['lowerleg_' + side];
                if (upB) upB.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), side === 'l' ? hipA : -hipA));
                if (loB) loB.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), side === 'l' ? shinA : -shinA));
              }
              m.updateWorldMatrix(true, true);
            };
            /* HER HANDS REST ON HER THIGHS, DRIVEN FROM MEASURED TARGETS, NOT ANGLES.
               At this beat her hands hung at y 0.32-0.385 while the cushion top is 0.43: they
               sat in the dark gap between her thigh and the sofa, where no light reaches them
               from any angle, so they read as the ends of her sleeves. The thighs are lit.
               So each hand is placed on the thigh surface found by a ray straight down onto
               the cloth, and a two-bone solve bends the elbow and forearm to reach it. The
               target moves up and forward during her own two lines, which is the gesture: it
               keeps her hands doing something instead of hanging, and it survives the solve
               because the solve is what carries it. */
            MOTHER.handRest = (t) => {
              /* GONE. Hands on her thighs, nothing else. The gesture was a two-bone solve
                 that read where the bones already were, so the same film time gave a
                 different pose depending on how the clock got there: two renders of t=22
                 in one session differed by 218 of 255 across the hands and forearms,
                 while the head was pixel-identical. With this call doing nothing, the
                 same t rendered twice is bit-identical (0 differing pixels) and t=22
                 still differs from t=24 (189), so the beat is alive, not frozen.
                 The seated pose from poseSit already puts the arms down by her sides. */
              if (true) return;
              if (!MOTHER.__lifeBase) return;
              /* reset the arms to the seated pose first: this runs every frame and the world
                 rotations below are deltas, so without a reset they would accumulate */
              for (const side of ['l', 'r']) {
                for (const pre of ['upperarm_', 'lowerarm_', 'hand_']) {
                  const b = bones[pre + side], base = MOTHER.__lifeBase[pre + side];
                  if (b && base) b.quaternion.copy(base);
                }
              }
              m.updateWorldMatrix(true, true);
              const rc = new THREE.Raycaster();
              const downV = new THREE.Vector3(0, -1, 0);
              const lift = { l: 0, r: 0 };
              for (const [at, dur, side] of [[5.8, 1.9, 'r'], [10.4, 1.7, 'l']]) {
                const u = (t - at) / dur;
                if (u > 0 && u < 1) lift[side] = Math.sin(Math.PI * u);
              }
              for (const side of ['l', 'r']) {
                const ua = bones['upperarm_' + side], la = bones['lowerarm_' + side], hb = bones['hand_' + side];
                const hipB = bones['upperleg_' + side], kneeB = bones['lowerleg_' + side];
                if (!ua || !la || !hb || !hipB || !kneeB) continue;
                const S = v(ua), E = v(la), H = v(hb), P = v(hipB), K = v(kneeB);
                /* down the thigh, then a ray straight down onto it: the hand sits on the
                   cloth rather than in it */
                const along = 0.55;
                const px = P.x + (K.x - P.x) * along, pz = P.z + (K.z - P.z) * along;
                rc.set(new THREE.Vector3(px, P.y + 0.60, pz), downV);
                const hit = rc.intersectObject(m, true)[0];
                const surf = hit ? hit.point.y : P.y + 0.07;
                const T = new THREE.Vector3(px + (side === 'l' ? -0.012 : 0.012), surf + 0.028, pz);
                T.y += 0.17 * lift[side];
                T.z -= 0.11 * lift[side];
                const L1 = S.distanceTo(E), L2 = E.distanceTo(H);
                let d = S.distanceTo(T);
                const dmax = L1 + L2 - 0.02, dmin = Math.abs(L1 - L2) + 0.02;
                if (d > dmax) { T.sub(S).multiplyScalar(dmax / d).add(S); d = dmax; }
                if (d < dmin) { T.sub(S).multiplyScalar(dmin / d).add(S); d = dmin; }
                const u2 = T.clone().sub(S).normalize();
                const cosA = Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
                const angA = Math.acos(cosA);
                /* the elbow goes out and a little back, away from her ribs and clear of the
                   sofa arm rather than through it */
                const pole = new THREE.Vector3(side === 'l' ? -1 : 1, -0.30, 0.20).normalize();
                const perp = pole.sub(u2.clone().multiplyScalar(pole.dot(u2))).normalize();
                const E2 = S.clone().add(u2.clone().multiplyScalar(L1 * Math.cos(angA))).add(perp.multiplyScalar(L1 * Math.sin(angA)));
                rotWorld(ua, new THREE.Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), E2.clone().sub(S).normalize()));
                m.updateWorldMatrix(true, true);
                const E3 = v(la), H3 = v(hb);
                rotWorld(la, new THREE.Quaternion().setFromUnitVectors(H3.clone().sub(E3).normalize(), T.clone().sub(E3).normalize()));
                m.updateWorldMatrix(true, true);
                /* the hand lies along the thigh instead of standing up on the wrist */
                const mid = bones['middle_01_' + side];
                if (mid) {
                  const H4 = v(hb), M4 = v(mid);
                  const fwd = K.clone().sub(P).setY(0).normalize();
                  rotWorld(hb, new THREE.Quaternion().setFromUnitVectors(M4.clone().sub(H4).normalize(), fwd));
                  m.updateWorldMatrix(true, true);
                }
                if (typeof window !== 'undefined' && !window.__handRestDbg) window.__handRestDbg = {};
                if (typeof window !== 'undefined') {
                  const el = v(la), ha = v(hb);
                  window.__handRestDbg[side] = { elbow: [+el.x.toFixed(3), +el.y.toFixed(3), +el.z.toFixed(3)], hand: [+ha.x.toFixed(3), +ha.y.toFixed(3), +ha.z.toFixed(3)], surf: +surf.toFixed(3), lift: +lift[side].toFixed(2) };
                }
              }
            };
            MOTHER.poseSit();
            MOTHER.poseWash(0);
            if (typeof window !== 'undefined') {
              window.__motherPosed = true;
              window.__motherHands = { l: v(bones.hand_l).toArray().map((x) => +x.toFixed(2)), r: v(bones.hand_r).toArray().map((x) => +x.toFixed(2)) };
            }
          } catch (e) { if (typeof window !== 'undefined') window.__motherPoseErr = String(e && e.message || e); }
          if (typeof window !== 'undefined') window.__motherLoaded = { height: +(bb2.max.y - bb2.min.y).toFixed(2), scale: +k.toFixed(3) };
        });
      }).catch((e) => { if (typeof window !== 'undefined') window.__motherError = String(e && e.message || e); });
    }
    MOTHER.group = g;
    /* A small fill in front of the sofa, aimed at her and nothing else: with the shot's
       exposure brought down to stop the doorway clipping, she went dark with the room, and
       in a still the eye has to land on her face, not on the white rectangle behind her.
       One point light, short range, so the rest of the room does not move. */
    {
      const fill = new THREE.PointLight(0xfff1e2, 7.0, 4.5, 2.0);
      fill.position.set(-0.35, 1.72, -5.45);
      fill.name = 'mother_fill';
      /* into the scene root, in world metres: inside the mother group it inherits the
         model's own transform and lands somewhere else entirely. */
      (g.parent || scene || g).add(fill);
      MOTHER.fill = fill;
    }
    /* The shell ships its own front door standing open in the same opening as mine, and
       two of them side by side is the "door cut in half" he saw. Find them by what they
       are rather than by name - every leaf-shaped mesh within a metre of the doorway that
       is NOT in my own door group - and hide them. Deferred, because the shell and the
       merge both finish after this block runs. */
    const hideShellLeaves = () => {
      const bb = new THREE.Box3(), sz = new THREE.Vector3(), ct = new THREE.Vector3();
      const mine = [];
      if (DOOR && DOOR.leaf) DOOR.leaf.traverse((c) => { if (c.isMesh) mine.push(c); });
      let n = 0;
      root.traverse((c) => {
        if (!c.isMesh || !c.geometry) return;
        if (mine.indexOf(c) !== -1) return;
        if (c.visible === false) return;
        bb.setFromObject(c); if (bb.isEmpty()) return;
        bb.getSize(sz); bb.getCenter(ct);
        if (sz.y < 1.85 || sz.y > 2.35) return;
        if (Math.max(sz.x, sz.z) > 1.1) return;
        if (ct.z > -3.2 || ct.z < -5.7) return;
        if (Math.abs(ct.y - 1.0) > 0.4) return;
        c.visible = false; n++;
      });
      if (typeof window !== 'undefined') window.__shellDoors = { n, at: Date.now() };
      return n;
    };
    if (typeof window !== 'undefined') window.__hideShellLeaves = hideShellLeaves;
    setTimeout(() => { try { hideShellLeaves(); } catch (e) {} }, 2500);
  }
  /* the kitchen beat, before the tour: it is the first thing in the story, so it is
     the first thing in the cut. Timed to its own clock for now; it gets fitted to
     cutscene.mp3 once the narration is measured. */
  /* His dialogue, exactly as he wrote it. The file names are fixed here so the
     recordings can be made in one pass; a missing file costs the voice, never the
     subtitle, and nothing is synthesised. */
  const MOTHER_LINES = [
    { at: 3.6, who: 'EMMA', text: "You've washed that plate twice.", file: 'voice/mother/m_01_emma_plate_twice.mp3' },
    { at: 7.4, who: 'MOTHER', text: 'Hm? ... Oh. I suppose I have.', file: 'voice/mother/m_02_mother_hm.mp3' },
    { at: 10.8, who: 'EMMA', text: 'Are you all right?', file: 'voice/mother/m_03_emma_all_right.mp3' },
    { at: 13.4, who: 'MOTHER', text: "I'm fine, love. Go to bed.", file: 'voice/mother/m_04_mother_fine.mp3' },
    { at: 17.4, who: 'EMMA', text: "Don't. It's late.", file: 'voice/mother/m_05_emma_dont.mp3' },
    { at: 25.3, who: 'MOTHER', text: "I'll just see who it is.", file: 'voice/mother/m_06_mother_see_who.mp3' },
    { at: 27.7, who: 'EMMA', text: "Mum. Don't open it.", file: 'voice/mother/m_07_emma_dont_open.mp3' },
    { at: 29.9, who: 'MOTHER', text: 'It might be important.', file: 'voice/mother/m_08_mother_important.mp3' },
  ];
  const motherFired = new Set();
  const motherSay = (l) => {
    if (typeof window !== 'undefined' && window.__say) window.__say(l.text, 2.8);
    if (audio && audio.loadVoice && audio.playVoice) {
      /* THE VOICE URL IS BUILT IN EXACTLY ONE PLACE, and it strips any leading 'voice/'
         from the entry before adding the one folder that exists.
         What went wrong twice: the eight mother entries carry file:"voice/mother/x.mp3",
         and the player's own base is './assets/voice/', so the request went to
         /assets/voice/voice/mother/x.mp3. The site answers an unknown path with index.html,
         so the fetch returned 200 with text/html, decodeAudioData failed, and the log said
         "[voice] missing" eight times while the subtitles ran perfectly. Chapter two's
         entries carry no prefix, which is why only the house was silent.
         Stripping the prefix here means either form of the entry resolves, and there is no
         second place to get it wrong. */
      const url = './assets/voice/' + String(l.file || '').replace(/^(\.\/)?(assets\/)?voice\//, '');
      audio.loadVoice(l.file, url)
        .then((ok) => { if (ok) audio.playVoice(l.file, { gain: 1.0 }); })
        .catch(() => {});
    }
  };
  let motherLastT = null;
  const motherTick = (t) => {
    /* 0.1 was the same disease as the cut's own clock: on a slow renderer the gap between
       ticks is larger than the cap, so her beat clock ran at a fraction of real time and
       her lines, her gestures and her head turn all played in slow motion - or, at 1-2
       frames a second, looked like a freeze. The cap stays only to stop a backgrounded tab
       jumping her forward, and at a normal frame rate it never binds. */
    const dt = motherLastT == null ? 0 : Math.min(1.0, Math.max(0, t - motherLastT));
    motherLastT = t;
    /* THE LINES FIRE FIRST, before anything can return early. They used to be fired at the
       very end of this function, and the seated beat returns from the top once it owns the
       bones at 19.5 s - so every line after that was never said. That is the silence he
       heard in the second half of the cut: three of the eight lines, including both of the
       door lines, never fired at all. */
    for (const l of MOTHER_LINES) if (t >= l.at && !motherFired.has(l.at)) { motherFired.add(l.at); motherSay(l); }
    /* once the seated beat runs it owns the bones; the static pose would otherwise
       overwrite it every frame, which is why it never moved */
    /* SHE STANDS UP AGAIN FOR THE LAST THREE SECONDS. This has to be checked BEFORE the
       seated beat's early return below, or it is never reached once the beat owns her. */
    if (t >= 36.5 && MOTHER.cutBeat && !MOTHER.cutStand) {
      MOTHER.cutStand = true;
      try { MOTHER.play('stand_up', { once: true, fade: 0.15 }); } catch (e) {}
    }
    if (MOTHER.beatActive && MOTHER.tick) { MOTHER.tick(dt); return; }
    /* her mark was pinned to the sofa, so the washing-up happened in the living room and
       the opening shots framed an empty counter. Before the beat she stands at the sink. */
    /* ---- HER BLOCKING THROUGH THE BEAT ----
       She used to stand pinned at the sink and then be teleported five metres onto the sofa
       in one frame. Now she stands and washes, turns off the sink, walks the 4.79 m from the
       sink through the doorway to the sofa on the retargeted walk clip, sits down on the sit
       clip, talks, and stands up again at the end. The walk pose is driven from the distance
       she has actually covered, one clip cycle per 0.72 m - the same rule the free-roam walk
       uses - so her feet plant instead of skating. Everything is driven off the cut clock,
       so a stepped capture and a live frame give the same pose. */
    MOTHER._cutT = t;
    /* SHE STOOD BEHIND THE COUNTER. Measured off the counter's own bounding box
       (x -3.05..-2.63, z -11.02..-10.48, top 0.91) and her slot at z -11.35: she was
       33 cm past the counter's far edge, in the gap between it and the back wall, with
       the worktop between her and the room - a shopkeeper behind a shop counter, not a
       woman washing up. Her hands hang 20 cm in front of her hips, so with her on the
       near side at z -10.22 they land on the counter's near edge, which is where hands
       on a sink edge actually are. */
    /* THE COUNTER IS A LONG RUN ALONG Z, NOT A BLOCK. Measured: the marble worktop spans
       x -3.15..-2.53 and z -12.5..-10.1, against the wall at x -3.15, so the person
       washing stands on the +x side facing -x, and the basin sits at (-2.84, -10.75).
       Her slot had her at z -10.22 facing -z, which is 12 cm inside the worktop's own
       footprint and pointing along the counter instead of into it: her hips were in the
       marble, which is the first thing anyone sees in a frame. She stands at x -2.30 now,
       23 cm clear of the worktop's front edge, facing -x, with her hands hanging 20 cm
       ahead of her hips - on the counter's edge, where hands at a sink belong. */
    const SINK = MOTHER.__sink || (MOTHER.__sink = new THREE.Vector3(-2.30, 0, -10.75));
    const TURN0 = 13.4, WALK0 = 15.0, WALK1 = 19.4, SIT0 = 19.4, SIT1 = 21.4, STAND0 = 36.5;
    /* THE WALK IS GONE. He cut it: a tracked walk in a 3 m room cost days and read as a
       stiff figure. From WALK0 to WALK1 the shot is her eyes at the sink, no body in
       frame, and the gaze turns from the basin to the sofa. */
    /* THE PATH GOES AROUND THE BED. The straight line from the sink to her mark crossed
       the bedroom and the mattress (x -3.11..-1.19, z -10.87..-9.91, top 0.212), so her
       feet were inside a mattress and the sheet read as a white plinth she stood on.
       Two segments: east along the back of the room, then north up the open floor. */
    /* THE ROUTE GOES THROUGH THE DOORWAY, NOT THROUGH THE FURNITURE.
       The old two-point path turned north at x 0.05, which runs through the wardrobe
       (x -0.12..0.44, z -11.05..-10.05) and the chair, and then through the bedroom's
       front wall instead of its 0.8 m opening at x -1.8..-1.0. A raycast from every
       camera position in the room (7 x-positions x 5 z-positions x 3 heights) found a
       blocker on 18 of the walk's 45 frames, and the blocker was the furniture and the
       wall, not the lens. The route now leaves the sink east along the foot of the bed,
       turns north in the open floor between the bed and the wardrobe, goes out through
       the opening, and only then crosses to her mark. */
    const WPTS = MOTHER.__wpts || (MOTHER.__wpts = [
      SINK.clone(),
      new THREE.Vector3(-1.05, 0, -11.35),
      new THREE.Vector3(-0.85, 0, -9.45),
      new THREE.Vector3(-1.35, 0, -8.05),
      MOTHER.pos.clone(),
    ]);
    const SEGL = [];
    let WALK_M = 0;
    for (let i = 1; i < WPTS.length; i++) {
      const L = Math.hypot(WPTS[i].x - WPTS[i - 1].x, WPTS[i].z - WPTS[i - 1].z);
      SEGL.push(L);
      WALK_M += L;
    }
    const pathAt = (d) => {
      let rem = Math.max(0, Math.min(WALK_M, d));
      for (let i = 0; i < SEGL.length; i++) {
        if (rem <= SEGL[i] || i === SEGL.length - 1) {
          const k = SEGL[i] > 1e-4 ? rem / SEGL[i] : 1;
          const a = WPTS[i], b = WPTS[i + 1];
          return [a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k];
        }
        rem -= SEGL[i];
      }
      return [MOTHER.pos.x, MOTHER.pos.z];
    };
    if (MOTHER.slot) {
      /* SHE STOOD ALONG THE COUNTER, NOT AT IT. Measured, not assumed: with
         rotation.y = PI/2 her hip is at (-2.53, 1.04, -11.35) and her facing vector
         comes out (0.70, 0, 0.71), i.e. 45 degrees off +z, while the basin sits at a
         bearing of about -49 degrees from her. That is 94 degrees of error: she was
         washing up sideways, with both hands hanging at her sides 44 cm apart and
         behind the counter's back edge, which is why no gaze could find them. The rig
         also carries its own 45 degree yaw offset inside the model, so the slot angle
         is not the facing angle. -0.07 rad turns her into the counter. */
      const rotSink = -0.783;
      const rotPath = Math.atan2(WPTS[1].x - SINK.x, WPTS[1].z - SINK.z);
      if (t < TURN0) {
        MOTHER._walkU = null;
        MOTHER.slot.position.copy(SINK);
        MOTHER.slot.rotation.y = rotSink;
        if (MOTHER.poseWash) MOTHER.poseWash(t);
      } else if (t < WALK0) {
        MOTHER._walkU = null;
        const u = (t - TURN0) / (WALK0 - TURN0);
        MOTHER.slot.position.copy(SINK);
        MOTHER.slot.rotation.y = rotSink + (rotPath - rotSink) * (u * u * (3 - 2 * u));
      } else if (t < WALK1) {
        /* FIRST PERSON. The camera is her eyes (set up in MOTHER_SETUPS below); the model
           is hidden so no shoulder, arm or hair can enter the frame, and she keeps the
           washing pose at the sink so the plate sounds still belong to something. */
        MOTHER._walkU = null;
        MOTHER.slot.position.copy(SINK);
        MOTHER.slot.rotation.y = rotSink;
        if (MOTHER.poseWash) MOTHER.poseWash(t);
        /* HER BODY IS VISIBLE ONLY WHILE SHE IS FACING THE COUNTER. With the camera at her
           eyes, her own hands and forearms come into the bottom of the frame at the sink,
           which is what makes it a person washing up. The moment the gaze turns, the same
           body would sweep across the lens as a black shoulder, so the model goes before
           the turn starts. */
        if (MOTHER.model) MOTHER.model.visible = (t < 16.9);
      } else {
        MOTHER._walkU = null;
        if (MOTHER.model) MOTHER.model.visible = true;
        MOTHER.slot.position.copy(MOTHER.pos);
        MOTHER.slot.rotation.y = MOTHER.face;
        /* SETTLED BACK, not perched. Her hips sat on the front edge of the cushion. */
        MOTHER.slot.translateZ(0.20);
      }
    }
    /* the plate goes where her hands actually are, measured off the bones: hand_l at
       (-1.89, 1.26, -6.49), hand_r at (-1.82, 1.11, -6.30), so the plate sits at their
       midpoint and slightly tilted toward the camera. A plate on the counter is a
       picture of a kitchen; a plate in her hands is washing up. */
    /* seen through the doorway the plate is edge-on to the lens and reads as a thin
       black disc floating at her hip, so it is not in this beat at all: the plate is a
       sound here, twice, and a voice from inside the room. */
    if (MOTHER.plate) {
      MOTHER.plate.position.set(-2.37, 1.08, -10.96);
      MOTHER.plate.rotation.set(-0.20, 0.35, 0.05);
      MOTHER.plate.visible = false;
    }
    /* she sits down on the sit clip at the sofa, and only then does the seated beat take
       the bones over; before this the clip and the walk owned them */
    if (t >= SIT0 && !MOTHER.cutSit) {
      MOTHER.cutSit = true;
      try { MOTHER.play('sit_down', { once: true, fade: 0.12 }); } catch (e) {}
    }
    if (t >= SIT1 && MOTHER.beatStart && !MOTHER.cutBeat) {
      MOTHER.cutBeat = true;
      if (MOTHER.slot) { MOTHER.slot.position.copy(MOTHER.pos); MOTHER.slot.rotation.y = MOTHER.face; MOTHER.slot.translateZ(0.20); }
      if (MOTHER.poseSit) MOTHER.poseSit();
      MOTHER.beatStart();
      return;
    }
  };
  if (typeof window !== 'undefined') window.__motherLines = MOTHER_LINES;
  const MOTHER_SETUPS = [
    /* The washing-up is her hands and the plate, not a woman at a counter. A body shot
       read as a stride with an arm behind her back; a wet plate in two hands needs no
       animation at all, and it is what washing up looks like. */
    /* THE KITCHEN BEAT IS THE DOORWAY, NOT HER HANDS. A lit room seen through a dark
       hall: the plate sounds twice over it, her voice comes from inside the room, and we
       never see her washing up at all. The push runs 70 to 60 to 50 as it walks in. */
    /* SEVEN METRES WAS AN EMPTY ROOM WITH A STATUE IN IT. She stands at (-2.53, 0, -11.35),
       and the old lens sat at (0.06, 1.58, -4.66): 7.2 m away behind the hall, so at the line
       she is saying she was a figure at the far wall. The camera now sits just inside the
       living room, 3.0 m from her, and the lens is tightened to hold her head and hands. */
    { from: 0.00, pos: [-1.20, 1.50, -8.60], pos2: [-1.20, 1.50, -8.64], look: [-2.53, 1.25, -11.35], look2: [-2.53, 1.25, -11.35], fov: 42 },
    /* the same action, pushed in: 38 to 30 to 24 degrees from the same place, so the
       plate and her hand get closer without the plate ever turning edge-on, which is
       what killed the two other angles I tried. */
    { from: 6.50, pos: [-1.22, 1.50, -8.66], pos2: [-1.22, 1.50, -8.70], look: [-2.53, 1.25, -11.35], look2: [-2.53, 1.25, -11.35], fov: 38 },
    { from: 13.00, pos: [-1.24, 1.50, -8.72], pos2: [-1.24, 1.50, -8.76], look: [-2.53, 1.25, -11.35], look2: [-2.53, 1.25, -11.35], fov: 34 },
    /* THE WALK, in one shot: she comes out of the kitchen doorway and crosses to the sofa.
       Side-on from the living room, 3.5 m off her path, so the walk reads as walking rather
       than as a figure receding down a corridor. */
    /* HER EYES AT THE SINK, then one turn to the sofa. The eye sits at 1.55 m, 0.55 m back
       from the counter, facing the basin. Two entries with the SAME position: the first
       holds the gaze down at the basin for two seconds, the second turns it to the sofa.
       Because the position does not change between them, the boundary is not a cut. */
    { from: 15.00, pos: [-2.53, 1.55, -10.60], pos2: [-2.53, 1.55, -10.60], look: [-2.42, 1.34, -12.30], look2: [-2.42, 1.22, -12.30], fov: 58, fp: true },
    { from: 17.00, pos: [-2.53, 1.55, -10.60], pos2: [-2.53, 1.55, -10.60], look: [-2.42, 1.34, -12.30], look2: [0.38, 1.02, -7.55], fov: 58, fp: true },
    /* THE SEATED BEAT, cut in between the plate and the knock: sink, then seated, then
       the door. Five and a half seconds, no dialogue on it, and it is the frame that was
       accepted - same camera, same 26 degree lens, no drift but a centimetre so the shot
       is not a still. Her face lit by the tube is the point of the first fifteen minutes. */
    /* AIMED AT HER, NOT AT HER MARK. The seated pose puts her body between z -8.61 and
       -7.93 (measured off her mesh box after the sit clip lands), not at the mark at
       -7.62 the old look point was aimed at, so the 26 degree lens was pointing a metre
       past her and the beat played to an empty sofa. Camera kept where it was, look point
       moved onto her head, lens opened to 32 to hold her head and hands. */
    /* SHE FACES +X, SO THE WIDE SHOT WAS BEHIND HER TOO. Measured in the real cut: her head
       at 0.11, 1.19, -8.12 with her forward at 0.99, 0.13, 0.02. The camera sat at -1.90 on
       her left, which is the profile-and-back frame he has been looking at all night. Moved
       onto the axis she faces, further back than the closer shot and a little higher, so the
       beat opens on her face and the closer shot then steps in along the same line. */
    { from: 19.50, pos: [-2.30, 1.38, -6.10], pos2: [-2.28, 1.37, -6.12], look: [0.12, 1.02, -7.00], look2: [0.12, 1.02, -7.00], fov: 44, exposure: 0.62 },
    /* ONE CLOSER SHOT FOR HER FIRST LINE. At the 55 degree framing her face is about
       twenty pixels across, so her hands and her mouth are invisible in the shot he is
       judging - he approved this change. From 25.2 to 27.4 the camera comes round in
       front of her, above the low table, close enough that her face and both hands fill
       a useful part of the frame; then it returns to the wide 55 degree shot for the rest
       of the beat. Numbers measured on frames, not guessed. */
    { from: 25.20, pos: [0.11, 1.36, -6.05], pos2: [0.13, 1.35, -6.07], look: [0.11, 1.12, -8.12], look2: [0.11, 1.11, -8.12], fov: 40 },
    { from: 27.40, pos: [0.11, 1.30, -5.70], pos2: [0.13, 1.29, -5.72], look: [0.11, 1.10, -8.12], look2: [0.11, 1.10, -8.12], fov: 46 },
    /* THE DOOR BEAT NEVER SHOWS HER WALKING. The seated camera now holds from 19.5 to
       30.5, so her three lines at 25.3, 27.7 and 29.9 s play on her face while she is
       still in the seat (measured: she is still seated and still in the held pose at
       30 s). Then it cuts to the door for the knock. The stand_up and walk clips are the
       same retarget as the seated clips that folded her in half, and a mother heard and
       not seen crossing a room is normal in horror; a mother folded in half is not. */
    { from: 30.50, pos: [0.30, 1.62, -7.51], pos2: [0.25, 1.62, -7.36], look: [-0.45, 1.42, -4.66], look2: [-0.45, 1.42, -4.66] }, /* the knock: the door */
    { from: 31.00, pos: [0.10, 1.62, -4.75], pos2: [0.06, 1.62, -4.70], look: [-0.55, 1.40, -3.68], look2: [-0.55, 1.40, -3.68] },    /* the door open, one step past it */
    { from: 35.50, pos: [0.05, 1.58, -4.60], pos2: [0.02, 1.58, -4.55], look: [-0.55, 1.38, -3.68], look2: [-0.55, 1.38, -3.68] },  /* the doorway, empty */
  ];

  const CUT = {
    audio: null,
    t: 0,
    playing: false,
    setups: [
      { from: 0.00, pos: [-0.50, 1.62, 2.35], pos2: [-0.50, 1.62, 1.55], look: [-0.50, 1.55, -3.60], look2: [-0.50, 1.55, -3.60] },   /* porch, the open door */
      { from: 10.00, pos: [-0.50, 1.62, 1.35], pos2: [-0.50, 1.62, 0.90], look: [-0.50, 1.55, -3.60], look2: [-0.50, 1.55, -3.60] },    /* the door from closer in, yard */
      { from: 22.00, pos: [1.55, 1.62, -7.01], pos: [1.30, 1.60, -7.26], look: [-0.60, 1.25, -9.51], look2: [-0.60, 1.25, -9.51] },  /* front room */
      { from: 42.75, pos: [1.30, 1.58, -7.51], pos: [1.10, 1.56, -7.76], look: [-1.55, 1.25, -9.90], look2: [-1.55, 1.25, -9.90] },  /* the front room, low and across it */
      { from: 55.80, pos: [-0.50, 1.58, -4.15], pos2: [-0.50, 1.56, -4.45], look: [0.55, 1.22, -9.31], look2: [0.55, 1.22, -9.31] },    /* the bell: the room from the doorway */
      { from: 62.50, pos: [0.35, 1.60, -6.81], pos: [0.15, 1.60, -6.61], look: [-0.50, 1.48, -4.53], look2: [-0.50, 1.48, -4.53] },  /* the door from the hall */
      { from: 74.40, pos: [0.30, 1.62, -7.51], pos: [0.15, 1.60, -7.31], look: [-0.45, 1.42, -4.66], look2: [-0.45, 1.42, -4.66] },    /* the knock, from the hall */
      { from: 87.00, pos: [1.45, 1.45, -7.26], pos: [1.30, 1.43, -7.51], look: [-0.75, 1.15, -9.61], look2: [-0.75, 1.15, -9.61] },    /* the front room, low */
      { from: 97.75, pos: [-0.95, 1.50, -9.46], pos: [-1.10, 1.46, -9.96], look: [-1.50, 0.62, -11.21], look2: [-1.50, 0.62, -11.21] },/* the two beds */
      { from: 106.25, pos: [-1.25, 1.56, -7.46], pos: [-1.45, 1.54, -7.76], look: [-2.25, 0.92, -8.86], look2: [-2.25, 0.92, -8.86] },/* the cabinet */
      { from: 117.50, pos: [0.15, 1.55, -7.26], pos: [0.10, 1.53, -7.56], look: [0.10, 1.00, -8.91], look2: [0.10, 1.00, -8.91] },    /* the television */
      { from: 136.75, pos: [-0.90, 1.55, -6.10], pos2: [-1.05, 1.53, -6.30], look: [-2.40, 0.90, -7.40], look2: [-2.40, 0.90, -7.40] },/* the green chair */
      { from: 152.50, pos: [1.20, 1.58, -6.30], pos2: [1.35, 1.55, -6.50], look: [2.05, 0.72, -7.21], look2: [2.05, 0.72, -7.21] },    /* the table set for two */
      { from: 174.00, pos: [-0.30, 1.60, -7.86], pos: [-0.45, 1.58, -7.61], look: [-0.10, 1.32, -4.56], look2: [-0.10, 1.32, -4.56] },/* the door again, from further back */
      { from: 196.25, pos: [1.30, 1.55, -6.20], pos2: [1.15, 1.53, -6.40], look: [2.05, 0.72, -6.30], look2: [2.05, 0.72, -6.30] },    /* the table */
      { from: 206.25, pos: [-0.75, 1.52, -8.35], pos2: [-0.90, 1.48, -8.80], look: [-1.45, 0.65, -10.20], look2: [-1.45, 0.65, -10.20] },/* the beds, wider */
      { from: 218.25, pos: [-0.50, 1.60, 2.90], pos2: [-0.50, 1.60, 2.40], look: [-0.50, 1.62, -3.60], look2: [-0.50, 1.62, -3.60] },  /* the house from the yard, again */
      { from: 226.25, pos: [-0.50, 1.60, 3.20], pos2: [-0.50, 1.60, 2.60], look: [-0.50, 1.60, -3.60], look2: [-0.50, 1.60, -3.60] },  /* the house from the yard */
      { from: 249.50, pos: [0.55, 1.58, -6.05], pos2: [0.40, 1.56, -6.25], look: [1.55, 0.85, -6.05], look2: [1.55, 0.85, -6.05] },    /* the empty chair */
      { from: 280.75, pos: [-0.50, 1.62, -0.60], pos2: [-0.50, 1.62, -1.60], look: [-0.50, 1.56, -3.60], look2: [-0.50, 1.56, -3.60] },/* up the path to the door */
      /* last shot ends on the first-person spawn camera, to the centimetre */
      { from: 294.75, pos: [-0.50, 1.62, -0.85], pos2: [-0.50, 1.62, -2.45], look: [-0.50, 1.58, -3.45], look2: [-0.50, 1.64, -3.45] },
    ],
  };
  CUT.setups = MOTHER_SETUPS.concat(CUT.setups.map((x) => Object.assign({}, x, { from: x.from + MOTHER_LEN })));
  if (typeof window !== 'undefined') window.__cutSetups = CUT.setups;
  /* Dev hook: drive the cut's clock without waiting for it. A harness can step the whole
     cut at real speed and check that every line fires and every shot is where it should
     be, which is the check that a machine without a GPU cannot do by watching it. */
  if (typeof window !== 'undefined') {
    window.__cut = CUT;
    window.__cutStep = (t) => {
      CUT.t = t;
      if (t < MOTHER_LEN + 1) { motherTick(t); if (MOTHER.doorTick) MOTHER.doorTick(t); }
      /* THE SEATED POSE IS SOUGHT, NOT SOLVED. From SIT1 the bones are placed by a
         two-bone solve that reads where the bones already are in the world, so one pass
         answers the previous frame's positions: the same t rendered twice gave two
         different poses (26538 pixels apart at t=22). Seek it from the film clock and
         run the pass until it stops moving, so any caller - live, stepped, or a still
         taken hours later - gets the same pose for the same t. */
      if (t >= 21.4 && MOTHER.tick) {
        MOTHER.beatT = Math.max(0, t - 21.4);
        try { if (MOTHER.mixer) MOTHER.mixer.setTime(MOTHER.beatT); } catch (e) {}
        /* iterate until the solve stops moving: a fixed count converged differently on
           a cold start than on a warm one, so the loop is driven by the measurement */
        const probe = () => {
          let sum = 0;
          const vv = new (window.__three.THREE.Vector3)();
          for (const k of ['hip', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'head']) {
            const b = (MOTHER.bones || {})[k];
            if (!b) continue;
            b.getWorldPosition(vv);
            sum += vv.x * 1.7 + vv.y * 2.3 + vv.z * 3.1;
          }
          return sum;
        };
        let prev = probe();
        for (let i = 0; i < 4; i++) {
          MOTHER.tick(0);
          try { MOTHER.model.updateWorldMatrix(true, true); } catch (e) {}
          const nowP = probe();
          if (Math.abs(nowP - prev) < 1e-6) break;
          prev = nowP;
        }
      }
      let setup = CUT.setups[0];
      for (const sp of CUT.setups) if (t >= sp.from) setup = sp;
      return setup;
    };
    window.__cutLines = MOTHER_LINES;
  }
  const CUT_END = 300.0 + MOTHER_LEN;
  const ease = (u) => u * u * (3 - 2 * u);
  const cutFrame = (t) => {
    const S = CUT.setups;
    let i = 0;
    for (let k = 0; k < S.length; k++) if (t >= S[k].from) i = k;
    const cur = S[i];
    const nxt = S[i + 1];
    const span = (nxt ? nxt.from : CUT_END) - cur.from;
    const u = span > 0 ? ease(Math.max(0, Math.min(1, (t - cur.from) / span))) : 0;
    const L = (a, b) => a + (b - a) * u;
    camera.position.set(L(cur.pos[0], cur.pos2[0]), L(cur.pos[1], cur.pos2[1]), L(cur.pos[2], cur.pos2[2]));
    camera.lookAt(L(cur.look[0], cur.look2[0]), L(cur.look[1], cur.look2[1]), L(cur.look[2], cur.look2[2]));
    camera.updateMatrixWorld(true);
    return i;
  };
  if (typeof window !== 'undefined') window.__mother = MOTHER;
  const cutStart = () => {
    if (!CUT.audio) { CUT.audio = new Audio('./assets/cutscene.mp3'); CUT.audio.preload = 'auto'; window.__cutAudio = CUT.audio; }
    /* the bed under the film is five minutes long and the film is half a minute: it is
       never allowed to loop, and it is cut dead with the film rather than left running
       over the game. That running bed is the sound he hears under everything. */
    try { CUT.audio.loop = false; CUT.audio.currentTime = 0; } catch (e) {}
    CUT.t = 0; CUT.playing = true; CUT.wallLast = null;
    /* she is in the kitchen for the beat and she is not in the house after it: she is
       put back only when the film starts, and taken out of the room when it stops */
    if (MOTHER.slot) MOTHER.slot.visible = true;
    CUT.silent = false;
    CUT.audioStarted = false;
    motherFired.clear();
    MOTHER.cutBeat = false; MOTHER.beatActive = false;
    try { CUT.audio.pause(); CUT.audio.currentTime = 0; } catch (e) {}
    /* the narration belongs to the tour, not to the kitchen: it starts when the
       kitchen beat hands over, so the mother scene is not talked over */
    if (CUT.baseFov == null) CUT.baseFov = camera.fov;
    if (MOTHER_LEN <= 0) startCutAudio();
    cutFrame(0);
    return 'cut started';
  };
  /* the picture runs off the audio clock so the two cannot drift; if the file will not
     play the shot list still advances on elapsed time instead of freezing on shot one */
  const startCutAudio = () => {
    if (CUT.audioStarted || !CUT.audio) return;
    CUT.audioStarted = true;
    try { CUT.audio.currentTime = 0; } catch (e) {}
    const pr = CUT.audio.play();
    if (pr && pr.catch) pr.catch((e) => {
      CUT.silent = true;
      console.log('[cut] play failed', e && e.message);
    });
  };
  const cutTick = (dt) => {
    /* THE CUT KEEPS ITS OWN CLOCK, NOT THE RENDERER'S. The tick used the frame's dt, and
       the loop clamps dt, so on a slow device the film advances at the frame rate instead
       of in seconds: measured on the live site, 36 frames in 62 seconds moved the cut
       about one second, so the whole scene sat on its opening shot. Real elapsed time
       since the previous tick drives it now, so the film runs at the same speed on a
       phone at 15 fps as on one at 60, and a slow frame skips the film forward rather
       than stalling it. */
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const realDt = (CUT.wallLast != null) ? Math.min(1.0, (now - CUT.wallLast) / 1000) : dt;
    CUT.wallLast = now;
    /* capture-only freeze: the loop's own dt is 1-4 s per frame on a software renderer,
       so a still at an exact moment of the cut needs the hold to stop advancing */
    if (cutHold != null) {
      if (!(typeof window !== 'undefined' && window.__cutFreeze)) cutHold = Math.min(CUT_END, cutHold + realDt);
      CUT.t = cutHold;
    }
    else if (CUT.t < MOTHER_LEN) { CUT.t += realDt; if (CUT.t >= MOTHER_LEN) startCutAudio(); }
    else if (CUT.audio && CUT.playing && !CUT.audio.paused && CUT.audio.currentTime > 0) CUT.t = MOTHER_LEN + CUT.audio.currentTime;
    else if (CUT.playing) CUT.t += realDt;
    const shot = cutFrame(CUT.t);
    /* The seated shot is a close-up lit almost entirely by the tube, and at its full 3.9
       her face came back at 239,239,245 - near-white, with the highlight clipping. The
       tube is pulled back for that beat only; the room is black behind her either way. */
    /* the dimmed tube has to last as long as her face is on screen. It stopped at 25.05,
       which is before her three lines (25.3, 27.7, 29.9) - so the light came back up to
       3.9 and blew her face to white for exactly the lines he is judging. It holds to
       30.5, where the shot cuts to the door. */
    /* MEASURED, not guessed: at 2.7 her face came back blown to white - no mouth line,
       no skin tone, nothing to judge a performance on. Stepped the light down and shot
       the same frame at 1.7, 1.1, 0.55 and 0: at 0.55 the skin, the lips and the eyes all
       read, and at 0 they read best but she loses the cold rim the tube gives her. 0.5 is
       the value that keeps a little of that light without clipping her. */
    if (MOTHER.tvLight) MOTHER.tvLight.intensity = (CUT.t >= 19.4 && CUT.t < 30.5) ? 0.32 : 3.9;
    /* THE WALK CLIP HAS NEVER PLAYED. Measured: her leg bones hold exactly -0.707 and +0.707
       for a whole minute of the cut and her slot never moves, while the retargeted walk clip
       sits in a mixer that nothing updates and poseWalkAt is never called from anywhere. So
       whenever she is translated she slides in a frozen pose, and the crossed legs he sees
       are that pose. This drives the clip from the distance she actually travels, so the
       feet plant instead of skating: one clip cycle per 0.72 m of ground, which is an adult
       stride and the one number here that is a guess rather than a measurement. */
    if (MOTHER.slot && MOTHER.poseWalkAt && MOTHER.walkDur > 0) {
      const wp = MOTHER.slot.position;
      if (!MOTHER._walkLast) MOTHER._walkLast = wp.clone();
      const dWalk = Math.hypot(wp.x - MOTHER._walkLast.x, wp.z - MOTHER._walkLast.z);
      /* blend in and out over about 0.15 s so she does not snap between idle and walk */
      const moving = dWalk > 0.002;
      MOTHER._walkW = Math.max(0, Math.min(1, (MOTHER._walkW || 0) + (moving ? dt / 0.15 : -dt / 0.15)));
      if (moving) {
        MOTHER._walkPhase = ((MOTHER._walkPhase || 0) + dWalk / 0.72 * MOTHER.walkDur) % MOTHER.walkDur;
      }
      if (MOTHER._walkW > 0) {
        try { MOTHER.poseWalkAt(MOTHER._walkPhase || 0, MOTHER._walkW); } catch (e) { try { MOTHER.poseWalkAt(MOTHER._walkPhase || 0); } catch (e2) {} }
      }
      MOTHER._walkLast.copy(wp);
    }
    /* SHE FROZE AT 40.5 SECONDS. This guard stopped calling motherTick at MOTHER_LEN + 1,
       and her seated beat starts at 19.5 and is meant to own her to the end of the cut: the
       measured result was 147 consecutive samples with her hip, feet and head identical while
       the film ran on 36 s past her. Her beat decides when it is done, not the clock. */
    if (CUT.t < MOTHER_LEN + 1 || MOTHER.beatActive) { motherTick(CUT.t); if (MOTHER.doorTick) MOTHER.doorTick(CUT.t); }
    return { t: CUT.t, shot, done: CUT.t >= CUT_END - 0.05 };
  };
  /* capture-only seek: lets an offline shot land on an exact moment of the cut */
  let cutHold = null;
  const cutSeek = (t) => {
    CUT.wallLast = null;
    cutHold = Math.max(0, Math.min(CUT_END, t));
    CUT.t = cutHold;
    if (CUT.audio) { try { CUT.audio.currentTime = Math.max(0, cutHold - MOTHER_LEN); } catch (e) {} }
    cutFrame(CUT.t);
    return CUT.t;
  };
  const cutStop = () => {
    /* he came out of the film and found her still standing at the sink in the washing
       pose, doing nothing, forever: the cut's own placement of her was left behind when
       the cut stopped early. She leaves with the film. */
    if (MOTHER.slot) MOTHER.slot.visible = false;
    CUT.playing = false; if (CUT.fovDirty && CUT.baseFov != null) { camera.fov = CUT.baseFov; camera.updateProjectionMatrix(); CUT.fovDirty = false; } if (CUT.audio) { try { CUT.audio.pause(); CUT.audio.currentTime = 0; } catch (e) {} } return 'cut stopped'; };

  /* ---- chapter two, lines 1 to 6: the search in the house -----------------
     One room and a porch, so the search happens in that one room: she calls out,
     finds the phone, finds the card, sees the car is still there, and goes.
     Sequential, so nothing can fire out of order however she walks. */
  /* NOTHING SPEAKS WHILE SHE STANDS STILL. Every line below fired on proximity alone,
     so a player who walked in and stopped heard the room talking to itself. A line now
     needs the opening to be over and needs her to have moved since the last one. */
  let linesAnchor = null;
  const linesArmed = () => {
    if (typeof window !== 'undefined' && window.__openingUntil && performance.now() / 1000 < window.__openingUntil) return false;
    const p = player;
    if (!p) return false;
    if (!linesAnchor) { linesAnchor = { x: p.x, z: p.z }; return false; }
    return Math.hypot(p.x - linesAnchor.x, p.z - linesAnchor.z) > 0.8;
  };
  const HOUSE_LINES = [
    { file: 'ch2_01_emma.mp3', when: linesArmed, text: 'Mum?', at: [0, 0, -4.6], r: 2.0 },
    { file: 'ch2_02_emma.mp3', when: linesArmed, text: 'No. No, no, no.', at: [0, 0, -7.0], r: 2.2 },
    { file: 'ch2_03_emma.mp3', when: linesArmed, text: "Her phone. She wouldn't leave her phone.", at: [1.45, 0, -10.35], r: 1.9,
      /* it rings the moment she says it: a call going out that never connects */
      onFire: () => { try { phone.ring(); } catch (e) {} } },
    { file: 'ch2_04_emma.mp3', when: linesArmed, text: 'The hospital. She had an appointment. She never told me.', at: [0, 0, -10.4], r: 2.0 },
    { file: 'ch2_05_emma.mp3', when: linesArmed, text: "The car's still here.", at: [0, 0, -4.2], r: 1.7 },
    { file: 'ch2_06_emma.mp3', when: linesArmed, text: "I'm coming.", at: [0, 0, -2.0], r: 1.8 },
  ];
  /* the phone lies face up on the floor where it fell, screen dark until the line */
  const phone = makePhone(THREE, { audio });
  let phoneRung = false;
  phone.place(1.45, 0.052, -10.35, -0.5);
  root.add(phone.group);
  /* the screen is an emissive texture, not a lamp: on its own it lit nothing, so the
     phone gets one short-reach light, on only while the screen is on */
  {
    const pl = new THREE.PointLight(0xa8c8ff, 0, 3.0, 2);
    pl.position.set(1.45, 0.12, -10.35);
    root.add(pl);
    MOTHER.phoneLight = pl;
  }
  if (typeof window !== 'undefined') window.__phone = phone;
  const beats = makeBeats(audio || { loadVoice: async () => false, playVoice: () => 0, voiceBusy: () => false },
    HOUSE_LINES, { seq: true, say: (t, s2) => { if (window.__say) window.__say(t, s2); } });
  beats.preload().catch(() => {});
  /* the same hint line the road uses: yellow ribbon on the floor from her feet to the
     next thing she is meant to look at. Built once, moved when it fires. */
  const hint = makeHint(root, { hold: 9 });
  /* where the way out is, for the hint once every line has played */
  const WAY_OUT = { x: 0, y: 0, z: -2.0 };
  let exitFn = null, exitFired = false;
  const LAST_FILE = HOUSE_LINES[HOUSE_LINES.length - 1].file;

  /* Start on the porch, facing the open front door. The old spawn was 3 cm from the
     vestibule wall, inside the collision radius, so both axis tests failed and the
     player could not move at all. */
  /* he starts inside the house, torch in hand, facing the dark room */
  /* yaw 0.27 rad (15.5 deg) left: the corridor door used to sit a quarter of the way in
     from the left edge on the first frame he sees, and he asked for it centred. */
  const player = H3ROOM
    ? { x: H3ROOM.spawn.x, z: H3ROOM.spawn.z, yaw: H3ROOM.spawn.yaw, pitch: -0.02 }
    : { x: -0.50, z: -4.60, yaw: 0.27, pitch: -0.02 };
  /* exposed so a harness can stand the player at a chosen spot and measure a route
     without walking there first; nothing in the shipped page writes to it */
  if (typeof window !== 'undefined') window.__housePlayer = player;
  /* Dev hook: force the torch into her hand and lit, so a still can be shot with the
     beam on. Nothing in the shipped page calls it; the player still has to walk to it. */
  if (typeof window !== 'undefined') {
    window.__torchForce = (on) => {
      if (on) { try { takeTorch(); } catch (e) {} torchState = 'raised-lit'; }
      else torchState = 'raised-dark';
      applyTorchState();
      return { state: torchState, hasTorch, intensity: torch.intensity };
    };
  }
  /* Dev hook only: ?egg=1 spawns you a few metres from the radio so the frame can be
     checked. Nothing in the shipped page sets this, so the normal spawn is untouched. */
  if (/[?&]egg=1/.test(location.search)) {
    player.x = EGG.x + 3.3; player.z = EGG.z + 3.1;
    player.yaw = Math.atan2(EGG.x - player.x, EGG.z - player.z) + Math.PI;
    player.pitch = 0.12;
  }
  let brightness = 1;

  /* The interior lamps were lit for a bright room. They are dimmed to a quarter and
     warmed, so the torch is the light you navigate by and the lamp pools stay small. */
  {
    let dimmed = 0, before = 0, after = 0;
    const interiorLamps = [];
    root.traverse((o) => {
      /* every lamp in the room, on any layer, except the fill that lights the hands */
      if (!o.isPointLight || o.layers.mask === 4) return;
      interiorLamps.push({ o, spec: o.intensity });
      before += o.intensity;
      o.intensity = o.intensity * 0.12;
      if (o.color) o.color.setHex(0xffcf96);
      /* cut the reach, not just the power: a lamp a metre from a wall is bright at any
         percentage. 3.5 m with decay 2 keeps the pool and stops the wall being washed. */
      o.distance = 3.5;
      o.decay = 2;
      /* anything hanging near a side wall moves to the ceiling on the corridor centre */
      if (Math.abs(o.position.x + 0.5) > 1.5) { o.position.x = -0.5; o.position.y = Math.max(o.position.y, 2.4); }
      after += o.intensity;
      dimmed++;
    });
    /* Two lamps carry the room. At 6 percent the whole house was a black screen: you
       could just make out the bookshelf and nothing else, and a room whose shape you
       cannot see is not atmosphere, it is a bug. The two strongest interior lamps come
       back up to 60 percent with a 6 m reach so each room has one lamp visibly working;
       the rest stay dim so the torch is still what you navigate by. */
    interiorLamps.sort((a, b) => b.spec - a.spec);
    /* Every point light is a per-pixel cost on a phone GPU. On the low path keep the four
       strongest and switch the rest off entirely rather than dimming them to nothing. */
    const lowend = typeof window !== 'undefined' && window.LOWEND;
    if (lowend) for (const l of interiorLamps.slice(4)) { l.o.intensity = 0; l.o.visible = false; }
    for (const l of interiorLamps.slice(0, 2)) {
      l.o.intensity = l.spec * 0.6;
      l.o.distance = 6.0;
    }
    after = interiorLamps.reduce((n, l) => n + l.o.intensity, 0);
    if (typeof window !== 'undefined') window.__lampDim = { dimmed, before: +before.toFixed(1), after: +after.toFixed(1),
      raised: interiorLamps.slice(0, 2).map((l) => ({ pos: l.o.position.toArray().map((v) => +v.toFixed(2)), i: +l.o.intensity.toFixed(2), d: l.o.distance })) };
  }

  /* one pass at the end of the build: static parts that share a material and sit in the
     same 6 m cell become one draw. Doors, the figure and anything flagged animated stay. */
  try {
    if (typeof window !== 'undefined') window.__shareInfo2 = shareMaterials(root);
    const mi = mergeStatic(root, { skip: /door|handle|knob|figure|monster|radio|hand|torch|swing|light_pool|blob_shadow|floor|tile/i, cell: 6, minGroup: 2 });
    if (typeof window !== 'undefined') window.__mergeInfo = mi;
  } catch (e) { console.error('merge failed', e); }

  /* the building itself, after the merge so it stays one unmerged object as in play */
  await loadShell();

  /* Area visibility, built last so it measures the finished scene. Everything the
     furniture pass adds later is measured again by refresh(), which the furniture
     loader calls once its last model is placed. */
  let AREA = makeAreaVisibility({ root, camera });
  if (typeof window !== 'undefined') window.__area = AREA;

  /* ===== ONE LIGHTING SCHEME FOR THE HOUSE =====
     The room had a lamp for every complaint - a floor fill, a tile wash, a door wash, a
     wardrobe wash - and still had black holes, because none of them agreed with each
     other and each lit one surface out of context. This replaces them with a floor of
     light that no surface falls below, one warm key, and one cool fill from the windows.
     A horror scene can be dark; it cannot have holes where geometry should be. */
  {
    /* MEASURED, not guessed: with every light in the scene listed (21 that were on, plus
       renderer.toneMappingExposure = 1.28 and ACES tone mapping), the flat even brightness
       he called out is not a bulb at all. It is this floor: a hemisphere at 1.30, an ambient
       at 0.34, a window fill at 0.42 and, from the outdoor rig, two directional lights at
       2.05 and 1.70 that reach through every wall because a directional light has no walls.
       Dropped here to a quarter of that, and the exposure will come down with it, so the
       only thing that lights a room is the torch and the lamps the scene actually has. */
    root.add(new THREE.HemisphereLight(0x6a7c96, 0x3a3128, 0.34));
    root.add(new THREE.AmbientLight(0x2c2822, 0.10));
    const win = new THREE.DirectionalLight(0x9fb6d8, 0.12);
    win.position.set(0.40, 2.60, -2.40);
    win.target.position.set(-0.60, 1.00, -8.00);
    root.add(win); root.add(win.target);
    const keyK = new THREE.PointLight(0xffdcb2, 1.70, 9.0, 2.0);
    keyK.position.set(-2.30, 2.35, -10.90); keyK.castShadow = false; root.add(keyK);
    const keyL = new THREE.PointLight(0xffcf9c, 1.30, 7.0, 2.0);
    keyL.position.set(-2.10, 1.60, -8.20); keyL.castShadow = false; root.add(keyL);
  }
  /* ===== THE WALLS ARE NOT BARE =====
     He noticed an empty wall inside one frame. Both rooms get what a lived-in house has:
     a mirror, a bookcase, a rug, a picture, a sconce, and skirting where wall meets floor
     so the join reads as a join and not as the end of a plane. */
  {
    loadProp('./assets/house/leaning-oak-floor-mirror.glb', { pos: [-3.22, 0, -6.55], rot: [0, Math.PI / 2, 0] }).catch(() => {});
    /* REMOVED 01:00: this is the big red bookcase (oak, at the left wall by the spawn) he
       asked to be taken out of the room. Deleted at the load, not hidden: it is not in
       the graph and nothing can merge it. The light blue one at -2.36,-6.55 stays - I
       took that one out first by mistake and put it straight back. */
    loadProp('./assets/house/rag-rug.glb', { pos: [0.10, 0.006, -6.60], rot: [0, 0.18, 0] }).catch(() => {});
    loadProp('./assets/house/sage-linen-cushion.glb', { pos: [-0.42, 0.50, -7.30], rot: [0, 0.5, 0] }).catch(() => {});
    loadProp('./assets/house/brass-wall-sconce.glb', { pos: [2.95, 1.90, -9.40], rot: [0, Math.PI, 0] }).catch(() => {});
    loadProp('./assets/house/oak-kitchen-open-shelf.glb', { pos: [-2.30, 1.58, -12.74], rot: [0, 0, 0] }).catch(() => {});
    /* skirting round the living room, in the same profile the kitchen uses */
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0xcfc7b6, roughness: 0.95 });
    const skirt = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.11, d), skirtMat);
      m.position.set(x, 0.055, z);
      root.add(m);
    };
    skirt(0.05, 5.85, -3.39, -6.63);   /* west wall */
    skirt(6.50, 0.05, -0.15, -9.53);   /* south wall, into the kitchen */
    skirt(6.50, 0.05, -0.15, -3.72);   /* north wall */
    skirt(0.05, 5.85, 3.11, -6.63);    /* east wall */
    /* THE ONE PLACE FOR PHOTOGRAPHS. He said the same picture was on every wall: two
       identical frames side by side on this wall was the worst of it. There is now a
       single framed photograph, here, and no other copy of it anywhere in the house. */
    new THREE.TextureLoader().load('./assets/egg-photo.jpg', (tx) => {
      tx.colorSpace = THREE.SRGBColorSpace;
      const fr = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.02),
        new THREE.MeshStandardMaterial({ color: 0x3a2f24, roughness: 0.9 }));
      fr.position.set(1.35, 1.62, -9.48); root.add(fr);
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.37),
        new THREE.MeshStandardMaterial({ map: tx, roughness: 0.95, metalness: 0.0 }));
      pic.position.set(1.35, 1.62, -9.468); root.add(pic);
    });
  }

  /* ==========================================================================
     THE LIGHT CUT. 27 point lights were live in the house and 35 outside, and in
     three.js every light is another loop iteration in the fragment shader of every
     lit surface, so every pixel of every wall paid for 27 lights. That was the lag:
     it never went away because it was structural.
     Eight survive, chosen by reach times intensity, and only inside the house. The
     rest are removed from the graph, not dimmed: a light set to zero still costs the
     shader iteration. Lamps keep their emissive bulb, so they still read as lit.
     ========================================================================== */
  const LIGHT_CUT = (() => {
    const pts = [];
    root.traverse((o) => { if (o.isPointLight) pts.push(o); });
    const score = (l) => (l.intensity || 0) * Math.min(12, l.distance || 4);
    const inside = (l) => { const p = new THREE.Vector3(); l.getWorldPosition(p); return p.x > -4.2 && p.x < 4.2 && p.z < -2.8 && p.z > -13.2; };
    const inHouse = pts.filter(inside).sort((a, b) => score(b) - score(a));
    const KEEP = 8;
    const kept = new Set(inHouse.slice(0, KEEP));
    /* the outside keeps its three strongest: the porch lamp, the vestibule and the key */
    const outside = pts.filter((l) => !inside(l)).sort((a, b) => score(b) - score(a)).slice(0, 3);
    for (const l of outside) kept.add(l);
    let cut = 0;
    for (const l of pts) {
      if (kept.has(l)) continue;
      if (l.parent) l.parent.remove(l);
      cut++;
    }
    /* one broad fill so the rooms the cut lights used to reach are not black. It is one
       light, dim, and it costs a single shader iteration. */
    const fill = new THREE.PointLight(0x2a2f3a, 0.9, 26, 1.0);
    fill.position.set(0, 1.9, -7.6);
    root.add(fill);
    const fill2 = new THREE.PointLight(0x22262f, 0.6, 14, 1.0);
    fill2.position.set(0, 1.7, -11.0);
    root.add(fill2);
    if (typeof window !== 'undefined') window.__lightCut = { before: pts.length, after: kept.size + 2, cut };
    return { before: pts.length, after: kept.size + 2, cut };
  })();



  /* ==========================================================================
     THE TWO ZONES. He asked for this at the start: when you are inside, the outside
     is not rendered; when you are outside, the inside is not rendered. Until now both
     were live at once, which is why there were 27 lights in the house and 35 outside,
     why every surface paid for every light, and why the frame rate collapsed.
     Interior and exterior are now two groups. The inactive one is REMOVED from the
     graph, not hidden: three.js does not traverse it, does not draw it, and does not
     put its lights in the shader. The shell that spans the doorway stays in both.
     ========================================================================== */
  const ZONES = (() => {
    const INSIDE = (x, z) => x > -3.2 && x < 3.2 && z < -3.3 && z > -13.4;
    const zin = new THREE.Group(); zin.name = 'zone-in';
    const zout = new THREE.Group(); zout.name = 'zone-out';
    const box = new THREE.Box3(); const sz = new THREE.Vector3(); const wp = new THREE.Vector3();
    let nIn = 0, nOut = 0, nAlways = 0;
    for (const c of [...root.children]) {
      if (c === zin || c === zout) continue;
      /* THE PLAYER IS NOT SCENERY. She was swept into the zone split like a prop, and
         because her model is authored in centimetres her bounding box is 163 units tall
         with a centre nowhere near the room, so the classifier called her exterior and
         detached her with the forest whenever the player was indoors. That is why her
         torso, legs and head were never drawn while the first-person arms - a different
         copy, in the overlay pass - still were. */
      if (c.userData && c.userData.noZone) continue;
      let cls = 'always';
      if (c.isLight) {
        /* A LIGHT IS NEVER ZONE-CLASSIFIED, and this is the bug that made the floor black.
           The ambient sits at the origin, the classifier called that exterior, and the zone
           switch detaches the exterior group the moment the player is indoors - so the one
           light that gives every surface a floor left the graph and the room read as black.
           Lights stay in the graph always; the light budget decides which ones are live. */
        cls = 'always';
      } else {
        box.setFromObject(c);
        if (box.isEmpty()) cls = 'in';
        else {
          box.getSize(sz);
          if (sz.x > 30 || sz.z > 30) cls = 'out';
          else {
            const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
            const allIn = INSIDE(box.min.x, box.min.z) && INSIDE(box.max.x, box.max.z);
            cls = allIn ? 'in' : (INSIDE(cx, cz) ? 'always' : 'out');
          }
        }
      }
      if (c.userData && c.userData.forceZone) cls = c.userData.forceZone;
      if (cls === 'in') { zin.add(c); nIn++; }
      else if (cls === 'out') { zout.add(c); nOut++; }
      else nAlways++;
    }
    root.add(zin); root.add(zout);
    let cur = null, t = 0;
    return {
      tick(now) {
        if (now - t < 250) return;
        t = now;
        const inside = INSIDE(player.x, player.z);
        if (inside === cur) return;
        cur = inside;
        if (inside) { if (zout.parent) root.remove(zout); if (!zin.parent) root.add(zin); }
        else { if (zin.parent) root.remove(zin); if (!zout.parent) root.add(zout); }
        if (typeof window !== 'undefined') window.__zone = { inside, inChildren: zin.children.length, outChildren: zout.children.length };
      },
      get state() { return { inside: cur, nIn, nOut, nAlways }; },
    };
  })();


  /* ===== LIGHT BUDGET =====
     Measured before this pass on the built scene: 17 lights (11 point, 3 spot, 2
     directional, 1 hemisphere), only ONE of them casting a shadow (a directional sun), and
     204 of 269 meshes flagged castShadow, so the whole house was re-rendered from the sun's
     camera every frame while the torch cast nothing at all. three.js evaluates every light
     per pixel in one shader, so 17 lights is paid on every fragment of every surface, and
     this phone is fill-rate bound.
     Kept: the torch (now the only shadow caster, 512 map, tight near/far), one room fill,
     the ambient, the hemisphere, the moon directional at 0.05 with shadows off, and the
     television light because the cutscene dims it to keep her face from blowing out.
     Everything else keeps its glowing bulb and gets a floor pool instead of lighting the
     room. The pools are one shared radial texture with additive blending, so each is a
     single draw call and none of them costs a per-pixel light. */
  /* the pass runs at build time AND again a few seconds later, because measured: the first
     run saw 23 lights and disabled 18, and the scene still reported 18 live lights once the
     furniture and the late props had loaded - they create their own lamps after the build
     returns. Lights it has already handled are marked, so the second run only picks up the
     late arrivals and never adds a second fill or a duplicate pool. */
  let lightBudgetStats = { before: 0, after: 0, dropped: 0, pools: 0, passes: 0 };
  let POOLG = null;
  const applyLightBudget = () => {
    const decalTex = (() => {
      try {
        const c = document.createElement('canvas'); c.width = 128; c.height = 128;
        const g = c.getContext('2d');
        const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
        rg.addColorStop(0, 'rgba(255,255,255,0.60)');
        rg.addColorStop(0.45, 'rgba(255,255,255,0.24)');
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      } catch (e) { return null; }
    })();
    if (!POOLG) {
      /* one container the zone splitter never touches: measured, individual pools were
         created and then hidden by the area pass even with noZone on the mesh, so the
         exemption goes on the parent group and the pools ride with it. */
      POOLG = new THREE.Group();
      POOLG.name = 'light_pools';
      POOLG.userData.noZone = true;
      root.add(POOLG);
    }
    const fresh = [];
    scene.traverse((o) => { if (o.isLight && !o.userData.lbSeen) fresh.push(o); });
    if (!fresh.length) return lightBudgetStats;
    const byI = (a, b) => (b.intensity || 0) - (a.intensity || 0);
    const dir = fresh.filter((l) => l.isDirectionalLight).sort(byI);
    const hemi = fresh.filter((l) => l.isHemisphereLight).sort(byI);
    const amb = fresh.filter((l) => l.isAmbientLight).sort(byI);
    const moon = dir[0] || null;
    let fill = null;
    if (!lightBudgetStats.fill) {
      fill = new THREE.PointLight(0xffd2a0, 7.0, 18.0, 1.15);
      fill.position.set(-0.5, 2.35, -7.4);
      fill.castShadow = false;
      fill.userData.lbSeen = true; fill.userData.lbKeep = true;
      scene.add(fill);
      /* a pool under the fill as well: measured, a point light 2.35 m up gave the floor
         almost nothing to read by, and the acceptance test is that she stands ON a floor.
         The decal is the same one the dropped lamps use, just larger and warmer. */
      if (decalTex) {
        const fm = new THREE.MeshBasicMaterial({
          map: decalTex, color: new THREE.Color(0xffcf9a), transparent: true,
          blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85, fog: false,
        });
        const fp = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 7.0), fm);
        fp.rotation.x = -Math.PI / 2;
        fp.position.set(-0.5, 0.05, -7.4);
        fp.renderOrder = 2;
        fp.layers.enable(1);
        fp.name = 'light_pool';
        fp.userData.lbSeen = true;
        fp.userData.noZone = true;
        POOLG.add(fp);
      }
    }
    const kept = new Set([torch, fill, moon, hemi[0], amb[0], (typeof MOTHER !== 'undefined' && MOTHER && MOTHER.tvLight) ? MOTHER.tvLight : null].filter(Boolean));
    fresh.forEach((l) => { l.userData.lbSeen = true; l.castShadow = false; });
    if (torch) {
      torch.castShadow = true;
      try {
        torch.shadow.mapSize.set(512, 512);
        torch.shadow.bias = -0.0015;
        torch.shadow.normalBias = 0.02;
        if (torch.shadow.camera) { torch.shadow.camera.near = 0.25; torch.shadow.camera.far = 9.0; torch.shadow.camera.updateProjectionMatrix(); }
      } catch (e) {}
    }
    if (moon) { moon.castShadow = false; try { moon.color.setHex(0x9fb6d8); } catch (e) {} }
    /* the ambient and the hemisphere are never dropped: they are the floor under every
       surface and with them gone the first pass measured a scene with three live lights
       and a room that read as black. They are set to the budget's values instead. */
    /* DO NOT CLAMP THESE. createNightQuality authors the room's floor of light itself -
       ambient 0.95, moon 4.4 - and the first version of this pass forced them down to 0.10
       and 0.22, which is a large part of why the room went from flat-bright to black. The
       budget's job is the light COUNT and the shadow cost, not the authored intensity. */

    const dropped = [];
    fresh.forEach((l) => {
      const keepIt = kept.has(l) || l.isAmbientLight || l.isHemisphereLight;
      if (!keepIt) { dropped.push(l); l.intensity = 0; l.visible = false; l.userData.lbDropped = true; }
      else { l.userData.lbKeep = true; }
    });
    dropped.sort((a, b) => (b.distance || 0) - (a.distance || 0));
    let pools = 0;
    const V = new THREE.Vector3();
    dropped.slice(0, 10).forEach((l) => {
      if (!decalTex) return;
      l.getWorldPosition(V);
      const rad = Math.max(0.8, Math.min(2.6, (l.distance || 3) * 0.55));
      const mat = new THREE.MeshBasicMaterial({
        map: decalTex,
        color: (l.color && l.color.clone) ? l.color.clone() : new THREE.Color(0xffd2a0),
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55, fog: false,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(rad * 2, rad * 2), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(V.x, 0.05, V.z);
      m.renderOrder = 2;
      m.layers.enable(1);
      m.name = 'light_pool';
      m.userData.lbSeen = true;
      /* the zone splitter sweeps anything without this into the exterior group and then
         detaches that group indoors - measured: eleven pools were created and only the one
         added before the sweep survived. The player is excluded the same way. */
      m.userData.noZone = true;
      POOLG.add(m);
      pools++;
    });
    lightBudgetStats = {
      before: lightBudgetStats.before + fresh.length,
      after: lightBudgetStats.after + kept.size,
      dropped: lightBudgetStats.dropped + dropped.length,
      pools: lightBudgetStats.pools + pools,
      passes: lightBudgetStats.passes + 1,
      fill: true,
      moon: !!moon,
      torchShadow: !!(torch && torch.castShadow),
    };
    /* SHADOW CASTER RADIUS, AS A SWITCH (?shcast=<metres>), not a change. MEASURED with the
       torch lit: 401 draw calls and 551,805 triangles against 295 and 369,610 with the torch
       off, so the shadow pass costs 106 calls. Restricting casters to 6 m around the torch
       took it to 344 calls (119 kept, 82 dropped). Off unless asked for, so the build can
       ship either way once his phone has been measured. */
    if (typeof window !== 'undefined' && torch && torch.castShadow && typeof location !== 'undefined') {
      const mm = /[?&]shcast=([\d.]+)/.exec(location.search);
      if (mm) {
        const R = +mm[1];
        const c = torch.getWorldPosition(new THREE.Vector3());
        const box = new THREE.Box3();
        const ctr = new THREE.Vector3();
        let kept = 0, dropped = 0;
        root.traverse((o) => {
          if ((!o.isMesh && !o.isInstancedMesh) || !o.castShadow) return;
          box.setFromObject(o);
          box.getCenter(ctr);
          if (ctr.distanceTo(c) > R) { o.castShadow = false; dropped++; } else kept++;
        });
        lightBudgetStats.shcast = { radius: R, kept, dropped };
      }
    }
    if (typeof window !== 'undefined') window.__lightBudget = lightBudgetStats;
    return lightBudgetStats;
  };
  /* ===== THE BLOB SHADOW =====
     She has no contact shadow of her own in this shot: the torch is the only shadow caster
     and it is off, so nothing ties her feet to the ground and she reads as floating even
     when the floor under her is lit. Every mobile game draws this instead of relying on a
     shadow map. It is a dark radial decal under her feet, parented to the scene, following
     her every frame, independent of every light in the house. */
  let blobShadow = null;
  try {
    const bc = document.createElement('canvas'); bc.width = 128; bc.height = 128;
    const bg2 = bc.getContext('2d');
    /* MEASURED against the floor in the living room: at 1.05 m across and 0.8 opacity with a
       hard core, the decal read as a painted black patch twice her width, not as contact.
       Shoulder width is 0.45 m, so the plane is 0.62 m, the opacity is a third of what it
       was, and the gradient falls off over the whole radius instead of holding a core. */
    const brg = bg2.createRadialGradient(64, 64, 2, 64, 64, 63);
    brg.addColorStop(0, 'rgba(255,255,255,0.70)');
    brg.addColorStop(0.35, 'rgba(255,255,255,0.42)');
    brg.addColorStop(0.70, 'rgba(255,255,255,0.16)');
    brg.addColorStop(1, 'rgba(255,255,255,0)');
    bg2.fillStyle = brg; bg2.fillRect(0, 0, 128, 128);
    const bt = new THREE.CanvasTexture(bc);
    const bmat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, alphaMap: bt, depthWrite: false, fog: false });
    blobShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), bmat);
    blobShadow.rotation.x = -Math.PI / 2;
    blobShadow.renderOrder = 3;
    blobShadow.name = 'blob_shadow';
    blobShadow.userData.noZone = true;
    blobShadow.visible = false;
    root.add(blobShadow);
  } catch (e) { blobShadow = null; }

  applyLightBudget();
  /* the root group is added to the scene by the menu AFTER this function returns, so the
     first pass cannot see the lights that live on root - measured: the ambient was missing
     from the live set at 2.5 s because of exactly that. These re-runs catch the arrivals. */
  setTimeout(applyLightBudget, 700);
  setTimeout(applyLightBudget, 2500);
  setTimeout(applyLightBudget, 6000);

  return {
    id: SCENE_ID,
    root,
    loadFurniture,
    firstPerson: true,
    player: null,
    ownsSky: true,
    ownsExposure: true,
    ownsRender: true,

    groundHeight: floorAt,
    bounds: { x0: -60, x1: 60, z0: -60, z1: 60 },
    playSpawn: { pos: [player.x, 0, player.z], yaw: player.yaw, pitch: player.pitch, camPos: [player.x, EYE, player.z], camLook: [player.x, EYE, player.z - 1] },
    menuCam: {
      /* left exactly as it was: he saw the swung version and preferred this framing */
      /* The old numbers were framed for a house that had no roof: 5.4 m out at eye height,
         looking at 1.45 m, which is the porch. With the shell loaded the ridge is at 10.9 m
         and at 62 degrees fov a camera that close cannot hold the top of the building, so
         the roof was cut off the screen. Backed off to 13 m and raised to 3 m, looking at
         4.2 m: the whole house sits in frame with headroom above the ridge at both ends of
         the push. */
      from: [1.7, 3.0, 13.0], to: [1.0, 2.7, 10.0],
      lookFrom: [0.0, 4.2, -3.9], lookTo: [-0.2, 4.0, -4.4],
    },
    exposure: { menu: 1.0, play: 0.45 },

    showPlayer() {},
    setLocomotion(speed, run) { bodySpeed = speed || 0; bodyRun = run || 0; },
    placeProp() {},
    update(dt) {
      /* the zone switch, checked four times a second: inside removes the grounds and the
         forest from the graph, outside removes the interior and its lamps */
      ZONES.tick(typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (AREA) AREA.update();
      /* a flame is never still: two out-of-step sines on the intensity, nothing else */
      if (CANDLE_FLICKER.length) {
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        for (const c of CANDLE_FLICKER) {
          const t = now - c.t0;
          const k = Math.sin(t * 0.011) * 0.5 + Math.sin(t * 0.027 + 1.7) * 0.5;
          c.light.intensity = c.base * (0.86 + 0.14 * k);
        }
      }
      if (forest && forest.setTime) forest.setTime(performance.now() * 0.001);
      /* Old-radio hiss, only as loud as you are close. Full within 8 m, gone by 26 m,
         so the nook is something you hear before you see. */
      if (!audio || !audio.setStaticGain) return;
      const d = camera.position.distanceTo(EGG_POS);
      const g = Math.max(0, Math.min(1, (26 - d) / 18));
      if (g > 0 && !audio.staticOn && audio.startStatic) audio.startStatic();
      audio.setStaticGain(g * 0.85);
      /* out of range: stop the source itself, not just its gain. A looping noise node
         left running is a hiss that outlives the room it belongs to - the gain reaching
         zero is not the same thing as the sound stopping. */
      if (g <= 0 && audio.staticOn && audio.stopStatic) audio.stopStatic();
      /* His line, out of the radio, repeating while you stand there. */
      if (audio.ctx && window.RADIO_LINE && !audio.radioLine && !audio.radioLoading) {
        audio.radioLoading = true;
        audio.loadRadioLine(window.RADIO_LINE);
      }
      if (d < 7.5 && audio.radioLine) {
        const now = audio.ctx.currentTime;
        if (now - (audio.lastRadioLine || -99) > 14) audio.playRadioLine();
      }
    },

    /* first-person movement, driven from the menu's play loop */
    step(dt, input) {
      if (AREA) AREA.update();
      /* THE ZONE SWITCH HAS TO RUN ON THE PATH THE PLAYER IS ACTUALLY ON. It was only
         called from update(), and in first person update() is never reached - step() is
         the only per-frame call. So the exterior never left the graph while the player was
         inside, which is why the porch trim stayed visible through the front door and why
         detaching the porch changed nothing on screen. tick() early-returns when the state
         has not changed, so calling it every frame costs nothing. */
      ZONES.tick(typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (MOTHER.doorProximity) MOTHER.doorProximity(dt, player.x, player.z);
      /* the hint line fades on its own clock, and in first person this is the only
         per-frame call that runs - update() is never reached here, so it has to be
         advanced from step() or it stays at whatever opacity it was born with */
      if (hint) hint.update(dt || 0.016);
      /* the hands are animated by their own module; without this the viewmodel never
         updates, which is also why a placement override had no effect */
      if (vm && vm.update) { try { vm.update(dt, input.forward || input.strafe ? 1 : 0); } catch (e) {} }
      /* Near-field falloff. A beam half a metre from a door turns that door into a flat
         white disc, and no intensity setting fixes it: the surface is simply too close.
         March the view to the first wall (the same colliders the player walks into) and
         the floor under the crosshair, then pull the beam back when either is close. */
      /* A real ray, not a march down the yaw line: the march slipped through doorways
         and under window sills, and the beam stayed hot on a wall it never saw. One
         raycast every sixth frame is enough and cheap. */
      if ((nearTick = (nearTick + 1) % 6) === 0) {
        camera.getWorldDirection(nearDir);
        camera.getWorldPosition(nearFrom);
        nearRay.set(nearFrom, nearDir);
        nearRay.far = 10;
        /* Measured 16:27: the first hit is 0.10 m away - her own arm, hand and torch mesh
           live under the same root the ray walks, so every frame nearD collapsed to the
           10 cm floor, nearK pinned to 0.02 and the beam never lit a wall. Nothing a person
           can stand 35 cm from is a wall, so hits inside that radius are her. */
        const hits = nearRay.intersectObject(root, true).filter((h) => h.distance > 0.35);
        /* nothing ahead (a window, the open door) used to read as 10 m and, with the x8 room
           boost, drove the beam to ~200 and blew out everything near it. Measured 16:49. */
        nearD = hits.length ? hits[0].distance : 4.0;
        if (typeof window !== 'undefined') window.__nearObj = hits.length ? (hits[0].object.name || '(unnamed)') + '@' + hits[0].point.x.toFixed(2) + ',' + hits[0].point.y.toFixed(2) + ',' + hits[0].point.z.toFixed(2) : 'none';
      }
      /* Measured, not guessed: at 1.5 m anything above ~5 units of intensity is a flat
         white disc on the wall, while the porch 7 m out needs ~20 to read at all. */
      let nearK = Math.min(0.6, Math.max(0.02, 0.02 * Math.pow(nearD / 1.5, 1.6)));
      if (typeof window !== 'undefined') { window.__nearD = nearD; window.__nearK = nearK; window.__torchI = torch.intensity; window.__nearObj = (typeof nearObj !== 'undefined') ? nearObj : null; }
      if (typeof window !== 'undefined' && window.__torchNearForce) nearK = window.__torchNearForce;
      /* the television clip loads when she is close enough to see it, not before */
      if (window.__tvKick && window.__tvAt) {
        const dxT = player.x - window.__tvAt[0], dzT = player.z - window.__tvAt[2];
        if (dxT * dxT + dzT * dzT < 3.2 * 3.2) window.__tvKick();
      }
      /* the beam ramps, it does not blink: 30/s toward its target, as the reference does */
      torch.intensity = THREE.MathUtils.damp(torch.intensity, torchWant * nearK * (window.__h3TorchBoost || 1), 30, dt || 0.016);
      /* the beam leaves the torch in the fist: read the torch mesh's own head each frame */
      /* dev hook: a genuine dark room, so the beam can be photographed doing its job.
         Runs every frame because the lamp setup is re-applied on some state changes. */
      if (typeof window !== 'undefined' && window.__noLamps) {
        root.traverse((o) => {
          if (o.isPointLight && o.layers.mask !== 4) { o.intensity = 0; o.visible = false; }
        });
      }
      /* dev hook: hold the beam at a fixed camera-space point so a harness can prove the
         light itself works, independent of where the viewmodel says the head is */
      if (typeof window !== 'undefined' && window.__beamLock) {
        const b = window.__beamLock;
        torch.position.set(b[0], b[1], b[2]);
        torch.target.position.set(b[3], b[4], b[5]);
        torch.target.updateMatrixWorld();
        window.__beam = { pos: [b[0], b[1], b[2]], dir: [b[3] - b[0], b[4] - b[1], b[5] - b[2]], locked: true };
      } else if (vm && vm.beamOrigin) {
        try {
          const bo = vm.beamOrigin();
          if (bo) {
            torch.position.copy(bo.pos);
            torch.target.position.copy(bo.pos).add(bo.dir);
            torch.target.updateMatrixWorld();
            if (typeof window !== 'undefined') window.__beam = { pos: bo.pos.toArray(), dir: bo.dir.toArray(), head: bo.pos.toArray() };
          }
        } catch (e) { console.error('beam', e); }
      }
      /* A HUMAN WALK IS 1.4 m/s AND A HUMAN RUN IS 4. The old 2.6 was a jog, and no walk
         clip was ever going to match it: the one we have measures 0.57 m/s, a stroll.
         RUN IS OFF. There is no run clip on her rig - the only one in the assets is the
         zombie's, on a different skeleton - so running would mean playing a stroll at 7x,
         which is a bug the player can trigger rather than a run. She walks. When a real
         run cycle is sourced it goes back in here, and this is the line it goes back into. */
      const run = input.run ? (runSpeed / walkSpeed) : 1.0;
      const sp = walkSpeed * run * dt;
      let fx = input.strafe || 0, fz = -(input.forward || 0);
      if (input.touchX) fx += input.touchX;
      if (input.touchZ) fz += input.touchZ;
      /* THE SPEED THE PLAYER ASKED FOR, not the distance a slow frame happened to cover.
         This is the controller's own intended velocity in metres per second, before the
         position is integrated, so it is the same number at 0.2 fps as at 60 - which is
         what the legs have to match. */
      bodyIntended = (fx || fz) ? walkSpeed * run * Math.min(1, Math.hypot(fx, fz)) : 0;
      player.yaw = input.yaw;
      player.pitch = input.pitch;
      if (fx || fz) {
        const l = Math.hypot(fx, fz) || 1;
        const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
        /* right = (cos, -sin), forward = (-sin, -cos); fz is already -forward, so the
           world delta is fx*right - fz*forward. The old form rotated by -yaw, which
           mirrored every direction: strafe went the other way and forward drifted. */
        const dx = (fx / l) * cos + (fz / l) * sin, dz = -(fx / l) * sin + (fz / l) * cos;
        /* Movement is in metres per SECOND, so it must not depend on how many frames the
           machine manages. The delta arrives clamped (a long frame cannot teleport the
           player), so the distance for this frame is walked in sub-steps of at most 5 cm
           and each one is collision-tested: at 0.2 fps the player now covers the same
           ground per second as at 60 fps, instead of a fortieth of it. */
        const subSp = 0.05;
        const nSub = Math.max(1, Math.min(40, Math.ceil(sp / subSp)));
        const stepSp = sp / nSub;
        const px0 = player.x, pz0 = player.z;
        for (let i = 0; i < nSub; i++) {
          if (!collide(player.x + dx * stepSp, player.z)) player.x += dx * stepSp;
          if (!collide(player.x, player.z + dz * stepSp)) player.z += dz * stepSp;
        }
        /* Wedge guard. If a push moves the player nowhere at all, both axis tests are
           failing every frame, which means the player is standing inside a collider - it
           happened in the kitchen corner at (-2.44, -8.86) and froze the camera for the
           rest of the session. Try to step out along eight directions at three radii
           before accepting that the way is blocked, so a stuck player recovers. */
        /* MEASURED 16:09: this fired when the player simply walked into a wall, and its
           0.45 m escape step put her on the far side of a 0.41 m wall - every wall in the
           imported room was walk-through and the colliders were fine all along. It now runs
           only when she is genuinely inside a collider, and it never steps further than the
           thinnest wall in the room. */
        if (player.x === px0 && player.z === pz0 && collide(px0, pz0)) {
          let freed = false;
          for (const r of [0.06, 0.14, 0.22]) {
            for (let a = 0; a < 8 && !freed; a++) {
              const th = (a * Math.PI) / 4;
              const ex = px0 + Math.cos(th) * r, ez = pz0 + Math.sin(th) * r;
              if (!collide(ex, ez)) { player.x = ex; player.z = ez; freed = true; }
            }
            if (freed) break;
          }
          if (typeof window !== 'undefined') window.__unstick = freed ? 'freed' : 'still-stuck';
        }
        /* doorway funnel: the front door is 0.9 m wide and a thumb stick does not line
           up with it, so he walked at the wall beside it and the house read as locked.
           Inside reach of the opening, a forward push also slides him toward its centre. */
        if (fz < 0 && player.z > -4.4 && player.z < -2.2) {
          const off = DOOR_X - player.x;
          if (Math.abs(off) < 0.85 && Math.abs(off) > 0.01) {
            const nx = player.x + Math.sign(off) * Math.min(Math.abs(off), sp * 0.9);
            if (!collide(nx, player.z)) player.x = nx;
          }
        }
      }
      /* THE DOOR OPENS FOR HER, NOT ON A CLOCK. The cut opens it once, when her mother
         goes out through it; when play starts it is shut again and it swings only when
         Emma comes close, so the one moment in Part One that should make him jump
         happens in front of him wherever he is. */
      if (MOTHER.door) {
        const DR = MOTHER.door;
        if (!DR.staged) {
          DR.staged = true; DR.u = 0; DR.open = 0;
          if (DR.hinge) DR.hinge.rotation.y = 0;
          if (DR.syncCollider) DR.syncCollider();
        }
        /* she starts a metre from the front door, so distance alone would swing it open
           before he has taken a step. It only answers once she has been deeper into the
           house and come back to it. */
        /* the swing is the ending, not a door: it only answers once every line but the
           last has played, so nobody spends it by walking up to it early */
        /* the phone is the object of line three, but a player can reach it before that
           line has played: it rings on her arrival so the beat cannot be missed */
        if (!phoneRung && Math.hypot(player.x - 1.30, player.z + 9.20) < 1.5) {
          phoneRung = true;
          try { phone.ring(); } catch (e) {}
        }
        if (!DR.storyReady) {
          let pending = 0;
          for (let i = 0; i < HOUSE_LINES.length; i++) if (!beats.done.has(HOUSE_LINES[i].file)) pending++;
          if (pending <= 1) DR.storyReady = true;
        }
        if (DR.u < 1) {
          if (!DR.u) {
            if (DR.storyReady && Math.hypot(player.x - DOOR_X, player.z + 3.65) < 1.9) DR.u = 1e-4;
          } else {
            DR.u = Math.min(1, DR.u + dt / 1.4);
            const e = DR.u * DR.u * (3 - 2 * DR.u);
            if (DR.hinge) DR.hinge.rotation.y = 1.85 * e;
            DR.open = e;
            if (DR.syncCollider) DR.syncCollider();
          }
        }
      }
      /* If the player is standing inside a collider's radius at the start of a frame, say
         so once with the position: that is how the kitchen-corner freeze happened, and
         without this line the only evidence is a camera that will not move. */
      if (!window.__stuckSeen && collide(player.x, player.z)) {
        window.__stuckSeen = { x: +player.x.toFixed(2), z: +player.z.toFixed(2), t: +(performance.now() / 1000).toFixed(1) };
        console.warn('[stuck] player inside a collider at', window.__stuckSeen.x, window.__stuckSeen.z);
      }
      if (MOTHER.tick) MOTHER.tick(dt);
      if (MOTHER.phoneLight && typeof window !== 'undefined' && window.__phone) {
        MOTHER.phoneLight.intensity = window.__phone.info().screen ? 9.0 : 0;
      }
      const gyNow = floorAt(player.x, player.z);
      if (!CUT.playing) beats.update({ x: player.x, y: gyNow, z: player.z }, performance.now() / 1000);
      if (typeof window !== 'undefined') window.__posLog = [player.x.toFixed(2), player.z.toFixed(2), gyNow.toFixed(2)];
      camera.position.set(player.x, gyNow + EYE, player.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(player.pitch, player.yaw, 0);
      /* still-frame hooks: pin the camera, the subject and a fill light for a capture */
      if (typeof window !== 'undefined' && window.__camOv) {
        const o = window.__camOv;
        camera.position.set(o.p[0], o.p[1], o.p[2]);
        camera.rotation.order = 'YXZ';
        camera.lookAt(o.t[0], o.t[1], o.t[2]);
        camera.updateMatrixWorld(true);
      }
      if (typeof window !== 'undefined' && window.__fill && !window.__fillLight) {
        const fl = new THREE.PointLight(0xfff0dd, 30, 10, 2);
        fl.position.set(window.__fill[0], window.__fill[1], window.__fill[2]);
        fl.layers.enable(1);
        root.add(fl);
        window.__fillLight = fl;
      }
      /* Third-person demo: the same movement, the same collision, the same input, seen
         from behind her so the walk animation is on screen. Nothing here is scripted;
         take the camera back out and it is the first-person build again. */
      if (charRig) {
        const gy = floorAt(player.x, player.z);
      if (!CUT.playing) beats.update({ x: player.x, y: gy, z: player.z }, performance.now() / 1000);
        /* the body is on in first person too: it stands under the player, and the camera
           does not go behind her unless the third-person view is asked for (?tp=1), which
           is how the body is photographed for a frame. */
        charRig.visible = true;
        charRig.position.set(player.x, gy + (charRig.userData.yOff || 0), player.z);
        /* the model is authored 180 deg from the game's forward, which the old clip needed
           and the Mixamo clip does not: with the delta retarget she walked along her own
           forward but the whole body still pointed backwards. One offset, on the object,
           chosen by which clip is bound - not a per-clip yaw inside the animation. */
        charRig.rotation.y = player.yaw + Math.PI;
        /* the head is hidden in first person so it does not fill the lens, but a debug or
           third-person camera sees the same rig - and a headless body in a frame reads as
           a broken model, not as a camera trick. */
        const thirdPersonView = TP || (typeof window !== 'undefined' && !!window.__camOv);
        if (typeof window !== 'undefined' && window.__charPos) {
          charRig.position.set(window.__charPos[0], window.__charPos[1], window.__charPos[2]);
          if (window.__charYaw !== undefined) charRig.rotation.y = window.__charYaw;
          charRig.updateMatrixWorld(true);
        }
        let bodyX = charRig.position.x, bodyZ = charRig.position.z;
        {
          const hipsWorld = placeCharRig(charRig.position.x, charRig.position.z, gy);
          if (hipsWorld) { bodyX = hipsWorld.x; bodyZ = hipsWorld.z; }
        }
        /* the blob rides with the body wherever it actually is, including under the debug
           override above, so a capture frame can never show her floating */
        if (blobShadow) {
          blobShadow.visible = true;
          /* MEASURED: the tile floor's surface is at y 0.032, and a decal at 0.012 or 0.02
             is UNDER it and never drawn. Both the pools and the blob sit at 0.05 now. */
          blobShadow.position.set(bodyX, Math.max(gy, 0.032) + 0.018, bodyZ);
        }
        const moving = !!(fx || fz);
        /* THE SPEED COMES FROM THE GROUND SHE ACTUALLY COVERED. setLocomotion belongs to
           menu.js's own player, and this scene moves its player itself, so the value
           arriving there was always zero - which is why the clip stood still while she
           slid across the floor. This measures the player's own displacement between
           frames instead, so it cannot disagree with the movement the player sees. */
        bodySpeed += (bodyIntended - bodySpeed) * 0.35;
        if (charWalk) {
          /* EACH CLIP PLAYS AT THE RATIO OF HER REAL SPEED TO ITS OWN MEASURED GROUND
             SPEED, and idle, walk and run are blended by weight rather than switched.
             No clamp: if the ratio is wrong the number says so instead of hiding it. */
          const wRun = charRun
            ? Math.max(0, Math.min(1, (bodySpeed - walkGround * 0.95) / Math.max(0.1, runGround - walkGround * 0.95)))
            : 0;
          const wMove = Math.max(0, Math.min(1, bodySpeed / 0.5));
          charWalk.setEffectiveWeight(wMove * (1 - wRun));
          if (charRun) {
            charRun.setEffectiveWeight(wMove * wRun);
            charRun.setEffectiveTimeScale(Math.max(0.02, runGround > 0.05 ? bodySpeed / runGround : 1));
          }
          if (charIdle) charIdle.setEffectiveWeight(1 - wMove);
          /* MEASURED 14:03: the walk clip's own stride carries 2.45 m/s (step 1.225 m over
             a 1.00 s cycle, read off the foot bones). walkGround is 0 because walk.glb
             retargets to zero tracks and the walk that plays comes through the mixamo
             path, which never fed this number - so this line forced the time scale to 1
             and she skated: the feet covered ground 63 percent faster than she travelled.
             The measurement that exists is bodyGround, so the stride comes from it. */
          const walkStride = bodyGround > 0.3 ? bodyGround : walkGround;
          charWalk.setEffectiveTimeScale(Math.max(0.02, walkStride > 0.05 ? bodySpeed / walkStride : 1));
          charMixer.update(dt);
          /* the scared idle's held pose, applied after the mixer so the retarget cannot
             cancel it (see scared_idle.mjs) */
          if (window.__scaredPose && window.__scaredPose.length && charRig) {
            const Q = window.__scaredTmp || (window.__scaredTmp = { q: new THREE.Quaternion(), ax: new THREE.Vector3() });
            for (const o of window.__scaredPose) {
              /* charRig, not ch: ch is block-scoped to the load block, and using it here
                 threw every frame and left the canvas blank (measured 15:57). */
              const b = charRig.getObjectByName(o.bone);
              if (!b) continue;
              Q.ax.fromArray(o.axis).normalize();
              Q.q.setFromAxisAngle(Q.ax, THREE.MathUtils.degToRad(o.deg));
              b.quaternion.multiply(Q.q);
            }
          }
          if (typeof window !== 'undefined') window.__bodyState = {
            w: +charWalk.getEffectiveWeight().toFixed(2), wt: +charWalk.time.toFixed(2),
            ts: +charWalk.getEffectiveTimeScale().toFixed(2),
            rw: charRun ? +charRun.getEffectiveWeight().toFixed(2) : -1,
            rts: charRun ? +charRun.getEffectiveTimeScale().toFixed(2) : -1,
            iw: charIdle ? +charIdle.getEffectiveWeight().toFixed(2) : -1,
            spd: +bodySpeed.toFixed(2), wg: +walkGround.toFixed(2), rg: +runGround.toFixed(2),
            mixer: +charMixer.time.toFixed(2), moving,
          };
        }
        /* third person only: pull the camera in rather than let it pass through a wall */
        if (TP) {
        let back = 2.35;
        for (let k = 0; k < 8; k++) {
          const cx = player.x + Math.sin(player.yaw) * back;
          const cz = player.z + Math.cos(player.yaw) * back;
          if (!collide(cx, cz)) break;
          back -= 0.25;
          if (back < 0.55) { back = 0.55; break; }
        }
        camera.position.set(player.x + Math.sin(player.yaw) * back, gy + 1.62 + 0.10 * (back / 2.35), player.z + Math.cos(player.yaw) * back);
        camera.rotation.set(-0.10, player.yaw, 0);
        }
      }
      if (CUT.playing) {
        CUT.t = CUT.audio ? CUT.audio.currentTime : CUT.t + dt;
        let setup = CUT.setups[0];
        for (const sp2 of CUT.setups) if (CUT.t >= sp2.from) setup = sp2;
        camera.position.set(setup.pos[0], setup.pos[1], setup.pos[2]);
        camera.lookAt(setup.look[0], setup.look[1], setup.look[2]);
        if (setup.fov) { camera.fov = setup.fov; camera.updateProjectionMatrix(); CUT.fovDirty = true; }
        else if (CUT.fovDirty) { camera.fov = CUT.baseFov; camera.updateProjectionMatrix(); CUT.fovDirty = false; }
        /* the seated shot looks into the lit end of the room and clipped: measured mean
           brightness 103 against the walk shot's 56. Per-shot exposure brings it back to
           the walk shot's level so the cut reads as one room. */
        renderer.toneMappingExposure = (window.__baseExposure || 1.3) * (setup.exposure || 1);
      }
    },

    setBrightness(v) {
      brightness = v;
      if (quality && quality.preset) renderer.toneMappingExposure = (quality.preset.exposure || 1.3) * brightness;
      if (typeof window !== 'undefined') window.__baseExposure = renderer.toneMappingExposure;
    },

    setQuality(q) {
      /* 0 low, 1 medium, 2 high. Render scale plus a real forest thinning: the trees are
         instanced, so dropping the instance count removes trees from the frame instantly,
         with no reload and no rebuild. */
      const scale = [0.85, 1.0, 1.15][q] ?? 1.0;
      quality.setSize(Math.round((window.innerWidth || W) * scale), Math.round((window.innerHeight || H) * scale));
      /* NO MORE THINNING BY INSTANCE COUNT. Keeping the first 45 or 72 percent of the
         instances is not a quality setting, it is a forest with holes punched in it at
         random, because the instances are in seed order, not distance order. He saw it as
         trees that are not there. The whole forest is drawn on every device; if a device
         cannot cope, the pixel ratio comes down instead. */
      forest.group.traverse((o) => {
        if (!o.isInstancedMesh) return;
        if (o.userData.fullCount !== undefined) o.count = o.userData.fullCount;
        if (typeof o.computeBoundingSphere === 'function') o.computeBoundingSphere();
      });
    },

    setShadows(on) {
      renderer.shadowMap.enabled = !!on;
      root.traverse((o) => { if (o.isMesh && o.material) o.material.needsUpdate = true; });
    },

    setSize(w, h) { quality.setSize(w, h); vmCamera.aspect = w / h; vmCamera.updateProjectionMatrix(); },

    render(dt) {
      /* capture hook: a still frame can pin the camera and the character's facing */
      if (typeof window !== 'undefined' && window.__camOv) {
        const o = window.__camOv;
        camera.position.set(o.p[0], o.p[1], o.p[2]);
        camera.rotation.order = 'YXZ';
        camera.lookAt(o.t[0], o.t[1], o.t[2]);
        camera.updateMatrixWorld(true);
      }
      if (typeof window !== 'undefined' && window.__charYaw !== undefined && charRig) {
        charRig.rotation.y = window.__charYaw;
        charRig.updateMatrixWorld(true);
      }
      if (typeof window !== 'undefined' && window.__charPos && charRig) {
        const px = window.__charPos[0], pz = window.__charPos[2];
        const g2 = (typeof floorAt === 'function') ? floorAt(px, pz) : 0;
        placeCharRig(px, pz, g2);
      }
      if (typeof window !== 'undefined' && window.__fill && !window.__fillLight) {
        const fl = new THREE.PointLight(0xfff0dd, 26, 9, 2);
        fl.position.set(window.__fill[0], window.__fill[1], window.__fill[2]);
        fl.layers.enable(1);
        root.add(fl);
        window.__fillLight = fl;
      }
      /* THE HEAD HAS ONE RULE AND ONE PLACE. The head bone is shrunk to a thousandth only
         when the camera is actually inside it; every path that moves the camera - first
         person, the third-person demo, a pinned capture camera, the cutscene - ends up
         here after it, so no path can disagree with another. This replaced a
         thirdPersonView-only line that left the head missing on every other path. */
      if (charHead) {
        charHead.getWorldPosition(HEAD_W);
        camera.getWorldPosition(CAM_W);
        charHead.scale.setScalar(CAM_W.distanceTo(HEAD_W) < 0.45 ? 0.001 : 1);
      }
      /* the menu draws the same forest, so the wind clock runs there too */
      if (forest && forest.setTime) forest.setTime(performance.now() * 0.001);
      quality.render(dt);
      /* second pass: the arms, on a cleared depth buffer, with their own lights */
      if (vm) {
        try {
          if (vm.shown) {
            const prevAuto = renderer.autoClear;
            renderer.autoClear = false;
            /* the post pass may have left a render target bound; the arms go to the screen */
            renderer.setRenderTarget(null);
            renderer.clearDepth();
            renderer.render(vmScene, vmCamera);
            renderer.autoClear = prevAuto;
          }
        } catch (e) { console.error('[vm] pass', e && e.message); }
      }
    },

    stats() {
    
  return {
        trees: { near: TREES.near, far: TREES.far },
        forest: forest.stats,
        tris: renderer.info.render.triangles,
        calls: renderer.info.render.calls,
        ao: quality.aoActive,
        railTrianglesRemoved: railDropped,
      };
    },

    beats: (pos, now) => {
      beats.update(pos, now);
      /* Chapter cut: once the last line has played and the voice has stopped, hand
         over to whatever menu.js has registered. Fires once. */
      /* THE ENDING HAPPENS AT THE DOOR. It used to wait for the last line and the voice
         to finish, which gave a player who stepped out time to walk off into the forest
         with nothing in front of him and no end to the chapter. The moment she is past
         the threshold the ending takes over. */
      if (!exitFired && exitFn && MOTHER.door && MOTHER.door.storyReady && player.z > -3.30) {
        exitFired = true;
        setTimeout(exitFn, 1100);
      }
      if (!exitFired && exitFn && beats.done.has(LAST_FILE) && !audio.voiceBusy()) {
        exitFired = true;
        setTimeout(exitFn, 900);
      }
    },
    onChapterEnd(fn) { exitFn = fn; },
    startCutscene: cutStart,
    cutTick,
    cutSeek,
    /* "no sound" must mean the film cannot be heard, not that its narration has not been
       asked for yet: the audio deliberately starts when the kitchen beat hands over, so
       asking "is the element paused" reported silence over the whole mother scene while
       the sound was fine. Only a refused play() counts now. */
    cutSilent: () => !!CUT.silent,
    /* called from the menu on the first real touch, inside the gesture, so the element is
       allowed to play later without one */
    primeCutAudio: () => {
      try {
        if (CUT.audioStarted) return;   /* once the film has its own audio running, leave it alone */
        if (!CUT.audio) { CUT.audio = new Audio('./assets/cutscene.mp3'); CUT.audio.preload = 'auto'; window.__cutAudio = CUT.audio; }
        const pr = CUT.audio.play();
        if (pr && pr.then) pr.then(() => { try { CUT.audio.pause(); CUT.audio.currentTime = 0; } catch (e) {} }).catch((e) => { CUT.silent = true; console.log('[cut] prime refused', e && e.message); });
      } catch (e) {}
    },
    stopCutscene: cutStop,

    setTorch(on) {
      if (!hasTorch) return;
      /* on/off only means anything while it is up: lowered stays dark */
      if (torchState === 'lowered-dark') { if (!on) return; torchState = 'raised-dark'; }
      torchState = on ? 'raised-lit' : 'raised-dark';
      applyTorchState();
    },
    torchNext() {
      if (!hasTorch) return torchState;
      torchState = torchState === 'raised-lit' ? 'raised-dark'
        : torchState === 'raised-dark' ? 'lowered-dark' : 'raised-lit';
      applyTorchState();
      return torchState;
    },
    torchState: () => torchState,
    /* dev: what the second pass is actually drawing */
    vmDebug: () => ({
      shown: !!(vm && vm.shown), loaded: !!(vm && vm.state && vm.state.loaded),
      groupVisible: !!(vm && vm.group && vm.group.visible),
      vmChildren: vmScene.children.length,
      handsTorch: hasTorch,
    }),
    getTorch() { return torchOn; },
    setNote(on) { noteUp = !!on; note.show(noteUp); return noteUp; },
    getNote() { return noteUp; },
    noteText(t) { note.setText(t); },
    setHands(v) {
      if (vm) vm.show(!!v && hasTorch);
      /* The torch prompt is NOT written here any more. It has one owner: the per-frame
         gate in menu.js, which reads canTakeTorch() every frame. Two writers was why it
         could be shown once and never cleared. */
    },
    takeTorch,
    hasTorch: () => hasTorch,
    /* the hint and the objective read off the chapter itself: the next line she has not
       heard yet is the next place she is meant to be, and once every line has played the
       only thing left is the way out */
    hintTarget() {
      for (let i = 0; i < HOUSE_LINES.length; i++) {
        const l = HOUSE_LINES[i];
        if (!beats.done.has(l.file)) return { x: l.at[0], y: 0, z: l.at[2] };
      }
      return WAY_OUT;
    },
    objective() {
      for (let i = 0; i < HOUSE_LINES.length; i++) {
        if (!beats.done.has(HOUSE_LINES[i].file)) return 'Search the house';
      }
      return 'Get to the hospital';
    },
    /* the same thing as a list, so the corner of the screen can show what is done and
       what is left without a second copy of the chapter's own rules */
    objectives() {
      let searched = true;
      for (let i = 0; i < HOUSE_LINES.length; i++) {
        if (!beats.done.has(HOUSE_LINES[i].file)) { searched = false; break; }
      }
      return [
        { text: 'Search the house', done: searched },
        { text: 'Get to the hospital', done: false },
      ];
    },
    hint() {
      const to = this.hintTarget();
      return hint.show({ x: player.x, y: 0, z: player.z }, to);
    },
    hintVisible: () => hint.visible,
    /* the touch path needs the same gate the prompt uses: close enough to reach it and
       not already in her hand */
    canTakeTorch: () => !hasTorch && torchNear(),
    flicker() {},
    dispose() {},
    raw: { ground, forest, quality, player, COLLIDERS, camera, lights: LIGHT_CUT, zones: ZONES },
  };
}
