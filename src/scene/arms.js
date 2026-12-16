/* Procedural arms, hands and torch, ported from the AI Studio reference
   (App-1f291826.tsx). One seamless tapered limb per side from the bottom frame corner
   through the elbow bend to the wrist, a bevelled palm block, four two-segment fingers
   per hand, and a torch whose barrel the right fingers close around.

   The glTF arm rig is shelved: its forearms imported as flat sheets with no side walls,
   and no amount of light fixes geometry that is not there. */
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

export function buildProceduralArms() {
  const rig = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd6936e, roughness: 0.72, metalness: 0.01, emissive: 0x1a0e08, emissiveIntensity: 0.55,
  });
  const skinKnuckleMat = skinMat;
  const skinCreaseMat = skinMat;
  const torchBodyMat = new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.34, metalness: 0.78 });
  const torchGripMat = new THREE.MeshStandardMaterial({ color: 0x11151b, roughness: 0.72, metalness: 0.25 });
  const torchRingMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.25, metalness: 0.9 });
  const torchSwitchMat = new THREE.MeshStandardMaterial({ color: 0xc2412d, roughness: 0.55, metalness: 0.1 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0x9c7d3e, roughness: 0.34, metalness: 0.88, emissive: 0x140d04, emissiveIntensity: 0.5 });
  const brassDark = new THREE.MeshStandardMaterial({ color: 0x6d5528, roughness: 0.45, metalness: 0.8, emissive: 0x0e0902, emissiveIntensity: 0.5 });
  const torchLensMat = new THREE.MeshStandardMaterial({
    color: 0x2a313d, emissive: 0x141820, emissiveIntensity: 0.2, roughness: 0.2, metalness: 0.15,
  });

  function buildSeamlessLimb(points, radii) {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubularSegments = 48;
    const radialSegments = 26;
    const positions = [];
    const indices = [];
    const worldUp = new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const upVec = new THREE.Vector3();

    for (let i = 0; i <= tubularSegments; i++) {
      const u = i / tubularSegments;
      const p = curve.getPointAt(u);
      curve.getTangentAt(u, tangent).normalize();
      rightVec.crossVectors(tangent, worldUp).normalize();
      upVec.crossVectors(rightVec, tangent).normalize();

      const scaled = u * (radii.length - 1);
      const idx = Math.min(radii.length - 2, Math.floor(scaled));
      const localT = scaled - idx;
      const smoothT = localT * localT * (3 - 2 * localT);
      const r = THREE.MathUtils.lerp(radii[idx], radii[idx + 1], smoothT);

      const wristBlend = Math.pow(u, 2.2);
      const rx = r * THREE.MathUtils.lerp(1.0, 1.1, wristBlend);
      const ry = r * THREE.MathUtils.lerp(1.0, 0.74, wristBlend);

      for (let j = 0; j < radialSegments; j++) {
        const theta = (j / radialSegments) * Math.PI * 2;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        positions.push(
          p.x + rx * cos * rightVec.x + ry * sin * upVec.x,
          p.y + rx * cos * rightVec.y + ry * sin * upVec.y,
          p.z + rx * cos * rightVec.z + ry * sin * upVec.z,
        );
      }
    }
    for (let i = 0; i < tubularSegments; i++) {
      for (let j = 0; j < radialSegments; j++) {
        const jNext = (j + 1) % radialSegments;
        const a = i * radialSegments + j;
        const b = (i + 1) * radialSegments + j;
        const c = (i + 1) * radialSegments + jNext;
        const d = i * radialSegments + jNext;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, skinMat);
    mesh.frustumCulled = false;
    return mesh;
  }

  function buildPalmBlock(wristHalfW, knuckleHalfW, palmLen) {
    const shape = new THREE.Shape();
    shape.moveTo(-wristHalfW, 0);
    shape.lineTo(wristHalfW, 0);
    shape.lineTo(knuckleHalfW, palmLen);
    shape.lineTo(-knuckleHalfW, palmLen);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.013, bevelEnabled: true, bevelThickness: 0.0045, bevelSize: 0.0045, bevelSegments: 4,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -0.0065, 0);
    const mesh = new THREE.Mesh(geo, skinMat);
    mesh.frustumCulled = false;
    return mesh;
  }

  function buildFinger(baseRadius, proxLen, distLen, curlProx, curlDist) {
    const root = new THREE.Group();
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 1.15, 12, 10), skinKnuckleMat);
    knuckle.position.y = 0.0012;
    knuckle.scale.set(1.05, 0.9, 1.05);
    knuckle.frustumCulled = false;
    root.add(knuckle);

    const proxPivot = new THREE.Group();
    proxPivot.rotation.x = curlProx;
    root.add(proxPivot);
    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(baseRadius, proxLen, 6, 12), skinMat);
    prox.position.z = -(proxLen * 0.5 + baseRadius * 0.35);
    prox.rotation.x = Math.PI / 2;
    prox.frustumCulled = false;
    proxPivot.add(prox);

    const distPivot = new THREE.Group();
    distPivot.position.z = -(proxLen + baseRadius * 0.55);
    distPivot.rotation.x = curlDist;
    proxPivot.add(distPivot);
    const midJoint = new THREE.Mesh(new THREE.SphereGeometry(baseRadius, 10, 8), skinKnuckleMat);
    midJoint.position.y = 0.0006;
    midJoint.frustumCulled = false;
    distPivot.add(midJoint);

    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(baseRadius * 0.85, distLen, 6, 12), skinMat);
    dist.position.z = -(distLen * 0.5 + baseRadius * 0.32);
    dist.rotation.x = Math.PI / 2;
    dist.frustumCulled = false;
    distPivot.add(dist);
    return root;
  }

  const rightArmGroup = new THREE.Group();
  rig.add(rightArmGroup);
  /* One arm. He does not want two hands on screen, and the forearm was long enough to
     stretch right across the frame, so the wrist sits closer to the eye and the limb is
     shorter and steeper. */
  const rWrist = new THREE.Vector3(0.128, -0.112, -0.232);
  rightArmGroup.add(buildSeamlessLimb([
    new THREE.Vector3(0.268, -0.200, -0.085),
    new THREE.Vector3(0.218, -0.178, -0.140),
    new THREE.Vector3(0.168, -0.148, -0.185),
    rWrist.clone().add(new THREE.Vector3(-0.002, -0.002, -0.012)),
  ], [0.060, 0.049, 0.037, 0.023]));

  const rightHand = new THREE.Group();
  rightHand.position.copy(rWrist);
  rightHand.rotation.set(-0.16, 0.10, -0.30);
  rightArmGroup.add(rightHand);

  const rPalm = buildPalmBlock(0.022, 0.031, 0.06);
  rPalm.position.set(0.002, 0.001, -0.002);
  rightHand.add(rPalm);

  for (let i = 0; i < 4; i++) {
    const ridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0036, 0.036, 4, 8), skinKnuckleMat);
    ridge.rotation.x = Math.PI / 2;
    ridge.position.set(-0.021 + i * 0.0155, 0.0085, -0.034);
    ridge.frustumCulled = false;
    rightHand.add(ridge);
  }
  const rThumbPad = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 10), skinCreaseMat);
  rThumbPad.position.set(-0.022, -0.002, -0.022);
  rThumbPad.scale.set(0.9, 0.78, 1.35);
  rThumbPad.frustumCulled = false;
  rightHand.add(rThumbPad);

  const torchGroup = new THREE.Group();
  torchGroup.position.set(-0.004, -0.016, -0.038);
  const forwardAimQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.02, 0.04, 0.44));
  torchGroup.quaternion.copy(rightHand.quaternion).invert().multiply(forwardAimQuat);
  rightHand.add(torchGroup);

  const addPart = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; torchGroup.add(m); return m; };
  const torchBarrel = addPart(new THREE.CylinderGeometry(0.0155, 0.0145, 0.132, 20), torchBodyMat);
  torchBarrel.rotation.x = Math.PI / 2;
  const torchGrip = addPart(new THREE.CylinderGeometry(0.0163, 0.0163, 0.062, 20), torchGripMat);
  torchGrip.rotation.x = Math.PI / 2;
  torchGrip.position.z = 0.006;
  const torchTailCap = addPart(new THREE.CylinderGeometry(0.0158, 0.015, 0.015, 20), torchRingMat);
  torchTailCap.rotation.x = Math.PI / 2;
  torchTailCap.position.z = 0.066;
  const torchHead = addPart(new THREE.CylinderGeometry(0.0225, 0.016, 0.032, 24), torchBodyMat);
  torchHead.rotation.x = Math.PI / 2;
  torchHead.position.z = -0.076;
  const torchBezelRing = addPart(new THREE.TorusGeometry(0.022, 0.0023, 10, 24), torchRingMat);
  torchBezelRing.position.z = -0.092;
  const torchSwitch = addPart(new THREE.CapsuleGeometry(0.004, 0.0055, 6, 10), torchSwitchMat);
  torchSwitch.position.set(0, 0.0165, -0.042);
  torchSwitch.rotation.x = Math.PI / 2;
  const torchLens = addPart(new THREE.CylinderGeometry(0.019, 0.019, 0.005, 24), torchLensMat);
  torchLens.rotation.x = Math.PI / 2;
  torchLens.position.z = -0.091;

  /* the thumb comes over the top of the barrel, which is what closes the grip */
  const rThumb = buildFinger(0.0072, 0.024, 0.019, -0.55, -0.62);
  rThumb.position.set(-0.028, 0.004, -0.020);
  rThumb.rotation.set(0.10, 0.10, -0.30);
  rightHand.add(rThumb);

  /* curled right round the barrel, not laid in front of the palm: the proximal joint
     turns most of the way to the palm and the distal joint folds back on it, which is
     what a hand does when it holds a torch */
  const rFingerSpecs = [
    { x: -0.025, z: -0.058, r: 0.006, p: 0.026, d: 0.02, c1: -1.72, c2: -1.52, s: 0.08 },
    { x: -0.0085, z: -0.061, r: 0.0062, p: 0.029, d: 0.022, c1: -1.78, c2: -1.56, s: 0.02 },
    { x: 0.0085, z: -0.059, r: 0.0058, p: 0.027, d: 0.02, c1: -1.82, c2: -1.6, s: -0.03 },
    { x: 0.0245, z: -0.055, r: 0.0051, p: 0.022, d: 0.017, c1: -1.86, c2: -1.64, s: -0.09 },
  ];
  for (const f of rFingerSpecs) {
    const finger = buildFinger(f.r, f.p, f.d, f.c1, f.c2);
    finger.position.set(f.x, 0.004, f.z);
    finger.rotation.y = f.s;
    rightHand.add(finger);
  }


  /* --- LEFT ARM: mirrored, closed on a key ---
     He wants a key in the left hand and the torch in the right, both grips closed. Same
     limb and same finger rig as the right, mirrored, with the fingers curled tighter
     because a key shaft is 6 mm across, not 31. */
  const leftArmGroup = new THREE.Group();
  rig.add(leftArmGroup);
  const lWrist = new THREE.Vector3(-0.128, -0.112, -0.232);
  leftArmGroup.add(buildSeamlessLimb([
    new THREE.Vector3(-0.268, -0.200, -0.085),
    new THREE.Vector3(-0.218, -0.178, -0.140),
    new THREE.Vector3(-0.168, -0.148, -0.185),
    lWrist.clone().add(new THREE.Vector3(0.002, -0.002, -0.012)),
  ], [0.060, 0.049, 0.037, 0.023]));

  const leftHand = new THREE.Group();
  leftHand.position.copy(lWrist);
  leftHand.rotation.set(-0.16, -0.10, 0.30);
  leftArmGroup.add(leftHand);

  const lPalm = buildPalmBlock(0.022, 0.031, 0.06);
  lPalm.position.set(-0.002, 0.001, -0.002);
  leftHand.add(lPalm);

  for (let i = 0; i < 4; i++) {
    const ridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0036, 0.036, 4, 8), skinKnuckleMat);
    ridge.rotation.x = Math.PI / 2;
    ridge.position.set(0.021 - i * 0.0155, 0.0085, -0.034);
    ridge.frustumCulled = false;
    leftHand.add(ridge);
  }
  const lThumbPad = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 10), skinCreaseMat);
  lThumbPad.position.set(0.022, -0.002, -0.022);
  lThumbPad.scale.set(0.9, 0.78, 1.35);
  lThumbPad.frustumCulled = false;
  leftHand.add(lThumbPad);

  /* the key stands upright out of the fist: bow above the thumb, bit below the little
     finger, which is how a person actually carries a key */
  const keyGroup = new THREE.Group();
  keyGroup.position.set(0.004, 0.030, -0.068);
  /* upright in the world but tipped away from the palm, so the shaft and the bit show
     past the fist instead of disappearing inside it */
  keyGroup.quaternion.copy(leftHand.quaternion).invert().multiply(
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.10, 0, 0.16)));
  keyGroup.scale.setScalar(1.3);
  leftHand.add(keyGroup);
  const kAdd = (geo, mat, x, y, z, rx) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (rx) m.rotation.x = rx;
    m.frustumCulled = false;
    keyGroup.add(m);
    return m;
  };
  /* bow: the ring you hold it by */
  kAdd(new THREE.TorusGeometry(0.0115, 0.0032, 8, 18), brassMat, 0, 0.046, 0);
  /* shaft */
  kAdd(new THREE.CylinderGeometry(0.0032, 0.0032, 0.082, 10), brassMat, 0, 0.002, 0);
  /* collar between bow and shaft */
  kAdd(new THREE.CylinderGeometry(0.0052, 0.0052, 0.007, 10), brassDark, 0, 0.024, 0);
  /* the bit: two teeth, unmistakable at arm's length */
  kAdd(new THREE.BoxGeometry(0.0125, 0.0075, 0.0034), brassMat, 0.0058, -0.028, 0);
  kAdd(new THREE.BoxGeometry(0.0090, 0.0070, 0.0034), brassMat, 0.0046, -0.040, 0);
  /* a short stem joining the teeth to the shaft */
  kAdd(new THREE.BoxGeometry(0.0034, 0.020, 0.0034), brassMat, 0.0012, -0.030, 0);

  /* The real key: "Antique key" by Savino, CC0, from OpenGameArt, 304 triangles, no
     texture. It replaces the procedural key the moment it loads; the procedural one
     stays in the tree, hidden, so a failed fetch still leaves a key in her hand rather
     than an empty fist. Dark bronze with high roughness: an old key, not chrome. */
  const keyMetal = new THREE.MeshStandardMaterial({
    color: 0x2b2116, roughness: 0.93, metalness: 0.35, flatShading: true,
    emissive: 0x050402, emissiveIntensity: 0.7,
  });
  const proceduralKeyParts = keyGroup.children.slice();
  let keyModelLoaded = false;
  try {
    const keyUrl = new URL('./assets/vm/key.obj', document.baseURI).href;
    new OBJLoader().load(keyUrl, (obj) => {
      try {
        obj.traverse((o) => { if (o.isMesh) { o.material = keyMetal; o.frustumCulled = false; } });
        const box = new THREE.Box3().setFromObject(obj);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        obj.position.sub(centre);
        const longest = Math.max(size.x, size.y, size.z) || 1;
        obj.scale.setScalar(0.098 / longest);
        /* the model runs along +x with its bow at -x: turn it so the bow is up */
        obj.rotation.z = -Math.PI / 2;
        /* then spin it about its own shaft so the bit swings out of the fist instead of
           hiding between the fingers - a key whose teeth you cannot see is half a key */
        const holder = new THREE.Group();
        holder.rotation.y = 0.35;
        holder.add(obj);
        proceduralKeyParts.forEach((m) => { m.visible = false; });
        keyGroup.add(holder);
        keyModelLoaded = true;
      } catch (e) { console.warn('[key] place failed', e && e.message); }
    }, undefined, (e) => console.warn('[key] load failed', e && e.message));
  } catch (e) { console.warn('[key] loader failed', e && e.message); }

  const lThumb = buildFinger(0.0072, 0.024, 0.019, -0.62, -0.70);
  lThumb.position.set(0.028, 0.004, -0.020);
  lThumb.rotation.set(0.10, -0.10, 0.30);
  leftHand.add(lThumb);

  const lFingerSpecs = [
    { x: 0.025, z: -0.058, r: 0.006, p: 0.026, d: 0.02, c1: -1.88, c2: -1.72, s: -0.08 },
    { x: 0.0085, z: -0.061, r: 0.0062, p: 0.029, d: 0.022, c1: -1.92, c2: -1.76, s: -0.02 },
    { x: -0.0085, z: -0.059, r: 0.0058, p: 0.027, d: 0.02, c1: -1.96, c2: -1.80, s: 0.03 },
    { x: -0.0245, z: -0.055, r: 0.0051, p: 0.022, d: 0.017, c1: -2.00, c2: -1.84, s: 0.09 },
  ];
  for (const f of lFingerSpecs) {
    const finger = buildFinger(f.r, f.p, f.d, f.c1, f.c2);
    finger.position.set(f.x, 0.004, f.z);
    finger.rotation.y = f.s;
    leftHand.add(finger);
  }

  function tick(t) {
    rig.position.set(Math.sin(t * 1.15) * 0.0045, Math.sin(t * 2.3) * 0.0038 + Math.cos(t * 1.15) * 0.0018, 0);
    rightArmGroup.rotation.z = Math.sin(t * 1.4) * 0.012;
    rightArmGroup.rotation.x = Math.cos(t * 1.8) * 0.009;
    leftArmGroup.rotation.z = -Math.sin(t * 1.3 + 0.7) * 0.014;
    leftArmGroup.rotation.x = Math.cos(t * 1.65 + 0.5) * 0.011;
  }

  return {
    rig, rightArmGroup, rightHand, leftArmGroup, leftHand, keyGroup, get keyLoaded() { return keyModelLoaded; },
    torchGroup, torchLens, torchLensMat, tick,
    setNarrow(aspect) { rig.scale.set(aspect < 1.15 ? Math.max(0.76, aspect / 1.15) : 1.0, 1.0, 1.0); },
  };
}
