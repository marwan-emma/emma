/* The placement editor: its own page, its own URL, no way in from the game.
   Same renderer, same scene, same assets as the build; none of the play logic, none of
   the cutscene, and nothing here is reachable from index.html. */
import * as THREE from 'three';
import { buildScene } from './scene/index.js';
import { enablePlaceMode } from './scene/place.js';

const status = (t) => {
  const el = document.getElementById('edStatus');
  if (el) el.textContent = t;
};

/* A FROZEN SCREEN AND A DEAD SCREEN LOOK THE SAME. On a slow connection this page takes
   minutes and until now it said "loading" and nothing else, which is why it read as broken.
   Three's loading manager already counts every file it fetches, so the progress line says
   which file is arriving and how many are left, in words rather than a percentage nobody
   can act on. */
const progress = () => {
  const M = THREE.DefaultLoadingManager;
  const name = (u) => String(u || '').split('?')[0].split('/').pop() || '';
  M.onProgress = (url, done, total) => {
    status('loading ' + name(url) + ' - ' + done + ' of ' + total + ' files');
  };
  M.onError = (url) => { status('could not load ' + name(url) + ' - still trying'); };
  M.onLoad = () => { status('ready'); };
};

async function main() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  /* phone-class budget: this page is for placing pieces, not for beauty, and the first
     build kept the game's full shadow pass and 2x pixels and lost its GL context */
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  /* it read dim in a capture at 1000x702, and it will read worse on a phone outdoors */
  renderer.toneMappingExposure = 1.38;
  renderer.shadowMap.enabled = false;
  renderer.domElement.addEventListener('webglcontextlost', (e) => { console.error('GL LOST'); status('graphics context lost - reload'); }, false);
  document.getElementById('edCanvas').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 2000);
  /* FIRST FRAME IS A ROOM. The old start looked straight at a blank plaster wall with a
     closed door in it, which is the worst possible first impression of an editor. This
     looks across the living room toward the sofa and the kitchen doorway. */
  camera.position.set(-1.25, 1.62, -4.60);
  camera.lookAt(0.10, 1.00, -7.20);

  window.SCENE_KIND = 'house';
  progress();
  status('starting - counting files...');
  /* the house builder wants the page's renderer and camera: it does not make its own,
     and it fails with an undefined renderer if it is given none */
  const st = await buildScene(scene, { renderer, camera, kind: 'house', deferProps: false, editor: true });
  try { await st.loadFurniture(); } catch (e) { console.warn('furniture failed', e && e.message); }

  /* the house builds its own lights and sky; this page only needs a camera and a loop */
  const root = st.root || scene;
  const place = enablePlaceMode({ THREE, scene, camera, renderer, root });
  window.__editor = { scene, camera, renderer, root, place, st };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  /* the editor's own camera: hold the right button (or two fingers) to look, W A S D to
     walk, so he can get to any room. Nothing else in the page moves the camera. */
  const keys = new Set();
  let yaw = Math.atan2(-(0.10 + 1.25), -(-7.20 + 4.60)), pitch = -0.21;
  addEventListener('keydown', (e) => keys.add(e.code));
  addEventListener('keyup', (e) => keys.delete(e.code));
  let looking = false, lx = 0, ly = 0;
  renderer.domElement.addEventListener('pointerdown', (e) => { if (e.button === 2) { looking = true; lx = e.clientX; ly = e.clientY; } });
  addEventListener('pointerup', () => { looking = false; });
  addEventListener('pointermove', (e) => {
    if (!looking) return;
    yaw -= (e.clientX - lx) * 0.004;
    pitch = Math.max(-1.2, Math.min(1.2, pitch - (e.clientY - ly) * 0.004));
    lx = e.clientX; ly = e.clientY;
  });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  const clock = new THREE.Clock();
  const tick = () => {
    const dt = Math.min(0.1, clock.getDelta());
    const speed = (keys.has('ShiftLeft') ? 6 : 2.6) * dt;
    const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    /* yaw 0 looks down -z, which is where the house is: adding PI here turned the camera
       around to face empty space and every capture of this page came back black */
    camera.position.x += -Math.sin(yaw) * fwd * speed + Math.cos(yaw) * str * speed;
    camera.position.z += -Math.cos(yaw) * fwd * speed - Math.sin(yaw) * str * speed;
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, 0);
    if (st && st.update) { try { st.update(dt); } catch (e) {} }
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  };
  status('');
  document.getElementById('edLoading').style.display = 'none';
  const M = THREE.DefaultLoadingManager;
  M.onProgress = null; M.onError = null; M.onLoad = null;
  tick();
}

main().catch((e) => { status('failed: ' + (e && e.message)); console.error(e); });
