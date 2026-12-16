import { mountCredits, CREDITS } from './credits.js';
import { mountOverlay } from './perf-budget.js';
import * as THREE from 'three';
import { buildScene } from './scene/index.js';
import { preloadHospital } from './scene/hospital-tevy.js';
import { MenuUI } from './ui.js';
import { MenuAudio } from './audio.js';

/* ---------- renderer / scene ---------- */
/* preserveDrawingBuffer only for offline capture (?cap=1); it costs a copy per frame
   and nothing in the shipped build should pay for it */
const CAPTURE = typeof location !== 'undefined' && /(?:\?|&)cap=1/.test(location.search);
/* MEASURED in a browser with no WebGL context (in-app WebViews and GPU-blocklisted
   devices give none): this constructor threw at module top, nothing else ran, and the page
   sat on the boot card for ever with no words on it - which is exactly what "the game does
   not open at all" looks like from the outside. It now says what is wrong. */
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
} catch (e) {
  const el = document.getElementById('boot');
  if (el) {
    el.style.opacity = '1';
    el.innerHTML = '<div class="err">This browser cannot run the game\'s 3D.<br>Open it in Chrome.</div>';
  }
  throw e;
}
/* a dark clear colour from the very first frame: the white flash he saw was the canvas
   clearing before anything had been drawn */
renderer.setClearColor(0x04060a, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
/* MEASURED 3:10: ACES filmic at 1.2 exposure is what collapses every dark surface in this
   house. The colour space is already right - three 0.187, GLTFLoader marks baseColorTexture
   sRGB, outputColorSpace is sRGB - so this was never a colour-space fault. ACES crushes the
   shadows by design: a dark leather albedo around 0.08 comes out near 0.02, which is the
   4-out-of-255 the armchair measures. Neutral (Khronos PBR neutral) keeps shadows and
   saturation where ACES flattens them, which is what a dim interior needs. */
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 6.0;
/* the house sets its own exposure later from window.__baseExposure, which is why changing the
   values here did nothing: measured 3:23, three different exposure numbers produced the same
   frame. This is the one that actually lands. */
if (typeof window !== 'undefined') { window.__baseExposure = 4.0; window.__playExp = 4.0; }
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04060a);
scene.fog = new THREE.FogExp2(0x080d15, 0.042);
scene.add(new THREE.Mesh(
  new THREE.SphereGeometry(180, 24, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x02040a) }, bot: { value: new THREE.Color(0x18293a) } },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying float h; void main(){ float t = smoothstep(-0.05, 0.55, h); gl_FragColor = vec4(mix(bot, top, t), 1.0); }',
  })
));

const skyMesh = scene.children.find((o) => o.isMesh && o.geometry && o.geometry.type === 'SphereGeometry');
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.08, 300);
/* The torch and the first-person hands both hang off the camera. three.js only collects
   what it walks from the scene root, so a light or mesh parented to a camera that is not
   in the graph is never drawn: that is why the torch lit nothing and the hands were
   missing in the built chapter while both looked fine in the capture page. */
scene.add(camera);

function resize() {
  const vw = window.innerWidth, vh = window.innerHeight;
  /* Landscape by design. He opened it in Firefox on a phone held upright and the doorway
     beat came back as a narrow vertical slot with the fridge cut off at the right edge -
     because the camera was asked to fit a portrait aspect, not because the shot changed.
     A portrait window now gets the picture letterboxed to 16:9 instead: the frame is the
     frame, and the bars are black. */
  let w = vw, h = vh;
  if (vh > vw) { w = vw; h = Math.round(vw * 9 / 16); }
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  const el = renderer.domElement;
  el.style.position = 'fixed';
  el.style.left = '0px';
  el.style.top = Math.round((vh - h) / 2) + 'px';
  el.style.width = w + 'px';
  el.style.height = h + 'px';
  if (st && st.setSize) st.setSize(w, h);
}
window.addEventListener('resize', resize);

/* ---------- state ---------- */
const audio = new MenuAudio();
/* THE UNLOCK, registered at boot and not inside the audio load. It used to live in the
   init().then(), so on a weak connection - the menu music is a 1.3 MB ogg - a player who
   tapped Play before that promise resolved never registered a gesture at all, the
   AudioContext stayed suspended and every line was silent while the engine reported it
   was playing. It is registered here, it fires on the first touch and on every touch
   until the context is running, and it primes the cut's own audio element inside the
   gesture so Firefox Android will let it play later. */
function unlockAudio() {
  lastUnlockAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  /* The context has to be created INSIDE the gesture on a browser that enforces the
     autoplay policy: a context made before the first touch starts suspended and a
     resume() from outside a gesture is ignored. So the very first tap builds it here,
     synchronously, and resumes it in the same task. */
  try {
    if (audio && !audio.ctx && audio.init) {
      audio.init(window.MUSIC_B64 || null, { noMusic: !window.MUSIC_B64 && !window.MUSIC_URL });
    }
  } catch (e) {}
  try {
    if (audio && audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
    else if (audio && audio.resume) audio.resume();
  } catch (e) {}
  try { if (st && st.primeCutAudio) st.primeCutAudio(); } catch (e) {}
}
['pointerdown', 'touchstart', 'click', 'keydown'].forEach((ev) => {
  window.addEventListener(ev, unlockAudio, { capture: true, passive: true });
});
let st = null;
let mode = 'menu';                 // menu | cut | play
let settings = { fov: 62, brightness: 100, quality: 2, shadows: 1, lang: 'en', subs: 1, sens: 1, invertY: 0, display: 0 };
/* Device preset: the phone this is being measured on is a Redmi 10C - Adreno 610,
   720p, 3 GB. On that chip the pixels are the cost, so the build starts with
   shadows off, the lowest texture step and the render scale below 1, and the
   adaptive scale is allowed to climb back up if the frame time has room. */
/* Build flag only. Every build sets it, so it cannot decide quality on its own: the
   device does, below, and a build on a strong machine now gets the strong preset. */

/* ---------- what device is this, actually ----------
   LOWEND is a build flag: every build sets it, so on its own it cannot tell his phone
   from a desktop. This reads what the device reports - the GL renderer string, the core
   count, the memory hint - and sorts it into three tiers. The tiers change things that
   cost: how many trees exist, how much resolution is drawn, whether the menu draws every
   frame, and whether shadows are on at all. It is shown in Settings so the difference
   between a weak device and a strong one is visible rather than a claim. */
function detectDevice() {
  let gpu = '', maxTex = 0, soft = false;
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
  } catch (e) {}
  soft = /swiftshader|llvmpipe|software|basic render|mesa offscreen/i.test(gpu);
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 2;
  let tier = 1;
  if (soft || cores <= 4 || mem <= 2 || maxTex < 8192) tier = 0;
  if (!soft && cores >= 8 && mem >= 6 && maxTex >= 8192) tier = 2;
  const label = tier === 0 ? 'weak' : tier === 1 ? 'normal' : 'strong';
  return { tier, label, gpu: gpu.slice(0, 64), cores, mem, soft, maxTex };
}
const DEVICE = detectDevice();
if (typeof window !== 'undefined') { window.DEVICE = DEVICE; window.DEVICE_TIER = DEVICE.tier; }
/* The build used to force the low preset on every device, so the quality setting and the
   device check were both overridden before the first frame and the game rendered at the
   floor everywhere. Now the flag says "this is the mobile build" and the measured device
   tier decides: weak keeps the low path, normal and strong get shadows and a full
   resolution scale. Settings still lets anyone pin it by hand. */
const LOWEND = (typeof window !== 'undefined' && !!window.LOWEND) && DEVICE.tier === 0;

/* Mobile is the primary target now. The low preset is the default on a phone:
   no shadows, the lowest quality step, and a render scale that starts below 1. */
if (LOWEND) { settings.shadows = 0; settings.quality = 0; renderer.shadowMap.enabled = false; }

const menuCam = { pos: new THREE.Vector3(1.6, 1.62, 7.2), look: new THREE.Vector3(0.2, 1.45, -2.6), t: 0 };
const play = { pos: new THREE.Vector3(0, 0, 3.0), yaw: Math.PI, speed: 0, camYaw: 0, camPitch: 0.05, runBlend: 0 };
if (typeof window !== 'undefined') window.__play = play;
const camPos = new THREE.Vector3(0, 2, 6.6);
const camLook = new THREE.Vector3(0, 1.28, 3);
const keys = new Set();
let pointerLocked = false;
const tmpV = new THREE.Vector3();
let vaultPress = 0;   /* timestamp of the last vault press, read as an edge */
const touch = { moveId: null, lookId: null, ox: 0, oy: 0, dx: 0, dz: 0, lx: 0, ly: 0, run: false };

/* ---------- loading screen (boot + the wait after Play) ---------- */
const bootEl = document.getElementById('boot');
const bootFill = document.getElementById('bootFill');
const bootLabel = document.getElementById('bootLabel');
let playLoading = false, playFrames = 0, playLoadT0 = 0;

/* ---- the ring -------------------------------------------------------------
   One circle that fills as the app loads, and resolves into the menu instead of
   just stopping at 100 percent. The same ring is reused for the chapter load on
   the Play press, so the two waits look like one thing. */
const RING_LEN = 2 * Math.PI * 88;
const ringEl = () => document.getElementById('ring');
const ringFillEl = () => document.getElementById('ringFill');
const ringPctEl = () => document.getElementById('ringPct');
function ringSet(f) {
  const p = Math.max(0, Math.min(1, f || 0));
  const fill = ringFillEl();
  if (fill) fill.style.strokeDashoffset = String(RING_LEN * (1 - p));
  const pct = ringPctEl();
  if (pct) pct.textContent = String(Math.round(p * 100));
}
function ringReset() {
  const r = ringEl();
  if (r) r.classList.remove('done');
  ringSet(0);
}
/* NO LIGHTNING. The loading screen used to end on a thunder flash over a rain overlay.
   He wants the weather gone - not dimmed, gone - so the strike, the flash element and the
   rain layers are all removed rather than switched off. The card simply fades. */

function ringResolve() {
  const r = ringEl();
  if (!r) return;
  const pct = ringPctEl();
  if (pct) pct.textContent = '';
  r.classList.add('done');
}

function bootProgress(f, label) {
  ringSet(f);
  if (bootFill) bootFill.style.width = Math.round(Math.max(0, Math.min(1, f || 0)) * 100) + '%';
  if (bootLabel && label) bootLabel.textContent = label;
}
/* ---- loading marks ----
   A cold start was seen blocking the main thread for 49 seconds between pressing Play
   and the first frame of the cut. Guessing at that cost is how it gets worse, so every
   step of the play path now stamps itself: window.__loadMarks holds name and elapsed ms
   since the Play press, in order, and the same list is in the console. */
const loadMarks = [];
function loadMark(name) {
  const t = (typeof performance !== 'undefined' ? performance.now() : 0);
  loadMarks.push({ name: String(name), at: +(t - (loadMark.t0 || t)).toFixed(0), ms: +t.toFixed(0) });
  if (typeof window !== 'undefined') window.__loadMarks = loadMarks;
  /* the loading line says what is actually happening, taken from the same marks that
     measure it, so the player is not reading flavour text while nothing appears */
  try {
    const lbl = document.getElementById('bootLabel');
    if (lbl && /play-pressed|loader up|preload|warm|hold|cut/.test(String(name))) {
      lbl.textContent = String(name)
        .replace('play-pressed', 'the house')
        .replace('loader up', 'the house')
        .replace(/before hospital preload.*/, 'the house')
        .replace('warm: begin', 'compiling materials')
        .replace('warm: shaders compiled', 'uploading textures')
        .replace(/warm: \d+ textures uploaded/, 'ready')
        .replace('after the 380 ms hold', 'ready')
        .replace('cut: startCutscene called', 'starting');
    }
  } catch (e) {}
  try { console.log('[load] ' + name + ' +' + loadMarks[loadMarks.length - 1].at + 'ms'); } catch (e) {}
  return t;
}
function loadMarkReset() { loadMarks.length = 0; loadMark.t0 = loadMark('play-pressed'); }

/* A promise that cannot hold the game hostage. He measured the real thing: warm begin
   +35.7 s, shaders +81.4 s, textures +81.8 s, then nothing for 200 s with the page still
   at 61 fps. That is an await that never settles, not a slow machine. compileAsync polls
   the driver for shader completion and on a software renderer it can simply never report
   ready, so it gets a ceiling and the game starts without it. */
function withDeadline(p, ms, name) {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => {
      if (done) return;
      done = true;
      if (typeof window !== 'undefined') { window.__dlHit = (window.__dlHit || []).concat(name + '@' + ms); }
      loadMark('deadline: ' + name);
      resolve('timeout');
    }, ms);
    Promise.resolve(p).then((v) => { if (done) return; done = true; clearTimeout(t); resolve(v); },
                            (e) => { if (done) return; done = true; clearTimeout(t); resolve('error'); });
  });
}
/* the whole play path gets a ceiling too: whatever single step stalls, he ends up in the
   game instead of on a card that says ready for three minutes */
let playWatchdog = null;

function playLoadStart() {
  if (!bootEl) return;
  playLoading = true; playFrames = 0; playLoadT0 = performance.now();
  if (typeof window !== 'undefined') { window.__plStart = (window.__plStart || 0) + 1; window.__plTrace = ['start']; }
  if (bootFill) bootFill.style.width = '0%';
  if (bootLabel) { bootLabel.textContent = 'loading the house'; bootLabel.style.opacity = '1'; bootLabel.style.display = 'block'; }
  /* MEASURED 2:28: 1.5 s after the Play press the card was class "gone", opacity 0, so
     the whole load ran on a black screen - which is exactly what he described as a hang.
     The boot card is now forced visible for the length of the play load, above the fade
     sheet, with the sweeping bar the .indet class gives it. */
  /* the warm-up line ("BUILDING THE HOUSE - A FEW SECONDS") belongs to the menu wait, not to
     this card: in the frame at 2:54 it sat under the card's own label and the two said
     different things about the same wait. It is created AFTER the press, so hiding it here
     was not enough - see warmNote(false) in startPlay. */
  try { if (warmNoteEl) { warmNoteEl.style.opacity = '0'; warmNoteEl.style.display = 'none'; } } catch (e) {}
  bootEl.classList.add('indet');
  bootEl.classList.remove('gone');
  bootEl.style.opacity = '1';
  bootEl.style.pointerEvents = 'auto';
  /* MEASURED 3:00 at 844x390: #boot computed opacity 1, label and seconds in the DOM, and the
     screen showed only the warm note. The WebGL canvas paints above z-index 40, so the card
     was behind the black canvas the whole time - which is also why earlier captures of the
     same code came out pure black. The card goes above the canvas and above the warm note. */
  bootEl.style.zIndex = '90';
  /* MEASURED 2:45: the card was up (class indet, inline opacity 1) and the frame was pure
     black anyway, because the boot sequence had already set #bootInner to opacity 0 when it
     finished. The outer sheet is not the thing that shows the bar and the words. */
  { const bi = document.getElementById('bootInner'); if (bi) { bi.style.opacity = '1'; bi.style.display = 'flex'; } }
  /* a real, moving readout: seconds since the press, next to the words. He asked for
     something on screen that shows it is working, not a still card. */
  let pct = document.getElementById('bootPct');
  if (!pct) {
    pct = document.createElement('div');
    pct.id = 'bootPct';
    pct.style.cssText = 'margin-top:10px;font-size:9.5px;letter-spacing:.3em;text-transform:uppercase;color:#8b7f6d;font-variant-numeric:tabular-nums';
    (document.getElementById('bootInner') || document.body).appendChild(pct);
  }
  pct.style.display = 'block';
  pct.textContent = '0s';
  if (playPctTimer) clearInterval(playPctTimer);
  playPctTimer = setInterval(() => {
    const el = document.getElementById('bootPct');
    if (!el) return;
    const s2 = Math.floor((performance.now() - playLoadT0) / 1000);
    el.textContent = s2 + 's';
  }, 250);
  /* NO FORCED PLAY, EVER. MEASURED on the live host at 70 s cold: the old watchdog
     abandoned the build at 45 s, dropped into play with the house still half built, and the
     screen was black with a subtitle on it - a slow start turned into a broken one, which is
     worse than the wait it was meant to cure. The card now stays up for as long as the
     build takes, says honestly what it is waiting on, and play begins only when the scene
     is actually ready. A slow load is survivable; a black screen is not. */
  const armWatchdog = (delayMs) => {
    if (playWatchdog) clearTimeout(playWatchdog);
    playWatchdog = setTimeout(() => {
      if (mode !== 'loading') return;
      const stuck = (window.__loadMarks || []).map((m) => m.name).join(' > ');
      window.__wdStuck = stuck;
      window.__wdWaited = +(((window.__wdWaited || 0) + delayMs / 1000)).toFixed(0);
      const last = (stuck ? stuck.split(' > ').pop() : 'unknown step').replace(/^warm: /, '').replace(/^deadline: /, '');
      console.warn('[play] still loading after ' + window.__wdWaited + 's, holding the card. last step: ' + last);
      loadMark('watchdog: held at ' + last);
      /* the card keeps counting and now names the step, so a long wait is legible on the
         screen instead of looking like a hang */
      try {
        if (bootLabel) bootLabel.textContent = 'still loading \u00b7 ' + last.replace(/[-_]/g, ' ');
        if (bootEl) { bootEl.classList.remove('gone'); bootEl.style.opacity = '1'; bootEl.style.zIndex = '90'; }
      } catch (e) {}
      armWatchdog(15000);
    }, delayMs);
  };
  window.__wdWaited = 0;
  armWatchdog(45000);
}
let playPctTimer = null;
function playLoadDone() {
  if (!playLoading) return;
  playLoading = false;
  if (playWatchdog) { clearTimeout(playWatchdog); playWatchdog = null; }
  if (playPctTimer) { clearInterval(playPctTimer); playPctTimer = null; }
  { const pct = document.getElementById('bootPct'); if (pct) pct.style.display = 'none'; }
  if (typeof window !== 'undefined') { window.__plDone = (window.__plDone || 0) + 1; }
  if (bootEl) { bootEl.classList.remove('indet'); bootEl.classList.add('gone'); bootEl.style.opacity = '0'; bootEl.style.pointerEvents = 'none'; }
  /* the progress line lives outside the ring and stayed on screen over the first shot of
     the cut, naming the hospital over a house frame. It goes with the loader. */
  if (bootLabel) { bootLabel.style.opacity = '0'; bootLabel.style.display = 'none'; }
}


/* ---------- apply settings ---------- */
const apply = {
  camera() {
    camera.fov = settings.fov;
    camera.updateProjectionMatrix();
  },
  exposure() {
    renderer.toneMappingExposure = (settings.brightness / 100) * 1.28;
  if (typeof window !== 'undefined' && window.__playExp) renderer.toneMappingExposure = window.__playExp;
  },
  autoQ(v) {
    autoQuality = !!v;
    /* turning it back on hands the pixel ratio back to the adaptive scale */
    if (autoQuality) { try { applyResScale(); } catch (e) {} }
  },
  quality(q) {
    if (st && st.setQuality) st.setQuality(q);
    /* the pixel ratio is owned by the adaptive scale, which multiplies by the quality
       step: setting it directly here was overwritten within two seconds */
    applyResScale();
    if (st) {
      const size = [512, 1024, 2048][q] || 1024;
      scene.traverse((o) => {
        if (o.isLight && o.shadow && o.shadow.map) {
          o.shadow.map.dispose();
          o.shadow.map = null;
          o.shadow.mapSize.set(size, size);
        }
      });
    }
  },
  shadows() {
    if (st && st.setShadows) st.setShadows(settings.shadows);
    renderer.shadowMap.enabled = !!settings.shadows;
    scene.traverse((o) => { if (o.isMesh && o.material) o.material.needsUpdate = true; });
  },
  fps(v) {
    const el = document.getElementById('fps');
    if (el) el.classList.toggle('gone', !v);
    /* THE SAME SWITCH ALSO SHOWS THE COST. The fps line alone cannot answer "why is it
       slow": it has no draw calls, triangles or pixel ratio, and the ?perf=1 overlay that
       does is a URL flag the phone app cannot pass. Turning the frame counter on in
       Settings now mounts the budget overlay too, so his phone reports the numbers we
       keep having to infer. */
    try {
      if (v && !window.__perfOverlay && typeof mountOverlay === 'function') window.__perfOverlay = mountOverlay(renderer);
      if (window.__perfOverlay && window.__perfOverlay.style) window.__perfOverlay.style.display = v ? '' : 'none';
    } catch (e) {}
  },
  lang() {
    document.documentElement.lang = settings.lang;
  },
  subtitles() {
    const el = document.getElementById('subtitleLine');
    if (!el) return;
    /* the values are the strings off/small/big and bottom/middle/top, so a truthiness
       test kept 'off' on: subtitles could not be turned off at all */
    const v = settings.subs;
    const off = (v === 'off' || v === 0 || v === false || v === '0');
    el.style.opacity = off ? '0' : '0.92';
    el.style.fontSize = (v === 'big' || v === 2) ? '22px' : '15px';
    const p = settings.subpos;
    if (p === 'top' || p === 2) { el.style.top = '12vh'; el.style.bottom = 'auto'; }
    else if (p === 'middle' || p === 1) { el.style.top = '46vh'; el.style.bottom = 'auto'; }
    else { el.style.top = 'auto'; el.style.bottom = '9vh'; }
  },
  look() {
    /* sensitivity and invert are consumed by the play-mode camera below */
  },
  display(v) {
    if (v === 1) {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  },
};

/* ---------- chapter swap ----------
   One page, one renderer. The house runs its six lines, then the screen goes
   black, the house is torn down, the hospital is built in its place and we fade
   up on the corridor. Both chapters are in the bundle, so nothing is fetched. */
let swapping = false;
async function swapChapter(kind, title) {
  if (swapping) return false;
  swapping = true;
  const fade = document.getElementById('fade');
  const card = document.getElementById('chapCard');
  if (fade) fade.classList.add('on');
  /* THE PREVIOUS CHAPTER'S TITLE COMES DOWN FIRST. It lingered for 3.2 s after the last
     swap and sat on top of the progress card, so the first seconds of the hospital fetch
     were the ROAD's title over black with the bar hidden behind it. */
  if (card) card.classList.remove('on');
  /* THE WAIT IS SHOWN. It used to be a black screen with the previous chapter's objective
     still sitting in the corner for the length of the fetch - 12 s locally, 25 to 40 s on
     his phone for the 67 MB hospital. He called that the game lagging or breaking. The same
     ring and bar as the first load come back, driven by real bytes: sizes.json gives the
     total for the part being loaded and the resource timings give what has actually
     arrived since the swap started. Nothing here is invented. */
  const swapStart = (typeof performance !== 'undefined' ? performance.now() : 0);
  const swapLabel = kind === 'hospital2' ? 'the hospital' : (kind === 'road' ? 'the road' : 'the next part');
  const swapPrefixes = kind === 'hospital2'
    ? ['assets/hosp2/', 'assets/vm/', 'assets/hosp/']
    : ['assets/'];
  let swapTotal = 0, swapTimer = null;
  try { objHide(); } catch (e) {}
  try {
    /* THE CARD HAS TO SIT ABOVE THE FADE. #fade is z 120 and the chapter card z 121, the
       boot card is z 90, so a swap card behind a black fade sheet is a black screen - which
       is what the frame showed while the DOM said the card was visible. */
    if (bootEl) { bootEl.classList.remove('gone', 'indet'); bootEl.style.opacity = '1'; bootEl.style.display = 'flex'; bootEl.style.zIndex = '130'; bootEl.style.pointerEvents = 'none'; }
    /* the label is hidden after the first load, so the swap card has to bring it back or
       the bar moves with no words under it */
    if (bootLabel) { bootLabel.style.display = 'block'; bootLabel.style.opacity = '1'; }
    /* AND THE INNER COLUMN. The boot sequence left #bootInner at opacity 0, so the card was
       a near-black rectangle with its title, ring and bar all invisible - the frame proved
       it while the DOM said "visible". */
    { const bi = document.getElementById('bootInner'); if (bi) { bi.style.opacity = '1'; bi.style.display = 'flex'; } }
    /* the line under EMMA is the build's own chapter line and it kept saying "the house"
       while the bar loaded the hospital */
    { const sub = document.getElementById('bootSub'); if (sub) sub.textContent = 'chapter one \u00b7 ' + swapLabel; }
    ringReset();
    bootProgress(0, 'loading ' + swapLabel);
    fetch('./sizes.json').then((r) => r.json()).then((j) => {
      const files = (j && j.files) || {};
      let sum = 0;
      for (const k of Object.keys(files)) if (swapPrefixes.some((pf) => k.indexOf(pf) === 0)) sum += files[k];
      swapTotal = sum;
    }).catch(() => {});
    swapTimer = setInterval(() => {
      let got = 0;
      try {
        const res = performance.getEntriesByType('resource');
        for (const e of res) {
          if (e.startTime < swapStart) continue;
          const u = e.name || '';
          if (!swapPrefixes.some((pf) => u.indexOf(pf) >= 0)) continue;
          got += e.transferSize || e.encodedBodySize || 0;
        }
      } catch (e2) {}
      const f = swapTotal > 0 ? Math.min(0.98, got / swapTotal) : 0;
      bootProgress(f, 'loading ' + swapLabel);
    }, 250);
  } catch (e) {}
  await new Promise((r) => setTimeout(r, 1200));
  /* the burned hospital is lit only by the torch: no haze in it */
  if (scene.fog) scene.fog.density = kind === 'hospital2' ? 0.0 : 0.042;
  try {
    /* the old room's loops must die with the room: the radio hiss had its gain frozen
       at whatever it was when the swap happened, so it played forever in the hospital */
    if (audio) { if (audio.stopStatic) audio.stopStatic(); }
    if (st && st.dispose) st.dispose();
    for (let i = scene.children.length - 1; i >= 0; i--) scene.remove(scene.children[i]);
    /* the wipe above takes the camera with it, and the camera carries the torch and the
       hands: without it back in the graph the new chapter renders with no beam and no
       first-person arms */
    scene.add(camera);
    const next = await buildScene(scene, { renderer, camera, audio, kind, deferProps: !/[?&]nodefer/.test(location.search) });
    st = next;
    /* the road hands over to the hospital when she reaches the doors */
    /* the road ends at the wall, on the card: the hospital is what is behind it */
    /* THE HOSPITAL IS INSIDE CHAPTER ONE. He listed chapter one as the story from the
       start through the girl talking to her mother, then getting to the hospital, the
       hospital events and the hospital missions. So the road hands over to the hospital,
       and only the hospital ends the chapter on the card. */
    if (st.onChapterEnd) st.onChapterEnd(kind === 'road' ? () => swapChapter('hospital2', 'chapter one \u00b7 the hospital') : () => endPartOne());
    st.showPlayer(true);
    const sp = st.playSpawn;
    play.pos.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    play.yaw = sp.yaw || 0;
    play.camYaw = sp.yaw || 0;
    play.camPitch = sp.pitch || 0;
    play.speed = 0; play.runBlend = 0;
    camPos.set(sp.camPos[0], sp.camPos[1], sp.camPos[2]);
    camLook.set(sp.camLook[0], sp.camLook[1], sp.camLook[2]);
    if (window.__menu) window.__menu.st = st;
    /* the bar finishes only when the scene is actually up, then the card clears and the
       chapter title goes over a scene that has arrived rather than over one still loading */
    if (swapTimer) { clearInterval(swapTimer); swapTimer = null; }
    bootProgress(1, '');
    ringResolve();
    await new Promise((r) => setTimeout(r, 260));
    try { if (bootEl) { bootEl.classList.add('gone'); bootEl.style.opacity = '0'; bootEl.style.zIndex = ''; } } catch (e) {}
    if (card && title) card.textContent = title;
    if (card) card.classList.add('on');
    await new Promise((r) => setTimeout(r, 900));
    if (fade) fade.classList.remove('on');
    setTimeout(() => { if (card) card.classList.remove('on'); }, 3200);
    console.log('[chapter] now', st.id, 'children', scene.children.length);
    swapping = false;
    return true;
  } catch (e) {
    console.error('CHAPTER SWAP FAILED', e);
    window.__chapterError = String((e && e.stack) || e);
    ctxDead = true;
    ctxCard(true, 'this part would not load');
    if (fade) fade.classList.remove('on');
    swapping = false;
    return false;
  }
}

/* ---------- opening cutscene ----------
   Play starts the five-minute cut over the house, then hands straight over to chapter
   one. The last shot of the cut ends on the first-person spawn camera, so the hand-off
   is a change of control, not a cut: no fade, no card, no frame in between. A tap or a
   key drops out of it into gameplay at any point. */
let cutOn = false, cutSkipArmed = false, cutHintEl = null;
function cutHint(show, label) {
  /* once a tap has been spent on the sound prompt, the label is the skip label for good:
     the 1500 ms call must not put "tap for sound" back on a line that already skipped */
  const act = (/sound/i.test(label || '') && !cutSoundConsumed) ? 'sound' : 'skip';
  if (cutHintEl) cutHintEl.dataset.act = act;
  if (!cutHintEl) {
    cutHintEl = document.createElement('div');
    cutHintEl.id = 'cutSkip';
    cutHintEl.textContent = 'tap to skip';
    cutHintEl.style.cssText = 'position:fixed;left:12px;bottom:14px;text-align:left;z-index:63;font:600 10px/1 system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:rgba(232,224,210,.42);opacity:0;transition:opacity .8s ease;padding:10px 8px;cursor:pointer;touch-action:manipulation';
    /* the line says "tap to skip", so tapping the line itself has to work: it used to be
       pointer-events:none and relied on the window listener, and QA tapped it and nothing
       happened. It now takes the tap and ends the cut directly. */
    cutHintEl.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (mode !== 'cut' || !cutSkipArmed) return;
      /* the same line is used for two different things - unlocking sound and skipping
         the film - and tapping it for sound was ending the cutscene. It only skips when
         it is actually the skip prompt. */
      if (cutHintEl.dataset.act === 'sound') {
        /* unconditional: the tap is consumed and the line relabels even if the audio
           context never comes up, so a phone where sound cannot unlock does not leave a
           button that reads "tap for sound" and skips the opening */
        cutSoundConsumed = true;
        try { unlockAudio(); } catch (err) {}
        cutHint(true, 'tap to skip');
        return;
      }
      endCut();
    }, { passive: false });
    document.body.appendChild(cutHintEl);
  }
  if (label) cutHintEl.textContent = label;
  cutHintEl.style.opacity = show ? '1' : '0';
}
function beginCut() {
  /* a chapter with no cutscene (the hospital) has nothing to play first: without this
     the loader stayed up for ever, because startPlay does not touch mode and the play
     step only runs in 'play'. Same fix covers replaying from the menu after the swap. */
  if (!st || !st.startCutscene) { mode = 'play'; playLoadDone(); startPlay(); return; }
  mode = 'cut';
  /* armed from the first frame, not after the hint appears: QA tapped in the opening
     seconds and nothing happened, and a skip that only works once the line is drawn is a
     skip that fails for exactly the impatient player it exists for */
  cutOn = true; cutSkipArmed = true; cutSkipTapAt = 0; cutSoundConsumed = false;
  cutStartedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (CAPTURE) window.__cutStart = (window.__cutStart || 0) + 1;
  playLoadDone();
  st.showPlayer(false);
  if (st.ownsSky && skyMesh) skyMesh.visible = false;
  ['hint', 'footer', 'audioHint', 'playHint'].forEach((id) => { const el = document.getElementById(id); if (el) el.classList.add('gone'); });
  const sl = document.getElementById('subtitleLine');
  if (sl) { sl.textContent = ''; sl.style.opacity = '0'; }
  if (audio && audio.stopMusic) audio.stopMusic(0.6);
  /* the cut opens on a small running figure, no words: he does not want the title card */
  const mark = document.getElementById('cutMark');
  if (mark) {
    mark.style.opacity = '0.85';
    setTimeout(() => { mark.style.opacity = '0'; }, 2600);
  }
  loadMark('cut: startCutscene called');
  try {
    st.startCutscene();
    loadMark('cut: startCutscene returned');
  } catch (e) {
    /* beginCut sets mode to 'cut' first, so a throw in here left the player sitting in a
       cutscene that had never started: no picture, no way forward, and nothing in the
       console because the promise chain swallowed it. Record it and go to play instead. */
    if (typeof window !== 'undefined') window.__cutErr = String((e && e.stack) || e);
    console.error('[cut] startCutscene threw', e);
    loadMark('cut: startCutscene THREW');
    mode = 'play'; cutOn = false; startPlay();
  }
  setTimeout(() => {
    if (!cutOn) return;
    cutSkipArmed = true;
    /* if the context is still asleep, say the one thing that fixes it - and only then.
       A film that is silent for a reason the player cannot see is the failure we are
       fixing; a line telling him to tap is the fallback, not the design. */
    const asleep = audio && audio.ctx && audio.ctx.state === 'suspended';
    cutHint(true, asleep ? 'tap for sound' : undefined);
    /* no sound at all is a different film: say so on the skip line instead of letting him
       sit through five silent minutes wondering if the phone is broken */
    if (st.cutSilent && st.cutSilent()) cutHint(true, 'no sound \u00b7 tap to skip');
  }, 1500);
}
function endCut() {
  if (!cutOn) return;
  cutOn = false; cutSkipArmed = false;
  cutHint(false);
  if (st && st.stopCutscene) st.stopCutscene();
  mode = 'play';
  startPlay();
}
function cutCamera(dt) {
  if (st.ownsExposure && st.setBrightness) st.setBrightness(settings.brightness / 100);
  else renderer.toneMappingExposure = (settings.brightness / 100) * (st.exposure ? st.exposure.play : 1.28) * 0.72;
  if (typeof window !== 'undefined' && window.__playExp) renderer.toneMappingExposure = window.__playExp;
  camera.fov = settings ? settings.fov : 72;
  camera.updateProjectionMatrix();
  const r = st.cutTick(dt);
  if (CAPTURE) window.__cutDbg = { t: r && r.t, shot: r && r.shot, mode };
  if (r && r.done) endCut();
}
/* Skip is deliberate, not accidental. Measured on the built bundle: one synthetic
   pointerdown anywhere dropped the cut to play at t=2.5 s, and the player landed in a
   still room with the mother standing at the sink - which is exactly what he reported
   ("no cutscene happens at all"). So one tap now only arms the skip and says so; the
   second tap inside 1.6 s ends the film. Taps in the first 700 ms are ignored entirely,
   because the finger that pressed Play is still on the glass. */
let cutSkipTapAt = 0, cutStartedAt = 0, cutSoundConsumed = false;
let lastUnlockAt = -1e9;
function cutSkipTap(e) {
  if (mode !== 'cut' || !cutSkipArmed) return;
  /* the gesture that unlocks audio is not a skip: it used to arm the two-tap skip and a
     second tap on the same prompt ended the film */
  if (typeof performance !== 'undefined' && performance.now() - lastUnlockAt < 600) return;
  const t = e && e.target;
  if (t && t.closest && t.closest('#audioHint')) return;
  const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (now - cutStartedAt < 700) return;
  if (now - cutSkipTapAt < 1600) { endCut(); return; }
  cutSkipTapAt = now;
  cutHint(true, 'tap again to skip');
}
/* the anywhere-two-tap skip is gone: the visible line is the only pointer route, so a
   tap meant for sound can never arm it */
/* a tap that is not on the skip line can no longer end the film. It used to arm a
   two-tap skip from anywhere, which is how a tap meant for sound ended the cutscene. */
window.addEventListener('pointerdown', (e) => { if (e && e.target && e.target.id === 'cutSkip') return; unlockAudio(); }, true);
window.addEventListener('keydown', (e) => { cutSkipTap(e); }, true);

function startPlay() {
        if (audio && audio.stopMusic) audio.stopMusic(0.4);
        /* no shadow map in gameplay: it was rendering a 1024 depth pass every frame */
        renderer.shadowMap.enabled = false;
        st.showPlayer(true);
        if (st.ownsSky && skyMesh) skyMesh.visible = false;
        ['audioHint', 'subtitleLine'].forEach((id) => { const el = document.getElementById(id); if (el) { el.classList.add('gone'); el.style.opacity = '0'; } });
        const sp = st.playSpawn;
        if (sp.pitch !== undefined) { play.camYaw = sp.yaw || 0; play.camPitch = sp.pitch || 0; }
        play.pos.set(sp.pos[0], sp.pos[1], sp.pos[2]);
        play.yaw = sp.yaw;
        /* CONTINUE HAS TO LAND AFTER THE SPAWN, NOT BEFORE IT. Measured 5:35: clicking
           Continue from the main menu put her at the spawn (-0.5, -4.6) and not at the
           saved (-2.5, -9.4), because play() sets the spawn after the menu applies the
           save. The save is applied here, once the spawn has been written. */
        if (typeof window !== 'undefined' && window.__emmaPendingLoad) {
          window.__emmaPendingLoad = false;
          const r = applySave();
          if (typeof window !== 'undefined') window.__continueResult = r;
        }
        camPos.set(sp.camPos[0], sp.camPos[1], sp.camPos[2]);
        camLook.set(sp.camLook[0], sp.camLook[1], sp.camLook[2]);
        /* a touchscreen is the platform this ships to first: set the flag before play so
           every prompt names a gesture instead of a key */
        if ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) document.body.classList.add('touch');
        if (window.__FORCE_TOUCH) document.body.classList.add('touch');
        document.body.classList.add('playing');   /* the torch button lives on screen in play */
        /* the menu list has to come off the screen when play starts: in the hospital-only
           boot the class was added but nothing hid the list, so PLAY/SETTINGS/QUIT sat over
           the corridor. Hide it here, where play actually begins. */
        {
          const uiEl = document.getElementById('ui');
          if (uiEl) { uiEl.style.opacity = '0'; uiEl.style.pointerEvents = 'none'; }
        }
        /* MEASURED 3:07: the warm line was still on screen during play, printed through the
           torch pill, because it is created by the warm-up after the press. It is the menu's
           line and play is not the menu. */
        try { if (warmNoteEl) { warmNoteEl.style.opacity = '0'; warmNoteEl.style.display = 'none'; } } catch (e) {}
        /* the chapter's furniture starts loading the moment he actually plays */
        /* ?nofurn=1 is a diagnostic, never shipped: the furniture load is the biggest
           allocation at the moment play starts, so being able to take it out of the
           sequence is how the renderer kill gets attributed instead of guessed at. */
        if (!/[?&]nofurn=1/.test(location.search)) {
          try { if (st && st.loadFurniture) st.loadFurniture(); } catch (e) { console.warn('furniture', e); }
        } else { loadMark('furniture load skipped (diagnostic)'); }
        torchBtnSync();
        /* Capture hook: start play with the torch already in her hand, before the first
           frame. The compositor capture misses state changes made after load, so the only
           reliable way to photograph the hands under the beam is to be in that state from
           the beginning. Never set by the shipped page. */
        if (/[?&]torch=1/.test(location.search) && st.takeTorch && st.hasTorch && !st.hasTorch()) {
          st.takeTorch(); if (st.setTorch) st.setTorch(true); if (st.setHands) st.setHands(true); torchBtnSync();
        }
        /* the prompt is driven by reach, not by a timer: it used to sit on screen from
           four metres away and do nothing when tapped. playCamera sets it every frame. */
        const hint = document.getElementById('playHint');
        if (hint) hint.classList.remove('show');
        renderer.domElement.addEventListener('click', lockPointer);
        /* He reported a white screen after the loading screen. Whatever fails there, he
           must not be looking at white: the canvas and the page are painted the game's own
           background colour, and if no play frame arrives in nine seconds a card says so
           with a reload on it instead of leaving him on a blank screen. */
        try { renderer.domElement.style.background = '#04060a'; document.body.style.background = '#04060a'; } catch (e) {}
        /* The house owns its own render call, so counting our own renderer.render here
           would never fire and the card would come up over a game that is drawing fine.
           three's own frame counter advances whichever code path renders. */
        const f0 = renderer.info.render.frame;
        const t0 = performance.now();
        /* The card must never accuse a phone that is simply slow. It waits a full minute
           with no frame at all before appearing, it watches for frames the whole time so
           a slow load is never interrupted, and if frames start arriving after it is up it
           takes itself away. Nine seconds was a false accusation on a Redmi. */
        const wd = setInterval(() => {
          if (mode !== 'play') { clearInterval(wd); return; }
          if (renderer.info.render.frame > f0) {
            clearInterval(wd);
            if (cardShown) { try { ctxCard(false); } catch (e) {} cardShown = false; }
            return;
          }
          if (performance.now() - t0 > 60000) {
            clearInterval(wd); cardShown = true;
            try { ctxCard(true, 'it is taking a long time - tap to reload'); } catch (e) {}
          }
        }, 2000);
    
}

/* ---- warm the pipeline before he presses play ----
   Measured on this build: the press compiled 51 shader programs in one 3.2 s block and the
   cut's first frame then took another 1.3 s on top. Warming behind the loading screen only
   moved that cost into a longer loader (the loader went from 5 s to 17 s in the same
   measurement), so the warm now runs at boot while he is reading the menu, and the press
   finds the programs already built. Yields use setTimeout rather than rAF: the batch loop
   must not inherit the frame cadence of a slow device. */
let warmPromise = null, warmNoteEl = null;
let sceneReady = null;
/* The compile blocks the main thread for seconds, and a frozen menu does not look like
   loading - it looks like a broken game, and he closes the tab. So the page says what it
   is doing BEFORE the block starts: the line is drawn, two frames are allowed to pass so
   it is actually painted, and only then does the compile run behind it. Bilingual,
   because the game's own labels are. */
function warmNote(show) {
  if (typeof document === 'undefined') return;
  if (!warmNoteEl) {
    warmNoteEl = document.createElement('div');
    warmNoteEl.id = 'warmNote';
    /* NO ARABIC IN THIS GAME. The parent: "nothing in this game should be rendering
       Arabic". This line drew an Arabic string under the English one during the play
       load, on top of the subtitle. English only. */
    warmNoteEl.innerHTML = '<span>building the house \u00b7 a few seconds</span>';
    /* MEASURED 2:57 at 844x390: at bottom:64px this line printed straight through the
       menu's own tagline ("The lamp was still on when she came back."). On a 390 px tall
       phone there is no bottom band left, so it goes to the top. */
    warmNoteEl.style.cssText = 'position:fixed;left:0;right:0;top:16px;z-index:70;text-align:center;pointer-events:none;'
      + 'font:600 12px/1.9 system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:rgba(232,224,210,.62);'
      + 'opacity:0;transition:opacity .35s ease';
    warmNoteEl.querySelectorAll('span').forEach((el, i) => { el.style.display = 'block'; });
    /* the Arabic line was taken out of this note and the lookup was not: .ar is null, so
       the warm-up threw on its first frame and the whole texture upload was skipped. */
    const arLine = warmNoteEl.querySelector('.ar');
    if (arLine) arLine.style.cssText = 'display:block;font-size:14px;letter-spacing:0;text-transform:none;direction:rtl;opacity:.85';
    document.body.appendChild(warmNoteEl);
  }
  warmNoteEl.style.opacity = show ? '1' : '0';
}
function warmPipeline() {
  if (typeof window !== 'undefined' && window.__warmDone) return Promise.resolve();
  if (warmPromise) return warmPromise;
  warmPromise = (async () => {
    try {
      warmNote(true);
      /* let it paint before the thread goes away */
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const pc = camera.position.clone ? camera.position.clone() : null;
      camera.position.set(camPos.x, camPos.y, camPos.z);
      camera.lookAt(camLook.x, camLook.y, camLook.z);
      camera.updateMatrixWorld(true);
      loadMark('warm: begin');
      if (renderer.compileAsync) { await withDeadline(renderer.compileAsync(scene, camera), 25000, 'warm compileAsync'); }
      else { renderer.compile(scene, camera); }
      loadMark('warm: shaders compiled');
      if (pc) camera.position.copy(pc);
      const seen = new Set();
      const list = [];
      scene.traverse((o) => {
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : null;
        if (!mats) return;
        for (const m of mats) {
          for (const k in m) {
            const v = m[k];
            if (v && v.isTexture && !seen.has(v.uuid)) { seen.add(v.uuid); list.push(v); }
          }
        }
      });
      let i = 0;
      while (i < list.length) {
        const end = Math.min(i + 8, list.length);
        for (; i < end; i++) { try { renderer.initTexture(list[i]); } catch (e) {} }
        /* a timer yields to the event loop but does not guarantee a presented frame; an
           animation frame does, which is the whole point of yielding here */
        await new Promise((r) => requestAnimationFrame(r));
      }
      loadMark('warm: ' + list.length + ' textures uploaded');
      if (typeof window !== 'undefined') window.__warmDone = true;
      warmNote(false);
    } catch (e) {
      if (typeof window !== 'undefined') window.__warmErr = String((e && e.message) || e);
      console.warn('[load] warm-up failed', e);
      loadMark('warm: FAILED');
      warmNote(false);
    }
  })();
  return warmPromise;
}

/* ---------- boot ---------- */
/* ============ THE MENU OPENS BEFORE THE HOUSE EXISTS ============
   The menu used to wait for buildScene() to finish: models, then shader compiling, then
   texture uploads, all on the main thread before the first menu pixel. Measured with
   PerformanceObserver longtask, the last two were single tasks of 4.6 s and 13.5 s,
   long enough to raise Chrome's "Page Unresponsive" dialog, which is the hang he hit.
   The menu is now the UI plus one still picture of the house, drawn before any of the
   scene exists; the scene is built when he presses PLAY, behind the loading card that
   already exists for exactly that wait. */
let ui = null;
let bootPromise = null;
function ensureUI() {
  if (ui) return ui;
  ui = new MenuUI({
    audio,
    apply,
    onPlay: async () => {
      /* 'loading', not 'play': with 'play' the first-person step and the chapter-one beats
         run behind the loading screen, so the first line and its subtitle were already
         spent before the cutscene started */
      mode = 'loading';
      loadMarkReset();
      playLoadStart();
      /* the menu used to stay on screen under the loading note, so the press looked like
         nothing happened. It comes off the moment Play is pressed and the loader card is
         the only thing on the screen until the game is ready. */
      {
        const uiEl = document.getElementById('ui');
        if (uiEl) { uiEl.style.transition = 'opacity .18s ease'; uiEl.style.opacity = '0'; uiEl.style.pointerEvents = 'none'; }
        const ms2 = document.getElementById('menuStill');
        if (ms2) ms2.classList.remove('on');
        const sh = document.getElementById('menuStillShade');
        if (sh) sh.style.opacity = '0';
      }
      loadMark('loader up');
      /* MEASURED 3:02: the card's DOM state was right (opacity 1, z 90, label, seconds) and the
         pixels were black, because the start sequence never gave the compositor a chance to
         commit a frame. Two animation frames before any heavy work is the cheapest place to
         hand one back. */
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      loadMark('card presented');
      /* THE HOUSE IS BUILT HERE, ON THE PRESS, behind this card. It used to be built at
         page load, before the menu could appear, in two tasks long enough to raise the
         browser's "Page Unresponsive" dialog. */
      const _ms = document.getElementById('menuStill');
      if (_ms) _ms.classList.remove('on');
      try { await (sceneReady || bootScene()); }
      catch (e) {
        /* a build that threw used to fall through to play, which is a black screen with the
           controls live. One retry, and if that fails too the card stays up and says so. */
        console.warn('[play] the house failed to build', e);
        loadMark('house build failed');
        try { await bootScene(); }
        catch (e2) {
          console.error('[play] the house failed to build twice', e2);
          loadMark('house build failed twice');
          try { if (bootLabel) bootLabel.textContent = 'the house did not build'; } catch (_) {}
          return;
        }
      }
      /* capture-only: ?fast=1 skips the second-half preload so a harness can reach play
         in seconds instead of waiting a minute for the chapter files */
      if (/[?&]fast=1/.test(location.search)) { mode = 'play'; playLoadDone(); startPlay(); return; }
      /* He reported a freeze after pressing Play and then a white screen. Both were this:
         the hospital preload ran on the main thread before the first play frame. The game
         now starts first and the preload runs afterwards, a few seconds into play, so the
         first thing he sees is the room and not a frozen loading bar. If it has not
         finished when chapter two begins, the swap loads it itself. */
      /* NOTHING IS FETCHED WHILE HE IS PLAYING. The after-play queue was flushing 1.2 s
         into play, which on his phone showed up as a download starting inside the game -
         the thing he called broken. The queue is drained here, behind the card, before the
         first frame; the cost goes back into the load and out of the play. */
      try { if (window.__flushAfterPlay) window.__flushAfterPlay(); } catch (e) {}
      /* NOT on a phone. He showed us the renderer being killed: "webview renderer died
         (crashed=false)", which is the OS taking memory back, not a crash. Staging a whole
         second chapter behind a live house is the biggest allocation in the app, so on the
         low path nothing is preloaded: chapter two is loaded when he walks into it, with
         the loading card up, after the house has been torn down. Everything after this
         block - the wait, the ward/skip hook and the opening cut - runs exactly as before. */
      loadMark('before hospital preload');
      if (!(typeof window !== 'undefined' && window.LOWEND)) {
        try {
          await preloadHospital(renderer, (f, name) => {
            window.__pre = { f: +(+f).toFixed(3), name: String(name || '') };
            bootProgress(f, 'the hospital \u00b7 ' + String(name || '').replace(/-/g, ' '));
          });
          window.__preDone = true;
        } catch (e) {
          console.warn('[load] hospital preload failed', e && e.message);
        }
      }
      loadMark('after hospital preload (skipped on the low path)');
      /* belt and braces: if the menu prebuild had not finished the furniture, the press
         waits for it here with the card up and the count on it. It returns at once when the
         build already finished it, which is the normal case. */
      if (st && st.loadFurniture) {
        try { await withDeadline(st.loadFurniture(), 180000, 'furniture'); } catch (e) { console.warn('[play] furniture failed', e); }
        loadMark('house furnished');
      }
      /* the pipeline was warmed at boot, while he was reading the menu; this only waits
         for it if it has not finished yet */
      if (!/[?&]nowarm=1/.test(location.search)) { try { await warmPipeline(); } catch (e) {} }
      /* ===== COMPILE THE LATE OBJECTS, BEHIND THE CARD =====
         The stall he described happens AFTER the bar finishes, and this is why: the house
         compiles at boot with the menu camera, but the furniture, the props, the monster
         and the arms are added afterwards, so their programs compile on the first frame
         they are actually drawn - 100 to 400 ms of it, in play, in front of him. Compiling
         the finished scene here moves that cost into the wait that already exists. */
      try {
        loadMark('compile: late objects');
        if (renderer.compileAsync) { await withDeadline(renderer.compileAsync(scene, camera), 20000, 'play compileAsync'); }
        else { renderer.compile(scene, camera); }
        loadMark('compile: late objects done');
      } catch (e) { console.warn('[play] late compile failed', e && e.message); }
      /* no lightning strike on the Play press: he never asked for it, and it turned the
         first second of play into a flat white frame. The menu's own strike at boot stays. */
      /* the 380 ms hold fired 19 s late on a software renderer because the thread was busy;
         frames are the honest unit here */
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      loadMark('after the hold');
      /* capture hook: ?ward=1 skips the opening cut and goes straight to first person,
         so a single frame of the chapter can be taken without waiting for the cut */
      if (/[?&](ward|skip|capture)=1/.test(location.search)) { mode = 'play'; startPlay(); window.__ward = true; return; }
      /* ============ NO CUTSCENE. NO MOTHER. ============
         He approved cutting her completely and opening on the player in the house with no
         cutscene at all. Five seconds of black first, so the load never looks like a hang,
         then it fades up on the room. The black is the #fade sheet at full opacity, held
         for five seconds and released over 1.6 s. */
      try {
        mode = 'play';
        startPlay();
        {
          const fadeEl = document.getElementById('fade');
          if (fadeEl) {
            fadeEl.style.transition = 'none';
            fadeEl.style.opacity = '1';
            /* five seconds of black was a deliberate beat, and he has now told us what a
               long black actually reads as: a hang. The house is built before the press,
               so there is nothing left to hide behind a black sheet. */
            setTimeout(() => {
              fadeEl.style.transition = 'opacity 0.9s ease';
              fadeEl.style.opacity = '0';
            }, 250);
          }
        }
        loadMark('play, no cutscene');
      } catch (e) {
        if (typeof window !== 'undefined') window.__playErr = String((e && e.stack) || e);
        console.error('[play] beginCut threw', e);
        loadMark('beginCut THREW');
        mode = 'play'; startPlay();
      }
    },
    onQuit: () => {},
  });
  settings = ui.settings;
  /* the UI owns settings and hands them back on init, so the device preset is
     applied here, after that handover, not on the defaults above */
  if (LOWEND) { settings.shadows = 0; settings.quality = 0; }
  ui.applyAll(true);
  { const fe = document.getElementById('fps'); if (fe) fe.classList.toggle('gone', !settings.fps); }
  /* THE CARD DRAWS OVER THE MENU. Seen on every load: the splash (EMMA / CHAPTER ONE) sat on
     top of the menu (EMMA / CHAPTER ONE) for the first seconds, two titles stacked. The menu
     is the thing he should see; the card is only for a wait. It goes away as soon as the
     menu exists and comes back only when Play is pressed. */
  /* this ships to a phone first: "ARROWS TO MOVE - ENTER TO SELECT" is a lie on a touchscreen */
  try {
    const touch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 || window.__FORCE_TOUCH;
    if (touch) { const h = document.getElementById('hint'); if (h) h.textContent = 'TAP TO CHOOSE'; }
  } catch (e) {}
  if (bootEl && mode === 'menu') {
    bootEl.classList.remove('indet');
    bootEl.classList.add('gone');
    bootEl.style.opacity = '0';
    bootEl.style.pointerEvents = 'none';
  }
  return ui;
}

function bootScene() {
  if (bootPromise) return bootPromise;
  /* PLAY DOES NOT START UNTIL THE HOUSE IS FINISHED. Measured 2:52 in a real Chrome with no
     GPU: play began 6.4 s after the press and the label still read "furniture 2 of 8" a
     minute later, so he walked into a house that was still being furnished. The furniture
     used to be deferred to the press. It is now built during the menu, while he is reading
     the title, so the press has nothing left to wait for and nothing pops in around him. */
  bootPromise = buildScene(scene, { renderer, camera, audio, deferProps: false, progress: (f, label) => bootProgress(f, label) }).then(async (state) => {
  st = state;
  st.showPlayer(false);

  const ui = ensureUI();
  ui.applyAll(true);
  /* warm while he reads the menu, not after he presses play */
  if (!/[?&]nowarm=1/.test(location.search)) setTimeout(() => { try { warmPipeline(); } catch (e) {} }, 1200);
  /* he is measuring this build himself: the frame counter is on from the first frame */
  /* the frame counter is off by default: it reads as debug furniture on screen. It is
     still in Settings for anyone who wants to measure, and he can turn it on in a tap. */
  { const fe = document.getElementById('fps'); if (fe) fe.classList.toggle('gone', !settings.fps); }
  /* debug hook: the audio graph, so a harness can ask what is actually running */
  window.__audio = audio;
  /* dev only: ?perf=1 mounts the budget readout. It turns red the moment draw calls,
     triangles, frame time or pixel ratio pass the Redmi 10C budget, so a regression like
     the zone switch quietly stopping shows up on screen instead of in a measurement I
     forget to take. */
  if (/[?&]perf=1/.test(location.search)) {
    try { window.__perfOverlay = mountOverlay(renderer); } catch (e) { console.warn('[perf] overlay', e && e.message); }
  }
  window.__menu = { ui, st, audio: () => audio, scene: () => scene, get mode() { return mode; }, backToMenu, stats: () => (st && st.stats ? st.stats() : null), audit: () => audio.audit(), info: () => ({ res: +resScale.toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }), bg: () => bgPaused };
  /* the house hands over to the road, and the road ends on the card */
  if (st && st.onChapterEnd) st.onChapterEnd(() => swapChapter('road', 'chapter one \u00b7 the road'));
  window.__chapter = { go: swapChapter, get busy() { return swapping; } };
  /* ---- hospital-only test build -------------------------------------------
     A build marked SCENE_KIND=hospital* boots straight into the ward corridor:
     no menu walk, no house, no cutscene, no travel. He asked for a hospital on
     his phone to judge, not the whole game around it. */
  if (typeof window !== 'undefined' && /^hospital/.test(String(window.SCENE_KIND || ''))) {
    /* the menu can finish setting itself up after the swap and put the mode back, so
       the play state is forced again on a short timer instead of being assumed */
    const forcePlay = () => {
      try {
        if (st && st.id === 'hospital' && mode !== 'play') { mode = 'play'; playLoadDone(); startPlay(); }
      } catch (e) { console.warn('hospital-only forcePlay failed', e); }
    };
    /* PATIENT, AND IT SAYS SO WHEN IT GIVES UP. The old version made three attempts 800 ms
       apart and each one could bounce off swapChapter's "a swap is already running" guard,
       because the first scene is still building when this timer fires. It then did nothing
       and logged nothing: the build booted to play with no hospital and no error. Now it
       waits for the guard to clear, keeps trying, and logs when it stops. */
    const boot = async (tries) => {
      try {
        if (!(st && st.id === 'hospital')) {
          if (swapping) {
            if (tries > 1) return setTimeout(() => boot(tries - 1), 700);
            console.warn('[hospital boot] another swap never cleared; giving up');
            return;
          }
          const ok = await swapChapter('hospital2', 'chapter one \u00b7 the hospital');
          if (!ok) {
            if (tries > 1) return setTimeout(() => boot(tries - 1), 700);
            console.warn('[hospital boot] swap refused ' + tries + ' times; giving up');
            return;
          }
          console.log('[hospital boot] hospital is up');
        }
        forcePlay();
        setTimeout(forcePlay, 300);
        setTimeout(forcePlay, 1000);
        setTimeout(forcePlay, 2200);
      } catch (e) { console.warn('hospital-only boot failed', e); }
    };
    setTimeout(() => boot(40), 400);
  }
  wirePause();
  /* capture hook: the offline renderer needs to resume the walk mid-shot */
  window.__cap = { play, camPos, camLook };
  /* capture hook: one synchronous render + toDataURL, for offline screenshots */
  window.__three = { renderer, scene, camera, THREE };
  /* capture-only hook for stills of the opening cut; the shipped page never sets ?cap=1 */
  if (CAPTURE) window.__cut = { seek: (t) => (st && st.cutSeek ? st.cutSeek(t) : null), get on() { return cutOn; } };

  /* No music until we have a track worth hearing, and no prompt inviting the player
     to press for sound. The UI ticks stay, so the volume sliders are not dead. */
  audio.init(window.MUSIC_B64 || null, { noMusic: !window.MUSIC_B64 && !window.MUSIC_URL }).then(() => {
    audio.setVolume('master', ui.settings.master / 100);
    audio.setVolume('sfx', ui.settings.sfx / 100);
    window.__menu.audioReady = true;
    /* The theme belongs to the menu, not only to coming back to it: it used to start
       only from backToMenu, so the first thing he saw was silent. Try now, and if the
       browser blocks autoplay, the first touch or tap starts it. */
    if (!window.NO_MUSIC) {
      audio.startMusic();
      const kick = () => {
        audio.resume();
        if (mode === 'menu' && !audio.playing) audio.startMusic();
      };
      window.addEventListener('pointerdown', kick, { once: true, capture: true });
      window.addEventListener('keydown', kick, { once: true, capture: true });
    }
    /* the gesture unlock has to happen for the cut's own audio too, and it has to happen
       whether or not there is menu music: this build sets NO_MUSIC, so the block above
       never ran and nothing was ever unlocked inside a user gesture. On Firefox Android
       a play() called outside a gesture is refused outright, which is why he got the
       "no sound" line. Priming the cut's audio element on the first touch fixes that. */
    const kickCut = () => { try { if (st && st.primeCutAudio) st.primeCutAudio(); } catch (e) {} };
    window.addEventListener('pointerdown', kickCut, { once: true, capture: true });
    window.addEventListener('keydown', kickCut, { once: true, capture: true });
  });

  /* the loading screen stays in the page: Play reuses it for the wait to the first frame.
     When the first stage finishes the screen strikes and the menu is there in the dark. */
  bootProgress(1, 'ready');
  /* the card and the menu carry the same title in different places, and the card fades
     over 0.55 s: for half a second you see EMMA twice, one at the top and one at the
     bottom left. The card's own content goes the moment the strike lands, under the
     light, so the swap happens in the flash. */
  {
    const bi = document.getElementById('bootInner');
    if (bi) { bi.style.transition = 'opacity .18s linear'; bi.style.opacity = '0'; }
  }
  await new Promise((r) => setTimeout(r, 620));
  /* THE MENU FREEZE. The first frame after the card came down compiled every material in
     the scene on the main thread, which on a phone is a stall of a second or more with a
     menu already on screen - it looks exactly like the game hanging. The work is the same
     work, so it is done here, with the card still up and a line saying what it is doing.
     Measured in the harness: a 6.5 s block that used to land on a live menu now lands
     before the menu is ever shown. */
  const boot = document.getElementById('boot');
  try {
    bootProgress(1, 'building the house \u00b7 compiling materials');
    await new Promise((r) => setTimeout(r, 120));
    /* ONE SYNCHRONOUS CALL BUILT EVERY SHADER PROGRAM: 4.6 s in the menu, measured. It is
       on the press now, and compileAsync yields between programs so the card keeps
       painting instead of freezing. */
    if (renderer.compileAsync) { await withDeadline(renderer.compileAsync(scene, camera), 25000, 'play compileAsync'); }
    else { renderer.compile(scene, camera); }
    renderer.render(scene, camera);
    /* and the textures, here, with the card still up: uploading them on the press is what
       made the press cost 3.2 s, and uploading them after the card came down froze a live
       menu instead. Every texture in the scene goes up now, so both of those are gone. */
    {
      /* AND THIS LOOP WAS 13.5 s IN ONE TASK: every texture in the scene uploaded in a
         single unbroken pass. Same work, six at a time, with a yield between batches. */
      const seen = new Set();
      const texList = [];
      scene.traverse((o) => {
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : null;
        if (!mats) return;
        for (const m of mats) {
          for (const k in m) {
            const v = m[k];
            if (v && v.isTexture && !seen.has(v.uuid)) { seen.add(v.uuid); texList.push(v); }
          }
        }
      });
      if (typeof window !== 'undefined') window.__warm = { phase: 'textures', done: 0, total: texList.length };
      let ti = 0;
      while (ti < texList.length) {
        const end = Math.min(ti + 6, texList.length);
        for (; ti < end; ti++) { try { renderer.initTexture(texList[ti]); } catch (e) {} }
        if (typeof window !== 'undefined' && window.__warm) window.__warm.done = ti;
        await new Promise((r) => setTimeout(r, 0));
      }
      if (typeof window !== 'undefined') { window.__warmDone = true; window.__warmTex = texList.length; }
    }
  } catch (e) { console.warn('[boot] warm-up skipped', e && e.message); }
  /* MEASURED 2:41: this line runs when the boot build finishes, and with the build moved
     into the menu it can finish AFTER the Play press - which hid the loading card in the
     middle of the load. The card belongs to the play load once that has started. */
  if (boot && !playLoading) boot.classList.add('gone');
  animate();
}).catch((e) => {
  console.error('MENU BUILD FAILED', e);
  const boot = document.getElementById('boot');
  if (boot) boot.innerHTML = '<div class="err">Failed to start: ' + String((e && e.message) || e) + '</div>';
  window.__menuError = String((e && e.stack) || e);
  });
  return bootPromise;
}

/* THE FIRST PICTURE IS THERE BEFORE ANY MODEL IS PARSED. The UI is built from markup and
   settings alone; the backdrop is one image already on disk. */
(function openMenuAtOnce() {
  try { ensureUI(); } catch (e) { console.error('[menu] UI failed to build', e); }
  /* THE HOUSE IS BUILT WHILE HE IS READING THE MENU. It used to be built on the Play
     press, behind a black sheet, and that black ran 45-50 s on a weak machine - which is
     indistinguishable from a hang. The menu is up and he is looking at it; that is free
     time. The build starts a moment after the menu paints, and Play waits on the same
     promise instead of starting a second one. */
  if (!sceneReady) {
    setTimeout(() => {
      try {
        sceneReady = bootScene().then(() => {
          if (typeof window !== 'undefined') window.__prebuilt = true;
          /* AND THE SHADER/TEXTURE WARM RUNS HERE TOO. Measured 2:34: pressing Play after
             25 s on the menu still took 44 s, because the warm pipeline was only started
             on the press. It is the slowest single step in the load and it does not need
             the player to have pressed anything. */
          try { warmPipeline().catch(() => {}); } catch (e) {}
        }).catch((e) => { console.warn('[menu] prebuild failed', e && e.message); return null; });
      } catch (e) { sceneReady = Promise.resolve(null); }
    }, 2200);
  }
  if (!document.getElementById('rotate')) {
    const r = document.createElement('div');
    r.id = 'rotate';
    r.innerHTML = '<div class="ri"></div><div class="rt">Turn your phone sideways</div>'
      + '<div class="rs">EMMA plays in landscape.</div>';
    document.body.appendChild(r);
  }
  const img = document.getElementById('menuStill');
  if (img) {
    img.src = 'assets/menu-still.jpg'; img.classList.add('on');
    if (!document.getElementById('menuStillShade')) {
      const sh = document.createElement('div');
      sh.id = 'menuStillShade';
      document.body.appendChild(sh);
    }
  }
  const b = document.getElementById('boot');
  if (b && !playLoading) { b.classList.remove('indet'); b.classList.add('gone'); }
})();

/* the gear in the top corner was a div with no handler on it at all: tapping it did
   nothing because nothing was ever attached. Pointer events, not click, because on the
   phone a tap on a fixed element over the canvas never becomes a click if the canvas
   takes the pointer first. */
{
  const gear = document.getElementById('gearBtn');
  if (gear) {
    const open = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      /* in play the gear opens the pause card, which already carries Settings - opening
         the menu's settings panel over a running game left a panel with no way back */
      if (mode === 'play' || mode === 'cut') { togglePause(true); return; }
      if (window.__menu && window.__menu.ui) { window.__menu.ui.openSettings(); }
    };
    gear.addEventListener('pointerdown', open, { passive: false });
    gear.addEventListener('touchstart', open, { passive: false });
    gear.addEventListener('click', open);
  }
}

/* ---------- the hint: a button that only appears when she is actually lost ----------
   Not a timer from chapter start: a player who is reading the room and moving is not
   stuck, and a player who stands still is not stuck either, she may be listening. The
   measure is distance walked without getting closer to what she is meant to reach: at
   least 12 m travelled while the distance to the target has not fallen by 2 m, held for
   45 s. Standing still never triggers it, and walking the right way always cancels it. */
const hintBtn = (() => {
  const b = document.createElement('div');
  b.id = 'hintBtn';
  b.textContent = 'HINT';
  b.style.cssText = 'position:fixed;left:18px;bottom:96px;z-index:62;display:none;align-items:center;' +
    'justify-content:center;width:74px;height:52px;border-radius:26px;background:rgba(255,210,26,.14);' +
    'border:1px solid rgba(255,210,26,.45);color:#ffe07a;font:700 12px/1 system-ui,sans-serif;' +
    'letter-spacing:.10em;user-select:none;touch-action:none';
  document.body.appendChild(b);
  return b;
})();
let hintTimer = 0, hintTravel = 0, hintBest = Infinity, hintCool = 0, hintShown = false;
function hintReset() { hintTimer = 0; hintTravel = 0; hintBest = Infinity; }
function hintTick(dt, stRef, pos) {
  if (hintCool > 0) hintCool -= dt;
  if (!stRef || !stRef.hintTarget) { hintBtn.style.display = 'none'; hintShown = false; return; }
  const tg = stRef.hintTarget();
  if (!tg) { hintBtn.style.display = 'none'; hintShown = false; return; }
  const d = Math.hypot(pos.x - tg.x, pos.z - tg.z);
  if (d < hintBest - 2) { hintBest = d; hintReset(); }
  hintTravel += (pos.speed || 0) * dt;
  hintTimer += dt;
  const stuck = hintTimer >= 45 && hintTravel >= 12;
  const want = stuck && hintCool <= 0;
  if (want !== hintShown) {
    hintShown = want;
    hintBtn.style.display = want ? 'flex' : 'none';
  }
}
if (hintBtn) {
  const fire = (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (!st || !st.hint) return;
    try { st.hint(); } catch (err) {}
    hintBtn.style.display = 'none';
    hintShown = false;
    hintCool = 30;
    hintReset();
  };
  hintBtn.addEventListener('pointerdown', fire, { passive: false });
  hintBtn.addEventListener('touchstart', fire, { passive: false });
  hintBtn.addEventListener('click', fire);
  if (typeof window !== 'undefined') window.__hintForce = () => { hintTimer = 99; hintTravel = 99; hintBest = 0; hintTick(0.016, st, { x: 0, z: 0, speed: 0 }); };
}

/* ---------- the objectives: what she is meant to be doing ----------
   A short list in the corner, not a quest log. The chapter owns the words through
   objectives() (or objective() for a single line); this only draws them, so the story
   cannot drift from what the screen says. A finished line is struck through. */
const objPanel = (() => {
  const d = document.createElement('div');
  d.id = 'objPanel';
  /* He asked for the mission display in the top left, and it was sitting bottom centre
     on top of the subtitle line. Top left, left aligned, and out of the subtitle's way. */
  d.style.cssText = 'position:fixed;left:12px;top:12px;bottom:auto;transform:none;z-index:61;display:none;max-width:52%;text-align:left;' +
    'font:500 11px/1.45 system-ui,sans-serif;color:#eae4d6;text-shadow:0 1px 4px rgba(0,0,0,.9);' +
    'letter-spacing:.02em;user-select:none;pointer-events:none;transition:opacity .5s';
  document.body.appendChild(d);
  return d;
})();
let objSig = '', objAt = 0;
function objHide() { objPanel.style.display = 'none'; objSig = ''; }
function objTick(stRef, now) {
  let list = null;
  try { if (stRef && stRef.objectives) list = stRef.objectives(); } catch (e) { list = null; }
  if (!list) {
    let one = '';
    try { if (stRef && stRef.objective) one = stRef.objective(); } catch (e) { one = ''; }
    list = one ? [{ text: one, done: false }] : [];
  }
  if (!list.length) { objHide(); return; }
  const sig = list.map((o) => (o.done ? '1' : '0') + o.text).join('|');
  if (sig !== objSig) { objSig = sig; objAt = now; }
  objPanel.textContent = '';
  list.forEach((o) => {
    const row = document.createElement('div');
    row.style.cssText = 'margin:0 0 3px;' + (o.done ? 'opacity:.4;text-decoration:line-through' : 'opacity:1');
    const mark = document.createElement('span');
    mark.textContent = o.done ? '\u2713 ' : '\u00b7 ';
    mark.style.color = '#ffd21a';
    row.appendChild(mark);
    row.appendChild(document.createTextNode(o.text));
    objPanel.appendChild(row);
  });
  objPanel.style.display = 'block';
  const age = now - objAt;
  objPanel.style.opacity = age < 1.2 ? String(Math.min(1, 0.25 + age / 1.2)) : '1';
}

let torchLitOnce = false, torchWasOff = false;
function lockPointer() {
  if (renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
}
let hadPointerLock = false;
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
  /* Escape in a browser is consumed by the pointer lock, so the keydown never arrives:
     losing the lock is the real signal that he wants out */
  if (pointerLocked) hadPointerLock = true;
  else if (hadPointerLock && mode === 'play' && !paused && !CAPTURE) { hadPointerLock = false; togglePause(true); }
});

let paused = false;
let ending = false;
/* the end of part one: fade, then a card. Input stops the moment it starts, so nobody
   walks away from the house while the screen is going black. */
function endPartOne() {
  if (ending) return;
  ending = true;
  keys.clear(); touch.dx = 0; touch.dz = 0;
  const fade = document.getElementById('fade');
  if (fade) fade.classList.add('on');
  if (document.pointerLockElement) document.exitPointerLock();
  setTimeout(() => {
    const card = document.getElementById('endCard');
    /* the card says where the chapter actually ended: it used to say "the house" and fire
       at the end of the road, which was the wrong place for both */
    const line = document.getElementById('endLine');
    if (line) line.textContent = 'end of chapter one';
    const sub = document.getElementById('endSub');
    if (sub) sub.textContent = 'the hospital';
    if (card) card.classList.remove('gone');
    const btn = document.getElementById('endBtn');
    if (btn && !btn._wired) {
      btn._wired = true;
      btn.addEventListener('click', () => {
        if (card) card.classList.add('gone');
        if (fade) fade.classList.remove('on');
        /* the credits come between the ending card and the menu. They are one config
           object in credits.js, so a wording change is one edit and nothing else. */
        try { mountCredits(); } catch (e) { console.warn('[credits]', e && e.message); }
        ending = false;
      });
    }
  }, 1500);
}
window.__endPartOne = endPartOne;
function togglePause(on) {
  paused = !!on;
  const p = document.getElementById('pause');
  if (p) p.classList.toggle('gone', !paused);
  if (paused) {
    const stEl = document.getElementById('pauseStatus');
    if (stEl) stEl.textContent = '';
    keys.clear();
    objHide();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
function wirePause() {
  const p = document.getElementById('pause');
  if (!p) return;
  p.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    const a = b.dataset.p;
    if (a === 'resume') togglePause(false);
    else if (a === 'settings') { togglePause(false); if (window.__menu && window.__menu.ui) window.__menu.ui.openSettings(); }
    else if (a === 'save') { doSave(b); }
    else if (a === 'load') { doLoad(b); }
    else if (a === 'exit') { togglePause(false); backToMenu(); }
    else if (a === 'quit') { try { if (window.AndroidQuit) window.AndroidQuit(); else window.close(); } catch (err) {} }
  });
}
/* save and load. It stores where she is, which way she is facing and whether the torch
   is in her hand. It does not store the chapter's spoken lines, so loading does not replay
   or restore the story - the card says so rather than pretending. */
function flash(btn, text) {
  /* a button label that reverts in under two seconds is not feedback he can catch on a
     phone: the line under the buttons stays until the card is closed */
  const el = document.getElementById('pauseStatus');
  if (el) el.textContent = text;
  if (!btn) return;
  const o = btn.textContent;
  btn.textContent = text;
  clearTimeout(btn._ft);
  btn._ft = setTimeout(() => { btn.textContent = o; }, 1700);
}
/* the main menu's Continue and New game call these before play() starts */
function applySave() {
  let raw = null;
  try { raw = localStorage.getItem('emma.save.v1'); } catch (e) { return 'no save'; }
  if (!raw) return 'no save';
  try {
    const d = JSON.parse(raw);
    const p = st && st.raw && st.raw.player;
    if (p) { p.x = d.x; p.z = d.z; }
    play.camYaw = d.yaw; play.camPitch = d.pitch;
    if (d.torch && st.takeTorch && !(st.hasTorch && st.hasTorch())) {
      st.takeTorch(); if (st.setTorch) st.setTorch(true); if (st.setHands) st.setHands(true);
      torchBtnSync();
    }
    return 'loaded';
  } catch (e) { return 'load failed'; }
}
if (typeof window !== 'undefined') {
  window.__emmaContinue = () => applySave();
  window.__emmaNewGame = () => { try { localStorage.removeItem('emma.save.v1'); } catch (e) {} };
}
function doSave(btn) {
  try {
    const p = st && st.raw && st.raw.player;
    const data = { x: p ? p.x : 0, z: p ? p.z : 0, yaw: play.camYaw, pitch: play.camPitch,
      torch: !!(st.hasTorch && st.hasTorch()), at: Date.now() };
    localStorage.setItem('emma.save.v1', JSON.stringify(data));
    flash(btn, 'Saved: position and torch');
  } catch (e) { flash(btn, 'Save failed'); }
}
function doLoad(btn) {
  let raw = null;
  try { raw = localStorage.getItem('emma.save.v1'); } catch (e) {}
  if (!raw) { flash(btn, 'No save yet'); return; }
  try {
    const d = JSON.parse(raw);
    const p = st && st.raw && st.raw.player;
    if (p) { p.x = d.x; p.z = d.z; }
    play.camYaw = d.yaw; play.camPitch = d.pitch;
    if (d.torch && st.takeTorch && !(st.hasTorch && st.hasTorch())) {
      st.takeTorch(); if (st.setTorch) st.setTorch(true); if (st.setHands) st.setHands(true);
      torchBtnSync();
    }
    flash(btn, 'Loaded: position and torch');
  } catch (e) { flash(btn, 'Load failed'); }
}

/* subtitles for spoken lines: the audio carries the words, this puts them on screen */
function say(text, secs) {
  const el = document.getElementById('subtitleLine');
  if (!el || !settings) return;
  const sv = settings.subs;
  if (sv === 'off' || sv === 0 || sv === false || sv === '0') return;
  el.textContent = text;
  el.classList.remove('gone');
  el.style.opacity = '0.92';
  clearTimeout(say._t);
  say._t = setTimeout(() => { el.style.opacity = '0'; }, (secs || 2.5) * 1000);
}
window.__say = say;

function backToMenu() {
  if (cutOn) { cutOn = false; cutSkipArmed = false; cutHint(false); if (st && st.stopCutscene) st.stopCutscene(); }
  mode = 'menu';
  document.body.classList.remove('playing');
  if (audio && audio.stopStatic) audio.stopStatic();
  audio.resume();
  if (!window.NO_MUSIC) audio.startMusic();
  st.showPlayer(false);
  if (st.ownsSky && skyMesh) skyMesh.visible = true;
  if (document.pointerLockElement) document.exitPointerLock();
  document.body.classList.remove('touch');
  document.getElementById('ui').classList.remove('gone');
  ['hint', 'footer', 'audioHint'].forEach((id) => { const el = document.getElementById(id); if (el) el.classList.remove('gone'); });
  document.getElementById('playHint').classList.remove('show');
  objHide();
  { const sl = document.getElementById('subtitleLine'); if (sl) sl.style.opacity = ''; }
  if (window.__menu && window.__menu.ui) {
    window.__menu.ui.screen = 'menu';
    window.__menu.ui.renderMenu();
  }
}

/* ---------- input for play mode ---------- */
/* DESKTOP INPUT IS OFF UNLESS IT IS ASKED FOR. The shipped page is the phone build:
   no key hint, no mouse affordance, nothing that assumes a keyboard. ?pc=1 turns the
   keyboard and mouse listeners back on for inspection only. */
const PC_INPUT = /[?&]pc=1/.test(location.search);
if (PC_INPUT) window.addEventListener('keydown', (e) => {
  if (mode !== 'play') return;
  /* a real keyboard sends code 'Escape' and key 'Escape'; some environments send key
     'Esc' or only keyCode 27. All of them open the card. */
  if (e.code === 'Escape' || e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27 || e.which === 27) {
    togglePause(!paused); e.preventDefault(); return;
  }
  /* a thumb on the stick while the card is open must not walk her anywhere */
  if (paused) return;
  keys.add(e.code);
  if (e.code === 'Space') { vaultPress = 1; }
  if (e.code === 'KeyE' && st && st.takeTorch && st.hasTorch && !st.hasTorch()) { st.takeTorch(); torchBtnSync(); return; }
  if (e.code === 'KeyF' && st && st.torchNext && st.hasTorch && st.hasTorch()) { st.torchNext(); torchBtnSync(); return; }
  if (e.code === 'KeyF' && st && st.setTorch && st.getTorch) { st.setTorch(!st.getTorch()); torchBtnSync(); }
  if (e.code === 'KeyN' && st && st.setNote) { st.setNote(!st.getNote()); }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
if (PC_INPUT) window.addEventListener('keyup', (e) => keys.delete(e.code));
/* debug hooks for the capture harness: the same keys the player's fingers set, and the
   same pause flag the card sets, so a scripted walk uses the game's own movement and
   collision rather than a second copy of them. Nothing here is reachable from the UI. */
/* dev hook: aim the camera without a drag, so a scripted play-through can steer the same
   way a thumb does. Nothing in the shipped UI calls it. */
window.__setYaw = (v) => { play.camYaw = v; return play.camYaw; };
window.__apply = apply;   /* dev hook: a harness can flip a setting the same way the UI does */
window.__press = (code, down) => { if (down) keys.add(code); else keys.delete(code); return keys.size; };
window.__setPaused = (v) => { togglePause(!!v); return paused; };
/* the static menu in index.html is tappable before this module runs; now that the real UI
   exists, take over and replay whatever he pressed. */
try {
  window.__menuReady = true;
  const pending = window.__menuPending;
  window.__menuPending = null;
  if (pending) {
    const el = document.querySelector('#menu .entry[data-action="' + pending + '"]');
    if (el) setTimeout(() => { try { el.click(); } catch (e) {} }, 30);
  }
} catch (e) {}
window.addEventListener('blur', () => keys.clear());

/* ---------- app lifecycle: backgrounding must silence everything ----------
   His report: leaving the app left the game's audio playing. Three things can hold
   sound: the WebAudio graph (music, static, voices, sfx), the <audio> element the
   cutscene uses, and any scheduled source on the context. All three are handled:
   the context is suspended (which freezes every scheduled node), the elements are
   paused and remembered, and both are restored only when he comes back. */
let bgPaused = false;
function audioPauseAll() {
  try {
    document.querySelectorAll('audio').forEach((a) => {
      if (!a.paused) { a.dataset.wasPlaying = '1'; a.pause(); }
    });
  } catch (e) {}
  if (audio && audio.pauseAll) audio.pauseAll();
  bgPaused = true;
}
function audioResumeAll() {
  if (!bgPaused) return;
  bgPaused = false;
  if (audio && audio.resumeAll) audio.resumeAll();
  try {
    document.querySelectorAll('audio[data-was-playing]').forEach((a) => {
      delete a.dataset.wasPlaying;
      if (mode === 'cut' && cutOn) { const p = a.play(); if (p && p.catch) p.catch(() => {}); }
    });
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (document.hidden) audioPauseAll(); else audioResumeAll(); });
window.addEventListener('blur', audioPauseAll);
window.addEventListener('focus', audioResumeAll);
window.addEventListener('pagehide', audioPauseAll);
window.addEventListener('pageshow', audioResumeAll);
document.addEventListener('freeze', audioPauseAll);
document.addEventListener('resume', audioResumeAll);
if (PC_INPUT) window.addEventListener('mousemove', (e) => {
  if (mode !== 'play' || !pointerLocked) return;
  const sens = (settings ? settings.sens : 1) * 0.0040;
  const inv = settings && settings.invertY ? -1 : 1;
  play.camYaw -= e.movementX * sens;
  const lim = st && st.firstPerson ? 1.3 : 0.45;
  const lo = st && st.firstPerson ? -1.3 : -0.5;
  play.camPitch = Math.max(lo, Math.min(lim, play.camPitch + e.movementY * sens * inv));
});

/* ---------- touch controls (phone build) ---------- */
const stickEl = () => document.getElementById('stick');
function stickAt(x, y, show) {
  const el = stickEl();
  if (!el) return;
  el.style.opacity = show ? '0.5' : '0';
  if (show) { el.style.left = x + 'px'; el.style.top = y + 'px'; }
}
function stickKnob(dx, dz) {
  const k = document.getElementById('knob');
  if (!k) return;
  const r = 34;
  const m = Math.min(1, Math.hypot(dx, dz));
  const a = Math.atan2(dz, dx);
  k.style.transform = 'translate(-50%,-50%) translate(' + Math.cos(a) * r * m + 'px,' + Math.sin(a) * r * m + 'px)';
}

function torchBtnSync() {
  const b = document.getElementById('torchBtn');
  if (!b || !st) return;
  const held = st.hasTorch ? !!st.hasTorch() : true;
  /* empty hands: no torch button until she has picked it up */
  b.style.display = held ? '' : 'none';
  if (st.getTorch) {
    const on = !!st.getTorch();
    b.classList.toggle('on', on);
    /* the torch being on or off is the difference between playing and not, so the button
       has to say so at a glance: lit, dimmed when off, and a label that matches */
    b.style.opacity = on ? '1' : '0.6';
  }
  /* the state at a glance: lit, up but dark, or down */
  if (st.torchState) {
    const ts = st.torchState();
    b.textContent = ts === 'raised-lit' ? 'TORCH' : ts === 'raised-dark' ? 'TORCH OFF' : 'TORCH DOWN';
  }
}
window.addEventListener('pointerdown', (e) => {
  if (mode !== 'play' || e.pointerType === 'mouse') return;
  const torchBtn = document.getElementById('torchBtn');
  const onIt = (el) => !!(el && e.target && e.target.nodeType === 1 && el.contains(e.target));
  /* Pick up the torch by touch. The only way in was the E key, which a phone does not
     have, so she stood next to it and the game could not start. Any tap while the prompt
     is up takes it; the torch button appears afterwards, as before. */
  if (st && st.canTakeTorch && st.canTakeTorch()) {
    st.takeTorch();
    /* the hint only clears on the next hands update, and that update may be a frame away:
       clear it here so the prompt does not hang on screen over a torch she is holding */
    if (st.setHands) st.setHands(true);
    const h = document.getElementById('playHint');
    if (h) h.classList.remove('show');
    torchBtnSync();
    /* and carry on into the movement branch below. Returning here spent the whole first
       gesture on the torch, so the first drag of the game did nothing and read as broken
       controls - on a phone, a drag is the first thing anyone does. */
  }
  if (onIt(torchBtn)) {
    if (st && st.setTorch && st.getTorch) st.setTorch(!st.getTorch());
    torchBtnSync(); e.preventDefault(); return;
  }
  const runBtn = document.getElementById('runBtn');
  if (onIt(runBtn)) { touch.run = !touch.run; runBtn.classList.toggle('on', touch.run); e.preventDefault(); return; }
  const vaultBtn = document.getElementById('vaultBtn');
  if (onIt(vaultBtn)) { vaultPress = 1; e.preventDefault(); return; }
  if (e.clientX < window.innerWidth * 0.45 && touch.moveId === null) {
    touch.moveId = e.pointerId; touch.ox = e.clientX; touch.oy = e.clientY;
    stickAt(e.clientX, e.clientY, true); stickKnob(0, 0);
  } else if (touch.lookId === null) {
    touch.lookId = e.pointerId; touch.lx = e.clientX; touch.ly = e.clientY;
  }
  e.preventDefault();
}, { passive: false });

window.addEventListener('pointermove', (e) => {
  if (mode !== 'play') return;
  if (e.pointerId === touch.moveId) {
    const dx = e.clientX - touch.ox, dy = e.clientY - touch.oy;
    const R = 62;
    const m = Math.min(1, Math.hypot(dx, dy) / R);
    const a = Math.atan2(dy, dx);
    touch.dx = Math.cos(a) * m;
    touch.dz = Math.sin(a) * m;   /* screen up (dy negative) is forward: forward is -Z */
    stickKnob(dx, dy);
  } else if (e.pointerId === touch.lookId) {
    const sens = (settings ? settings.sens : 1) * 0.0042;
    const inv = settings && settings.invertY ? -1 : 1;
    play.camYaw -= (e.clientX - touch.lx) * sens;
    const lim2 = st && st.firstPerson ? 1.3 : 0.45;
    const lo2 = st && st.firstPerson ? -1.3 : -0.5;
    play.camPitch = Math.max(lo2, Math.min(lim2, play.camPitch + (e.clientY - touch.ly) * sens * inv));
    touch.lx = e.clientX; touch.ly = e.clientY;
  }
}, { passive: false });

function endTouch(e) {
  if (e.pointerId === touch.moveId) { touch.moveId = null; touch.dx = 0; touch.dz = 0; stickAt(0, 0, false); }
  if (e.pointerId === touch.lookId) touch.lookId = null;
  const runBtn = document.getElementById('runBtn');
  /* run is a toggle now: releasing the button does not stop it */
}
window.addEventListener('pointerup', endTouch);
window.addEventListener('pointercancel', endTouch);

/* out: she reached the door. The chase ends, the thing is gone, and the chapter keeps
   going instead of dead-ending on a title card. */
let escapedSeen = false;
function escapeSequence() {
  escapedSeen = true;
  const fade = document.getElementById('fade');
  const card = document.getElementById('chapCard');
  if (fade) fade.classList.add('on');
  if (window.__say) window.__say('It stopped following me.', 2.6);
  setTimeout(() => {
    if (card) { card.textContent = 'out'; card.classList.add('on'); }
    setTimeout(() => {
      if (fade) fade.classList.remove('on');
      if (card) card.classList.remove('on');
      if (st && st.clearEscaped) st.clearEscaped();
      escapedSeen = false;
    }, 1800);
  }, 900);
}

/* caught: black out, put her back on her feet, fade up */
let caughtBusy = false;
function caughtSequence() {
  if (caughtBusy) return;
  caughtBusy = true;
  const fade = document.getElementById('fade');
  if (fade) fade.classList.add('on');
  if (window.__say) window.__say('It had her.', 2.2);
  setTimeout(() => {
    if (st && st.resetAfterCaught) st.resetAfterCaught();
    setTimeout(() => {
      if (fade) fade.classList.remove('on');
      caughtBusy = false;
    }, 700);
  }, 900);
}

/* ---------- adaptive resolution ----------
   The phone pays for pixels before anything else, and his complaint is that it lags where
   other mobile games do not. The frame time is measured here and the render scale steps
   down until it holds, then back up when there is room. It changes sharpness, not the art,
   and it never touches the dark or the amber. */
let resScale = DEVICE.tier === 0 ? 0.7 : DEVICE.tier === 2 ? 1.0 : 0.85;
let playFramed = false;
let menuFrameSkip = 0;
let cardShown = false;   /* has a play frame actually been drawn since Play */
let ftSamples = [];
let ftWindow = 0;
function applyResScale() {
  if (typeof resScale !== 'number') return;
  const qdpr = [0.75, 1.0, 1.5][settings.quality] || 1;
  /* HIS PHONE IS 720x1650. At a device ratio of 2 that is 4.7 million pixels shaded for a
     display that shows 1.19 million, and on an Adreno 610 the cost is per pixel, not per
     triangle. A coarse pointer gets ratio 1 and nothing more, whatever the device claims. */
  const coarse = (typeof window !== 'undefined') && window.matchMedia
    && window.matchMedia('(pointer: coarse)').matches;
  /* CAPPED AT 1.0, never above the panel. A 720p phone at device ratio 2 shades four
     times the pixels for a display that cannot show them, and this GPU is fill-rate bound.
     MEASURED on the built scene before this change: the renderer already reported 0.525
     because the adaptive scale had pulled it down, so the cap was not the live value; at
     1.0 the cap can no longer climb back over CSS size on a device that reports ratio 2. */
  const base = coarse ? 1 : Math.min(1.0, (window.devicePixelRatio || 1) * qdpr);
  try { renderer.setPixelRatio(base * resScale); } catch (e) {}
  /* setting the ratio alone leaves the drawing buffer at three's default 300x150 and
     the canvas with no CSS size, which renders the whole game into a small box in the
     corner. The size has to be re-applied after the ratio changes. */
  resize();
  if (window.__menu) window.__menu.resScale = +resScale.toFixed(2);
}
/* Auto quality: on by default, and it owns the pixel ratio. Moving the quality slider
   in Settings is a manual override that sticks: from then on the scale stops moving by
   itself until the player turns automatic quality back on. */
let autoQuality = true;
function adaptResolution(ms, now) {
  if (!autoQuality) return;
  /* A frame over 500 ms used to be thrown away as an outlier, which meant the slower the
     device, the less the scale ever adapted. Clamp instead of dropping, and let a device
     that cannot manage six frames in two seconds still make up its mind. */
  if (ms > 0) ftSamples.push(Math.min(ms, 250));
  if (now - ftWindow < 2000) return;
  if (ftSamples.length < 6) return;
  ftWindow = now;
  const sorted = ftSamples.slice().sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length * 0.6)];
  ftSamples = [];
  /* He still stuttered with auto quality on, so the low path has to be more aggressive:
     drop at 20 ms instead of 26, go down to 0.45 of the base ratio, and on a phone do not
     climb back past 0.9 even when there is headroom. Sharpness is the cheapest thing to
     give up; a frame that holds is worth more than one that is crisp for a second. */
  /* 0.45 was rendering this game at less than half resolution to protect the frame rate,
     which is the wrong trade for a game whose appeal is how it looks. The floor is 0.7:
     below that the quality settings give way first, not the pixels. */
  const floor = LOWEND ? 0.7 : 0.75;
  const ceil = LOWEND ? 0.9 : 1;
  if (med > 20 && resScale > floor) { resScale = Math.max(floor, +(resScale - 0.1).toFixed(2)); applyResScale(); }
  else if (med < 15 && resScale < ceil) { resScale = Math.min(ceil, +(resScale + 0.05).toFixed(2)); applyResScale(); }
}

/* ---------- context loss ----------
   A lost WebGL context used to leave a white canvas with no way out: the loop kept
   drawing into it and the HUD sat on top of nothing. Now the loop stops and a card
   offers a reload into the same build. If the driver hands the context back on its own,
   the card goes away and the loop resumes. */
/* capture-only camera override, see the render call */
const LOOK = (() => {
  if (typeof location === 'undefined') return null;
  const m = /[?&]look=([^&]+)/.exec(location.search);
  if (!m) return null;
  const p = decodeURIComponent(m[1]).split(',').map(Number);
  if (p.length < 3 || p.slice(0, 3).some((v) => !isFinite(v))) return null;
  return { x: p[0], y: p[1], z: p[2], yaw: isFinite(p[3]) ? p[3] : 0, pitch: isFinite(p[4]) ? p[4] : 0 };
})();
/* ?capture=1 puts a camera in FRONT of her at waist height and skips the opening cut.
   Two things made every earlier attempt fail and both are measured: during the cut her
   mesh is hidden (house.js sets ch.visible = false and only play turns it back on), and
   play mode is first person, so the game camera never sees her body at all. A pinned
   ?look frame inside the cut therefore photographs an empty room. This is the flag that
   photographs the animation instead. */
const CAPCAM = (() => {
  if (typeof location === 'undefined') return null;
  if (!/[?&](capture|capcam)=1/.test(location.search)) return null;
  const d = /[?&]capdist=([\d.]+)/.exec(location.search);
  const h = /[?&]capheight=([\d.]+)/.exec(location.search);
  const y = /[?&]capyaw=([-\d.]+)/.exec(location.search);
  return { dist: d ? +d[1] : 2.6, height: h ? +h[1] : 1.15, yaw: y ? +y[1] : null };
})();
let ctxDead = false;
function ctxCard(show, title) {
  let el = document.getElementById('ctxLost');
  if (!show) { if (el) el.remove(); return; }
  if (el) return;
  el = document.createElement('div');
  el.id = 'ctxLost';
  el.style.cssText = 'position:fixed;inset:0;z-index:95;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:#06070a;color:#e9e3d8;font:600 12px/1.6 system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;text-align:center;padding:24px';
  const t = document.createElement('div');
  t.textContent = title || 'the picture stopped';
  t.style.opacity = '0.8';
  const b = document.createElement('button');
  b.id = 'ctxReload';
  b.textContent = 'tap to reload';
  b.style.cssText = 'pointer-events:auto;background:transparent;border:1px solid rgba(233,227,216,.35);color:#e9e3d8;font:inherit;letter-spacing:.16em;text-transform:uppercase;padding:14px 22px;border-radius:2px';
  el.appendChild(t); el.appendChild(b);
  document.body.appendChild(el);
  const go = () => location.reload();
  b.addEventListener('click', go);
  el.addEventListener('touchstart', go, { passive: true });
}
if (typeof window !== 'undefined') {
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    if (e && e.preventDefault) e.preventDefault();
    ctxDead = true;
    ctxCard(true);
  }, false);
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    ctxDead = false;
    ctxCard(false);
    try { requestAnimationFrame(animate); } catch (err) {}
  }, false);
}

/* ---------- loop ---------- */
const clock = new THREE.Clock();
let fpsFrames = 0, fpsT0 = 0;
function animate() {
  /* a lost context is a dead session: stop the loop instead of drawing into a white
     canvas, and leave the player a card he can act on */
  if (ctxDead) return;
  requestAnimationFrame(animate);
  const frameT0 = performance.now();
  const rawMs = clock.getDelta() * 1000;
  /* capture-only time scale: the cut runs off the frame clock when the audio will not
     play, and the harness renders about one frame a second, so a real opening cut takes
     minutes of wall clock. This lets an offline capture drive the cut at speed. */
  /* 0.05 was a cap on everything, and on a slow machine it made the walk speed fall with
     the frame rate: at 0.2 fps the player moved a twentieth of the distance per second that
     the same key gives at 60 fps. Movement sub-steps its own collisions, so the cap only
     has to stop a teleport after a stall: a quarter of a second is 65 cm at walking pace
     and 1.4 m at a run, both of which are walked in 5 cm collision-tested steps. */
  const dt = Math.min(rawMs / 1000, 0.25) * (CAPTURE && window.__tscale ? window.__tscale : 1);
  /* A menu does not need sixty frames a second: the camera drifts a few centimetres.
     On the phone the menu is the heaviest thing the app draws (222k triangles, 273
     calls) while nothing is happening, so it draws every other frame. Capture is exempt
     so a harness frame is never a skipped one, and the frame-time sampler only sees the
     frames that were actually drawn, so the resolution scaler is not fooled by the rest. */
  const skipDraw = (DEVICE.tier === 0 || LOWEND) && mode === 'menu' && !CAPTURE && (menuFrameSkip ^= 1) === 1;
  if (!skipDraw) adaptResolution(rawMs, performance.now());
  /* real frames per second, measured on his device, not guessed here */
  fpsFrames++;
  const now = performance.now();
  if (!fpsT0) fpsT0 = now;
  if (now - fpsT0 > 500) {
    const el = document.getElementById('fps');
    if (el && !el.classList.contains('gone')) {
      const f = fpsFrames * 1000 / (now - fpsT0);
      el.textContent = f.toFixed(0) + ' fps  ' + (1000 / Math.max(1, f)).toFixed(0) + ' ms';
    }
    fpsFrames = 0; fpsT0 = now;
  }
  if (st && st.setHands) st.setHands(mode === 'play');
  if (mode === 'menu' || mode === 'loading') menuCamera(dt);
  else if (mode === 'cut') cutCamera(dt);
  else playCamera(dt);
  /* capture-only: ?look=x,y,z,yaw,pitch pins the camera for a still, applied after the
     play step and before the render, whichever render path the scene uses. It is how a
     frame of the woods is taken without a player having to walk there. */
  /* capture camera: in front of her, at waist height, looking at her waist. Placed after
     playCamera so it wins for the frame, and it follows her, so she stays in shot while
     she walks. */
  if (CAPCAM && mode === 'play') {
    /* anchored on her HIPS BONE, because that is the only thing that reports where the
       rendered body actually is. Measured: the bones sat at world (3.06, 2.51, -2.75)
       while play.pos read (-0.5, -9.6) and window.__char reported a third position, so a
       camera built off either of those photographs an empty room. capyaw is the world
       angle the camera sits at around her; 0 is +z, PI is -z. */
    const C = (typeof window !== 'undefined') ? window.__char : null;
    const hip = C && C.getObjectByName ? C.getObjectByName('mixamorig2Hips') : null;
    let bx = play.pos.x, by = play.pos.y, bz = play.pos.z;
    if (hip) { const v = new THREE.Vector3(); hip.getWorldPosition(v); bx = v.x; by = v.y; bz = v.z; }
    const a = CAPCAM.yaw != null ? CAPCAM.yaw : Math.PI;
    camera.position.set(bx + Math.sin(a) * CAPCAM.dist, by + 0.30, bz + Math.cos(a) * CAPCAM.dist);
    camera.lookAt(bx, by + 0.15, bz);
    camera.updateMatrixWorld(true);
  }
  if (LOOK) {
    camera.position.set(LOOK.x, LOOK.y, LOOK.z);
    camera.rotation.set(LOOK.pitch, LOOK.yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
  }
  if (!skipDraw) {
    if (st && st.ownsRender) st.render(dt);
    else renderer.render(scene, camera);
  }
  /* a single frame that takes longer than a third of a second is the shape of the freeze:
     record it with its mode and how many shader programs exist at the time, because the
     first render of a new material set compiles programs and that cost lands inside one
     frame rather than spread over the load */
  /* memory trace: textures, geometries and shader programs as play starts. Logged only
     when a number changes, so the log is the deltas rather than a flood. */
  {
    try {
      const mm = renderer.info.memory, pr = renderer.info.programs ? renderer.info.programs.length : -1;
      const key = mm.textures + '/' + mm.geometries + '/' + pr;
      if (window.__memKey !== key) {
        window.__memKey = key;
        window.__memTrace = window.__memTrace || [];
        if (window.__memTrace.length < 400) {
          window.__memTrace.push({ t: +(performance.now() / 1000).toFixed(1), tex: mm.textures, geo: mm.geometries, prog: pr, mode: mode });
          console.log('MEM tex=' + mm.textures + ' geo=' + mm.geometries + ' prog=' + pr + ' mode=' + mode);
        }
      }
    } catch (e) {}
  }
  {
    const fd = performance.now() - frameT0;
    if (fd > 330) {
      try {
        const prog = renderer.info && renderer.info.programs ? renderer.info.programs.length : -1;
        if (typeof window !== 'undefined') {
          window.__slowFrames = window.__slowFrames || [];
          window.__slowFrames.push({ ms: +fd.toFixed(0), mode: mode, programs: prog, frame: renderer.info.render.frame });
        }
        console.log('[frame] slow ' + fd.toFixed(0) + 'ms mode=' + mode + ' programs=' + prog);
      } catch (e) {}
    }
  }
  /* the loading screen after Play goes away on a real frame, not on a timer */
  /* MEASURED 2:31: the loader was dismissed on frames alone, so it vanished while the
     game was still in 'loading' and the rest of the wait ran on black - which is the
     thing he called a hang. It only comes down once the game is actually in play. */
  if (playLoading) {
    playFrames++;
    if (mode === 'play' && playFrames >= 2 && performance.now() - playLoadT0 > 600) playLoadDone();
  }
}

function menuCamera(dt) {
  menuCam.t += dt * 0.05;
  const k = (Math.sin(menuCam.t) + 1) * 0.5;           // ping-pong 0..1
  const m = st && st.menuCam ? st.menuCam : { from: [3, 1.5, 6.9], to: [2.5, 1.5, 5.3], lookFrom: [1.1, 1.5, -2.6], lookTo: [0.85, 1.5, -2.6] };
  const mix = (a, b) => a + (b - a) * k;
  const y = m.from[1] + Math.sin(menuCam.t * 2.3) * 0.02;
  camera.position.set(mix(m.from[0], m.to[0]) + Math.sin(menuCam.t * 1.7) * 0.04, y, mix(m.from[2], m.to[2]));
  camera.lookAt(mix(m.lookFrom[0], m.lookTo[0]), m.lookFrom[1] + Math.sin(menuCam.t * 1.1) * 0.015, mix(m.lookFrom[2], m.lookTo[2]));
  if (st && st.ownsExposure && st.setBrightness) st.setBrightness(settings.brightness / 100);
  else renderer.toneMappingExposure = (settings.brightness / 100) * (st && st.exposure ? st.exposure.menu : 1.02);
  if (typeof window !== 'undefined' && window.__playExp) renderer.toneMappingExposure = window.__playExp;
}

function playCamera(dt) {
  /* THE TORCH PROMPT, ONE GATE, EVERY FRAME. Shown only while the torch is in reach and
     not yet in her hand; hidden the moment either changes. Nothing else in the build
     writes this element, so it cannot be left on screen. */
  {
    const h = document.getElementById('playHint');
    if (h) {
      const can = !!(st && st.canTakeTorch && st.canTakeTorch());
      const has = !!(st && (st.hasTorch ? st.hasTorch() : st.torchState && st.torchState() !== 'lowered-dark' && st.torchState() !== 'lowered-lit'));
      const lit = !!(st && st.getTorch ? st.getTorch() : st && st.torchState && st.torchState() === 'raised-lit');
      /* MEASURED: the torch comes up already lit, so a hint that waits for her to switch it
         on never appears at all. What a player actually needs is the way back when it is off,
         so the line shows while it is in her hand and dark, and is retired for good the first
         time she lights it herself. */
      if (has && !lit) torchWasOff = true;
      if (lit && torchWasOff) torchLitOnce = true;
      if (can) { h.textContent = 'TAP TO TAKE THE TORCH'; h.classList.add('show'); }
      else if (has && !lit && !torchLitOnce) {
        /* MEASURED: after pickup the button read TORCH OFF with nothing on screen saying it
           could be switched on, so a player takes the torch and decides the game is broken.
           One line, in the same voice and the same place, gone for good the first time she
           lights it. */
        h.textContent = 'TAP THE TORCH TO SWITCH IT ON'; h.classList.add('show');
      } else h.classList.remove('show');
    }
  }
  if (st.ownsExposure && st.setBrightness) st.setBrightness(settings.brightness / 100);
  else renderer.toneMappingExposure = (settings.brightness / 100) * (st.exposure ? st.exposure.play : 1.28);
  if (typeof window !== 'undefined' && window.__playExp) renderer.toneMappingExposure = window.__playExp;
  if (st.firstPerson) {
    const live = !paused && !ending;
    const f = live && (keys.has('KeyW') || keys.has('ArrowUp')) ? 1 : 0;
    const bk = live && (keys.has('KeyS') || keys.has('ArrowDown')) ? 1 : 0;
    const lf = live && (keys.has('KeyA') || keys.has('ArrowLeft')) ? 1 : 0;
    const rt = live && (keys.has('KeyD') || keys.has('ArrowRight')) ? 1 : 0;
    const running = live && (keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.run);
    /* a press is latched, not a timed window: a slow frame must never eat a press */
    const vaultNow = vaultPress > 0;
    if (vaultNow) vaultPress = 0;
    st.step(dt, { forward: f - bk, strafe: rt - lf, run: running, yaw: play.camYaw, pitch: -play.camPitch, touchX: touch.dx, touchZ: touch.dz, vault: vaultNow });
    hintTick(dt, st, { x: (st.pos ? st.pos().x : play.pos.x), z: (st.pos ? st.pos().z : play.pos.z), speed: (st.speedNow ? st.speedNow() : 1) });
    objTick(st, performance.now() / 1000);
    if (st.beats) st.beats(play.pos, performance.now() / 1000);
    if (st.caught && st.caught()) caughtSequence();
    if (st.escaped && st.escaped() && !escapedSeen) escapeSequence();
    camera.fov = settings ? settings.fov : 72;
    camera.updateProjectionMatrix();
    st.flicker(performance.now() * 0.001);
    return;
  }
  const fwd = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
  const back = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
  const left = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
  const right = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.run;
  let ix = right - left + touch.dx, iz = fwd - back + touch.dz;
  const mag = Math.min(1, Math.hypot(ix, iz));
  if (mag > 0) { ix /= mag; iz /= mag; }
  const cy = play.camYaw;
  const dirX = ix * Math.cos(cy) - iz * Math.sin(cy);
  const dirZ = -ix * Math.sin(cy) - iz * Math.cos(cy);
  const target = mag > 0 ? (running ? 4.7 : 1.5) : 0;
  play.speed += (target - play.speed) * Math.min(1, 10 * dt);
  if (play.speed < 0.02) play.speed = 0;
  if (mag > 0) {
    const want = Math.atan2(dirX, dirZ);
    let d = want - play.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    play.yaw += d * Math.min(1, 11 * dt);
    /* scenes may publish wall collision; without it the bounds clamp is all there is */
    const nx = play.pos.x + dirX * play.speed * dt;
    const nz = play.pos.z + dirZ * play.speed * dt;
    if (!(st.blocked && st.blocked(nx, play.pos.z))) play.pos.x = nx;
    if (!(st.blocked && st.blocked(play.pos.x, nz))) play.pos.z = nz;
  }
  const b = st.bounds || { x0: -12, x1: 12, z0: -12, z1: 12 };
  play.pos.x = Math.max(b.x0, Math.min(b.x1, play.pos.x));
  play.pos.z = Math.max(b.z0, Math.min(b.z1, play.pos.z));
  if (st.groundHeight) play.pos.y = st.groundHeight(play.pos.x, play.pos.z);

  const rb = THREE.MathUtils.clamp((play.speed - 1.5) / 3.2, 0, 1);
  play.runBlend += (rb - play.runBlend) * Math.min(1, 7 * dt);
  st.setLocomotion(play.speed, play.runBlend);
  st.update(dt);
  if (st.player) {
    st.player.position.copy(play.pos);
    st.player.rotation.y = play.yaw;
  }
  st.placeProp(play.pos, play.yaw, tmpV);

  /* FIRST PERSON, and this is the whole reason the house kept looking wrong.
     Until now the play camera was the cutscene portrait camera: it sat 2.15 m BEHIND
     the player at 1.02 m and looked at her chest. Whenever her back was to a wall the
     camera went through that wall and photographed the outside of the house, which is
     the banded grey wall and the navy floor he filmed at 18:11. It was never a wall
     material. An eye camera sits inside the player, so there is no wall to be behind,
     and the pitch he has been dragging with a finger finally does something: the old
     block ignored play.camPitch entirely and pinned the pitch at 0.03.
     window.__eyeCam === false restores the old camera, only so a harness can photograph
     the same spot both ways. */
  const EYE = !(typeof window !== 'undefined' && window.__eyeCam === false);
  if (EYE) {
    const cpE = Math.cos(play.camPitch), spE = Math.sin(play.camPitch);
    const ey = play.pos.y + 1.62;
    camPos.set(play.pos.x, ey, play.pos.z);
    camLook.set(play.pos.x + Math.sin(play.camYaw) * cpE, ey + spE, play.pos.z + Math.cos(play.camYaw) * cpE);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  } else {
    /* STILL: a front-on, closer portrait camera, kept for comparison only */
    const STILL_CAM = true;
    const dist = STILL_CAM ? 2.15 : THREE.MathUtils.lerp(3.3, 4.7, play.runBlend);
    const height = STILL_CAM ? 1.02 : 1.66 + 0.14 * play.runBlend;
    const camYaw = STILL_CAM ? play.camYaw + Math.PI : play.camYaw;
    const camPitch = STILL_CAM ? 0.03 : play.camPitch;
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    const k = Math.min(1, 8 * dt);
    camPos.x += (play.pos.x + Math.sin(camYaw) * cp * dist - camPos.x) * k;
    camPos.y += (play.pos.y + height + sp * dist - camPos.y) * k;
    camPos.z += (play.pos.z + Math.cos(camYaw) * cp * dist - camPos.z) * k;
    const kl = Math.min(1, 11 * dt);
    camLook.x += (play.pos.x - camLook.x) * kl;
    camLook.y += (play.pos.y + 1.28 - camLook.y) * kl;
    camLook.z += (play.pos.z - camLook.z) * kl;
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }
  if (typeof window !== 'undefined' && window.__fillLight) {
    window.__fillLight.position.set(camPos.x + 0.25, camPos.y + 0.35, camPos.z + 0.2);
  }
  camera.fov = (settings ? settings.fov : 62) + 6 * play.runBlend;
  camera.updateProjectionMatrix();

  st.flicker(performance.now() * 0.001);
}
