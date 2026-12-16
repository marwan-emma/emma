/* The burn pass: the hall burned from the electrics, not from a bomb.
   Soot climbs the walls above the dead mains and pools on the floor under them,
   charred timber leans where the ceiling came down, and nothing glows. */
import * as THREE from 'three';

function sootTexture(size = 256, seed = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const cx = size * 0.5;
  /* a plume: dense at the source, fanning out and fading as it climbs */
  for (let y = 0; y < size; y++) {
    const v = 1 - y / (size - 1);            /* 1 at the bottom, 0 at the top */
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = (x - cx) / (size * 0.5);
      const wob = 0.16 * Math.sin(y * 0.037 + 1.1) + 0.10 * Math.sin(y * 0.011);
      const width = 0.24 + 0.40 * v + wob * 0.5;   /* narrow at the top, wide at the base */
      const edge = Math.max(0, 1 - Math.abs(u) / Math.max(0.05, width));
      const fade = Math.pow(v, 1.25);        /* thin out fast with height */
      const streak = 0.55 + 0.45 * Math.abs(Math.sin(x * 0.55 + Math.sin(y * 0.02) * 2.0));
      const a = Math.max(0, Math.min(1, Math.pow(edge, 1.7) * fade * streak * 5.5));
      const val = Math.round(Math.pow(a, 0.85) * 255);
      img.data[i] = val; img.data[i + 1] = val; img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

const FH_C = 3.2;

export function burnPass(THREE_, root, HALL, opts = {}) {
  const T = THREE_ || THREE;
  const y = opts.y || 0;
  const soot = sootTexture(256, 7);
  /* black soot, lit like the wall it sits on: in the dark it disappears, in the beam
     it eats the paint. A basic material would glow in a black room. */
  const sootMat = new T.MeshStandardMaterial({
    color: 0x000000, alphaMap: soot, transparent: true, opacity: 1.0,
    roughness: 1.0, metalness: 0.0, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });

  const decal = (x, yy, z, w, h, ry, rx = 0) => {
    if (opts.soot === false) return null;
    const m = new T.Mesh(new T.PlaneGeometry(w, h), sootMat);
    m.position.set(x, yy, z);
    m.rotation.set(rx, ry, 0);
    m.renderOrder = 2;
    m.userData.keep = true;
    root.add(m);
    return m;
  };

  /* the dead panel itself, so the soot above it has a cause */
  const panelMat = new T.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.8, metalness: 0.2 });
  const boxPanel = (x, yy, z, ry) => {
    const m = new T.Mesh(new T.BoxGeometry(0.52, 0.72, 0.14), panelMat);
    m.position.set(x, yy, z);
    m.rotation.y = ry;
    m.userData.keep = true;
    root.add(m);
    return m;
  };
  const mains = [[-3.5, HALL.z0 + 3], [3.5, HALL.z0 + 3], [0, HALL.z1 - 3]];
  for (const [mx, mz] of mains) {
    /* the wall behind the panel: soot fanning up from the box */
    const onSideWall = Math.abs(mx) > 3;
    if (onSideWall) {
      /* the wall is t thick and centred on the line: sit just inside its inner face */
      const inset = (HALL.t || 0.25) / 2 + 0.012;
      const sx = mx > 0 ? HALL.x1 - inset : HALL.x0 + inset;
      decal(sx, y + 2.0, mz, 3.6, 2.8, mx > 0 ? -Math.PI / 2 : Math.PI / 2);
      boxPanel(mx > 0 ? HALL.x1 - inset - 0.07 : HALL.x0 + inset + 0.07, y + 1.1, mz, mx > 0 ? Math.PI / 2 : -Math.PI / 2);
    } else {
      decal(mx, y + 2.0, HALL.z1 - ((HALL.t || 0.25) / 2 + 0.012), 2.4, 2.8, Math.PI);
      boxPanel(mx, y + 1.1, HALL.z1 - ((HALL.t || 0.25) / 2 + 0.07), 0);
    }
    /* and the floor under it */
    decal(mx, y + 0.012, mz + 0.4, 3.4, 3.0, 0, -Math.PI / 2);
  }

  /* the corridor burned too, in patches: soot over the service runs, and a scorched
     patch on the ceiling above each dead light */
  if (opts.corridor) {
    const half = opts.half || 1.10;
    const z0 = opts.z0 != null ? opts.z0 : HALL.z0 - 34;
    const z1 = opts.z0 != null ? opts.z0 - 6 : HALL.z0 - 6;
    for (let z = z0 + 3; z < z1; z += 7) {
      for (const sgn of [-1, 1]) {
        decal(sgn * (half - 0.012), y + 1.62, z, 2.2, 2.4, sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
      decal(0, y + FH_C - 0.012, z, 1.9, 3.2, 0, Math.PI / 2);
    }
    /* melted plastic: signage that ran down the wall, and a slumped trolley top */
    const melt = new T.MeshStandardMaterial({ color: 0x14110f, roughness: 0.28, metalness: 0.0 });
    const run = (x, z, h) => {
      const m = new T.Mesh(new T.BoxGeometry(0.03, h, 0.16), melt);
      m.position.set(x, y + 1.62 - h * 0.5, z);
      m.userData.keep = true;
      root.add(m);
      return m;
    };
    run(half - 0.02, z0 + 5.5, 0.62);
    run(-(half - 0.02), z0 + 12.5, 0.44);
    const slump = new T.Mesh(new T.SphereGeometry(0.26, 12, 8), melt);
    slump.scale.set(1.0, 0.42, 0.8);
    slump.position.set(0.55, y + 0.62, z0 + 9.0);
    slump.userData.keep = true;
    root.add(slump);
  }

  /* charred timber: the roof structure that came down with the fire */
  const woodMat = new T.MeshStandardMaterial({ color: 0x1b1613, roughness: 0.96, metalness: 0.0 });
  const beam = (x, z, len, ry, rz) => {
    const m = new T.Mesh(new T.BoxGeometry(0.16, len, 0.14), woodMat);
    m.position.set(x, y + len * 0.46, z);
    m.rotation.set(0, ry, rz);
    m.userData.keep = true;
    root.add(m);
    return m;
  };
  beam(-5.6, HALL.z0 + 1.2, 2.6, 0.4, 0.62);
  beam(5.4, HALL.z1 - 1.6, 2.2, -0.5, -0.48);
  beam(-2.2, HALL.z1 - 1.1, 1.6, 0.9, 1.35);

  /* the fallen panel that burned through, lying where it landed */
  const panel = new T.Mesh(new T.BoxGeometry(1.7, 0.06, 0.9), woodMat);
  panel.position.set(1.9, y + 0.05, HALL.z0 + 5.2);
  panel.rotation.y = 0.7;
  panel.userData.keep = true;
  root.add(panel);

  return { soot, count: mains.length * 2 + 4 };
}
