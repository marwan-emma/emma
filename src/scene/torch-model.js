/* The torch he chose, built once and shared by every pair of arms:
   navy ribbed body, thick black rubber head with chunky ridges and a deep lens,
   black end cap, small red switch, short braided wrist strap. +Y is forward. */
import * as THREE from 'three';

export function buildTorchModel() {
  const T = new THREE.Group();
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const cg = cv.getContext('2d'); cg.fillStyle = '#0c1226'; cg.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 256; i += 3) { cg.fillStyle = i % 6 ? '#141b36' : '#080c1a'; cg.fillRect(0, i, 64, 1.5); }
  const rib = new THREE.CanvasTexture(cv); rib.wrapS = rib.wrapT = THREE.RepeatWrapping; rib.repeat.set(1, 1.4);
  rib.colorSpace = THREE.SRGBColorSpace;
  const navy = new THREE.MeshStandardMaterial({ map: rib, color: 0x8f959d, roughness: 0.55, metalness: 0.25 });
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
  T.userData.lens = lens;
  return T;
}
