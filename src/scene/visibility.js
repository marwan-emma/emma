/* AREA VISIBILITY.

   He asked for this in his own words: while he is inside the house, everything outside
   the house disappears entirely, and only what is in front of the camera is drawn. This
   exists for the phone's memory and frame rate. It is not a download trick and must
   never be described as one.

   How it works: every top-level object under the scene root is measured against the
   house footprint and put in one of three buckets.

     in     the whole object sits inside the house
     out    the whole object sits outside the house
     span   it crosses the boundary, so it is architecture or something the game owns
            (the shell, the ground, the undergrowth, the mother). Always drawn.

   Once per frame: if the camera is inside the footprint, hide every `out` object; if it
   is outside, hide every `in` object. `span` is never touched, which is what keeps walls,
   floors, ceilings and the character safe from a bad measurement.

   Objects the game drives itself are never bucketed, because setting visible on them
   would fight the game's own show/hide.

   Furniture arrives after the house is built, so the pass re-measures itself whenever the
   root gains or loses children. */
import * as THREE from 'three';

/* The house's usable volume, with slack: the wall liners sit a little outside the inner
   faces quoted in the plan (the west wall is at x -3.15, not -2.62, which is where the
   kitchen run actually stands), so the box is padded rather than tight. A prop that is
   genuinely inside must never land in `out`. */
const DEFAULT_HOUSE = { x0: -3.35, x1: 2.85, y0: -0.30, y1: 2.90, z0: -13.05, z1: -3.45 };

/* how far past the footprint an object has to be before it counts as outside */
const MARGIN = 0.55;

/* the game's own per-frame switches: these objects' visible flag belongs to menu.js */
const OURS = /^(mother|emma|torch|player)/i;

export function makeAreaVisibility({ root, camera, house = DEFAULT_HOUSE, onReport = null }) {
  const H = house;
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  let items = [];
  let counts = { in: 0, out: 0, span: 0 };
  let skipped = [];
  let lastChildren = -1;
  let mode = null;

  const classOf = (o) => {
    box.setFromObject(o);
    if (box.isEmpty()) return null;
    const insideAll =
      box.min.x >= H.x0 && box.max.x <= H.x1 &&
      box.min.y >= H.y0 && box.max.y <= H.y1 &&
      box.min.z >= H.z0 && box.max.z <= H.z1;
    if (insideAll) return 'in';
    /* OUT has to be clear of the house, not merely outside the box: the wall liners sit
       a few centimetres past the inner faces, and hiding one of those from inside opens
       the room onto the garden. Anything within `margin` of the footprint counts as
       architecture and is always drawn. */
    const outsideAll =
      box.max.x < H.x0 - MARGIN || box.min.x > H.x1 + MARGIN ||
      box.max.z < H.z0 - MARGIN || box.min.z > H.z1 + MARGIN;
    if (outsideAll) return 'out';
    return 'span';
  };

  const apply = () => {
    if (mode === null) return;
    for (const it of items) {
      if (it.cls === 'span') continue;
      it.obj.visible = (mode === 'inside') ? it.cls === 'in' : it.cls === 'out';
    }
  };

  const rebuild = () => {
    root.updateMatrixWorld(true);
    items = [];
    counts = { in: 0, out: 0, span: 0 };
    skipped = [];
    for (const o of root.children) {
      const name = o.name || '';
      if (OURS.test(name)) { skipped.push(name); continue; }
      let owned = false;
      for (let q = o; q; q = q.parent) {
        if (q.userData && (q.userData.animated || q.userData.keep)) { owned = true; break; }
      }
      if (owned) { skipped.push(name + ' (owned)'); continue; }
      const cls = classOf(o);
      if (!cls) continue;
      items.push({ obj: o, cls, name });
      counts[cls]++;
    }
    lastChildren = root.children.length;
    apply();
  };

  const setMode = (m) => {
    if (m === mode) return;
    mode = m;
    apply();
    if (onReport) onReport({ mode, counts });
  };

  const update = () => {
    if (!camera) return;
    if (root.children.length !== lastChildren) rebuild();
    camera.getWorldPosition(p);
    const inside = p.x >= H.x0 && p.x <= H.x1 && p.z >= H.z0 && p.z <= H.z1 && p.y >= H.y0 && p.y <= H.y1 + 0.6;
    setMode(inside ? 'inside' : 'outside');
  };

  /* what it decided, for a harness or a debug readout */
  const report = () => ({ mode, counts, skipped, items: items.map((i) => ({ n: i.name, c: i.cls })) });

  rebuild();
  update();
  return { update, report, rebuild, setMode };
}
