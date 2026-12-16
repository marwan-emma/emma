/* House build: my menu and settings, the map agent's scene, packaged as a folder
   that the Android shell serves over https://app.local/ (folder mode).
   Assets stay as files - no base64 - so the APK is roughly the folder size. */
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const SITE = path.join(ROOT, 'build/site');
const HOUSE = path.join(ROOT, 'house');
/* the boot and subtitle line has to name the chapter this build actually boots into */
const CHAPLINE = (process.env.SCENE_KIND || '').startsWith('hospital') ? 'chapter two &middot; the hospital' : 'chapter one &middot; the house';

const res = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src/menu.js')],
  bundle: true, minify: !process.env.MINIFY_OFF, format: 'iife', target: ['chrome100'],
  /* three's KTX2Loader resolves its transcoder against import.meta.url, which does not
     exist in an iife bundle: point it at the page so the basis transcoder resolves. */
  define: { 'import.meta.url': 'self.location.href' },
  write: false, legalComments: 'none',
});
const bundle = res.outputFiles[0].text;
const css = fs.readFileSync(path.join(ROOT, 'src/page.css'), 'utf8');

/* The loading screen carries no weather. Rain and the thunder flash were both removed at
   his request - not dimmed, removed - so the card is a dark house and a progress bar, and
   the menu is simply there when it finishes. */
/* THE CARD IS A FULL-SCREEN LAYER AGAIN. It was pinned to position:relative, which put it
   in the page flow as a 152 px strip at the top with the menu stacked under it, so there
   was no scene behind it and nothing that moved while the game loaded. With page.css's
   fixed inset:0 it covers the screen with a see-through gradient and the menu waits
   underneath until it fades. */
const runCss = `#bootInner{position:relative;z-index:2}
#cutMark{display:none}`;

fs.rmSync(SITE, { recursive: true, force: true });

/* Easter egg photo: if the nook's photo is present, embed it so the page carries it
   with no extra request. Absent file simply means the frame stays empty. */
let eggPhotoJs = '';
{
  const linePath = path.join(ROOT, 'house/assets/radio-line.ogg');
  if (fs.existsSync(linePath)) {
    eggPhotoJs += `<script>window.RADIO_LINE="${fs.readFileSync(linePath).toString('base64')}";</script>`;
    console.log('radio line embedded:', fs.statSync(linePath).size, 'bytes');
  }
}
for (const cand of ['house/assets/egg-photo.jpg', 'house/assets/egg-photo.png']) {
  const full = path.join(ROOT, cand);
  if (fs.existsSync(full)) {
    const mime = cand.endsWith('.png') ? 'image/png' : 'image/jpeg';
    eggPhotoJs += `<script>window.EGG_PHOTO="data:${mime};base64,${fs.readFileSync(full).toString('base64')}";</script>`;
    console.log('egg photo embedded:', cand, fs.statSync(full).size, 'bytes');
    break;
  }
}
fs.mkdirSync(SITE, { recursive: true });

const copy = (from, to, skip) => fs.cpSync(from, to, {
  recursive: true,
  filter: (src) => !(skip && skip.test(path.basename(src))),
});
copy(path.join(HOUSE, 'mod'), path.join(SITE, 'mod'));
/* The mother's source FBX must never reach the deployed site: her licence (Renderpeople
   4.3b) forbids handing the 3D data to third parties as a downloadable file, and an
   assets folder on a public host is exactly that. It stays in the repo as a local
   fallback and is excluded here. */
copy(path.join(HOUSE, 'assets'), path.join(SITE, 'assets'), /(\.orig\.glb$|^tex-small$|\.fbx$)/i);
/* Keep the APK inside the Drive upload ceiling. The baked arms.bin replaces the FBX,
   and the viewmodel textures are shipped at 256 (the full 1k sets stay in the repo). */
for (const dead of ['arms.fbx', 'fps_hands.glb', 'key.obj', 'arms/arms.glb', 'arms/skin_pale_cold.jpg']) {
  try { fs.unlinkSync(path.join(SITE, 'assets/vm', dead)); } catch (e) {}
}
const smallTex = path.join(HOUSE, 'assets/vm/tex-small');
if (fs.existsSync(smallTex)) {
  for (const f of fs.readdirSync(smallTex)) {
    fs.copyFileSync(path.join(smallTex, f), path.join(SITE, 'assets/vm/tex', f));
  }
}
fs.copyFileSync(path.join(HOUSE, 'spec.json'), path.join(SITE, 'spec.json'));

/* ---- the placement editor: its own page, its own bundle, no link from the game ---- */
{
  const ed = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/editor.js')],
    bundle: true, minify: true, format: 'iife', target: ['chrome100'],
    define: { 'import.meta.url': 'self.location.href' },
    write: false, legalComments: 'none',
  });
  fs.writeFileSync(path.join(SITE, 'editor.js'), ed.outputFiles[0].text);
  fs.writeFileSync(path.join(SITE, 'editor.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>Emma - placement editor</title>
<style>
 html,body{margin:0;height:100%;background:#0b0b0d;color:#e8e2d4;font:14px/1.5 system-ui,sans-serif;overflow:hidden}
 #edCanvas{position:fixed;inset:0}
 #edLoading{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;background:#0b0b0d;z-index:5}
 #edTitle{font-size:17px;letter-spacing:.02em;color:#f4ead6}
 #edStatus{color:#9a9184}
</style></head>
<body>
<div id="edCanvas"></div>
<div id="edLoading"><div id="edTitle">Emma &middot; placement editor</div><div id="edStatus">loading</div></div>
<script src="./editor.js"></script>
</body></html>`);
  console.log('editor page written');
}
/* Menu loop. It ships as a real file and is streamed by an <audio> element, never
   decoded up front: base64-in-the-page meant a multi-megabyte decode race against the
   first tap. The track is rendered circularly, so it is played as a plain loop. */
const MUSIC_PATH = path.join(ROOT, 'music/menu-theme.ogg');
const music = '';
fs.mkdirSync(path.join(SITE, 'music'), { recursive: true });
if (fs.existsSync(MUSIC_PATH)) fs.copyFileSync(MUSIC_PATH, path.join(SITE, 'music/menu-theme.ogg'));

const html = `<!DOCTYPE html>
<html lang="en" style="background:#04060a">
<head>
<meta charset="utf-8">
<title>EMMA - main menu</title>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<style>${css}${runCss}#pause{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;background:rgba(4,6,8,.72)}
#pause.gone{display:none}
#pauseCard{min-width:280px;padding:22px 20px;border:1px solid rgba(232,224,210,.18);border-radius:10px;background:rgba(12,14,17,.94);display:flex;flex-direction:column;gap:10px;font:600 15px/1.2 system-ui,sans-serif;color:#e8e0d2;letter-spacing:.04em}
#pauseTitle{text-align:center;font-size:13px;letter-spacing:.28em;opacity:.7;margin-bottom:6px}
#pauseCard button{all:unset;cursor:pointer;padding:10px 12px;border-radius:6px;text-align:center;background:rgba(232,224,210,.06)}
#pauseCard button:hover{background:rgba(232,224,210,.14)}
#fade{position:fixed;inset:0;z-index:120;background:#000;opacity:0;pointer-events:none;transition:opacity 1.1s ease-in-out}
#endCard{position:fixed;inset:0;z-index:130;display:flex;align-items:center;justify-content:center;background:#05060a;color:#e8e4dc;font-family:system-ui,sans-serif}
#endCard.gone{display:none}
#endInner{text-align:center}
#endMark{font:700 46px/1 system-ui,sans-serif;letter-spacing:.42em;color:#efe9de}
#endLine{margin-top:22px;font:600 15px/1 system-ui,sans-serif;letter-spacing:.34em;text-transform:uppercase;color:#8d8578}
#endCred{margin-top:14px;font:500 8.5px/1.5 system-ui,sans-serif;letter-spacing:.04em;color:rgba(232,224,210,.34);max-width:78vw;margin-left:auto;margin-right:auto}
#endSub{margin-top:10px;font:400 14px/1 system-ui,sans-serif;letter-spacing:.22em;color:#5f594f}
#endBtn{margin-top:38px;padding:14px 34px;background:transparent;border:1px solid #4a453d;color:#cfc8bb;font:600 13px/1 system-ui,sans-serif;letter-spacing:.28em;border-radius:2px}
#fade.on{opacity:1}
#chapCard{position:fixed;inset:0;z-index:121;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;transition:opacity 1.2s ease-in-out;font:600 15px/1 ui-serif,Georgia,serif;letter-spacing:.42em;text-transform:uppercase;color:rgba(232,224,210,.86);text-shadow:0 0 18px rgba(0,0,0,.9)}
#chapCard.on{opacity:1}
#cutMark{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:122;pointer-events:none;opacity:0;transition:opacity .9s ease}
#vaultBtn{position:fixed;right:10px;bottom:46px;z-index:62;display:none;width:46px;height:30px;align-items:center;justify-content:center;border-radius:15px;background:rgba(232,224,210,.10);border:1px solid rgba(232,224,210,.22);color:#e8e0d2;font:700 9px/1 system-ui,sans-serif;letter-spacing:.08em;user-select:none;touch-action:none}
body.touch #vaultBtn{display:flex}
#vaultBtn.on{background:rgba(232,224,210,.26)}
#torchBtn{position:fixed;left:10px;bottom:8px;z-index:62;display:none;width:46px;height:30px;align-items:center;justify-content:center;border-radius:15px;background:rgba(232,224,210,.10);border:1px solid rgba(232,224,210,.22);color:#e8e0d2;font:700 9px/1 system-ui,sans-serif;letter-spacing:.10em;user-select:none;touch-action:none}
body.touch #torchBtn,body.playing #torchBtn{display:flex}
#torchBtn.on{background:rgba(255,236,190,.30);border-color:rgba(255,236,190,.55)}
/* The gear sat on top of the RUN button: both pinned bottom-right, so on a phone the
   gear covered the N of RUN and the two circles overlapped. The top right corner is free,
   so settings moves there and the thumb controls keep the bottom of the screen. */
#gearBtn{position:fixed;right:6px;top:6px;z-index:62;display:none;width:30px;height:30px;align-items:center;justify-content:center;border-radius:50%;background:rgba(232,224,210,.07);border:1px solid rgba(232,224,210,.16);color:rgba(232,224,210,.82);font:600 12px/1 system-ui,sans-serif;user-select:none;touch-action:none}
body.playing #gearBtn{display:flex}
.rdesc{font:400 10px/1.3 system-ui,sans-serif;opacity:.52;margin-top:4px;letter-spacing:.02em;text-transform:none}
#ring{display:none;position:relative;width:200px;height:200px;margin:4px 0 10px}
#ring svg{transform:rotate(-90deg);display:block}
#ringTrack{fill:none;stroke:rgba(232,224,210,.13);stroke-width:1.5}
#ringFill{fill:none;stroke:#e8e0d2;stroke-width:1.5;stroke-linecap:round;stroke-dasharray:552.92;stroke-dashoffset:552.92;transition:stroke-dashoffset .38s cubic-bezier(.2,.7,.2,1)}
#ringPct{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:600 12px/1 ui-monospace,SFMono-Regular,monospace;letter-spacing:.30em;color:rgba(232,224,210,.66)}
#ring.done{animation:ringResolve 1.05s cubic-bezier(.3,.7,.2,1) forwards}
@keyframes ringResolve{0%{transform:scale(1);opacity:1}45%{transform:scale(1.04);opacity:1}100%{transform:scale(1.55);opacity:0}}

/* The creature is CC-BY: the credit is a condition of the licence, so it lives on the
   menu at every width rather than only inside Settings, where it was being pushed off
   the bottom of a phone screen and never seen. */
#creditLine{display:none;position:fixed;left:0;right:0;bottom:0;z-index:61;text-align:center;font:500 9px/1.35 system-ui,sans-serif;letter-spacing:.04em;color:rgba(232,224,210,.42);padding:8px 10px 7px;pointer-events:none;background:linear-gradient(to bottom,rgba(4,6,10,0) 0%,rgba(4,6,10,.92) 22%,rgba(4,6,10,.96) 100%)}
/* the version tag sits above the credits instead of behind them: two licence lines need
   the bottom strip, and overlapping text at 390 px read as a rendering fault */
body #footer{bottom:56px}
body.playing #creditLine{display:none}
#creditLine2{margin-top:3px;font-size:8px;line-height:1.35;opacity:.8}
@media (max-width:420px){#creditLine{font-size:8.5px;bottom:2px}}
#credits{margin-top:14px;padding-top:10px;border-top:1px solid rgba(232,224,210,.12);font:500 10px/1.5 system-ui,sans-serif;letter-spacing:.06em;color:rgba(232,224,210,.42);text-align:center;max-width:300px}
/* LIGHTNING, not a white screen. The old effect filled the whole frame with flat white
   at full opacity, which is what he objected to. This one is light: a bright cold core
   high in the sky, falling off into a blue wash, laid over the scene in screen blend so
   it brightens what is there instead of painting over it, and it strikes three times in
   under a second the way real lightning does. */
  3%{opacity:.42}
  6%{opacity:.10}
  10%{opacity:.62}
  14%{opacity:.16}
  19%{opacity:.80}
  27%{opacity:.28}
  38%{opacity:.14}
  52%{opacity:.06}
  100%{opacity:0}}
#fps.gone{display:none}#fps{display:none;position:fixed;top:8px;right:10px;z-index:60;font:600 13px/1.2 ui-monospace,monospace;color:#e8e0d2;background:rgba(0,0,0,.45);padding:4px 8px;border-radius:4px;pointer-events:none;letter-spacing:.04em}
</style>
</head>
<body style="background:#04060a;margin:0">
<div id="app"></div>
<img id="menuStill" alt="">
<div id="vig"></div>
<div id="grain"></div>

<div id="ui">
  <div id="brand">
    <div class="rule"></div>
    <h1 id="title">EMMA</h1>
    <div id="subtitle">${CHAPLINE}</div>
  </div>
  <nav id="menu">
    <!-- MEASURED: the whole game was one 1.5 MB inline script, so nothing at all appeared
         until it had downloaded and parsed - which is the download he waits through before
         he can press NEW GAME. These three entries are the same markup the game builds, so
         the menu is on screen in the first second; the game module replaces them when it
         arrives and the tap is replayed against the real UI. -->
    <button class="entry" data-action="newGame"><span class="idx">01</span><span class="txt">New game</span><span class="bar"></span></button>
    <button class="entry" data-action="settings"><span class="idx">02</span><span class="txt">Settings</span><span class="bar"></span></button>
    <button class="entry" data-action="quit"><span class="idx">03</span><span class="txt">Quit</span><span class="bar"></span></button>
  </nav>
</div>

<div id="settings" class="hidden">
  <div id="settingsTitle">Settings</div>
  <div id="rows"></div>
  <div id="credits">creature: thin_zombie by Shirk deio, CC-BY 3.0 &middot; hospital set: tevy.dev, CC0</div>
</div>

<div id="subtitleLine"></div>
<div id="fade"></div>
<div id="endCard" class="gone">
  <div id="endInner">
    <div id="endMark">EMMA</div>
    <div id="endLine">end of part one</div>
    <div id="endSub">the hospital</div>
    <div id="endCred">creature: thin_zombie by Shirk deio, CC-BY 3.0 &middot; hospital set: tevy.dev, CC0<br>motion: The data used in this project was obtained from http://mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.</div>
    <button id="endBtn">MENU</button>
  </div>
</div>
<div id="chapCard"></div>
<div id="cutMark"></div>
<div id="playHint"></div>
<div id="fps" class="gone">-- fps</div>
<div id="audioHint" class="gone">click or press any key for sound</div>
<div id="footer">v0.2 &middot; house build &middot; creature: thin_zombie by Shirk deio, CC-BY 3.0 &middot; hospital set: tevy.dev, CC0</div>
<div id="creditLine">creature: thin_zombie by Shirk deio, CC-BY 3.0 &middot; hospital set: tevy.dev, CC0<div id="creditLine2">motion: The data used in this project was obtained from http://mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.</div></div>
<div id="hint">arrows to move &middot; enter to select</div>
<div id="stick"><div id="knob"></div></div>
<div id="runBtn" aria-label="run"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="14.5" cy="4.2" r="1.9" fill="currentColor" stroke="none"/><path d="M13.2 8.2 9.4 10.1l-1.9 4.2"/><path d="M13.2 8.2l2.6 3.1 3.1 1.1"/><path d="M11.6 12.1 9.1 15.6l.4 4.1"/><path d="M11.6 12.1l2.9 2.1.9 5.4"/></svg></div>
<div id="torchBtn">TORCH</div>
<div id="gearBtn">&#9881;</div>
<div id="boot">
    <div id="bootInner">
    <h1 id="bootTitle">EMMA</h1>
    <div id="bootSub">${CHAPLINE}</div>
    <div id="ring">
      <svg viewBox="0 0 200 200" width="200" height="200" aria-hidden="true">
        <circle id="ringTrack" cx="100" cy="100" r="88"></circle>
        <circle id="ringFill" cx="100" cy="100" r="88"></circle>
      </svg>
      <div id="ringPct">0</div>
    </div>
    <div id="bootTrack"><div id="bootFill"></div></div>
    <div id="bootLabel">the forest</div>
  </div>
</div>
<div id="pause" class="gone">
  <div id="pauseCard">
    <div id="pauseTitle">PAUSED</div>
    <button data-p="resume">Continue</button>
    <button data-p="save">Save Game</button>
    <button data-p="load">Load Game</button>
    <button data-p="settings">Settings</button>
    <button data-p="quit">Quit</button>
    <div id="pauseStatus"></div>
  </div>
</div>
<div id="fade"></div>

<script>window.__errStack=[];window.addEventListener("error",function(e){window.__errStack.push(String((e.error&&e.error.stack)||e.message).slice(0,600))});window.addEventListener("unhandledrejection",function(e){window.__errStack.push("REJ "+String((e.reason&&e.reason.stack)||e.reason).slice(0,600))});</script>
<script>window.NO_MOTHER=true;window.SCENE_DEFAULTS={};window.LOWEND=true;window.NOTE_TEXT=${JSON.stringify(fs.readFileSync(path.join(ROOT,'house/note-text.txt'),'utf8').trim())};window.SCENE_KIND="${process.env.SCENE_KIND || 'house'}";window.NO_MUSIC=true;window.SCENE_LABEL=${JSON.stringify((process.env.SCENE_KIND || "").startsWith("hospital") ? {en:"the hospital",ar:"\u0627\u0644\u0645\u0633\u062a\u0634\u0641\u0649",chapter:2,build:"hospital build",buildAr:"\u0628\u0646\u0627\u0621 \u0627\u0644\u0645\u0633\u062a\u0634\u0641\u0649"} : {en:"the house",ar:"\u0627\u0644\u0628\u064a\u062a",build:"house build",buildAr:"\u0628\u0646\u0627\u0621 \u0627\u0644\u0628\u064a\u062a"})};</script>
${eggPhotoJs}\n<script>window.MUSIC_B64="";window.MUSIC_URL="";window.NO_MUSIC=true;</script>
<script>
/* the menu is tappable before the game code exists: remember the press and replay it once
   the real UI is up, and acknowledge the tap on screen in the meantime */
window.__menuPending = null;
/* when the menu was actually on screen and tappable, before the game code exists: a number
   for the load he is waiting through, not a guess */
requestAnimationFrame(function () {
  requestAnimationFrame(function () {
    var e = document.querySelector('#menu .entry');
    if (e) window.__menuPaintAt = Math.round(performance.now());
  });
});
document.addEventListener('click', function (e) {
  var b = e.target && e.target.closest ? e.target.closest('#menu .entry') : null;
  if (!b || window.__menuReady) return;
  e.preventDefault(); e.stopPropagation();
  window.__menuPending = b.dataset.action || 'newGame';
  try {
    var bi = document.getElementById('bootInner'); if (bi) { bi.style.opacity = '1'; bi.style.display = 'flex'; }
    var bt = document.getElementById('boot'); if (bt) { bt.classList.remove('gone'); bt.style.opacity = '1'; bt.style.zIndex = '90'; }
    var lbl = document.getElementById('bootLabel'); if (lbl) lbl.textContent = 'starting';
  } catch (err) {}
}, true);
</script>
<script src="./game.js" defer></script>
</body>
</html>`;

fs.writeFileSync(path.join(SITE, 'game.js'), bundle);
fs.writeFileSync(path.join(SITE, 'index.html'), html);

/* THE FIRST-LOAD MANIFEST. The loading bar used to count finished files and reached
   100 percent with 63 percent of the game still arriving. This is the exact set of files
   a cold start of chapter one fetches, measured from a real cold load (68 files, 41.99 MB
   at the time it was taken) and stored in house/firstload.json. The byte sizes are summed
   here from the built site, so the total stays true when an asset is replaced; if the SET
   of files changes, regenerate house/firstload.json from a cold load. */
{
  const listPath = path.join(HOUSE, 'firstload.json');
  if (fs.existsSync(listPath)) {
    const list = JSON.parse(fs.readFileSync(listPath, 'utf8'));
    const files = {}; let sum = 0; let missing = 0;
    for (const rel of list) {
      /* the document itself is not a fetch, so it cannot be counted by the page */
      if (/^(index\.html|editor\.html|editor\.js|sizes\.json|firstload\.json)$/.test(rel)) continue;
      const full = path.join(SITE, rel);
      if (!fs.existsSync(full)) { missing++; continue; }
      const size = fs.statSync(full).size;
      files[rel] = size; sum += size;
    }
    fs.writeFileSync(path.join(SITE, 'firstload.json'), JSON.stringify({ total: sum, count: Object.keys(files).length, files }));
    console.log('firstload.json', Object.keys(files).length, 'files', (sum / 1e6).toFixed(2), 'MB', missing ? '(' + missing + ' listed but missing)' : '');
  }
}

/* REAL BYTE TOTAL. The loading bar counted finished files, so it reached 100 percent
   with 63 percent of the data still to come. sizes.json gives the page an exact
   denominator, so the bar can move with the bytes. */
{
  const files = {};
  let sum = 0;
  const collect = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { collect(full); continue; }
      const rel = path.relative(SITE, full).split(path.sep).join('/');
      if (/^(index\.html|editor\.html|editor\.js|sizes\.json)$/.test(rel)) continue;
      const size = fs.statSync(full).size;
      files[rel] = size; sum += size;
    }
  };
  collect(SITE);
  fs.writeFileSync(path.join(SITE, 'sizes.json'), JSON.stringify({ total: sum, files }));
  console.log('sizes.json', Object.keys(files).length, 'files', (sum / 1e6).toFixed(2), 'MB');
}

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) =>
  n + (e.isDirectory() ? walk(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
const total = walk(SITE);
console.log('wrote', path.join(SITE, 'index.html'), (html.length / 1024).toFixed(0) + ' KB bundle',
  '| site total', (total / 1e6).toFixed(2), 'MB');

/* ASSET ASSERTION, and it is the whole lesson of the missing body: a GLB whose index
   buffer is empty on a primitive that has vertices loads without a single warning and
   draws nothing. Fail the build instead of finding out a week later from a frame. */
{
  const { execFileSync } = await import('child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'check-glb.mjs'), path.join(SITE, 'assets')], { stdio: 'inherit' });
}

/* ---- placeholders that must not survive to a release build ---- */
{
  const fs2 = await import('node:fs');
  const path2 = await import('node:path');
  const hits = [];
  const walk = (dir) => {
    for (const e of fs2.readdirSync(dir, { withFileTypes: true })) {
      const f = path2.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|mjs|html)$/.test(e.name)) {
        const t = fs2.readFileSync(f, 'utf8');
        if (t.includes('PLACEHOLDER_AUDIO')) hits.push(path2.relative(ROOT, f));
      }
    }
  };
  try { walk(path2.join(ROOT, 'src')); } catch (e) {}
  if (hits.length) console.log('!! PLACEHOLDER AUDIO IN THIS BUILD: switch click is code-generated and needs a recorded switch -> ' + hits.join(', '));
}
