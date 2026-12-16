/* A paper note the player can read: the sheet is geometry, the writing is a canvas
   texture rendered from a string, so the wording can change without touching the mesh. */
import * as THREE from 'three';

const W = 1024;
const H = 1448;

export function makeNoteTexture(text, opts = {}) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');

  /* aged paper: warm base, mottling, a fold down the middle, darker edges */
  x.fillStyle = '#d9cfb6';
  x.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const px = Math.random() * W, py = Math.random() * H;
    const a = 0.02 + Math.random() * 0.05;
    x.fillStyle = Math.random() < 0.5 ? `rgba(120,100,70,${a})` : `rgba(255,250,235,${a})`;
    x.fillRect(px, py, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  const edge = x.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.72);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(90,70,45,0.30)');
  x.fillStyle = edge;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(120,105,80,0.20)';
  x.lineWidth = 3;
  x.beginPath(); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.stroke();
  x.strokeStyle = 'rgba(120,105,80,0.14)';
  x.beginPath(); x.moveTo(0, H * 0.52); x.lineTo(W, H * 0.52); x.stroke();

  /* typewriter face, slightly uneven: each line jitters and tilts on its own */
  const size = opts.size || 30;
  x.textBaseline = 'top';
  x.font = `${size}px "Courier New", Courier, monospace`;
  const maxW = W - 168;
  const lines = [];
  for (const para of String(text).split('\n')) {
    if (!para.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (x.measureText(t).width > maxW && line) { lines.push(line); line = word; }
      else line = t;
    }
    if (line) lines.push(line);
  }
  let y = 96;
  for (const raw of lines) {
    const jitter = (Math.random() - 0.5) * 2.2;
    const tilt = (Math.random() - 0.5) * 0.006;
    x.save();
    x.translate(84 + jitter, y);
    x.rotate(tilt);
    x.font = `${size}px "Courier New", Courier, monospace`;
    x.fillStyle = 'rgba(38,32,26,0.90)';
    x.fillText(raw, 0, 0);
    x.restore();
    y += Math.round(size * 1.42);
    if (y > H - 90) break;
  }
  return c;
}

/* a sheet in front of the camera, big enough to read on a phone */
export function makeNote(camera, text, opts = {}) {
  const tex = new THREE.CanvasTexture(makeNoteTexture(text, opts));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const w = opts.width || 0.34;
  const h = w * (H / W);
  const geo = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const sheet = new THREE.Mesh(geo, mat);
  sheet.name = 'note-sheet';
  const group = new THREE.Group();
  group.name = 'note';
  group.add(sheet);
  /* held up in front of the eye, tilted a little so it reads as paper and not a HUD */
  group.position.set(opts.x != null ? opts.x : 0.0, opts.y != null ? opts.y : 0.02, opts.z != null ? opts.z : -0.42);
  group.rotation.set(opts.rx != null ? opts.rx : -0.04, opts.ry != null ? opts.ry : 0.02, opts.rz != null ? opts.rz : -0.03);
  group.visible = false;
  if (camera) camera.add(group);
  return {
    group,
    setText(t) {
      const nt = new THREE.CanvasTexture(makeNoteTexture(t, opts));
      nt.colorSpace = THREE.SRGBColorSpace;
      mat.map.dispose();
      mat.map = nt;
      mat.needsUpdate = true;
    },
    show(v) { group.visible = !!v; },
    get shown() { return group.visible; },
  };
}
