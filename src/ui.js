/* Menu and settings UI: DOM overlay, keyboard + mouse navigation, real settings. */

export const STRINGS = {
  en: {
    title: 'EMMA', subtitle: 'chapter one \u00b7 the porch', footer: 'v0.1 \u00b7 porch build',
    play: 'Play', settings: 'Settings', quit: 'Quit', back: 'Back',
    continue: 'Continue', newGame: 'New game', loadGame: 'Load game',
    hint: 'Arrows to move \u00b7 Enter to select', hintTouch: 'Tap to select',
    audioHint: 'Tap for sound',
    s_master: 'Master volume', s_music: 'Music volume', s_sfx: 'Effects volume',
    s_sens: 'Sensitivity', s_invert: 'Invert vertical look', s_fov: 'Field of view',
    s_bright: 'Brightness', s_display: 'Display mode', s_quality: 'Render quality', s_autoQ: 'Automatic quality',
    s_shadows: 'Shadows', s_lang: 'Language', s_subs: 'Subtitles',
    on: 'On', off: 'Off', full: 'Fullscreen', window: 'Windowed',
    low: 'Low', med: 'Medium', high: 'High',
    en: 'English', ar: 'Arabic',
    settingsTitle: 'Settings',
    quitLine: 'Close the tab or window to exit.',
    subtitleLine: 'The lamp was still on when she came back.',
  },
  ar: {
    title: '\u0625\u064a\u0645\u0627', subtitle: '\u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u0623\u0648\u0644 \u00b7 \u0627\u0644\u0634\u0631\u0641\u0629',
    footer: '\u0627\u0644\u0646\u0633\u062e\u0629 0.1 \u00b7 \u0628\u0646\u0627\u0621 \u0627\u0644\u0634\u0631\u0641\u0629',
    play: '\u0627\u0628\u062f\u0623', settings: '\u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a', quit: '\u062e\u0631\u0648\u062c',
    continue: 'Continue', newGame: 'New game', loadGame: 'Load game',
    back: '\u0631\u062c\u0648\u0639',
    hint: '\u0627\u0644\u0623\u0633\u0647\u0645 \u0644\u0644\u062a\u0646\u0642\u0644 \u00b7 Enter \u0644\u0644\u0627\u062e\u062a\u064a\u0627\u0631', hintTouch: '\u0627\u0636\u063a\u0637 \u0644\u0644\u0627\u062e\u062a\u064a\u0627\u0631',
    audioHint: '\u0627\u0636\u063a\u0637 \u0644\u062a\u0634\u063a\u064a\u0644 \u0627\u0644\u0635\u0648\u062a',
    s_master: '\u0645\u0633\u062a\u0648\u0649 \u0627\u0644\u0635\u0648\u062a \u0627\u0644\u0639\u0627\u0645',
    s_music: '\u0627\u0644\u0645\u0648\u0633\u064a\u0642\u0649', s_sfx: '\u0627\u0644\u0645\u0624\u062b\u0631\u0627\u062a \u0627\u0644\u0635\u0648\u062a\u064a\u0629',
    s_sens: '\u062d\u0633\u0627\u0633\u064a\u0629 \u0627\u0644\u0645\u0627\u0648\u0633',
    s_invert: '\u0639\u0643\u0633 \u0627\u0644\u062d\u0631\u0643\u0629 \u0627\u0644\u0631\u0623\u0633\u064a\u0629',
    s_fov: '\u0632\u0627\u0648\u064a\u0629 \u0627\u0644\u0631\u0624\u064a\u0629', s_bright: '\u0627\u0644\u0633\u0637\u0648\u0639',
    s_display: '\u0637\u0631\u064a\u0642\u0629 \u0627\u0644\u0639\u0631\u0636', s_quality: '\u062c\u0648\u062f\u0629 \u0627\u0644\u0631\u0633\u0645', s_autoQ: '\u062c\u0648\u062f\u0629 \u062a\u0644\u0642\u0627\u0626\u064a\u0629',
    s_shadows: '\u0627\u0644\u0638\u0644\u0627\u0644', s_lang: '\u0627\u0644\u0644\u063a\u0629', s_subs: '\u0627\u0644\u062a\u0631\u062c\u0645\u0629 \u0627\u0644\u0646\u0635\u064a\u0629',
    on: '\u0645\u0641\u0639\u0644', off: '\u0645\u063a\u0644\u0642', full: '\u0645\u0644\u0621 \u0627\u0644\u0634\u0627\u0634\u0629',
    window: '\u0646\u0627\u0641\u0630\u0629', low: '\u0645\u0646\u062e\u0641\u0636', med: '\u0645\u062a\u0648\u0633\u0637',
    high: '\u0639\u0627\u0644\u064a', en: '\u0627\u0644\u0625\u0646\u062c\u0644\u064a\u0632\u064a\u0629', ar: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629',
    settingsTitle: '\u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a',
    quitLine: '\u0623\u063a\u0644\u0642 \u0627\u0644\u062a\u0628\u0648\u064a\u0628 \u0644\u0644\u062e\u0631\u0648\u062c.',
    subtitleLine: '\u0627\u0644\u0644\u0645\u0628\u0629 \u0643\u0627\u0646\u062a \u0645\u0627\u0632\u0627\u0644\u062a \u0645\u0646\u0648\u0631\u0629 \u0644\u0645\u0627 \u0631\u062c\u0639\u062a.',
  },
};

/* the page names its scene, so the menu copy follows the build */
if (typeof window !== 'undefined' && window.SCENE_LABEL) {
  const L = window.SCENE_LABEL;
  const num = L.chapter === 2 ? 'two' : 'one';
  const numAr = L.chapter === 2 ? '\u0627\u0644\u062b\u0627\u0646\u064a' : '\u0627\u0644\u0623\u0648\u0644';
  if (L.en) STRINGS.en.subtitle = 'chapter ' + num + ' \u00b7 ' + L.en;
  if (L.ar) STRINGS.ar.subtitle = '\u0627\u0644\u0641\u0635\u0644 ' + numAr + ' \u00b7 ' + L.ar;
  if (L.build) STRINGS.en.footer = 'v0.2 \u00b7 ' + L.build;
  if (L.buildAr) STRINGS.ar.footer = '\u0627\u0644\u0646\u0633\u062e\u0629 0.2 \u00b7 ' + L.buildAr;
}

const DEFAULTS = {
  master: 80, music: 55, sfx: 60, sens: 1.0, invertY: 0, fov: 62,
  brightness: 100, display: 0, quality: 2, shadows: 1, lang: 'en', subs: 1, fps: 0, autoQ: 1,
};

/* a build can choose its own starting preset, e.g. a phone build that starts light */
if (typeof window !== 'undefined' && window.SCENE_DEFAULTS) Object.assign(DEFAULTS, window.SCENE_DEFAULTS);

export class MenuUI {
  constructor(app) {
    this.app = app;                 // { audio, onPlay, onQuit, apply }
    this.settings = Object.assign({}, DEFAULTS, loadSettings());
    this.lang = this.settings.lang;
    this.screen = 'menu';           // menu | settings | playing
    this.index = 0;
    this.row = 0;
    this.rows = [];
    this.entries = [];
    this.el = {
      ui: document.getElementById('ui'),
      menu: document.getElementById('menu'),
      title: document.getElementById('title'),
      subtitle: document.getElementById('subtitle'),
      footer: document.getElementById('footer'),
      hint: document.getElementById('hint'),
      settings: document.getElementById('settings'),
      rows: document.getElementById('rows'),
      settingsTitle: document.getElementById('settingsTitle'),
      fade: document.getElementById('fade'),
      subtitleLine: document.getElementById('subtitleLine'),
    };
    this.buildDefs();
    this.renderMenu();
    this.bindInput();
    this.applyAll(true);
  }

  get t() { return STRINGS[this.lang]; }

  buildDefs() {
    const s = this.settings;
    const S = () => this.settings;
    const set = (k, v) => { this.settings[k] = v; saveSettings(this.settings); };
    this.defs = [
      { id: 'master', type: 'slider', min: 0, max: 100, step: 5, get: () => S().master, set: (v) => { set('master', v); this.app.audio.setVolume('master', v / 100); } },
      { id: 'sfx', type: 'slider', min: 0, max: 100, step: 5, get: () => S().sfx, set: (v) => { set('sfx', v); this.app.audio.setVolume('sfx', v / 100); this.app.audio.blip('select'); } },
      { id: 'sens', type: 'slider', min: 0.2, max: 3, step: 0.05, get: () => S().sens, set: (v) => { set('sens', v); this.app.apply.look(); } },
      { id: 'invertY', key: 'invert', type: 'toggle', get: () => S().invertY, set: (v) => { set('invertY', v); this.app.apply.look(); } },
      { id: 'fov', type: 'slider', min: 60, max: 100, step: 1, get: () => S().fov, set: (v) => { set('fov', v); this.app.apply.camera(); } },
      { id: 'brightness', key: 'bright', type: 'slider', min: 60, max: 160, step: 2, get: () => S().brightness, set: (v) => { set('brightness', v); this.app.apply.exposure(); } },
      { id: 'display', type: 'select', options: ['window', 'full'], get: () => S().display, set: (v) => { set('display', v); this.app.apply.display(v); } },
      { id: 'quality', type: 'slider', min: 0, max: 4, step: 1, get: () => (S().quality || 0) * 2, set: (v) => { set('quality', v / 2); set('autoQ', 0); this.app.apply.quality(Math.round(v / 2)); this.app.apply.autoQ(0); } },
      { id: 'autoQ', type: 'toggle', get: () => S().autoQ !== 0, set: (v) => { set('autoQ', v ? 1 : 0); this.app.apply.autoQ(v); } },
      { id: 'shadows', type: 'toggle', get: () => S().shadows, set: (v) => { set('shadows', v); this.app.apply.shadows(); } },
      { id: 'lang', type: 'select', options: ['en', 'ar'], get: () => (this.lang === 'ar' ? 1 : 0), set: (v) => { this.lang = v ? 'ar' : 'en'; set('lang', this.lang); this.renderAll(); this.app.apply.lang(); } },
      { id: 'fps', type: 'toggle', get: () => S().fps, set: (v) => { set('fps', v); this.app.apply.fps(v); } },
      { id: 'subs', type: 'select', options: ['off', 'small', 'big'], get: () => S().subs, set: (v) => { set('subs', v); this.app.apply.subtitles(); } },
      { id: 'subpos', type: 'select', options: ['bottom', 'middle', 'top'], get: () => S().subpos || 0, set: (v) => { set('subpos', v); this.app.apply.subtitles(); } },
    ];
  }

  label(def) { return this.t['s_' + (def.key || def.id)] || def.id; }

  /* every setting says what it does, in one line */
  desc(def) {
    const D = {
      master: 'How loud the whole game is.',
      sfx: 'How loud footsteps, doors and the torch are.',
      sens: 'How far the view turns when you drag.',
      invert: 'Push up to look down.',
      fov: 'How much of the world fits on screen.',
      bright: 'Lifts or lowers the picture.',
      display: 'Full screen or windowed.',
      quality: 'Lowest to highest. Higher looks better and costs more.',
      shadows: 'Draw shadows. Costs frame rate.',
      lang: 'The language of the menus.',
      fps: 'Show the real frame rate in the corner.',
      autoQ: 'Let the game trade resolution for a steady frame rate. Moving render quality above turns this off.',
      subs: 'Arabic subtitles off, small or big.',
      subpos: 'Where the subtitles sit on the screen.',
    };
    return D[def.key || def.id] || '';
  }

  valueText(def) {
    const v = def.get();
    if (def.type === 'toggle') return v ? this.t.on : this.t.off;
    if (def.type === 'select') return this.t[def.options[v]] || def.options[v];
    if (def.id === 'quality') return [this.t.lowest, this.t.low, this.t.med, this.t.high, this.t.highest][Math.max(0, Math.min(4, v))] || v;
    if (def.id === 'sens') return Number(v).toFixed(2);
    if (def.id === 'fov') return v + '\u00b0';
    return v + (def.id === 'brightness' ? '%' : '');
  }

  renderMenu() {
    const t = this.t;
    this.el.title.textContent = t.title;
    this.el.subtitle.textContent = t.subtitle;
    this.el.footer.textContent = t.footer;
    this.el.hint.textContent = ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) ? t.hintTouch : t.hint;
    /* Continue, New game, Settings, Quit. He asked for save, new game and load to exist
       in the brief, and a save you can only reach from the pause menu after starting a
       fresh game is not a save: Continue reads the stored one before anything starts. */
    let hasSave = false;
    try { hasSave = !!localStorage.getItem('emma.save.v1'); } catch (e) { hasSave = false; }
    const items = [];
    if (hasSave) items.push({ action: 'continue', label: t.continue });
    items.push({ action: 'newGame', label: t.newGame });
    items.push({ action: 'settings', label: t.settings });
    items.push({ action: 'quit', label: t.quit });
    this.el.menu.innerHTML = '';
    this.entries = items.map((it, i) => {
      const b = document.createElement('button');
      b.className = 'entry';
      b.dataset.action = it.action;
      b.innerHTML = '<span class="idx">0' + (i + 1) + '</span><span class="txt">' + it.label + '</span><span class="bar"></span>';
      b.addEventListener('mouseenter', () => { if (this.screen !== 'menu') return; this.index = i; this.paintMenu(); this.app.audio.blip('hover'); });
      b.addEventListener('click', (e) => { e.preventDefault(); this.index = i; this.activate(); });
      this.el.menu.appendChild(b);
      return b;
    });
    this.paintMenu();
    this.el.settings.classList.add('hidden');
    this.el.ui.classList.remove('dim');
    this.screen = 'menu';
    this.el.ui.dir = this.lang === 'ar' ? 'rtl' : 'ltr';
    if (this.el.subtitleLine) this.el.subtitleLine.textContent = t.subtitleLine;
  }

  paintMenu() {
    this.entries.forEach((b, i) => b.classList.toggle('sel', i === this.index));
  }

  renderSettings() {
    const t = this.t;
    /* what device this is, on the settings screen where he can see it: the tier, and the
       numbers it was chosen from, so "weak" is not a mood but a measurement */
    const D = (typeof window !== 'undefined' && window.DEVICE) || null;
    this.el.settingsTitle.textContent = t.settingsTitle + (D ? '  \u00b7  device ' + D.label + ' (tier ' + D.tier + ')' : '');
    this.el.rows.innerHTML = '';
    this.rows = [];
    this.defs.forEach((def, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      const left = document.createElement('div');
      left.className = 'rlabel';
      left.textContent = this.label(def);
      const dsc = document.createElement('div');
      dsc.className = 'rdesc';
      dsc.textContent = this.desc(def);
      left.appendChild(dsc);
      const right = document.createElement('div');
      right.className = 'rvalue';
      if (def.type === 'slider') {
        const track = document.createElement('div');
        track.className = 'track';
        const fill = document.createElement('div');
        fill.className = 'fill';
        const pct = ((def.get() - def.min) / (def.max - def.min)) * 100;
        fill.style.width = pct + '%';
        track.appendChild(fill);
        right.appendChild(track);
      }
      const val = document.createElement('span');
      val.className = 'num';
      val.textContent = this.valueText(def);
      right.appendChild(val);
      if (def.type === 'select') {
        const arrowL = document.createElement('span'); arrowL.className = 'arrow'; arrowL.textContent = '\u2039';
        const arrowR = document.createElement('span'); arrowR.className = 'arrow'; arrowR.textContent = '\u203a';
        right.insertBefore(arrowL, right.firstChild);
        right.appendChild(arrowR);
      }
      row.appendChild(left);
      row.appendChild(right);
      row.addEventListener('mouseenter', () => { if (this.screen !== 'settings') return; this.row = i; this.paintSettings(); this.app.audio.blip('hover'); });
      row.addEventListener('click', (e) => {
        if (this.screen !== 'settings') return;
        this.row = i;
        const rect = row.getBoundingClientRect();
        const rel = (e.clientX - rect.left) / rect.width;
        if (def.type === 'slider') {
          const v = def.min + (def.max - def.min) * Math.min(1, Math.max(0, rel));
          def.set(Math.round(v / def.step) * def.step);
          this.refreshRow(i);
        } else {
          this.step(i, 1);
        }
        this.paintSettings();
      });
      this.el.rows.appendChild(row);
      this.rows.push(row);
    });
    // back row
    const back = document.createElement('div');
    back.className = 'row backrow';
    back.innerHTML = '<div class="rlabel">' + t.back + '</div><div class="rvalue"><span class="num">‹</span></div>';
    back.addEventListener('click', () => this.closeSettings());
    back.addEventListener('mouseenter', () => { this.row = this.defs.length; this.paintSettings(); this.app.audio.blip('hover'); });
    this.el.rows.appendChild(back);
    this.rows.push(back);
    this.el.settings.dir = this.lang === 'ar' ? 'rtl' : 'ltr';
    this.paintSettings();
  }

  refreshRow(i) {
    const def = this.defs[i];
    const row = this.rows[i];
    if (!row) return;
    const val = row.querySelector('.num');
    if (val) val.textContent = this.valueText(def);
    const fill = row.querySelector('.fill');
    if (fill && def.type === 'slider') fill.style.width = ((def.get() - def.min) / (def.max - def.min)) * 100 + '%';
  }

  paintSettings() {
    this.rows.forEach((r, i) => r.classList.toggle('sel', i === this.row));
  }

  renderAll() {
    const wasSettings = this.screen === 'settings';
    this.renderMenu();
    if (wasSettings) this.openSettings();
  }

  openSettings() {
    this.screen = 'settings';
    this.row = 0;
    this.el.ui.classList.add('dim');
    this.el.settings.classList.remove('hidden');
    this.renderSettings();
  }

  closeSettings() {
    this.app.audio.blip('back');
    this.screen = 'menu';
    this.el.settings.classList.add('hidden');
    this.el.ui.classList.remove('dim');
    this.renderMenu();
  }

  step(i, dir) {
    const def = this.defs[i];
    if (!def) return;
    if (def.type === 'slider') {
      def.set(Math.min(def.max, Math.max(def.min, +(def.get() + dir * def.step).toFixed(2))));
      this.refreshRow(i);
    } else if (def.type === 'toggle') {
      def.set(def.get() ? 0 : 1);
      this.refreshRow(i);
      this.app.audio.blip('hover');
    } else if (def.type === 'select') {
      const n = def.options.length;
      const cur = def.get();
      def.set((cur + dir + n) % n);
      this.refreshRow(i);
      this.app.audio.blip('hover');
    }
  }

  activate() {
    const action = this.entries[this.index].dataset.action;
    this.app.audio.blip('select');
    if (action === 'play') this.play();
    else if (action === 'continue') { window.__emmaPendingLoad = true; this.play(); }
    else if (action === 'newGame') { if (window.__emmaNewGame) window.__emmaNewGame(); this.play(); }
    else if (action === 'settings') this.openSettings();
    else if (action === 'quit') this.quit();
  }

  play() {
    this.screen = 'playing';
    ['hint', 'footer', 'audioHint'].forEach((id) => { const el = document.getElementById(id); if (el) el.classList.add('gone'); });
    this.el.fade.classList.add('black');
    setTimeout(() => {
      this.el.ui.classList.add('gone');
      this.app.onPlay();
      this.el.fade.classList.remove('black');
    }, 620);
  }

  quit() {
    this.screen = 'quit';
    this.el.fade.classList.add('black');
    if (window.Android && window.Android.quitApp) {
      setTimeout(() => { try { window.Android.quitApp(); } catch (e) {} }, 700);
      return;
    }
    setTimeout(() => {
      try { window.close(); } catch (e) {}
      const line = document.createElement('div');
      line.id = 'quitline';
      line.textContent = this.t.quitLine;
      document.body.appendChild(line);
      requestAnimationFrame(() => line.classList.add('show'));
    }, 620);
  }

  bindInput() {
    const firstGesture = () => { this.app.audio.resume(); if (!window.NO_MUSIC) this.app.audio.startMusic(); document.getElementById('audioHint') && document.getElementById('audioHint').classList.add('gone'); };
    window.addEventListener('pointerdown', firstGesture, { once: false });
    window.addEventListener('keydown', firstGesture, { once: false });

    window.addEventListener('keydown', (e) => {
      if (this.screen === 'playing') return;
      const k = e.key;
      if (this.screen === 'menu') {
        if (k === 'ArrowDown' || k === 's' || k === 'S') { this.index = (this.index + 1) % 3; this.paintMenu(); this.app.audio.blip('hover'); e.preventDefault(); }
        else if (k === 'ArrowUp' || k === 'w' || k === 'W') { this.index = (this.index + 2) % 3; this.paintMenu(); this.app.audio.blip('hover'); e.preventDefault(); }
        else if (k === 'Enter' || k === ' ') { this.activate(); e.preventDefault(); }
      } else if (this.screen === 'settings') {
        const n = this.rows.length;
        if (k === 'ArrowDown' || k === 's') { this.row = (this.row + 1) % n; this.paintSettings(); this.app.audio.blip('hover'); e.preventDefault(); }
        else if (k === 'ArrowUp' || k === 'w') { this.row = (this.row + n - 1) % n; this.paintSettings(); this.app.audio.blip('hover'); e.preventDefault(); }
        else if (k === 'ArrowLeft' || k === 'a') { if (this.row < this.defs.length) this.step(this.row, -1); e.preventDefault(); }
        else if (k === 'ArrowRight' || k === 'd') { if (this.row < this.defs.length) this.step(this.row, 1); e.preventDefault(); }
        else if (k === 'Enter' || k === ' ') {
          if (this.row >= this.defs.length) this.closeSettings();
          else this.step(this.row, 1);
          e.preventDefault();
        } else if (k === 'Escape' || k === 'Backspace') { this.closeSettings(); e.preventDefault(); }
      }
    });
  }

  applyAll(initial) {
    const a = this.app.apply;
    this.app.audio.setVolume('master', this.settings.master / 100);
    this.app.audio.setVolume('music', this.settings.music / 100);
    this.app.audio.setVolume('sfx', this.settings.sfx / 100);
    a.camera(); a.exposure(); a.quality(this.settings.quality); a.autoQ(this.settings.autoQ !== 0); a.shadows(); a.lang(); a.subtitles(); a.fps(this.settings.fps); a.look();
    if (!initial) a.display(this.settings.display);
  }
}

function loadSettings() {
  try { return JSON.parse(localStorage.getItem('emma.settings') || '{}'); } catch (e) { return {}; }
}
function saveSettings(s) {
  try { localStorage.setItem('emma.settings', JSON.stringify(s)); } catch (e) {}
}
