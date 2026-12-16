/* EMMA, house rebuilt from the ground up.

   The old house was three wall systems stacked on each other: a shell from the model
   file that the player sees from outside and cannot collide with, a set of thin dark
   boxes that carry all the collision, and a two-centimetre liner the player sees from
   inside and walks straight through. This module replaces all three with one system.

   Rules it is built to:
   - A wall is one box with thickness. Its inside face and its outside face are the
     same object, so there is nothing to see through and nothing to walk through.
   - Every wall, the floor and the ceiling are colliders. The floor is real geometry,
     not a rectangle test.
   - The shell is closed: walls run into each other at the corners, the floor slab
     sits under them and the ceiling slab sits on top, so no light escapes and no gap
     shows the outside.
   - Four rooms, laid out fresh: living room at the front with the porch door, kitchen
     behind it, a hall between, bedroom and bathroom off the hall.

   Coordinates: x left to right, z front (-3.6) to back (-13.2), y up. The house sits
   on the same footprint as before so the porch, the yard and the forest still line up.
*/
import * as THREE from 'three';

const WALL_T = 0.14;      /* one wall thickness, inside face to outside face */
const H = 2.62;           /* floor to ceiling */
const X0 = -4.20, X1 = 4.20;
const Z0 = -13.20, Z1 = -3.60;
const DOOR_W = 0.96, DOOR_H = 2.10;

export function buildHouse2(root, opts = {}) {
  const COLLIDERS = opts.colliders || [];
  const g = new THREE.Group();
  g.name = 'house2';

  const matWall = new THREE.MeshStandardMaterial({ color: 0xd6d0c4, roughness: 0.94, metalness: 0.0 });
  const matWallOut = new THREE.MeshStandardMaterial({ color: 0x554b40, roughness: 0.95, metalness: 0.0 });
  const matFloor = new THREE.MeshStandardMaterial({ color: 0x6b5741, roughness: 0.88, metalness: 0.0 });
  const matCeil = new THREE.MeshStandardMaterial({ color: 0xe8e5df, roughness: 1.0, metalness: 0.0 });
  const matTrim = new THREE.MeshStandardMaterial({ color: 0x3a3128, roughness: 0.9, metalness: 0.0 });

  /* A wall has two faces and they are the two faces of one box, not two objects. The
     box's six material slots let the outward face wear weathered timber while the inward
     face wears plaster: same wall, same collider, nothing to see through. */
  const faceMats = (out) => {
    const a = [matWall, matWall, matWall, matWall, matWall, matWall];
    /* MEASURED, not assumed: painting the six slots different colours and looking at the
       frame shows the +z face reads material slot 3, so this three build's box order is
       [px, nx, py, pz, ny, nz], not the [px, nx, py, ny, pz, nz] the docs describe.
       Front wall outward = 3, back wall outward = 5, sides outward = 0 and 1. */
    if (out === 'px') a[0] = matWallOut;
    else if (out === 'nx') a[1] = matWallOut;
    else if (out === 'pz') a[3] = matWallOut;
    else if (out === 'nz') a[5] = matWallOut;
    return a;
  };
  const box = (w, h, d, x, y, z, mat, solid = true, name = '') => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = name;
    g.add(m);
    if (solid) {
      COLLIDERS.push({
        x0: x - w / 2, x1: x + w / 2,
        y0: y - h / 2, y1: y + h / 2,
        z0: z - d / 2, z1: z + d / 2,
      });
    }
    return m;
  };

  /* ---- floor: one slab under the whole footprint, and it is a collider ---- */
  box(X1 - X0 + WALL_T * 2, 0.22, Z1 - Z0 + WALL_T * 2,
      (X0 + X1) / 2, -0.11, (Z0 + Z1) / 2, matFloor, true, 'floor');

  /* ---- ceiling: one slab on top, plain off-white, part of the structure ---- */
  box(X1 - X0 + WALL_T * 2, 0.16, Z1 - Z0 + WALL_T * 2,
      (X0 + X1) / 2, H + 0.08, (Z0 + Z1) / 2, matCeil, true, 'ceiling');

  /* A wall run along x or z, split where a doorway sits in it. Each piece is one box. */
  const wallX = (x0, x1, z, doors = [], out = null) => {
    const cuts = [...doors].sort((a, b) => a[0] - b[0]);
    let at = x0;
    for (const [d0, d1] of cuts) {
      if (d0 > at) box(d0 - at, H, WALL_T, (at + d0) / 2, H / 2, z, faceMats(out), true, 'wall');
      /* header over the doorway: the opening is a hole in the wall, not a gap to the sky */
      box(d1 - d0, H - DOOR_H, WALL_T, (d0 + d1) / 2, DOOR_H + (H - DOOR_H) / 2, z, faceMats(out), true, 'wall-header');
      at = d1;
    }
    if (x1 > at) box(x1 - at, H, WALL_T, (at + x1) / 2, H / 2, z, faceMats(out), true, 'wall');
  };
  const wallZ = (z0, z1, x, doors = [], out = null) => {
    const cuts = [...doors].sort((a, b) => a[0] - b[0]);
    let at = z0;
    for (const [d0, d1] of cuts) {
      if (d0 > at) box(WALL_T, H, d0 - at, x, H / 2, (at + d0) / 2, faceMats(out), true, 'wall');
      box(WALL_T, H - DOOR_H, d1 - d0, x, DOOR_H + (H - DOOR_H) / 2, (d0 + d1) / 2, faceMats(out), true, 'wall-header');
      at = d1;
    }
    if (z1 > at) box(WALL_T, H, z1 - at, x, H / 2, (at + z1) / 2, faceMats(out), true, 'wall');
  };

  /* ---- the shell: four walls, closed at the corners ---- */
  wallX(X0, X1, Z1, [[-0.95, -0.05]], 'pz');    /* front wall, the porch door in it */
  wallX(X0, X1, Z0, [], 'nz');                  /* back wall */
  wallZ(Z0, Z1, X0, [], 'nx');                  /* west wall */
  wallZ(Z0, Z1, X1, [], 'px');                  /* east wall */

  /* ---- the inside: three partitions make four rooms ----
     Living room across the whole front, z -3.60 to -7.20.
     Hall from the living room back to the bedroom wall, x -1.30 to 1.30.
     Kitchen on the west of the hall, bathroom on the east. */
  const Z_SPLIT = -7.20;                        /* living room / rest of house */
  const Z_BACK = -10.60;                        /* kitchen and bathroom / bedroom */
  const X_HALL_W = -1.30, X_HALL_E = 1.30;

  wallX(X0, X1, Z_SPLIT, [[X_HALL_W, X_HALL_E]]);      /* living room back wall, hall opening */
  wallZ(Z0, Z_SPLIT, X_HALL_W, [[-9.60, -8.70]]);      /* hall west wall, kitchen door */
  wallZ(Z0, Z_SPLIT, X_HALL_E, [[-9.60, -8.70]]);      /* hall east wall, bathroom door */
  wallX(X0, X1, Z_BACK, [[X_HALL_W, X_HALL_E]]);       /* bedroom wall, hall opening */

  /* ---- skirting, so a wall meets the floor and nothing shows through the seam ---- */
  const skirt = (w, d, x, z) => box(w, 0.12, d, x, 0.06, z, matTrim, false, 'skirt');
  skirt(X1 - X0, 0.03, (X0 + X1) / 2, Z0 + WALL_T / 2 + 0.015);
  skirt(X1 - X0, 0.03, (X0 + X1) / 2, Z1 - WALL_T / 2 - 0.015);
  skirt(0.03, Z1 - Z0, X0 + WALL_T / 2 + 0.015, (Z0 + Z1) / 2);
  skirt(0.03, Z1 - Z0, X1 - WALL_T / 2 - 0.015, (Z0 + Z1) / 2);

  /* ---- the front door: one leaf, in the opening, closed ---- */
  const hinge = new THREE.Object3D();
  hinge.position.set(-0.95, 0, Z1 - WALL_T / 2);
  const leaf = new THREE.Group();
  const slab = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.05), matTrim);
  slab.position.set(DOOR_W / 2, DOOR_H / 2, 0);
  slab.castShadow = true; slab.receiveShadow = true;
  leaf.add(slab);
  hinge.add(leaf);
  g.add(hinge);

  /* ---- the roof: one slab over the ceiling, with an eave over the walls ---- */
  const matRoof = new THREE.MeshStandardMaterial({ color: 0x2f2a26, roughness: 0.96, metalness: 0.0 });
  box(X1 - X0 + 0.9, 0.20, Z1 - Z0 + 0.9, (X0 + X1) / 2, H + 0.26, (Z0 + Z1) / 2, matRoof, true, 'roof');

  /* ---- the porch: deck, steps, four columns, its own roof ----
     Every piece is a box with a collider, so the porch is structure like the walls. */
  const matPorch = new THREE.MeshStandardMaterial({ color: 0x3a3229, roughness: 0.93, metalness: 0.0 });
  box(5.20, 0.14, 2.30, 0, 0.07, Z1 + 1.20, matPorch, true, 'porch-deck');
  box(1.70, 0.11, 0.36, -0.50, 0.055, Z1 + 2.52, matPorch, true, 'porch-step');
  box(1.90, 0.09, 0.34, -0.50, 0.045, Z1 + 2.86, matPorch, true, 'porch-step2');
  for (const cx of [-2.35, -1.30, 0.30, 2.35]) {
    box(0.18, 2.30, 0.18, cx, 0.14 + 1.15, Z1 + 2.05, matPorch, true, 'porch-column');
    box(0.26, 0.10, 0.26, cx, 0.19, Z1 + 2.05, matPorch, false, 'porch-column-base');
    box(0.26, 0.10, 0.26, cx, 2.49, Z1 + 2.05, matPorch, false, 'porch-column-cap');
  }
  box(5.60, 0.16, 2.60, 0, 2.62, Z1 + 1.20, matRoof, true, 'porch-roof');
  /* the rail either side of the steps, so the porch reads as a porch and not a slab */
  for (const rx of [-1.85, 1.85]) {
    box(1.10, 0.07, 0.07, rx, 0.95, Z1 + 2.05, matPorch, false, 'porch-rail');
    box(1.10, 0.05, 0.05, rx, 0.60, Z1 + 2.05, matPorch, false, 'porch-rail-low');
  }

  /* ---- the door frame, so the opening reads as a doorway ---- */
  const matFrame = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.9, metalness: 0.0 });
  box(0.09, DOOR_H + 0.06, 0.20, -0.99, (DOOR_H + 0.06) / 2, Z1, matFrame, false, 'door-frame');
  box(0.09, DOOR_H + 0.06, 0.20, -0.01, (DOOR_H + 0.06) / 2, Z1, matFrame, false, 'door-frame');
  box(DOOR_W + 0.18, 0.09, 0.20, -0.50, DOOR_H + 0.045, Z1, matFrame, false, 'door-frame');

  /* ---- one light, to show the shape ----
     No wall lamp, no interior fill, no ambient tweaks: a single warm bulb under the porch
     roof. If the house reads with this and nothing else, the geometry is carrying the
     frame rather than the lighting. */
  const lamp = new THREE.PointLight(0xffb877, 2.2, 16, 2);
  lamp.position.set(-0.5, 2.10, Z1 + 1.75);
  g.add(lamp);

  root.add(g);
  if (typeof window !== 'undefined') {
    window.__house2 = { group: g, colliders: COLLIDERS.length, rooms: 4 };
  }
  return g;
}
