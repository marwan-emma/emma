/* The hint line.

   When she has genuinely been lost for a while, a button appears and pressing it draws a
   yellow line on the ground from her feet to where she is meant to go, then fades. It is
   one flat ribbon of triangles on the ground, no texture, no per-frame allocation: the
   geometry is built once for the longest line we allow and only its position, rotation
   and length change when the hint fires. */
import * as THREE from 'three';

export function makeHint(scene, opts = {}) {
  const MAX = opts.maxLength || 95;      /* metres of line we can draw */
  const WIDTH = opts.width || 0.42;
  const HOLD = opts.hold || 8.0;         /* seconds visible */
  const group = new THREE.Group();
  group.name = 'hint-line';
  group.visible = false;
  if (scene) scene.add(group);

  /* a ribbon lying on the ground: one quad, stretched along its own z */
  const geo = new THREE.PlaneGeometry(WIDTH, 1, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 0.5);             /* the line grows away from her feet, along +z, which is
                                           the direction the group is rotated to face */
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd21a, transparent: true, opacity: 0.0, depthWrite: false, depthTest: false,
    side: THREE.DoubleSide, toneMapped: false,
  });
  const ribbon = new THREE.Mesh(geo, mat);
  ribbon.frustumCulled = false;
  group.add(ribbon);

  /* a soft edge: a second, wider, dimmer ribbon under it, so the line reads at distance */
  const glowGeo = new THREE.PlaneGeometry(WIDTH * 2.6, 1, 1, 1);
  glowGeo.rotateX(-Math.PI / 2);
  glowGeo.translate(0, 0, 0.5);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffb300, transparent: true, opacity: 0.0, depthWrite: false, depthTest: false,
    side: THREE.DoubleSide, toneMapped: false,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.frustumCulled = false;
  group.add(glow);

  let t = 0, life = 0;

  return {
    group,
    /* draw from a point to a point */
    show(from, to, hold) {
      const dx = to.x - from.x, dz = to.z - from.z;
      const len = Math.min(MAX, Math.hypot(dx, dz));
      if (len < 0.2) return false;
      const y = (from.y || 0) + 0.035;
      group.position.set(from.x, y, from.z);
      group.rotation.set(0, Math.atan2(dx, dz), 0);
      ribbon.scale.set(1, 1, len);
      glow.scale.set(1, 1, len);
      group.visible = true;
      t = 0; life = hold || HOLD;
      return true;
    },
    hide() { group.visible = false; mat.opacity = 0; glowMat.opacity = 0; },
    update(dt) {
      if (!group.visible) return;
      t += dt;
      /* in fast, hold, out slow */
      const fadeIn = Math.min(1, t / 0.25);
      const fadeOut = Math.max(0, Math.min(1, (life - t) / 1.6));
      const k = Math.min(fadeIn, fadeOut);
      mat.opacity = 0.85 * k;
      glowMat.opacity = 0.28 * k;
      if (t >= life) group.visible = false;
    },
    get visible() { return group.visible; },
  };
}
