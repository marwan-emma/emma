/* The thing in the hospital.

   Built from primitives on purpose: a black silhouette with wrong proportions reads
   as scary in the dark, costs six meshes, and needs no model to be finished before the
   chapter can be walked. When a real creature arrives it replaces the group and the
   behaviour stays the same.

   His voice drops straight in: one folder, one naming convention, no code change.
     house/assets/voice/monster/monster_<NN>_<trigger>.mp3
   The trigger word decides when it speaks:
     seen    the first time she has it in view
     close   she gets within 2.6 m
     power   the moment the building comes back up (called by the chapter, not by distance)
     gone    it disappears
   Anything else with a trigger word is picked up by the same map.
*/
export function makeMonster(THREE, opts = {}) {
  const o = Object.assign({ home: [0, 0, -6], height: 2.35, speed: 0.55, chaseSpeed: 4.2, voiceBase: './assets/voice/monster/', audio: null }, opts);
  const group = new THREE.Group();
  group.name = 'monster';

  /* one black material for everything: no face, no detail to read, just a shape */
  const mat = new THREE.MeshStandardMaterial({ color: 0x0b0b10, roughness: 0.82, metalness: 0.0 });
  const EYE_HALO = false;
const PRIMS = [];
  const mk = (w, h, d, x, y, z, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    m.castShadow = false;
    m.receiveShadow = false;
    group.add(m);
    PRIMS.push(m);
    return m;
  };

  /* proportions that are wrong on purpose: too tall, arms past the knees, a head
     that is a hand too long for the body, one shoulder dropped */
  const H = o.height;
  const torsoH = H * 0.40, legH = H * 0.46, headH = H * 0.17;
  mk(0.34, torsoH, 0.20, 0, legH + torsoH * 0.5, 0);                 /* torso */
  mk(0.30, 0.22, 0.19, 0, legH + torsoH + 0.02, 0.01, 0.05);         /* pelvis/shoulder mass */
  const head = mk(0.20, headH, 0.22, 0, legH + torsoH + headH * 0.55 + 0.02, 0.03, 0.18);
  head.scale.set(0.85, 1, 1.05);
  /* arms: long, thin, hanging past the knee */
  const armLen = H * 0.46;
  const armL = mk(0.075, armLen, 0.075, -0.235, legH + torsoH - armLen * 0.5 + 0.04, 0.01, 0, 0.06);
  const armR = mk(0.075, armLen + 0.06, 0.075, 0.245, legH + torsoH - armLen * 0.5, 0.02, 0, -0.04);
  armL.geometry.translate(0, -armLen * 0.5, 0); armL.position.y = legH + torsoH + 0.04;
  armR.geometry.translate(0, -(armLen + 0.06) * 0.5, 0); armR.position.y = legH + torsoH;
  /* legs: thin, slightly bent */
  const legL = mk(0.10, legH, 0.10, -0.085, legH * 0.5, 0, 0.02, 0);
  const legR = mk(0.10, legH, 0.10, 0.09, legH * 0.5, 0.01, -0.03, 0);
  /* pivot the legs at the hip, not the middle, or the run swings them through the floor */
  legL.geometry.translate(0, -legH * 0.5, 0); legL.position.y = legH;
  legR.geometry.translate(0, -legH * 0.5, 0); legR.position.y = legH;

  group.position.set(o.home[0], o.home[1], o.home[2]);

  const state = {
    mode: 'idle', t: 0, seen: false, said: {}, moving: false, hidden: false,
    /* it does not hunt until the building comes back up: before that it is a shape
       standing in the dark that she may or may not see */
    armed: false, caught: false,
  };
  const spoke = new Set();

  function say(trigger) {
    if (spoke.has(trigger) || !o.audio) return;
    spoke.add(trigger);
    const file = 'monster_' + trigger + '.mp3';
    o.audio.loadVoice(file, o.voiceBase + file)
      .then((ok) => { if (ok) o.audio.playVoice(file, { gain: 1.0 }); })
      .catch(() => {});
  }

  /* ---- the real creature -------------------------------------------------
     thin_zombie.glb (CC-BY 3.0, Shirk deio): one mesh, 41 joints, 17 clips, no
     textures. It replaces the box figure as soon as it loads; the boxes stay as the
     fallback so the chapter never depends on the file being there. */
  let mixer = null;
  const actions = {};
  let current = null;
  /* the eyes: two small points that always carry their own light, so a black figure
     in a dark corridor still has something to catch. Dim on purpose - they read as a
     glint, not as lamps. */
  let headBone = null;
  const eyeGeo = new THREE.SphereGeometry(0.030, 8, 6);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xc2d2f2 });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.visible = eyeR.visible = false;
  group.add(eyeL); group.add(eyeR);
  const headWorld = new THREE.Vector3();
  const model = { loaded: false, height: 0, clips: [] };

  function play(name, fade = 0.18) {
    const a = actions[name];
    if (!a || current === a) return;
    a.reset();
    a.enabled = true;
    a.setEffectiveWeight(1);
    if (current) current.crossFadeTo(a, fade, false);
    a.play();
    current = a;
  }

  const _v = new THREE.Vector3();
  /* put the two points on the front of the head, in the group's own space, so they
     ride whatever the clip does with the skull */
  function placeEyes() {
    if (!headBone) {
      eyeL.position.set(-0.045, o.height * 0.92, 0.10);
      eyeR.position.set(0.045, o.height * 0.92, 0.10);
      return;
    }
    headBone.getWorldPosition(headWorld);
    group.worldToLocal(headWorld);
    eyeL.position.set(headWorld.x + 0.042, headWorld.y + 0.035, headWorld.z - 0.105);
    eyeR.position.set(headWorld.x - 0.042, headWorld.y + 0.035, headWorld.z - 0.105);
  }
  return {
    placeEyes,
    group,
    eyeWorld() {
      const out = { bone: !!headBone, eyes: [] };
      if (headBone) { headBone.getWorldPosition(_v); out.head = [_v.x, _v.y, _v.z]; out.boneName = headBone.name; }
      for (const e of [eyeL, eyeR]) { e.getWorldPosition(_v); out.eyes.push([+_v.x.toFixed(3), +_v.y.toFixed(3), +_v.z.toFixed(3)]); }
      return out;
    },
    state,
    say,
    model,
    async loadModel(url, loader) {
      try {
        const g = await loader.loadAsync(url);
        const root = g.scene;
        const box = new THREE.Box3().setFromObject(root);
        const h = Math.max(0.01, box.max.y - box.min.y);
        const k = o.height / h;
        root.scale.setScalar(k);
        root.position.y = -box.min.y * k;
        /* v2 ships painted: charred_baked carries its own 2048 texture and eye_glow is
           its own emissive slot, so the flat dark override and the stand-in eye points
           would only paint over it. The flat material stays as the fallback for an
           untextured model. */
        /* The zombie's own file carries physical materials (charred_baked is one), and a
           physical material compiles to a much heavier program than a standard one: that
           program is the one that fails to link on the software renderer and takes the
           context down with it. Downgrade to standard in place, carrying every map, colour
           and emissive slot across untouched - the texture and the eyes are not changed,
           only the clearcoat/transmission family of shading is dropped. */
        const toStd = (x) => {
          if (!x || !x.isMeshPhysicalMaterial) return x;
          const y = new THREE.MeshStandardMaterial({
            name: x.name, color: x.color ? x.color.clone() : undefined,
            map: x.map || null, emissive: x.emissive ? x.emissive.clone() : undefined,
            emissiveMap: x.emissiveMap || null, emissiveIntensity: x.emissiveIntensity,
            roughness: x.roughness, metalness: x.metalness,
            normalMap: x.normalMap || null, normalScale: x.normalScale,
            aoMap: x.aoMap || null, alphaMap: x.alphaMap || null,
            alphaTest: x.alphaTest, transparent: x.transparent, opacity: x.opacity,
            side: x.side, toneMapped: x.toneMapped, vertexColors: x.vertexColors,
            envMapIntensity: x.envMapIntensity,
          });
          y.userData.downgradedFrom = 'physical';
          return y;
        };
        const mats = [];
        root.traverse((m) => {
          if (!m.isMesh) return;
          if (Array.isArray(m.material)) m.material = m.material.map(toStd);
          else m.material = toStd(m.material);
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x && mats.push(x));
          m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
        });
        const painted = mats.some((x) => x.map);
        if (!painted) {
          const dark = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.88, metalness: 0.02 });
          root.traverse((m) => { if (m.isMesh) m.material = dark; });
        } else {
          /* EYE_HALO: a small camera-facing bloom on each core so the far one still reads
             past the socket rim from a side angle. Off for the delivered build. */
          if (EYE_HALO) {
            const cs = [];
            root.traverse((m) => {
              if (!m.isMesh) return;
              const ms = Array.isArray(m.material) ? m.material : [m.material];
              if (!ms.some((x) => x && /eye_glow/i.test(x.name || ''))) return;
              const pa = m.geometry.attributes.position;
              const sides = {};
              for (let i = 0; i < pa.count; i++) {
                const k = pa.getX(i) >= 0 ? 'p' : 'n';
                (sides[k] = sides[k] || []).push(i);
              }
              for (const k of Object.keys(sides)) {
                const idx = sides[k];
                let cx = 0, cy = 0, cz = 0;
                for (const i of idx) { cx += pa.getX(i); cy += pa.getY(i); cz += pa.getZ(i); }
                cs.push(new THREE.Vector3(cx / idx.length, cy / idx.length, cz / idx.length));
              }
            });
            if (cs.length) {
              const cv = document.createElement('canvas');
              cv.width = cv.height = 64;
              const c2 = cv.getContext('2d');
              const gr = c2.createRadialGradient(32, 32, 0, 32, 32, 32);
              gr.addColorStop(0, 'rgba(255,214,140,0.85)');
              gr.addColorStop(0.45, 'rgba(255,170,60,0.35)');
              gr.addColorStop(1, 'rgba(255,150,40,0)');
              c2.fillStyle = gr;
              c2.fillRect(0, 0, 64, 64);
              const ht = new THREE.CanvasTexture(cv);
              ht.toneMapped = false;
              for (const c of cs) {
                const sp = new THREE.Sprite(new THREE.SpriteMaterial({
                  map: ht, blending: THREE.AdditiveBlending, depthWrite: false,
                  transparent: true, toneMapped: false, opacity: 0.7,
                }));
                sp.position.copy(c);
                sp.scale.setScalar(0.085);
                root.add(sp);
              }
            }
          }
          mats.forEach((x) => {
            x.envMapIntensity = 0;
            if (/eye_glow/i.test(x.name || '')) {
              /* amber core, lit on its own: the beam does not have to find it */
              x.emissiveIntensity = 1.0;
              x.toneMapped = false;
            }
          });
        }
        group.add(root);
        for (const p of PRIMS) p.visible = false;
        root.traverse((o) => { if (!headBone && o.isBone && /head|skull/i.test(o.name || '')) headBone = o; });
        eyeL.visible = eyeR.visible = !painted;
        if (!painted) placeEyes();
        mixer = new THREE.AnimationMixer(root);
        for (const c of g.animations) actions[String(c.name).toLowerCase()] = mixer.clipAction(c);
        model.loaded = true;
        model.height = o.height;
        model.clips = Object.keys(actions);
        play(actions.idle ? 'idle' : model.clips[0]);
        return true;
      } catch (e) {
        console.warn('[monster] model failed, keeping the box figure', e && e.message);
        return false;
      }
    },
    /* position it anywhere: floor 0 corridor by default */
    place(x, y, z, yaw = 0) {
      group.position.set(x, y, z);
      group.rotation.y = yaw;
      state.mode = 'idle';
    },
    /* dt in seconds, player = {x,y,z}, view = {yaw, torch:bool, on:bool} */
    update(dt, player, view) {
      state.t += dt;
      if (state.hidden) return;
      const g = group.position;
      const dx = player.x - g.x, dz = player.z - g.z;
      const dist = Math.hypot(dx, dz);
      const dy = Math.abs((player.y || 0) - g.y);
      /* it only exists for her on the same floor */
      if (dy > 2.0) { group.visible = false; return; }
      group.visible = true;

      const toPlayer = Math.atan2(dx, dz);
      /* is she looking at it, and is the torch on it */
      const facing = view ? Math.abs(((view.yaw - toPlayer + Math.PI * 3) % (Math.PI * 2)) - Math.PI) : Math.PI;
      const inView = facing < 0.45;
      const lit = inView && view && view.torch;

      if (!state.armed) {
        group.rotation.y = Math.atan2(dx, dz) + Math.PI;
      if (model.loaded && mixer) {
        /* run for the chase, idle when it stops; the clip is 1.67 s and has no root
           motion, so the transform is what actually moves it */
        if (state.moving) {
          play('run');
          if (actions.run) actions.run.setEffectiveTimeScale(Math.max(0.85, (state.seen ? o.chaseSpeed : o.speed) / 3.2));
        } else {
          play('idle');
        }
        mixer.update(dt);
        placeEyes();
      }
        head.rotation.y = Math.sin(state.t * 0.6) * 0.22;
        g.y = o.home[1] + Math.sin(state.t * 0.9) * 0.012;
        return;
      }
      if (!state.seen && dist < 13 && inView) { state.seen = true; say('seen'); }
      if (dist < 2.8) say('close');
      if (dist < 1.1) state.caught = true;

      /* it comes toward her, slowly, and stops when she has it in the torch beam:
         the light is what holds it, which is why the torch matters */
      if (dist < 14 && dist > 0.9 && !lit) {
        /* once it has her, it runs: 4.2 m/s against her 5.5, so a straight run gains
           ground and it can never catch her from behind on the flat */
        const sp = state.seen ? o.chaseSpeed : o.speed;
        const step = Math.min(sp * dt, Math.max(0, dist - 0.9));
        g.x += (dx / (dist || 1)) * step;
        g.z += (dz / (dist || 1)) * step;
        state.moving = true;
        state.mode = 'follow';
      } else {
        state.moving = false;
        state.mode = lit ? 'held' : 'idle';
      }
      group.rotation.y = Math.atan2(dx, dz) + Math.PI;
      /* a walk that is not a walk: a slow vertical drop and a sway, no animation data */
      /* a run, not a glide: legs swing from the hip, arms counter-swing, the torso leans
         into the direction of travel and the head lags behind the body */
      const cadence = state.moving ? (state.seen ? 9.0 : 3.4) : 0.9;
      const sw = Math.sin(state.t * cadence);
      const amp = state.moving ? (state.seen ? 0.85 : 0.35) : 0.05;
      if (!model.loaded) {
        legL.rotation.x = sw * amp;
        legR.rotation.x = -sw * amp;
        armL.rotation.x = -sw * amp * 0.7;
        armR.rotation.x = sw * amp * 0.7;
      }
      group.rotation.x = state.moving ? -0.10 : 0;
      head.rotation.x = state.moving ? 0.12 + Math.sin(state.t * cadence * 0.5) * 0.06 : 0.18;
      const bob = state.moving ? Math.abs(Math.sin(state.t * cadence)) * 0.06 : Math.sin(state.t * 0.9) * 0.012;
      g.y = o.home[1] + bob;
      group.rotation.z = state.moving ? Math.sin(state.t * 1.3) * 0.03 : 0;
      /* too still to be a person: the head never stops drifting */
      head.rotation.y = Math.sin(state.t * 0.6) * 0.22;
    },
    hide() { state.hidden = true; group.visible = false; say('gone'); },
    show() { state.hidden = false; group.visible = true; },
    /* what the chapter calls when the breakers go back in: from here it hunts */
    arm() { state.armed = true; say('power'); },
    armed() { return state.armed; },
    caught() { return state.caught; },
    reset() { state.caught = false; state.seen = false; group.position.set(o.home[0], o.home[1], o.home[2]); },
    onPower() { this.arm(); },
    dispose() {
      group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); } });
      mat.dispose();
    },
  };
}
