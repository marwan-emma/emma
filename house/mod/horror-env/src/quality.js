import * as THREE from 'three';

// quality.js — night-scene render quality preset for three.js.
//
//   const quality = await createNightQuality({ renderer, scene, camera, preset: 'high' });
//   quality.setSize(width, height);      // after renderer.setSize
//   quality.render(dt);                  // per frame, replaces renderer.render()
//
// What it sets up:
//   * ACES filmic tone mapping + sRGB output
//   * a cold moon directional light with soft shadow maps, tuned bias
//   * low cold ambient fill (hemisphere) + a faint opposite fill so shadowed
//     faces do not go to pure black
//   * exponential fog matching the night sky so the world has no visible edge
//   * optional GTAO ambient occlusion through a composer (high/ultra)
//
// Presets: low / medium / high / ultra. Every value can be overridden.

export const QUALITY_PRESETS = {
  low: {
    pixelRatio: 1.0,
    msaa: 0,
    shadows: true,
    shadowMapSize: 1024,
    shadowType: 'pcf',
    shadowRadius: 55,
    ao: false,
    exposure: 1.15,
    fogDensity: 0.0075,
    moonIntensity: 1.9,
    ambientIntensity: 0.95,
  },
  medium: {
    pixelRatio: 1.5,
    msaa: 0,
    shadows: true,
    shadowMapSize: 2048,
    shadowType: 'pcfsoft',
    shadowRadius: 70,
    ao: false,
    exposure: 1.28,
    fogDensity: 0.0042,
    moonIntensity: 2.05,
    ambientIntensity: 1.05,
  },
  high: {
    pixelRatio: 2.0,
    msaa: 4,
    shadows: true,
    shadowMapSize: 2048,
    shadowType: 'pcfsoft',
    shadowRadius: 80,
    ao: true,
    exposure: 1.3,
    fogDensity: 0.0055,
    moonIntensity: 2.2,
    ambientIntensity: 1.15,
  },
  ultra: {
    pixelRatio: 2.0,
    msaa: 4,
    shadows: true,
    shadowMapSize: 4096,
    shadowType: 'pcfsoft',
    shadowRadius: 95,
    ao: true,
    exposure: 1.3,
    fogDensity: 0.0055,
    moonIntensity: 2.2,
    ambientIntensity: 1.15,
  },
};

export class NightQuality {
  constructor({
    renderer,
    scene,
    camera,
    preset = 'high',
    // overrides
    ao,
    msaa,
    shadowMapSize,
    shadowRadius,
    exposure,
    fogDensity,
    // look
    fogColor = 0x101823,
    background = 0x070b11,
    moon = {},
    ambient = {},
    fill = {},
    // lighting
    pixelRatio,
  } = {}) {
    if (!renderer || !scene || !camera) throw new Error('NightQuality needs renderer, scene and camera');
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.presetName = preset;
    this.preset = { ...(QUALITY_PRESETS[preset] || QUALITY_PRESETS.high) };
    if (shadowMapSize) this.preset.shadowMapSize = shadowMapSize;
    if (shadowRadius) this.preset.shadowRadius = shadowRadius;
    if (exposure !== undefined) this.preset.exposure = exposure;
    if (fogDensity !== undefined) this.preset.fogDensity = fogDensity;
    if (msaa !== undefined) this.preset.msaa = msaa;
    this.aoWanted = ao === undefined ? this.preset.ao : ao;
    this.pixelRatioOverride = pixelRatio;

    this.composer = null;
    this.aoPass = null;
    this.aoActive = false;

    this.fogColor = new THREE.Color(fogColor);
    this.scene.fog = new THREE.FogExp2(this.fogColor.getHex(), this.preset.fogDensity);
    if (background !== null) this.scene.background = new THREE.Color(background);

    this._setupLights(moon, ambient, fill);
    this._applyPreset();
  }

  _setupLights(moon, ambient, fill) {
    const m = {
      color: 0x9fb4d6,
      intensity: this.preset.moonIntensity,
      position: [-90, 130, -70],
      ...moon,
    };
    const moonLight = new THREE.DirectionalLight(m.color, m.intensity);
    moonLight.name = 'moon';
    moonLight.position.set(m.position[0], m.position[1], m.position[2]);
    moonLight.target.position.set(0, 0, 0);
    moonLight.castShadow = this.preset.shadows;
    this.scene.add(moonLight);
    this.scene.add(moonLight.target);
    this.moon = moonLight;

    const a = { sky: 0x3d5372, ground: 0x171c22, intensity: this.preset.ambientIntensity, ...ambient };
    this.ambient = new THREE.HemisphereLight(a.sky, a.ground, a.intensity);
    this.ambient.name = 'ambient';
    this.scene.add(this.ambient);

    const f = { color: 0x2f4468, intensity: 0.45, position: [70, 26, 80], ...fill };
    this.fill = new THREE.DirectionalLight(f.color, f.intensity);
    this.fill.position.set(f.position[0], f.position[1], f.position[2]);
    this.fill.name = 'fill';
    this.scene.add(this.fill);
  }

  _applyPreset() {
    const p = this.preset;
    const r = this.renderer;

    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = p.exposure;
    r.shadowMap.enabled = p.shadows;
    r.shadowMap.type = p.shadowType === 'pcfsoft' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;

    if (this.moon) {
      const sh = this.moon.shadow;
      if (sh.map && sh.mapSize.x !== p.shadowMapSize) {
        sh.map.dispose();
        sh.map = null;
      }
      sh.mapSize.set(p.shadowMapSize, p.shadowMapSize);
      // texel-proportional bias: bigger maps need less
      const texelWorld = (p.shadowRadius * 2) / p.shadowMapSize;
      sh.bias = -0.0004;
      sh.normalBias = Math.max(0.02, texelWorld * 1.4);
      sh.radius = p.shadowType === 'pcfsoft' ? 3 : 2;
      sh.camera.left = -p.shadowRadius;
      sh.camera.right = p.shadowRadius;
      sh.camera.top = p.shadowRadius;
      sh.camera.bottom = -p.shadowRadius;
      sh.camera.near = 1;
      sh.camera.far = 420;
      sh.camera.updateProjectionMatrix();
      this.moon.castShadow = p.shadows;
      this.moon.intensity = p.moonIntensity !== undefined ? p.moonIntensity : this.moon.intensity;
    }
    if (this.ambient && p.ambientIntensity !== undefined) this.ambient.intensity = p.ambientIntensity;
    if (this.scene.fog && this.scene.fog.isFogExp2) this.scene.fog.density = p.fogDensity;

    const pr = this.pixelRatioOverride !== undefined
      ? this.pixelRatioOverride
      : Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, p.pixelRatio);
    this.renderer.setPixelRatio(pr);
  }

  // Loads the post-processing addons and builds the AO chain.
  // Returns true when AO is live, false when it could not run (the module then
  // renders straight to screen, so a missing addon never breaks the scene).
  async enableAO() {
    if (this.composer) return this.aoActive;
    try {
      const [ec, rp, gtao, op] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'),
        import('three/addons/postprocessing/OutputPass.js'),
      ]);
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const w = Math.max(1, size.x);
      const h = Math.max(1, size.y);
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: this.preset.msaa,
      });
      const composer = new ec.EffectComposer(this.renderer, rt);
      composer.addPass(new rp.RenderPass(this.scene, this.camera));
      const ao = new gtao.GTAOPass(this.scene, this.camera, w, h);
      ao.output = gtao.GTAOPass.OUTPUT.Default;
      ao.updateGtaoMaterial({
        radius: 0.55,
        distanceExponent: 1.3,
        thickness: 1.2,
        scale: 1.0,
        samples: 16,
        distanceFalloff: 1.0,
        screenSpaceRadius: false,
      });
      if ('blendIntensity' in ao) ao.blendIntensity = 0.85;
      composer.addPass(ao);
      composer.addPass(new op.OutputPass());
      this.composer = composer;
      this.aoPass = ao;
      this.aoActive = true;
      this._size = { w, h };
      return true;
    } catch (err) {
      this.aoActive = false;
      this.aoError = String((err && err.message) || err);
      console.warn('[night-quality] ambient occlusion unavailable, rendering without it:', this.aoError);
      return false;
    }
  }

  async init() {
    if (this.aoWanted) await this.enableAO();
    return this;
  }

  async setPreset(name) {
    this.presetName = name;
    this.preset = { ...(QUALITY_PRESETS[name] || QUALITY_PRESETS.high) };
    this.preset.moonIntensity = this.moon ? this.moon.intensity : this.preset.moonIntensity;
    this._applyPreset();
    // msaa is baked into the composer target, so rebuild it
    if (this.composer) {
      this.disposeComposer();
      if (this.aoWanted) await this.enableAO();
    }
  }

  setSize(width, height) {
    const pr = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.round(width * pr));
    const h = Math.max(1, Math.round(height * pr));
    if (this.composer) this.composer.setSize(w, h);
  }

  render(dt = 0) {
    if (this.composer && this.aoActive) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  disposeComposer() {
    if (!this.composer) return;
    if (this.aoPass && this.aoPass.dispose) this.aoPass.dispose();
    this.composer.passes.length = 0;
    this.composer = null;
    this.aoPass = null;
    this.aoActive = false;
  }

  dispose() {
    this.disposeComposer();
    if (this.moon) {
      if (this.moon.shadow.map) this.moon.shadow.map.dispose();
      this.scene.remove(this.moon);
      this.scene.remove(this.moon.target);
    }
    if (this.ambient) this.scene.remove(this.ambient);
    if (this.fill) this.scene.remove(this.fill);
  }
}

export async function createNightQuality(opts) {
  const q = new NightQuality(opts);
  await q.init();
  return q;
}

// A cheap night sky: gradient dome, moon disc with glow, a few hundred stars.
// Optional — drop it if the scene already owns its sky.
export function createNightSky({
  radius = 900,
  horizon = 0x101a28,
  zenith = 0x03060d,
  moonColor = 0xc3d6f2,
  moonDir = new THREE.Vector3(-0.55, 0.52, 0.45),
  moonSize = 0.004,
  moonGlow = 0.9,
  stars = 700,
  seed = 7,
} = {}) {
  const group = new THREE.Group();
  group.name = 'night-sky';
  const dir = moonDir.clone().normalize();

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uHorizon: { value: new THREE.Color(horizon) },
      uZenith: { value: new THREE.Color(zenith) },
      uMoonDir: { value: dir },
      uMoonColor: { value: new THREE.Color(moonColor) },
      uMoonSize: { value: moonSize },
      uGlow: { value: moonGlow },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uHorizon, uZenith, uMoonDir, uMoonColor;
      uniform float uMoonSize, uGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.7));
        float md = max(dot(d, normalize(uMoonDir)), 0.0);
        float disc = smoothstep(1.0 - uMoonSize, 1.0 - uMoonSize * 0.6, md);
        float glow = pow(md, 900.0) * uGlow * 0.35 + pow(md, 60.0) * uGlow * 0.05 + pow(md, 8.0) * uGlow * 0.012;
        col += uMoonColor * (disc * 1.8 + glow);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), mat);
  dome.frustumCulled = false;
  group.add(dome);

  if (stars > 0) {
    const pos = new Float32Array(stars * 3);
    let s = seed;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < stars; i++) {
      const u = rnd() * Math.PI * 2;
      const v = Math.acos(0.06 + rnd() * 0.94);
      const r = radius * 0.92;
      pos[i * 3] = Math.sin(v) * Math.cos(u) * r;
      pos[i * 3 + 1] = Math.cos(v) * r;
      pos[i * 3 + 2] = Math.sin(v) * Math.sin(u) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pm = new THREE.PointsMaterial({
      color: 0x9fb0c8, size: 1.6, sizeAttenuation: false,
      transparent: true, opacity: 0.65, fog: false, depthWrite: false,
    });
    group.add(new THREE.Points(g, pm));
  }

  return group;
}
