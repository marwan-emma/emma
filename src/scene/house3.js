/* THE NEW ROOM. One imported period bedroom (Evan, "The Bathroom (Free)", CC BY, credited in
   the menu) standing in for the spec-box house behind ?house3. It hands back exactly what the
   rest of the scene needs: a root, colliders derived from the meshes that are DRAWN, the
   interior bounds, and a spawn point inside the entry door. Nothing here hand-places a wall. */
export async function buildHouse3(THREE, loader, parent) {
  const gltf = await loader.loadAsync('./assets/oldhouse_bedroom.glb');
  const room = gltf.scene;
  room.name = 'house3-room';
  parent.add(room);
  room.userData.h3room = true;   /* the sweep in house.js must never hide this subtree */
  room.updateMatrixWorld(true);

  const box = new THREE.Box3();
  const colliders = [];
  const walls = [], props = [];
  /* the bath comes out (his call, twice): the node, its towel, and anything parented to it */
  const gone = [];
  /* his call 16:53: the sink, the sponge and the towel hook are the same bathroom set and go
     with it; the folded towels stay because they read as bedroom linen. */
  room.traverse((o) => { if (/^Bath|Towel_Bath|^Sink|Sponge|HookTowel/i.test(o.name || '')) gone.push(o); });
  for (const o of gone) { if (o.parent) o.parent.remove(o); }
  /* THE MIRROR WAS TEXTURED WITH THE FRAME ATLAS. Mirror001 carries the model's "Frames"
     material, so its face drew wallpaper and floor tiles as if it were reflecting them, and
     lying on their side: that is the rotated reflection the parent saw at 16:46, not a UV
     transform on the room and not a real reflection. A mirror that reflects nothing is honest
     in a dark room; a mirror showing the wrong room is not. Its glass is near-black and glossy. */
  room.traverse((o) => {
    if (!o.isMesh) return;
    if (/^Mirror001$/i.test(o.name || '')) {
      const m = new THREE.MeshStandardMaterial({ color: 0x0b0d10, metalness: 0.9, roughness: 0.12 });
      m.name = 'mirror_dark';
      o.material = m;
    }
  });
  room.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.layers.enable(1);
    /* THE WALLS WERE ONE-SIDED. Seen from inside, a wall whose faces point outward is culled
       and you look straight through it at the forest: measured 16:51, facing east and west the
       camera saw canopy through what should have been wall, with only the wallpaper panels
       that happened to face inward still drawn. Double-sided fixes it for every module. */
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) m.side = THREE.DoubleSide;
    /* the wall UVs are world-space at one repeat per 1.5 m and are not to be touched */
    if (o.material && o.material.map) o.material.map.anisotropy = 4;
    box.setFromObject(o);
    const size = box.getSize(new THREE.Vector3());
    const isWall = /^Wall_|Wall_Dam/i.test(o.name || '');
    const isProp = /^Bed_|^Bath|^Bedside|^Door\.001/i.test(o.name || '');
    if (!isWall && !isProp) return;
    if (isWall && size.y < 1.0) return;          /* rails, sills and skirtings are surfaces */
    /* A DOORWAY MODULE IS NOT A WALL. Its box spans the whole module, so an AABB of it seals
       the opening it was built around - measured 16:08: the entry door stopped the player dead
       at z 2.23 against a box from 2.36. The two doorway modules are split into their jambs,
       using the opening spans in the handoff; the lintel above 2.25 needs no collider. */
    const DOORWAYS = [
      { test: /^Wall_Doorway_Door\.001$/, axis: 'x', open0: -1.11, open1: -0.11 },   /* partition */
      { test: /^Wall_Doorway_Door\.002$/, axis: 'x', open0: 0.36, open1: 1.36 },     /* north entry */
    ];
    const dw = DOORWAYS.find((d) => d.test.test(o.name || ''));
    if (dw) {
      const lo = dw.axis === 'x' ? box.min.x : box.min.z;
      const hi = dw.axis === 'x' ? box.max.x : box.max.z;
      for (const [a, b] of [[lo, dw.open0], [dw.open1, hi]]) {
        if (b - a < 0.02) continue;
        colliders.push(dw.axis === 'x'
          ? { x0: a, x1: b, y0: box.min.y, y1: box.max.y, z0: box.min.z, z1: box.max.z, name: o.name + ':jamb' }
          : { x0: box.min.x, x1: box.max.x, y0: box.min.y, y1: box.max.y, z0: a, z1: b, name: o.name + ':jamb' });
      }
      return;
    }
    colliders.push({ x0: box.min.x, x1: box.max.x, y0: box.min.y, y1: box.max.y,
                     z0: box.min.z, z1: box.max.z, name: o.name });
    (isWall ? walls : props).push(o.name);
  });

  const bounds = { x0: -2.86, x1: 3.14, z0: -3.28, z1: 2.77, y0: 0, y1: 2.98 };
  return {
    room, colliders, bounds, walls, props,
    spawn: { x: 0.86, z: 1.05, yaw: 0 },     /* inside the room, two metres clear of the door leaf (16:20: at z 2.05 the camera opened nose-to-nose with the closed door) */
    door: { axis: 'z', plane: 2.57, x0: 0.36, x1: 1.36, head: 2.25 },
    stats: { meshes: walls.length + props.length, walls: walls.length, props: props.length },
  };
}
