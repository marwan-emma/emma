/* Floor plan for the tevy hospital, on the kit's own grid: 4.00 m bays, 3.60 m storey.
   Every offset here is computed from the measured module footprints (see TEVY_LAYOUT.md),
   not guessed:
     corridor-straight  x[-1.10, 1.05] z[-2.00, 2.00], side door on the WEST face at z -1.445
     with ry = pi the same module puts its door on the EAST face at z +1.445
     ward               x[-3.10, 3.06] z[-4.10, 4.10] with ry +pi/2, doors facing EAST
     ward               x[-3.06, 3.10] with ry -pi/2, doors facing WEST
     theatre            x[-3.05, 3.05], doors on local +z at z 3.0
     stair core         x[-2.05, 2.05] z[-3.05, 3.00]
*/
export const FH = 3.6;          /* storey height */
export const BAY = 4.0;         /* corridor module length */
export const HALF = 1.10;       /* corridor interior half width at the door face */
export const DOOR_Z = 1.445;    /* door offset from module centre */

export const Z0 = -22, Z1 = 18;                 /* corridor run */
export const BAYS = Math.round((Z1 - Z0) / BAY); /* 10 modules */

/* corridor: one straight module per bay, ry 0 = door west, ry pi = door east */
export function corridor(y, doorEastFor = []) {
  const out = [];
  for (let i = 0; i < BAYS; i++) {
    const cz = Z0 + BAY * i + BAY / 2;
    const east = doorEastFor.includes(i);
    out.push({ name: 'hospital-corridor-straight', x: 0, y, z: cz, ry: east ? Math.PI : 0, bay: i });
  }
  out.push({ name: 'hospital-corridor-end-doors', x: 0, y, z: Z0 - 2.03, ry: 0 });
  return out;
}

/* a room hung off bay i, west or east. side: -1 west, +1 east */
export function room(name, bayIndex, side, y) {
  const cz0 = Z0 + BAY * bayIndex + BAY / 2;
  const east = side > 0;
  const cz = cz0 + (east ? DOOR_Z : -DOOR_Z);
  if (name === 'hospital-ward') {
    const cx = side * (HALF + 3.06);
    return { name, x: cx, y, z: cz, ry: east ? -Math.PI / 2 : Math.PI / 2 };
  }
  if (name === 'hospital-operating-theatre') {
    const cx = side * (HALF + 3.05);
    return { name, x: cx, y, z: cz, ry: east ? -Math.PI / 2 : Math.PI / 2 };
  }
  return { name, x: side * (HALF + 2.05), y, z: cz, ry: 0 };
}

/* stair core: west of the corridor, entrance face towards it */
export function stairCore(bayIndex, y) {
  const cz = Z0 + BAY * bayIndex + BAY / 2;
  return { name: 'school-stair-core', x: -(HALF + 2.05), y, z: cz, ry: 0 };
}

/* the ground floor as it stands in the test scene */
export function groundFloor() {
  const y = 0;
  const list = corridor(y, [2, 4, 6]);
  list.push(room('hospital-ward', 2, 1, y));
  list.push(room('hospital-operating-theatre', 4, 1, y));
  list.push(room('hospital-ward', 3, -1, y));
  list.push(stairCore(0, y));
  return list;
}

/* ---- the reception hall ---------------------------------------------------
   The one open space in the building, at the entrance end, so a chase has
   somewhere to run. Everything here is a box on the same grid as the corridor,
   and the corridor's end-doors module is the way in. */
export const HALL = { z0: Z1, z1: Z1 + 12, x0: -7, x1: 7, h: FH, t: 0.25 };

export function hall(y = 0) {
  const { z0, z1, x0, x1, h, t } = HALL;
  const w = x1 - x0, d = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  /* the north wall is the way out: a 1.8 m door gap in the middle of it */
  const door = 0.9;
  const walls = [
    { x: (x0 + (cx - door)) / 2, y: y + h / 2, z: z1, w: (cx - door) - x0, h, d: t },
    { x: (x1 + (cx + door)) / 2, y: y + h / 2, z: z1, w: x1 - (cx + door), h, d: t },
    /* the header over the door */
    { x: cx, y: y + h - 0.35, z: z1, w: door * 2, h: 0.7, d: t },
    /* east and west */
    { x: x1, y: y + h / 2, z: cz, w: t, h, d },
    { x: x0, y: y + h / 2, z: cz, w: t, h, d },
    /* south wall in two pieces, leaving the corridor doorway open */
    { x: (x0 - HALF - 0.6) / 2, y: y + h / 2, z: z0, w: (HALF + 0.6 + x0) * -1, h, d: t },
    { x: (x1 + HALF + 0.6) / 2, y: y + h / 2, z: z0, w: (x1 - HALF - 0.6), h, d: t },
  ];
  const cols = [];
  for (const px of [x0 + 4.0, x1 - 4.0]) for (const pz of [z0 + 4.0, z1 - 4.0]) cols.push({ x: px, y: y + h / 2, z: pz, s: 0.45, h });
  return {
    floor: { x: cx, y: y - 0.06, z: cz, w, h: 0.12, d },
    ceil: { x: cx, y: y + h + 0.06, z: cz, w, h: 0.12, d },
    walls, cols,
    walk: { x0: x0 + 0.35, x1: x1 - 0.35, z0: z0 - 0.6, z1: z1 - 0.35, y },
    spawn: { x: cx, z: z1 - 2.0 },
    exit: { x: cx, z: z1 - 0.9, r: 1.5 },
  };
}
