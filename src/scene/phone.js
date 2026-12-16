/* The mother's phone.
   Emma finds it on the floor where it fell, face up, screen lit, a call going out that
   never connects. It rings, and the ring stops in the middle of itself. There is no
   voice at either end, because there is nobody there: that is the point of the beat.
   The screen is the only light it gives off, and it is emissive rather than a real
   lamp, so it costs no extra light in the shader. */
export function makePhone(THREE, opts = {}) {
  const audio = opts.audio || null;
  const group = new THREE.Group();
  const state = { ringing: false, screenOn: false, calls: 0 };

  /* body: a slab with a rounded dark shell and a thin bright edge */
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(0.077, 0.0095, 0.153),
    new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.42, metalness: 0.55 }),
  );
  shell.position.y = 0.0048;
  group.add(shell);

  /* the screen: drawn once into a canvas, then used as an emissive map so the picture
     is there when the screen lights and dark when it does not */
  const W = 160, H = 320;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const g0 = c.createLinearGradient(0, 0, 0, H);
  g0.addColorStop(0, '#101826');
  g0.addColorStop(1, '#05070c');
  c.fillStyle = g0; c.fillRect(0, 0, W, H);
  /* a soft ring behind the name, like an incoming call glow */
  const g1 = c.createRadialGradient(W / 2, H * 0.38, 4, W / 2, H * 0.38, W * 0.62);
  g1.addColorStop(0, 'rgba(120,170,255,0.30)');
  g1.addColorStop(1, 'rgba(120,170,255,0)');
  c.fillStyle = g1; c.fillRect(0, 0, W, H);
  /* avatar */
  c.beginPath();
  c.arc(W / 2, H * 0.34, 34, 0, Math.PI * 2);
  c.fillStyle = 'rgba(190,215,255,0.16)';
  c.fill();
  c.beginPath();
  c.arc(W / 2, H * 0.31, 12, 0, Math.PI * 2);
  c.fillStyle = 'rgba(210,228,255,0.55)';
  c.fill();
  c.beginPath();
  c.arc(W / 2, H * 0.36, 20, Math.PI, 0);
  c.fillStyle = 'rgba(210,228,255,0.45)';
  c.fill();
  /* name and state */
  c.textAlign = 'center';
  c.fillStyle = 'rgba(232,240,255,0.92)';
  c.font = '600 22px system-ui, sans-serif';
  c.fillText('Mum', W / 2, H * 0.60);
  c.fillStyle = 'rgba(170,195,235,0.75)';
  c.font = '400 13px system-ui, sans-serif';
  c.fillText('calling', W / 2, H * 0.66);
  c.fillStyle = 'rgba(140,170,215,0.5)';
  c.fillText('mobile', W / 2, H * 0.71);
  /* the answer and hang-up dots, dark: she never gets to press either */
  c.beginPath(); c.arc(W / 2 - 34, H * 0.86, 15, 0, Math.PI * 2);
  c.fillStyle = 'rgba(70,190,120,0.35)'; c.fill();
  c.beginPath(); c.arc(W / 2 + 34, H * 0.86, 15, 0, Math.PI * 2);
  c.fillStyle = 'rgba(200,70,70,0.35)'; c.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x05070a,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: 0,
    roughness: 0.22,
    metalness: 0.0,
    toneMapped: false,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.140), screenMat);
  screen.rotation.x = -Math.PI / 2;
  screen.position.set(0, 0.0098, 0);
  group.add(screen);

  /* the call that never connects: 440 + 480 Hz, the ringback pair, two short bursts and
     a gap. It is scheduled on the audio clock so it stays in time, and it is cut off
     mid-burst rather than faded, which is what makes it read as the line going dead. */
  let nodes = null;
  function ringStart() {
    state.ringing = true;
    state.screenOn = true;
    state.calls++;
    screenMat.emissiveIntensity = 1.15;
    const ctx = audio && audio.ctx;
    if (!ctx) return;
    try {
      const out = audio.sfxBus || audio.master || ctx.destination;
      const t0 = ctx.currentTime + 0.15;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.connect(out);
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 440;
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 480;
      o1.connect(g); o2.connect(g);
      /* two bursts, a gap, two more: it never gets to the end of the second pair */
      const bursts = [[0.00, 0.42], [0.62, 1.04], [2.20, 2.62], [2.82, 3.24]];
      for (const [a, b] of bursts) {
        g.gain.setValueAtTime(0, t0 + a);
        g.gain.linearRampToValueAtTime(0.16, t0 + a + 0.02);
        g.gain.setValueAtTime(0.16, t0 + b - 0.02);
        g.gain.linearRampToValueAtTime(0, t0 + b);
      }
      o1.start(t0); o2.start(t0);
      o1.stop(t0 + 3.30); o2.stop(t0 + 3.30);
      nodes = { g, o1, o2 };
    } catch (e) { /* no audio graph: the screen still lights */ }
  }
  function ringCut() {
    /* the line goes dead in the middle of a burst: no fade, no click track, just silence */
    state.ringing = false;
    const ctx = audio && audio.ctx;
    if (nodes && ctx) {
      try {
        nodes.g.gain.cancelScheduledValues(ctx.currentTime);
        nodes.g.gain.setValueAtTime(nodes.g.gain.value, ctx.currentTime);
        nodes.g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.01);
        nodes.o1.stop(ctx.currentTime + 0.03);
        nodes.o2.stop(ctx.currentTime + 0.03);
      } catch (e) {}
      nodes = null;
    }
    /* the screen holds for a moment after the ring dies, then goes out */
    setTimeout(() => { if (!state.ringing) { state.screenOn = false; screenMat.emissiveIntensity = 0; } }, 1600);
  }
  function ring() {
    ringStart();
    setTimeout(ringCut, 3400);
  }

  return {
    group,
    screen,
    state,
    ring,
    ringStart,
    ringCut,
    place(x, y, z, yaw) {
      group.position.set(x, y, z);
      group.rotation.y = yaw || 0;
      return group;
    },
    /* capture hook: what the phone is doing right now, for a harness to read */
    info() { return { ringing: state.ringing, screen: state.screenOn, emissive: +screenMat.emissiveIntensity.toFixed(2), calls: state.calls }; },
  };
}
