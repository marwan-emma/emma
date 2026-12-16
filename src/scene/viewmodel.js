/* First-person hands with the torch in them.
   The arms are a rigged CC0 male body from the same asset drop as the hospital set,
   cut to the arms only; there is one clip and no grip pose, so the clip is frozen at
   the moment both hands come together and the torch is placed in that gap. */
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { poseViewmodel, swingLeftArm } from './vmpose.js';
import { buildProceduralArms } from './arms.js';
import { buildFbxArms } from './arms-fbx.js';
import { buildMhArms } from './arms-mh.js';
import { buildLesedArms } from './arms-lesed.js';
import { buildEmmaArms } from './arms-emma.js';
import { buildMeganArms } from './arms-megan.js';

const ROLL = 2.2;
export function makeViewmodel(camera, opts = {}) {
  const base = opts.base || './assets/vm/';
  /* Two scenes, one renderer. The world renders first, then clearDepth(), then this
     scene renders the arms on a cleared depth buffer, so an arm can never clip into a
     wall and never z-fights with the doorway. The lights below live in this scene, so
     they light the arms and cannot brighten a single surface of the room. */
  const vmScene = opts.vmScene || null;
  const vmParent = vmScene || camera;
  const group = new THREE.Group();
  group.name = 'viewmodel';
  group.position.set(opts.handsGlb ? 0.04 : -0.10, opts.handsGlb ? -0.20 : 0.02, opts.handsGlb ? -0.55 : -0.46);
  group.visible = false;
  if (vmParent) vmParent.add(group);
  /* debug: what the hands and the torch are actually made of, and on which layer */
  if (typeof window !== 'undefined') window.__vmdbg = () => {
    const out = [];
    const walk = (rt, tag) => rt && rt.traverse((o) => {
      if (o.isMesh) {
        const wp = o.getWorldPosition(new THREE.Vector3());
        const bb = new THREE.Box3().setFromObject(o);
        const sz = bb.getSize(new THREE.Vector3());
        out.push({ tag, n: (o.name || '').slice(0, 26), mat: o.material && o.material.type,
          mname: (o.material && o.material.name || '').slice(0, 18),
          col: o.material && o.material.color ? '#' + o.material.color.getHexString() : null,
          emis: o.material && o.material.emissive ? '#' + o.material.emissive.getHexString() : null,
          lay: o.layers.mask, vis: o.visible,
          map: !!(o.material && o.material.map), nrm: !!(o.material && o.material.normalMap),
          ao: !!(o.material && o.material.aoMap), vc: !!(o.material && o.material.vertexColors),
          uv: !!(o.geometry && o.geometry.attributes && o.geometry.attributes.uv),
          norm: !!(o.geometry && o.geometry.attributes && o.geometry.attributes.normal),
          skin: !!(o.isSkinnedMesh),
          wp: [+wp.x.toFixed(2), +wp.y.toFixed(2), +wp.z.toFixed(2)],
          sz: [+sz.x.toFixed(3), +sz.y.toFixed(3), +sz.z.toFixed(3)],
          visUp: (() => { let v = true, p = o; while (p) { if (!p.visible) v = false; p = p.parent; } return v; })() });
      }
    });
    walk(group, 'hands');
    return out;
  };

  /* The torch beam leaves from the camera and its cone (0.40 rad) does not reach the
     hands 0.55 m ahead and 0.30 m off that axis, so with no fill they were black. This
     light sits on its own layer with the hands: it lights what she is holding and cannot
     touch a single surface of the room, which stays as dark as it was. */
  const HAND_LAYER = 2;
  if (camera) camera.layers.enable(HAND_LAYER);
  /* he does not want the hands to glow: the fill light that used to sit here made them
     self-lit, so it is gone. The arms are lit by the torch beam and nothing else, and in
     the dark they are dark. */
  /* one low, fixed ambient on the hand layer: no falloff, no hotspot, no specular, so
     the hands read as a grubby hand in the dark rather than a lit prop. It cannot reach
     a single surface of the room because it only exists on the hand layer. */
  const handFill = new THREE.AmbientLight(0x9a9084, 0.34);
  handFill.layers.set(HAND_LAYER);
  /* it was created and never added to anything, so the arms were lit by the torch alone
     and read as black cut-outs. A weak lamp on the hand layer lights the arms and cannot
     reach a single surface of the room. */
  if (vmParent) vmParent.add(handFill);
  /* the reference's own numbers: a warm hemisphere so the arms are never black, a fill
     at the eye, and a cool rim from behind */
  if (vmScene) {
    /* these were reference-lit for a showcase render: at 1.45 / 2.35 / 0.65 the arms
       come out as pale props in a black corridor, which is exactly what he called out.
       Dropped to a grubby, low, fixed fill so the hands read dusty and the room stays
       the only thing the torch touches. */
    const hemi = new THREE.HemisphereLight(0xfff0e2, 0x3b4454, 0.10);
    const fillEye = new THREE.PointLight(0xfff3e8, 0.10, 3.0, 2.0);
    fillEye.position.set(0, 0.20, 0.14);
    const rim = new THREE.PointLight(0xa8bddb, 0.10, 2.5, 2.0);
    rim.position.set(-0.25, 0.10, -0.55);
    vmScene.add(hemi); vmScene.add(fillEye); vmScene.add(rim);
    vmScene.__lights = { hemi, fillEye, rim };
  }
  /* the hands live on their own layer and ONLY their own layer: an object that keeps
     layer 0 is lit by every light in the room, which is why the torch beam was landing
     on her knuckles and the skin threw a specular glint in a black corridor. Setting
     the mask instead of adding to it means the torch, the pools and the hall mains
     cannot touch them at all. */
  const markHands = () => { group.traverse((o) => { if (o.isMesh) o.layers.set(HAND_LAYER); }); };

  /* Whatever built the rig, the same two faults show up in the frame: a loose antique key
     hanging above the left fist, and a torch body painted near black that reads as a blob.
     This runs on the assembled group, so it does not matter which loader made it. */
  const tidyHands = () => {
    const stray = group.getObjectByName('Old_Key');
    if (stray) stray.visible = false;
    group.traverse((o) => {
      if (!o.isMesh || !o.material || !o.material.color) return;
      const c = o.material.color;
      const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      const glows = o.material.emissive && o.material.emissive.getHex() !== 0;
      if (lum < 0.22 && !glows) {
        o.material = o.material.clone();
        o.material.color.setHex(0x7d838c);
        if ('metalness' in o.material) o.material.metalness = 0.3;
        if ('roughness' in o.material) o.material.roughness = 0.5;
        o.userData.torchPart = true;
      }
    });
    /* The torch is baked into the arms model, held in the right fist. Sliding it across
       to the left fist was tried and rejected: two closed fists with a cylinder between
       them is not a grip. The barrel stays where the model put it until there is an arms
       model with a real two-handed grip. */
  };
  if (typeof window !== 'undefined') window.__tidyHands = tidyHands;

  /* a weak fill so the hands are not silhouettes when the torch is off: she can always
     see what she is holding, the room stays black */
  const fill = new THREE.PointLight(0xd8d2c6, 0.55, 1.6, 2.0);
  fill.position.set(-0.30, 0.10, -0.10);
  /* the fill was created and never added, so the hands and the torch body were lit by the
     beam alone: the torch read as a black blob in the fist. It is dim and short-reach, so
     the room stays black and only what she is holding picks it up. */
  fill.layers.enable(HAND_LAYER);   /* the hands live on their own layer: a light on layer 0 cannot touch them */
  /* GUARDED: a chapter that passes no vm scene (the hospital did not) crashed here with
     "Cannot read properties of null (reading 'add')" and the whole chapter swap failed. */
  if (vmScene) vmScene.add(fill);

  const state = { loaded: false, t: 0, bob: 0, tidied: 0 };
  let lowered = false;   /* the torch arm down at the floor, beam off */
  /* the menu drives this: the hands belong to play, not to the title screen */
  let wantVisible = true;
  let glbHands = false, head = null, mixer = null, posed = null, torchModel = null, torchAxis = new THREE.Vector3(0, 1, 0);
  let centre = new THREE.Vector3(0, 0, 0);
  /* the torch the glb already carries, kept so the beam can start at its head */
  let torchMeshRef = null, torchLen = 0.16, torchAxisW = new THREE.Vector3(0, 0, -1);
  let pivotRef = null;
  /* the right hand bone: the beam has to leave the fist, and a mesh box is not reliable */
  let rightHand = null;
  /* the procedural arms: the reference's own limbs, hands and gripped torch */
  let procRig = null;
  let torchOn = false;

  /* the torch sits in the right fist, its barrel along the axis the fingers closed round */
  /* where the torch sits in the fist, kept so a harness can nudge it without a rebuild */
  const torchBase = new THREE.Vector3();
  /* the torch that ships inside the arms glTF, and where it starts in group space */
  let glbTorch = null;
  const glbTorchBase = new THREE.Vector3();
  function placeTorch() {
    if (!torchModel || !posed) return;
    const p = group.worldToLocal(posed.palm.clone());
    const gq0 = group.getWorldQuaternion(new THREE.Quaternion()).invert();
    const bar = posed.barrel.clone().applyQuaternion(gq0).add(glbHands ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(-0.38, 0.30, 0.30)).normalize();
    torchModel.position.copy(p).addScaledVector(bar, glbHands ? 0.02 : 0.07);
    torchBase.copy(torchModel.position);
    if (false && head) {
      head.position.copy(p).addScaledVector(bar, 0.30);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bar);
    }
    const gq = group.getWorldQuaternion(new THREE.Quaternion()).invert();
    const barrel = bar;
    torchModel.quaternion.setFromUnitVectors(torchAxis, barrel);
    if (!glbHands) torchModel.rotateOnAxis(torchAxis, ROLL);
  }

    /* the torch he chose: navy ribbed body, thick black rubber head with chunky ridges and
       a deep lens, black end cap, small red switch, short braided wrist strap. +Y is forward. */
  function buildTorch(sc = 1.5) {
    {
      const T = new THREE.Group();
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
      const cg = cv.getContext('2d'); cg.fillStyle = '#0c1226'; cg.fillRect(0, 0, 64, 256);
      for (let i = 0; i < 256; i += 3) { cg.fillStyle = i % 6 ? '#141b36' : '#080c1a'; cg.fillRect(0, i, 64, 1.5); }
      const rib = new THREE.CanvasTexture(cv); rib.wrapS = rib.wrapT = THREE.RepeatWrapping; rib.repeat.set(1, 1.4);
      rib.colorSpace = THREE.SRGBColorSpace;
      const navy = new THREE.MeshStandardMaterial({ map: rib, color: 0x8f959d, roughness: 0.55, metalness: 0.25 });   /* was an untinted near-black body: at the hands' dim light it read as a black blob */
      const rubber = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.85, metalness: 0.05 });
      const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.frustumCulled = false; T.add(m); return m; };
      add(new THREE.CylinderGeometry(0.027, 0.027, 0.22, 28), navy, 0, -0.01, 0);
      add(new THREE.CylinderGeometry(0.031, 0.031, 0.045, 28), rubber, 0, -0.142, 0);
      add(new THREE.CylinderGeometry(0.043, 0.030, 0.095, 28), rubber, 0, 0.147, 0);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = add(new THREE.BoxGeometry(0.008, 0.07, 0.012), rubber, Math.cos(a) * 0.038, 0.150, Math.sin(a) * 0.038);
        r.rotation.y = -a;
      }
      add(new THREE.CylinderGeometry(0.0345, 0.0345, 0.012, 28), new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.6 }), 0, 0.1925, 0);
      const lens = add(new THREE.CircleGeometry(0.029, 28), new THREE.MeshBasicMaterial({ color: 0xfff1d0 }), 0, 0.1865, 0);
      lens.rotation.x = -Math.PI / 2;
      add(new THREE.BoxGeometry(0.018, 0.010, 0.026), rubber, 0, 0.092, -0.028).rotation.x = 0;
      add(new THREE.BoxGeometry(0.010, 0.007, 0.010), new THREE.MeshStandardMaterial({ color: 0xc41414, roughness: 0.5 }), 0, 0.093, -0.034);
      const strapA = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.9 });
      const strapB = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.9 });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const seg = add(new THREE.CylinderGeometry(0.0032, 0.0032, 0.016, 6), i % 2 ? strapA : strapB,
          0.028, -0.175 - 0.018 + Math.cos(a) * 0.018, Math.sin(a) * 0.018 * 0.4);
        seg.rotation.x = a + Math.PI / 2;
      }
      T.scale.setScalar(sc); torchModel = T; torchAxis = new THREE.Vector3(0, 1, 0);
      group.add(T);
    }
  }

  /* the finger-rigged hands (CC0, para / OpenGameArt): grip and lowered left arm are baked,
     so no posing here. Its own torch is only used to read where the fist is and which way
     the barrel points; then it is removed and the torch built from his picture goes there. */
  async function loadGlbHands() {
    const gltf = await opts.GLTFLoader.loadAsync(base + 'fps_hands.glb');
    const g = gltf.scene;
    /* The model ships a loose antique key that hangs above the left fist (it is the thin
       dark sliver in every frame), and a torch body painted near black, which at the
       hands' dim light reads as a featureless blob. Hide the key, lift the dark parts to
       a metal grey, and leave the lens alone. */
    {
      const stray = g.getObjectByName('Old_Key');
      if (stray) stray.visible = false;
      g.traverse((o) => {
        if (!o.isMesh || !o.material || !o.material.color) return;
        const c = o.material.color;
        const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        const glows = o.material.emissive && o.material.emissive.getHex() !== 0;
        if (lum < 0.22 && !glows) {
          o.material = o.material.clone();
          o.material.color.setHex(0x7d838c);
          if ('metalness' in o.material) o.material.metalness = 0.3;
          if ('roughness' in o.material) o.material.roughness = 0.5;
        }
      });
    }
    /* This model is a rigged pair of arms WITH the torch already in the fist, authored in
       metres and already posed, so none of the old pivot-and-rebuild machinery applies:
       no pivot rotation, no scale guess, and no second torch model. */
    const pivot = new THREE.Group();
    pivotRef = pivot;
    if (typeof window !== 'undefined') window.__vmPivot = pivot;   /* lets a harness place it directly */
    group.add(pivot);
    pivot.add(g);
    g.updateMatrixWorld(true);

    /* The file ships with its own offset and is not centred on its origin, so it is
       measured and moved to the pivot rather than guessed at. Measured with the pivot at
       zero so the box is the model's own. */
    {
      const saveG = group.position.clone();
      group.position.set(0, 0, 0);
      pivot.position.set(0, 0, 0);
      pivot.rotation.set(0, 0, 0);
      g.position.set(0, 0, 0);
      g.updateMatrixWorld(true);
      const bb0 = new THREE.Box3().setFromObject(g);
      const c0 = bb0.getCenter(new THREE.Vector3());
      g.position.sub(c0);
      g.updateMatrixWorld(true);
      group.position.copy(saveG);
      if (typeof window !== 'undefined') window.__vmCentre = { centre: c0.toArray(), size: bb0.getSize(new THREE.Vector3()).toArray() };
    }

    /* the torch that ships inside the arms glTF, so it can be moved in front of the palm */
    {
      const t = g.getObjectByName('torch_prop');
      if (t) {
        glbTorch = t;
        /* the model's torch arrives pale and small: it reads as a lump of soap next to a
           hand. Navy body, warm lens, and big enough to be the thing she is holding. */
        t.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const m = o.material.clone();
          if (/lens/i.test(o.material.name || '')) {
            m.color = new THREE.Color(0xfff0cc);
            m.emissive = new THREE.Color(0xffe2a8);
            m.emissiveIntensity = 1.0;
          } else {
            m.color = new THREE.Color(0x8f959d);   /* was 0x1d2433, near black in the dark */
            if ('metalness' in m) m.metalness = 0.35;
            if ('roughness' in m) m.roughness = 0.6;
          }
          o.material = m;
        });
        t.visible = false;
      }
    }
    /* find the torch the model carries, for the beam's origin */
    let torchMesh = null, lensMesh = null;
    g.traverse((o) => {
      if (!o.isMesh) return;
      const mn = (o.material && o.material.name) || '';
      if (/lens/i.test(mn)) lensMesh = o;
      if (/torch/i.test(mn) || /cylinder/i.test(o.name || '')) torchMesh = o;
    });
    if (lensMesh) torchMesh = lensMesh;   /* the beam leaves the lens, not the barrel */
    let axisW = new THREE.Vector3(0, 0, -1), len = 0.16;
    if (torchMesh) {
      const bb = new THREE.Box3().setFromObject(torchMesh);
      const sz = bb.getSize(new THREE.Vector3());
      const c = bb.getCenter(new THREE.Vector3());
      len = Math.max(sz.x, sz.y, sz.z) || 0.16;
      /* the longest side of the torch is the barrel */
      const ax = sz.y >= sz.x && sz.y >= sz.z ? new THREE.Vector3(0, 1, 0) : (sz.x >= sz.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1));
      axisW = ax.applyQuaternion(torchMesh.getWorldQuaternion(new THREE.Quaternion())).normalize();
      centre = c;
      torchMeshRef = torchMesh; torchLen = len; torchAxisW.copy(axisW);
    }

    const k = (opts.handsScale != null ? opts.handsScale : 0.62);
    g.scale.setScalar(k);
    /* where the arms sit in front of the eye */
    const px = opts.handsPx != null ? opts.handsPx : 0.0;
    const py = opts.handsPy != null ? opts.handsPy : -0.02;
    const pz = opts.handsPz != null ? opts.handsPz : -0.24;
    pivot.position.set(px, py, pz);
    /* the fill goes where the hands are, not where the old model's were */
    /* on the camera side of the arms, above and between them: the surfaces facing the
       camera are the ones that were black, so the fill has to be in front of them */
    handFill.position.set(px, py + 0.14, pz - 0.06);
    pivot.rotation.set(opts.handsRx != null ? opts.handsRx : 0.72, opts.handsRy != null ? opts.handsRy : Math.PI, opts.handsRz || 0);
    /* tuning hook: lets a harness move the arms without a rebuild */
    if (typeof window !== 'undefined' && window.__vmPlace) {
      const o = window.__vmPlace;
      if (o.p) pivot.position.set(o.p[0], o.p[1], o.p[2]);
      if (o.r) pivot.rotation.set(o.r[0], o.r[1], o.r[2]);
      if (o.s) g.scale.setScalar(o.s);
    }
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false;
      /* the skin material ships almost black: no amount of fill on a 0x0a0a0a albedo
         reads as a hand, so lift the albedo itself and keep it dark, not invisible */
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (!m) return;
        if (m.color) {
          const hsl = { h: 0, s: 0, l: 0 }; m.color.getHSL(hsl);
          /* he described the hands as a black chicken foot: at 0.26 lightness under a torch
             beam they still read as a silhouette. Lift the albedo to skin and let the
             emissive floor below carry the shadow side. */
          if (hsl.l < 0.5) m.color.setHSL(0.062, 0.28, 0.29);
        }
        /* no specular at all: the glint on the knuckle was a glossy highlight, not light */
        if (typeof m.roughness === 'number') m.roughness = 1.0;
        if (typeof m.metalness === 'number') m.metalness = 0.0;
        if ('emissive' in m && m.emissive) { m.emissive.setHex(0x0b0906); m.emissiveIntensity = 1.0; }
        /* the arms are a single-sided skinned shell: lit from the camera side they still
           render their far faces, so light them from both sides */
        m.side = THREE.DoubleSide;
        /* and give the skin a floor of its own so a dark hand still reads as a hand:
           a dim self-lit copy of its own texture, no extra light in the room */
        /* no emissive lift on the arms: only the torch lights them */
        m.needsUpdate = true;
      });
      /* the arms are the only skinned thing on screen and they do not need a full PBR
         shader: Lambert with the same map keeps the look and drops the cost */
      if (o.isSkinnedMesh) {
        /* The model arrives with its own skin map, and that map is dark: multiplying it
           by any colour can only make it darker, which is why the arms read as black
           whatever the fill. The reference arms are a flat warm skin at 0xd6936e under
           exactly these lights, so the map is dropped and the colour set to the same
           skin. Lambert keeps the cost down and still takes the lights. */
        const src = o.material;
        const lam = new THREE.MeshLambertMaterial({
          color: new THREE.Color(0xd6936e),
          side: THREE.DoubleSide,
          /* a low warm floor so the side away from the beam is still skin, not a hole */
          emissive: new THREE.Color(0x2b1a12),
          emissiveIntensity: 1.0,
        });
        o.material = lam;
        if (o.geometry && !o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      }
    });
    glbHands = true;
    if (glbTorch) { try { buildTorch(1.0); } catch (e) {} }

    try {
      const info = [];
      g.traverse((o) => { if (o.isMesh) { const m = o.material; info.push({ n: o.name, mat: m && m.name, col: m && m.color && m.color.getHexString(), map: !!(m && m.map), skinned: !!o.isSkinnedMesh }); } });
      window.__vmmeshes = info;
    } catch (e) {}
    /* The WRAD rig arrives in its bind pose, arms straight out to the sides. The bones
       are clavicleR/deltoidR/upper_armR/forearmR with the hand hanging off an IK control
       at the rig root (handRcontrol -> handR), so rotating the arm chain moves the arm
       mesh and leaves the hand behind. The angles below were solved against this rig by
       driving the forearm tip to where a hand holding a torch sits in front of the eye,
       and then the hand control is moved onto that same point so the wrist does not tear. */
    try {
      const B = {};
      g.traverse((o) => { if (o.isBone) B[o.name] = o; });
      const ARM_POSE = {
        R: { deltoid: [-0.785, 0.146, -0.366], upper: [-0.454, 0.0, -0.600], fore: [-0.415, 0.375, 0.048] },
        L: { deltoid: [-0.983, 0.000, 0.600], upper: [-0.366, 0.229, 0.000], fore: [-0.164, 0.000, 0.000] },
      };
      for (const side of ['R', 'L']) {
        const P = ARM_POSE[side];
        const d = B['deltoid' + side], u = B['upper_arm' + side], f = B['forearm' + side];
        if (d) d.rotation.set(P.deltoid[0], P.deltoid[1], P.deltoid[2]);
        if (u) u.rotation.set(P.upper[0], P.upper[1], P.upper[2]);
        if (f) f.rotation.set(P.fore[0], P.fore[1], P.fore[2]);
      }
      g.updateMatrixWorld(true);
      /* put each hand on the end of its own forearm: the IK control is at the root, so
         it is translated and turned in the root's own frame */
      for (const side of ['R', 'L']) {
        const fore = B['forearm' + side], tip = B['forearm' + side + '_end'];
        const ctl = B['hand' + side + 'control'], hand = B['hand' + side];
        if (!fore || !ctl || !hand) continue;
        if (side === 'R') rightHand = hand;
        const w = new THREE.Vector3();
        (tip || fore).getWorldPosition(w);
        const handW = hand.getWorldPosition(new THREE.Vector3());
        const parentQ = (ctl.parent ? ctl.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());
        const delta = w.clone().sub(handW).applyQuaternion(parentQ.clone().invert());
        ctl.position.add(delta);
        /* Aim the hand itself, not just hang it off the forearm. Copying the forearm's
           orientation left the hand pointing down the arm with its back to the floor,
           which is why it read as a mitt. The finger direction is measured from the
           hand to the middle-finger base, and the palm normal from the index-to-pinky
           span, so the hand can be turned to point up and inward with the back of it
           facing the camera, whatever the rig's local axes happen to be. */
        const mid = B['palm_middle' + side] || B['f_middle01' + side];
        const idx = B['palm_index' + side] || B['f_index01' + side];
        const pnk = B['palm_pinky' + side] || B['f_pinky01' + side];
        if (mid) {
          const camQ = camera ? camera.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
          const handP = hand.getWorldPosition(new THREE.Vector3());
          const fdir = mid.getWorldPosition(new THREE.Vector3()).sub(handP).normalize();
          const want = new THREE.Vector3(side === 'R' ? 0.16 : -0.16, 0.94, -0.30).normalize().applyQuaternion(camQ);
          const q1 = new THREE.Quaternion().setFromUnitVectors(fdir, want);
          ctl.quaternion.premultiply(parentQ.clone().invert().multiply(q1).multiply(parentQ));
          g.updateMatrixWorld(true);
          if (idx && pnk) {
            const a = idx.getWorldPosition(new THREE.Vector3()).sub(handP);
            const b = pnk.getWorldPosition(new THREE.Vector3()).sub(handP);
            const nNow = new THREE.Vector3().crossVectors(b, a).normalize();
            const nWant = new THREE.Vector3(0, 0, 1).applyQuaternion(camQ);
            if (nNow.lengthSq() > 0.1 && nNow.dot(nWant) < 0.98) {
              const axis = fdir.clone().applyQuaternion(q1).normalize();
              const flatNow = nNow.clone().sub(axis.clone().multiplyScalar(nNow.dot(axis))).normalize();
              const flatWant = nWant.clone().sub(axis.clone().multiplyScalar(nWant.dot(axis))).normalize();
              const ang = Math.atan2(new THREE.Vector3().crossVectors(flatNow, flatWant).dot(axis), flatNow.dot(flatWant));
              const q2 = new THREE.Quaternion().setFromAxisAngle(axis, ang);
              ctl.quaternion.premultiply(parentQ.clone().invert().multiply(q2).multiply(parentQ));
              g.updateMatrixWorld(true);
            }
          }
        }
      }
    } catch (e) { console.warn('pose arms', e && e.message); }
    try { const bb = new THREE.Box3().setFromObject(g); window.__vmbox = { min: bb.min.toArray(), max: bb.max.toArray(), barrel: axisW.toArray(), k }; } catch (e) {}
    posed = { barrel: axisW.clone(), palm: new THREE.Vector3(0, 0, 0) };
    markHands();
    state.loaded = true; group.visible = wantVisible;
    return true;
  }

  async function load() {
    /* Her own arms, posed into the grip. First path tried: it is the only one built
       from EMMA's rig, so it is the only one whose hand is her hand. */
    /* THE BAKED RIGGED ARMS SHIP. Her own rig's hand is a mitten: no taper, no wrist,
       no cuff, and the fingers fold into a flat sheet. ?arms=emma brings it back for a
       side-by-side. */
    const wantEmma = opts.emmaArms !== false && (typeof location !== 'undefined' && /[?&]arms=emma/.test(location.search));
    if (wantEmma) {
      const ea = buildEmmaArms();
      procRig = ea;
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      group.add(ea.rig);
      const ok = await ea.load();
      if (ok) {
        if (camera) ea.setNarrow(camera.aspect || 1.777);
        /* NOT markHands(): that puts every mesh on the hand light layer, and the second
           pass renders with vmCamera, which only has layer 0 enabled, so the arms were
           in the scene, in front of the eye, and never drawn. Her arms take the vm
           scene's own lights instead. */
        state.loaded = true;
        group.visible = wantVisible;
        return true;
      }
      group.remove(ea.rig);
      procRig = null;
    }
    /* The procedural arms are the arms now. The glTF rig imported as flat sheets with no
       side walls, so the reference's own limbs, hands and gripped torch are what ships. */
    if (opts.proceduralArms !== false) {
      /* the rigged model if it loads; the built arms stay as the fallback so a missing
         or broken file is a worse-looking game, never a game with no hands */
      const wantFbx = !/[?&]proc=1/.test(location.search);
      /* ?arms=lesed swaps in the rigged LESED arms: the torch is gripped by real finger
         bones in the clip instead of a barrel slid between two closed fists. */
      const wantLesed = /[?&]arms=lesed/.test(location.search);
      /* ?arms=megan: her own forearms and hands on Megan's skeleton, posed into the carry */
      /* HER ARMS SHIP BY DEFAULT now: a frame shows the torch in her fist at the bottom
         right corner, which is what the old brown glove never did. ?arms=lesed, ?arms=mh
         and ?arms=emma still reach the older sets, and ?arms=fbx keeps the old default. */
      if (!/[?&]arms=(lesed|mh|emma|fbx)/.test(location.search)) {
        procRig = buildMeganArms();
        group.position.set(0, 0, 0);
        group.rotation.set(0, 0, 0);
        group.add(procRig.rig);
        state.loaded = true;
        group.visible = wantVisible;
        return true;
      }
      const wantMh = /[?&]arms=mh/.test(location.search);
      procRig = wantLesed ? buildLesedArms() : wantMh ? buildMhArms() : (wantFbx ? buildFbxArms() : buildProceduralArms());
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      group.add(procRig.rig);
      if (camera) procRig.setNarrow(camera.aspect || 1.777);
      markHands();
      state.loaded = true;
      group.visible = wantVisible;
      return true;
    }
    if (opts.handsGlb && opts.GLTFLoader) { try { return await loadGlbHands(); } catch (e) { console.error('hands glb', e); } }
    /* The shipped arms are now the WRAD bare arms: a skinned forearm and hand with real
       fingers and a 512 skin texture baked in, so they cannot arrive untextured. The old
       FBX pair read as two brown stubs because its material had no map. */
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await gl.loadAsync(base + 'arms/arms.glb');
    const g = gltf.scene;
    try {
      const tex = await new THREE.TextureLoader().loadAsync(base + 'arms/skin_pale_cold.jpg');
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      g.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) { m.map = tex; m.color = new THREE.Color(0xffffff); m.needsUpdate = true; }
      });
    } catch (e) { console.warn('skin tex', e && e.message); }
    const box = new THREE.Box3().setFromObject(g);
    const h = Math.max(0.01, box.max.y - box.min.y);
    g.scale.setScalar(0.70 / h);
    g.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
    g.position.sub(c);

    /* the clip brings the hands together around t=1.05; freeze it there */
    mixer = new THREE.AnimationMixer(g);
    if (g.animations && g.animations[0]) {
      const act = mixer.clipAction(g.animations[0]);
      act.play();
      act.paused = true;
      act.time = 1.05;
      mixer.update(0);
    }
    g.updateMatrixWorld(true);

    let skin = null;
    try {
      skin = await new THREE.TextureLoader().loadAsync(base + 'arms/arms_skin_ao.png');
      skin.colorSpace = THREE.SRGBColorSpace;
    } catch (e) { /* untextured is better than not loading */ }
    const mat = new THREE.MeshStandardMaterial({
      map: skin, color: skin ? 0x4a3c33 : 0x40322a, roughness: 1.0, metalness: 0.0,
      envMapIntensity: 0.0, specularIntensity: 0.0,
    });
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.material = mat;
      o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = false;
    });
    /* the rig ships with open hands and one clip that brings them together:
       turn the right wrist to the barrel, close the fingers on it, drop the left arm */
    group.add(g);
    group.updateMatrixWorld(true);
    /* the arms are the thing the player stares at, and they are the one mesh that kept
       layer 0 and got lit by the torch. Mark them here, where they actually exist. */
    markHands();
    posed = poseViewmodel(THREE, g);

    if (false && opts.GLTFLoader) {
      try {
        const gltf = await opts.GLTFLoader.loadAsync(base + 'tactical-flashlight.glb');
        torchModel = gltf.scene;
        const size = new THREE.Box3().setFromObject(torchModel).getSize(new THREE.Vector3());
        const longest = Math.max(size.x, size.y, size.z);
        torchAxis = longest === size.y ? new THREE.Vector3(0, 1, 0)
          : (longest === size.x ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1));
        if (longest > 0.001) torchModel.scale.setScalar(0.40 / longest);
        torchModel.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
        group.add(torchModel);
        /* a wider lens head with a bright lens, so it reads as a torch at a glance */
        head = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.026, 0.06, 20),
          new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.45, metalness: 0.7 }));
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.031, 20),
          new THREE.MeshBasicMaterial({ color: 0xfff4d6 }));
        lens.rotation.x = -Math.PI / 2; lens.position.y = 0.0305;
        body.add(lens);
        head.add(body);
        head.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
        group.add(head);
      } catch (e) { torchModel = null; }
    }


    buildTorch(1.5);
    group.updateMatrixWorld(true);
    placeTorch();
    markHands();
    state.loaded = true;
    group.visible = wantVisible;
    return true;
  }

  /* bob while walking, a slow drift while standing: the hands are attached to a body */
  function update(dt, speed = 0) {
    if (!state.loaded) return;
    if (state.tidied < 6) { state.tidied++; try { tidyHands(); } catch (e) {} }
    if (procRig) {
      state.t += dt;
      /* NOT EVERY ARM BUILDER HAS A TICK. The hospital chapter threw "C.tick is not a
         function" on every frame because its arm variant is built without one, so the hands
         never updated and the error buried the console. Guarded, and the lens lines with it
         because that material belongs to the procedural rig only. */
      if (typeof procRig.tick === 'function') procRig.tick(state.t);
      /* the lens comes up when the beam does, damped like the beam itself */
      if (procRig.torchLensMat) {
        procRig.torchLensMat.emissiveIntensity = THREE.MathUtils.damp(
          procRig.torchLensMat.emissiveIntensity, torchOn ? 3.8 : 0.18, 30, dt || 0.016);
        procRig.torchLensMat.emissive.setHex(torchOn ? 0xfff0c8 : 0x141820);
      }
      /* lowered: the torch arm drops toward the floor and the beam goes with it */
      procRig.rig.position.y += lowered ? -0.13 : 0;
      procRig.rig.rotation.x = lowered ? 0.95 : 0;
      if (camera) procRig.setNarrow(camera.aspect || 1.777);
      return;
    }
    /* tuning hook: the torch in the fist, moved without a rebuild */
    if (torchModel && rightHand) {
      const hp = group.worldToLocal(rightHand.getWorldPosition(new THREE.Vector3()));
      const n = (typeof window !== 'undefined' && window.__torchNudge) || [0.01, -0.02, 0.05];
      torchModel.position.set(hp.x + n[0], hp.y + n[1], hp.z + n[2]);
      /* the built torch is +Y forward: turn it to point away from the eye, head first */
      if (n.length >= 6) torchModel.rotation.set(n[3], n[4], n[5]);
      else torchModel.rotation.set(-0.95, 0, 0.18);
    }
    if (glbTorch && !glbTorchBase.lengthSq()) {
      glbTorchBase.copy(group.worldToLocal(glbTorch.getWorldPosition(new THREE.Vector3())));
    }
    if (glbTorch && typeof window !== 'undefined' && window.__torchNudge) {
      const n = window.__torchNudge;
      const want = new THREE.Vector3(glbTorchBase.x + n[0], glbTorchBase.y + n[1], glbTorchBase.z + n[2]);
      group.localToWorld(want);
      glbTorch.parent.worldToLocal(want);
      glbTorch.position.copy(want);
      if (n.length > 3) glbTorch.rotation.x = n[3];
    }
    if (torchModel && typeof window !== 'undefined' && window.__torchNudge) {
      const n = window.__torchNudge;
      torchModel.position.set(torchBase.x + n[0], torchBase.y + n[1], torchBase.z + n[2]);
      if (n.length > 3) torchModel.rotation.z = n[3];
    }
    state.t += dt;
    const walking = speed > 0.4;
    const rate = walking ? 7.4 : 1.1;
    const amp = walking ? 0.012 : 0.0035;
    state.bob += dt * rate;
    if (procRig && procRig.isEmma) {
      /* her arms are composed in eye space already, so the group only carries the bob */
      group.position.set(Math.sin(state.bob) * amp * 0.6, Math.abs(Math.cos(state.bob)) * amp * 0.6, 0);
      group.rotation.z = Math.sin(state.bob * 0.5) * (walking ? 0.010 : 0.004);
    } else {
      group.position.x = (opts.handsGlb ? 0.04 : -0.12) + Math.sin(state.bob) * amp;
      group.position.y = (opts.handsGlb ? -0.20 : -0.34) + Math.abs(Math.cos(state.bob)) * amp * (walking ? 1.0 : 0.5);
      group.position.z = -0.55;
      group.rotation.z = Math.sin(state.bob * 0.5) * (walking ? 0.010 : 0.004);
    }
    /* lowered: the arm points down at the floor and stays there */
    if (lowered) {
      group.position.y -= 0.16;
      group.position.z += 0.05;
      group.rotation.x = 1.15;
    } else {
      group.rotation.x = 0;
    }
    if (procRig && procRig.isEmma) procRig.update();
    if (!glbHands && posed && posed.swing) swingLeftArm(THREE, posed.swing, state.bob, walking ? 0.11 : 0.02);
    if (torchModel && !glbHands) placeTorch();
  }

  return {
    group, load, update, state,
    get torch() { return torchModel; },
    /* where the beam must leave from: the head of the torch mesh the model carries,
       read from the mesh's own world box each call, in camera space */
    setTorch(on) { torchOn = !!on; },
    beamOrigin() {
      if (!camera) return null;
      if (procRig && procRig.torchLens) {
        const lp = procRig.torchLens.getWorldPosition(new THREE.Vector3());
        let l = vmScene ? lp.clone() : camera.worldToLocal(lp.clone());
        if (Math.abs(l.x) > 0.9 || Math.abs(l.y) > 0.9 || l.z > -0.02 || l.z < -1.2) {
          l = new THREE.Vector3(0.22, -0.18, -0.45);
        }
        /* the beam follows the barrel, not the camera: a torch held at an angle has to
           light where it points, or the pool on the wall lands somewhere the torch is
           not aimed and the whole thing reads as a fake */
        let dir = new THREE.Vector3(0, 0, -1);
        if (procRig.barrelDir) {
          const d = procRig.barrelDir();
          if (d && d.lengthSq() > 0.5) dir = vmScene ? d.clone().normalize() : camera.worldToLocal(d.clone()).normalize();
        }
        return { pos: l, dir };
      }
      const p = new THREE.Vector3();
      let ok = false;
      /* the fist first: it is the one point that is always where the hand is */
      if (rightHand) { rightHand.getWorldPosition(p); ok = true; }
      else if (torchMeshRef) { new THREE.Box3().setFromObject(torchMeshRef).getCenter(p); ok = true; }
      /* with the arms in their own scene the camera sits at that scene's origin, so a
         world position there is already a camera-space position */
      let local = ok ? (vmScene ? p.clone() : camera.worldToLocal(p.clone())) : null;
      /* A hand-held torch is within arm's length of the eye. Anything further is a bad
         transform - the old code measured the model's torch box and got a point eight
         metres behind the player, so the beam lit nothing at all and the room stayed
         black while the light was "on". Refuse to return a point outside that reach. */
      if (!local || Math.abs(local.x) > 0.9 || Math.abs(local.y) > 0.9 || local.z > -0.05 || local.z < -1.2) {
        local = new THREE.Vector3(0.22, -0.18, -0.45);
      }
      return { pos: local, dir: new THREE.Vector3(0, 0, -1) };
    },
    show(v) { wantVisible = !!v; group.visible = wantVisible && state.loaded; },
    lower(v) { lowered = !!v; },
    get shown() { return group.visible; },
  };
}
