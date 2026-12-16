/* Undergrowth: leaf cards standing in the tree line and along the path.
   The woods read as a wall of trunks with gaps you can see through; what makes them feel
   like somewhere a thing could be standing is something at eye height to break the sight
   line. Real bushes would cost triangles we do not have, so this is one instanced mesh of
   crossed quads with a leaf card on it: two triangles per plane, one draw call for the lot,
   and alpha-tested so nothing blends and nothing needs sorting.
   Card textures are the CC0 leaf sets, downscaled to 512 because they are never seen close. */
export function makeUndergrowth(THREE, opts = {}) {
  const count = opts.count || 1300;
  const texBase = opts.texBase || './assets/foliage/';
  const loader = new THREE.TextureLoader();
  const cards = [
    { color: 'leaf01_color.jpg', alpha: 'leaf01_opacity.jpg' },
    { color: 'leaf03_color.jpg', alpha: 'leaf03_opacity.jpg' },
  ];
  const group = new THREE.Group();
  const meshes = [];

  /* scatter: a band around the house, out past the porch, thinning with distance. The
     house interior rectangle is IN_X0..IN_X1 by IN_Z0..IN_Z1; the porch is in front of it.
     Nothing is placed inside the house footprint or within 1.2 m of the front path. */
  const bounds = opts.bounds || { x0: -26, x1: 26, z0: -40, z1: 12 };
  const house = opts.house || { x0: -2.9, x1: 2.9, z0: -11.6, z1: -3.4 };
  const path = opts.path || { x: 0, half: 1.3, z0: -4.0, z1: 14 };

  const rand = (() => { let s = 20261211; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
  const spots = [];
  let guard = 0;
  while (spots.length < count && guard < count * 40) {
    guard++;
    const x = bounds.x0 + rand() * (bounds.x1 - bounds.x0);
    const z = bounds.z0 + rand() * (bounds.z1 - bounds.z0);
    if (x > house.x0 && x < house.x1 && z > house.z0 && z < house.z1) continue;
    if (Math.abs(x - path.x) < path.half && z > path.z0 && z < path.z1) continue;
    /* denser close to the house, sparse far out */
    const d = Math.hypot(x, z + 6);
    /* the ring at 6-16 m is the tree line you actually stand at: keep it dense so there is
       always something at knee and head height to break the sight line, then thin outward */
    const ring = (d > 6 && d < 16) ? 1.0 : Math.max(0.18, 1 - d / 34);
    if (rand() > ring) continue;
    spots.push([x, z]);
  }

  const geo = new THREE.PlaneGeometry(1, 1);
  cards.forEach((c, ci) => {
    const colorTex = loader.load(texBase + c.color);
    const alphaTex = loader.load(texBase + c.alpha);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.wrapS = colorTex.wrapT = THREE.ClampToEdgeWrapping;
    alphaTex.wrapS = alphaTex.wrapT = THREE.ClampToEdgeWrapping;
    const mat = new THREE.MeshStandardMaterial({
      map: colorTex,
      alphaMap: alphaTex,
      alphaTest: 0.42,
      transparent: false,
      /* the cards are daylight scans, and at night they read as a lit green band if they
         are left at full albedo. This multiplier drops them into the scene: still green,
         still readable as leaves, but the same value range as the trunks and the ground. */
      /* the bushes were the last bright green thing on the ground at night: the tree cards
         were pulled down, these were not, so the yard read as lit foliage in a dark scene */
      color: 0x2a3325,
      roughness: 0.95,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    /* two crossed planes per clump, so it has volume from every angle */
    const mine = spots.filter((_, i) => i % cards.length === ci);
    const im = new THREE.InstancedMesh(geo, mat, mine.length * 2);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    let k = 0;
    for (const [x, z] of mine) {
      /* 0.4 m to 1.75 m: knee to over head height, so the band is not one hedge line */
      const h = 0.4 + rand() * rand() * 1.35;
      const w = h * (0.75 + rand() * 0.5);
      for (let p = 0; p < 2; p++) {
        const yaw = rand() * Math.PI + (p ? Math.PI / 2 : 0);
        e.set(0, yaw, 0);
        q.setFromEuler(e);
        pos.set(x + (rand() - 0.5) * 0.25, h * 0.5, z + (rand() - 0.5) * 0.25);
        scl.set(w, h, 1);
        m4.compose(pos, q, scl);
        im.setMatrixAt(k++, m4);
      }
    }
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = false;
    group.add(im);
    meshes.push(im);
  });

  if (typeof window !== 'undefined') {
    window.__undergrowth = { spots: spots.length, meshes: meshes.length, tris: spots.length * 4 };
  }
  return { group, meshes, count: spots.length };
}
