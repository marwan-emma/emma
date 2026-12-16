/* Posing the first-person hands from the rig itself.
   The arms ship as one FBX with a single clip and no grip pose. Guessing rotation
   signs per finger does not converge, so every hinge below was measured off the
   rig at the frozen clip time: each finger's curl axis is the axis perpendicular
   to that finger and to the palm plane, expressed in the bone's own frame.
   Angles are radians, applied as rest * axisAngle(axis, angle). */
export const GRIP_R = {
  f_index01R: [+0.83405, +0.00102, -0.55112, 1.200],
  f_index02R: [+0.82345, -0.00186, -0.56658, 1.250],
  f_index03R: [+0.82930, +0.00091, -0.55817, 0.700],
  f_middle01R: [+0.99543, -0.00003, -0.09371, 1.250],
  f_middle02R: [+0.99604, -0.00018, -0.08810, 1.300],
  f_middle03R: [+0.99482, +0.00049, -0.10031, 0.700],
  f_ring01R: [+0.99678, -0.00032, -0.07778, 1.150],
  f_ring02R: [+0.99727, +0.00044, -0.07010, 1.250],
  f_ring03R: [+0.99622, +0.00007, -0.08488, 0.650],
  f_pinky01R: [+0.95180, -0.00059, -0.30602, 1.000],
  f_pinky02R: [+0.95280, +0.00139, -0.30242, 1.150],
  f_pinky03R: [+0.94519, +0.00043, -0.32535, 0.600],
  thumb01R: [+0.27703, -0.00030, -0.96075, 0.550],
  thumb02R: [-0.01587, -0.00067, -0.99969, 0.600],
  thumb03R: [+0.04415, +0.00127, -0.99877, 0.450],
};

/* the palm normal at rest points across the body (the clip brings both hands
   together), so the wrist is turned to put the barrel forward before the fingers close */
export const BARREL_TARGET = [0.06, -0.16, -0.99];

/* the left hand hangs at her side: the forearm is straightened out of the clip's
   inward bend, and the upper arm swings with the walk */
export const LEFT_FOREARM_DIR = [-0.06, -0.97, -0.24];

export function poseViewmodel(THREE, root) {
  const bone = {};
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isBone) bone[o.name] = o; });

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const worldPos = (b) => b.getWorldPosition(new THREE.Vector3());
  const worldQuat = (b) => b.getWorldQuaternion(new THREE.Quaternion());
  const parentQuat = (b) => (b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());

  /* a world-space rotation delta on one bone, written back as a local quaternion */
  function applyWorldDelta(b, delta) {
    const pq = parentQuat(b);
    const pqInv = pq.clone().invert();
    const local = pqInv.clone().multiply(delta).multiply(pq).multiply(b.quaternion);
    b.quaternion.copy(local);
    b.updateMatrixWorld(true);
  }

  /* some of the hand bones are not children of the forearm in this rig (they hang off
     the root as IK controls), so a forearm rotation has to be carried to them by hand
     or the wrist tears. This applies the same world rotation about the elbow. */
  function applyWorldDeltaRigid(b, delta, pivot) {
    const wp = worldPos(b).sub(pivot).applyQuaternion(delta).add(pivot);
    const pq = parentQuat(b);
    b.position.copy(b.parent.worldToLocal(wp.clone()));
    b.quaternion.copy(pq.clone().invert().multiply(delta).multiply(pq).multiply(b.quaternion));
    b.updateMatrixWorld(true);
  }

  const out = { barrel: V(0, 0, -1), palm: V(0, 0, 0), swing: null };

  const handR = bone.handR, handL = bone.handL;
  const idx = bone.f_index01R, pnk = bone.f_pinky01R;

  /* palm normal from the knuckles: the cross of the index and little finger */
  if (handR && idx && pnk) {
    const a = worldPos(idx), b = worldPos(pnk);
    const di = worldPos(bone.f_index02R).sub(a).normalize();
    const dp = worldPos(bone.f_pinky02R).sub(b).normalize();
    const pn = new THREE.Vector3().crossVectors(di, dp).normalize();
    const target = V(BARREL_TARGET[0], BARREL_TARGET[1], BARREL_TARGET[2]).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(pn, target);
    applyWorldDelta(handR, delta);
    out.barrel.copy(target);
  }

  /* close the right hand round the barrel */
  for (const name in GRIP_R) {
    const b = bone[name];
    if (!b) continue;
    const g = GRIP_R[name];
    const q = new THREE.Quaternion().setFromAxisAngle(V(g[0], g[1], g[2]).normalize(), g[3]);
    b.quaternion.multiply(q);
    b.updateMatrixWorld(true);
  }

  /* palm centre: middle of the four knuckles, a little past them along the barrel */
  if (handR) {
    const kn = ['f_index01R', 'f_middle01R', 'f_ring01R', 'f_pinky01R'].map((n) => bone[n]).filter(Boolean);
    if (kn.length) {
      const c = new THREE.Vector3();
      kn.forEach((b) => c.add(worldPos(b)));
      c.multiplyScalar(1 / kn.length);
      out.palm.copy(c.add(out.barrel.clone().multiplyScalar(0.012)));
    }
  }

  /* left arm down at her side: straighten the forearm out of the clip's inward bend,
     and carry the hand bone with it so the wrist stays shut */
  const fa = bone.forearmL;
  if (fa && handL) {
    const pivot = worldPos(fa);
    const cur = worldPos(handL).sub(pivot).normalize();
    const want = V(LEFT_FOREARM_DIR[0], LEFT_FOREARM_DIR[1], LEFT_FOREARM_DIR[2]).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(cur, want);
    applyWorldDelta(fa, delta);
    applyWorldDeltaRigid(handL, delta, pivot);
  }
  const ua = bone.upper_armL;
  if (ua && fa && handL) {
    out.swing = {
      shoulder: worldPos(ua),
      fa: { bone: fa, rest: fa.quaternion.clone() },
      hand: { bone: handL, rest: handL.quaternion.clone(), restPos: handL.position.clone() },
      axis: V(1, 0, 0).applyQuaternion(worldQuat(ua).invert()).normalize(),
      parentInv: parentQuat(handL).clone().invert(),
    };
  }
  root.updateMatrixWorld(true);
  return out;
}

export function swingLeftArm(THREE, sw, phase, amount) {
  if (!sw) return;
  const q = new THREE.Quaternion().setFromAxisAngle(sw.axis, Math.sin(phase) * amount);
  sw.fa.bone.quaternion.copy(sw.fa.rest).multiply(q);
  const hp = sw.hand.bone.position.copy(sw.hand.restPos);
  /* the hand hangs off the root, so swing it about the shoulder too */
  const wp = new THREE.Vector3().copy(hp).applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
  sw.hand.bone.quaternion.copy(sw.hand.rest).multiply(q);
  sw.fa.bone.updateMatrixWorld(true);
}
