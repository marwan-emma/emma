/* Menu audio: one CC0 piano/ambient track, crossfaded into a seamless loop,
   plus synthesised UI ticks so the effects volume is a real control. */
export class MenuAudio {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.playing = false;
    this.nextStart = 0;
    this.timer = null;
    this.sources = [];
    this.vol = { master: 0.8, music: 0.30, sfx: 0.6 };
    this.voices = {};      /* chapter dialogue, keyed by filename */
    this.voiceEnd = 0;
    this.ready = false;
    this.reg = [];         /* every source we create, so nothing can hide */
    this.padNodes = [];
    this.wasRunning = false;
  }

  /* ---- source registry: name every source we start, so an audit can list them ---- */
  _track(name, src, loop) {
    const ctx = this.ctx;
    const e = { name, src, loop: !!loop, started: ctx ? ctx.currentTime : 0, ended: false };
    try { src.addEventListener('ended', () => { e.ended = true; }); } catch (err) {}
    this.reg.push(e);
    if (this.reg.length > 64) this.reg = this.reg.filter((x) => !x.ended).slice(-32);
    return e;
  }
  audit() {
    const out = [];
    const ctx = this.ctx;
    this.reg.forEach((e) => {
      if (e.ended) return;
      const t = e.src && e.src.context ? e.src.context.currentTime : (ctx ? ctx.currentTime : 0);
      out.push({ name: e.name, loop: e.loop, playing: true, t: +(t - e.started).toFixed(2), muted: this.ctxMuted || false });
    });
    if (this.staticGain) out.push({ name: 'radio-static', loop: true, playing: true, gain: +this.staticGain.gain.value.toFixed(3) });
    try {
      if (window.__cutAudio && !out.some((o) => o.name.indexOf('cutscene') >= 0)) {
        const a = window.__cutAudio;
        out.push({ name: 'element:cutscene.mp3', loop: !!a.loop, playing: !a.paused && !a.ended, currentTime: +a.currentTime.toFixed(2), muted: !!a.muted });
      }
      document.querySelectorAll('audio').forEach((a) => {
        out.push({ name: 'element:' + String(a.currentSrc || a.src || 'cutscene').split('/').pop(), loop: !!a.loop, playing: !a.paused && !a.ended, currentTime: +a.currentTime.toFixed(2), muted: !!a.muted });
      });
    } catch (err) {}
    return out;
  }
  /* backgrounding: freeze the whole graph and every media element */
  pauseAll() {
    if (this.ctx && this.ctx.state === 'running') { try { this.ctx.suspend(); this.wasRunning = true; } catch (e) {} }
  }
  resumeAll() {
    if (this.ctx && this.wasRunning) { this.wasRunning = false; try { this.ctx.resume(); } catch (e) {} }
  }
  stopStatic() {
    this.staticOn = false;
    if (this.staticGain) { try { this.staticGain.gain.value = 0; } catch (e) {} }
    /* and stop the looping source itself: leaving it running is how a hiss outlives
       the room it belongs to when the chapter swaps and nothing updates its gain */
    this.reg.forEach((e) => { if (e.name === 'radio-static' && !e.ended) { try { e.src.stop(); } catch (err) {} e.ended = true; } });
    this.reg = this.reg.filter((e) => e.name !== 'radio-static');
    this.staticGain = null;
  }
  /* kill everything: used when a chapter ends or the app is torn down */
  stopAll(fade = 0.3) {
    this.playing = false;
    clearTimeout(this.timer);
    const t = this.ctx ? this.ctx.currentTime : 0;
    try {
      if (this.master) { this.master.gain.cancelScheduledValues(t); this.master.gain.setValueAtTime(this.master.gain.value, t); this.master.gain.linearRampToValueAtTime(0.0001, t + fade); }
    } catch (e) {}
    setTimeout(() => {
      this.reg.forEach((e) => { if (!e.ended) { try { e.src.stop(); } catch (err) {} } });
      this.reg = [];
      this.padNodes.forEach((n) => { try { n.stop(); } catch (e) {} });
      this.padNodes = [];
      if (this.padEntry) { this.padEntry.ended = true; this.padEntry = null; }
      try { if (this.master) { this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setValueAtTime(this.vol.master, this.ctx.currentTime); } } catch (e) {}
    }, fade * 1000 + 60);
  }

  async init(mp3Base64, opts) {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.vol.master;
    this.master.connect(this.ctx.destination);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.vol.music;
    this.musicBus.connect(this.master);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.vol.sfx;
    this.sfxBus.connect(this.master);

    /* No track worth shipping yet: build the graph so the UI ticks and the volume
       sliders still work, and never start music or the fallback pad. */
    if (opts && opts.noMusic) { this.noMusic = true; return; }

    /* STREAMED, not decoded. An <audio> element starts playing as soon as it has
       enough of the file; decodeAudioData had to have the whole 2.2 MB first, and his
       phone always lost that race against the first tap. The element is routed through
       the music bus so the slider and master volume still drive it. */
    try {
      const el = new Audio();
      el.src = window.MUSIC_URL;   /* no theme ships: there is no track to fall back to */
      el.loop = true;          /* rendered circularly: a plain loop, no crossfade of ours */
      el.preload = 'auto';
      el.volume = 1;
      this.el = el;
      try {
        const node = this.ctx.createMediaElementSource(el);
        node.connect(this.musicBus);
      } catch (e) {
        console.warn('music element could not join the audio graph, playing direct', e);
        el.volume = this.vol.master * this.vol.music;
      }
      el.addEventListener('canplay', () => {
        this.ready = true;
        this.decodeFailed = false;
        if (this.wantMusic && !this.playing) this.startMusic();
      }, { once: true });
      el.addEventListener('error', () => {
        console.warn('menu theme failed to load, falling back to a synthesised pad');
        this.ready = false;
        this.decodeFailed = true;
        if (this.wantMusic && !this.playing) { this.playing = true; this.startPad(); }
      }, { once: true });
    } catch (e) {
      console.warn('music element unavailable', e);
      this.ready = false;
      this.decodeFailed = true;
    }
  }

  async resume() {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch (e) {} }
  }

  /* Old-radio static for the easter egg: band-passed noise with a slow crackle, one
     looping source, gain driven by how close the camera is. No asset needed. */
  startStatic() {
    if (!this.ctx || this.staticOn) return;
    this.staticOn = true;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const crackle = Math.random() < 0.0006 ? 1 : 0;
      d[i] = (Math.random() * 2 - 1) * (0.55 + 0.45 * Math.sin(i / 900)) + crackle * (Math.random() * 2 - 1);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1750; bp.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start();
    this._track('radio-static', src, true);
    this.staticGain = g;
  }

  /* His recorded line, played out of the nook radio. Loaded lazily from the page. */
  async loadRadioLine(b64) {
    if (!this.ctx || this.radioLine || !b64) return;
    try {
      const bin = atob(b64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      this.radioLine = await this.ctx.decodeAudioData(u8.buffer);
      this.radioReady = true;
    } catch (e) { console.warn('radio line decode failed', e); }
  }

  playRadioLine() {
    if (!this.ctx || !this.radioLine) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.radioLine;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1350; bp.Q.value = 0.9;
    const g = ctx.createGain(); g.gain.value = 1.15;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start();
    this._track('radio-line', src, false);
    this.lastRadioLine = ctx.currentTime;
  }

  /* ---- chapter dialogue ------------------------------------------------- */
  /* One decoded buffer per line, loaded from ./assets/voice/. A missing file is a
     warning, not a crash: the beat still fires and the subtitle still shows. */
  async loadVoice(name, url) {
    if (!this.ctx) return false;
    if (this.voices[name]) return true;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      this.voices[name] = await this.ctx.decodeAudioData(buf);
      return true;
    } catch (e) { console.warn('[voice] missing', name, e && e.message); return false; }
  }

  playVoice(name, opts) {
    const o = opts || {};
    if (!this.ctx || !this.voices[name]) return 0;
    /* a suspended context plays nothing and says nothing: try to wake it on the way in */
    if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.voices[name];
    let node = src;
    if (o.phone) {                       /* voicemail: thin it out like a phone speaker */
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 340;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3300;
      node.connect(hp); hp.connect(lp); node = lp;
    }
    const g = ctx.createGain();
    g.gain.value = o.gain === undefined ? 1.0 : o.gain;
    node.connect(g); g.connect(this.master);
    src.start();
    this._track('voice:' + name, src, false);
    this.voiceEnd = ctx.currentTime + src.buffer.duration;
    this.lastVoice = name;
    return src.buffer.duration;
  }

  voiceBusy() { return !!(this.ctx && this.voiceEnd && this.ctx.currentTime < this.voiceEnd - 0.05); }

  setStaticGain(v) {
    if (!this.staticGain || !this.ctx) return;
    const t = Math.max(0, Math.min(1, v));
    this.staticGain.gain.setTargetAtTime(t, this.ctx.currentTime, 0.12);
  }

  setVolume(kind, value01) {
    this.vol[kind] = value01;
    if (!this.ctx) return;
    const node = kind === 'master' ? this.master : kind === 'music' ? this.musicBus : this.sfxBus;
    if (node) node.gain.setTargetAtTime(value01, this.ctx.currentTime, 0.05);
  }

  startMusic() {
    if (this.noMusic) return;
    if (!this.ctx) return;
    /* the menu wants music from now on, even if the stream is not ready yet */
    this.wantMusic = true;
    if (this.playing) return;
    if (this.el) {
      if (!this.ready) return;          /* canplay starts it; the pad is only for a failure */
      this.playing = true;
      this.musicBus.gain.setValueAtTime(this.vol.music, this.ctx.currentTime);
      const p = this.el.play();
      if (p && p.catch) p.catch((e) => console.warn('menu theme play blocked', e && e.message));
      this._track('music-element', this.el, true);
      return;
    }
    if (!this.buffer) {
      /* THE HUM. The track is embedded and takes a moment to decode; the first tap on a
         phone always lands before it is ready. This branch used to start the fallback
         pad, a four note drone, and because `playing` was then true nothing ever replaced
         it when the track arrived: the menu hummed at 108/161/215/334 Hz for ever. Wait
         for the decode instead. The pad is only for a decode that has actually failed. */
      if (!this.decodeFailed) return;
      this.playing = true;
      this.startPad();
      return;
    }
    this.playing = true;
    this.nextStart = this.ctx.currentTime + 0.15;
    this.schedule();
  }

  schedule() {
    if (!this.playing || !this.buffer) return;
    const ctx = this.ctx;
    const D = this.buffer.duration;
    const xf = 3.0;
    const when = this.nextStart;
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = ctx.createGain();
    src.connect(g);
    g.connect(this.musicBus);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(1, when + xf * 0.5);
    g.gain.setValueAtTime(1, when + D - xf);
    g.gain.linearRampToValueAtTime(0.0001, when + D);
    src.start(when);
    src.stop(when + D + 0.05);
    this._track('music-loop', src, false);
    this.sources.push(src);
    src.onended = () => { const i = this.sources.indexOf(src); if (i >= 0) this.sources.splice(i, 1); };
    this.nextStart = when + D - xf;
    const ms = Math.max(250, (this.nextStart - ctx.currentTime - 1.2) * 1000);
    this.timer = setTimeout(() => this.schedule(), ms);
  }

  stopMusic(fade = 1.2) {
    if (!this.ctx) return;
    this.playing = false;
    this.wantMusic = false;
    if (this.el) { try { this.el.pause(); } catch (e) {} }
    clearTimeout(this.timer);
    const t = this.ctx.currentTime;
    const g = this.musicBus.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.0001, t + fade);
    setTimeout(() => {
      this.sources.forEach((src) => { try { src.stop(); } catch (e) {} });
      this.sources = [];
      this.padNodes.forEach((n) => { try { n.stop(); } catch (e) {} });
      this.padNodes = [];
      if (this.padEntry) { this.padEntry.ended = true; this.padEntry = null; }
      g.cancelScheduledValues(this.ctx.currentTime);
      g.setValueAtTime(this.vol.music, this.ctx.currentTime);
    }, fade * 1000 + 120);
  }

  /* only used if the mp3 fails to decode: a slow evolving pad, no samples */
  startPad() {
    const ctx = this.ctx;
    const padEntry = this._track('music-pad', { addEventListener() {}, context: ctx, stop() {} }, true);
    const chord = [110, 164.81, 220, 329.63];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    filter.Q.value = 0.4;
    filter.connect(this.musicBus);
    chord.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'sine' : 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.05;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.03 + i * 0.017;
      const lg = ctx.createGain();
      lg.gain.value = 0.028;
      lfo.connect(lg);
      lg.connect(g.gain);
      o.connect(g);
      g.connect(filter);
      o.start();
      lfo.start();
      this.padNodes.push(o, lfo);
    });
    this.padEntry = padEntry;
  }

  blip(kind) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(this.sfxBus);
    const _blipSrc = { addEventListener() {}, context: ctx };
    this._track('sfx:' + kind, _blipSrc, false);
    setTimeout(() => { const i = this.reg.findIndex((e) => e.src === _blipSrc); if (i >= 0) this.reg[i].ended = true; }, 600);
    if (kind === 'hover') {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(1450, t);
      o.frequency.exponentialRampToValueAtTime(1100, t + 0.06);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.1);
    } else if (kind === 'select') {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(120, t + 0.16);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.3);
    } else if (kind === 'back') {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(300, t);
      o.frequency.exponentialRampToValueAtTime(160, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.22);
    }
  }
}
