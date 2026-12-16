/* REAL BYTES, NOT FINISHED FILES.

   He caught the old bar: it counted finished files, so it reached 100 percent with
   63 percent of the game still downloading, and the last 20 MB arrived under a full
   bar labelled "ready". This counts the bytes as they actually arrive, so the bar
   moves inside a 16.7 MB model instead of jumping when the file ends.

   It works by cloning each response and reading the clone: the page's own copy of the
   response is untouched, so nothing that downloads is slowed or changed. */

let loaded = 0;
let total = 0;   /* sum of the Content-Length of every request the page has started */
const sizes = new Map();   /* url -> byte size, from the build's first-load manifest */
/* a file counted once must not be counted again: the same texture can arrive through a
   fetch and through an <img>, and counting both put the bar past its own total */
const counted = new Set();
const subs = new Set();

export function netStats() { return { loaded, total }; }

export function onNet(fn) { subs.add(fn); return () => subs.delete(fn); }

export function setNetTotal(n) { if (n > 0) { total = n; fire(); } }

/* Textures load through <img> elements, whose bytes no fetch or XHR hook can see. The
   manifest knows each file's size, so an image is counted the moment it loads: that is
   what makes the bar able to reach the end without pretending. */
export function setNetSizes(files) {
  if (!files) return;
  for (const k of Object.keys(files)) sizes.set(k.split('/').pop(), files[k]);
}

function installImageCount() {
  if (typeof HTMLImageElement === 'undefined') return;
  const proto = HTMLImageElement.prototype;
  if (proto.__netWrapped) return;
  proto.__netWrapped = true;
  const desc = Object.getOwnPropertyDescriptor(proto, 'src');
  if (!desc || !desc.set) return;
  Object.defineProperty(proto, 'src', {
    configurable: true,
    enumerable: desc.enumerable,
    get() { return desc.get.call(this); },
    set(v) {
      try {
        const name = String(v || '').split('/').pop().split('?')[0];
        const n = sizes.get(name) || 0;
        if (n && !counted.has(name)) {
          counted.add(name);
          this.addEventListener('load', () => bump(n), { once: true });
        }
      } catch (e) {}
      return desc.set.call(this, v);
    },
  });
}

function fire() { for (const f of subs) { try { f(loaded, total); } catch (e) {} } }

function bump(n) { if (!n) return; loaded += n; fire(); }

export function installNetProgress() {
  if (typeof window === 'undefined' || window.__netProgress) return;
  window.__netProgress = true;
  /* XHR as well as fetch: the FBX and texture loaders go through it, and counting only
     fetch left about 7 MB of the first load invisible to the bar. */
  const XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype && !XHR.prototype.__netWrapped) {
    XHR.prototype.__netWrapped = true;
    const open = XHR.prototype.open;
    XHR.prototype.open = function () {
      try {
        try { const nm = String(arguments[1] || '').split('/').pop().split('?')[0]; if (nm) counted.add(nm); } catch (e) {}
        this.addEventListener('progress', (e) => {
          if (!e) return;
          const prev = this.__netPrev || 0;
          if (e.loaded > prev) { bump(e.loaded - prev); this.__netPrev = e.loaded; }
        });
        this.addEventListener('load', () => {
          const prev = this.__netPrev || 0;
          const full = +this.getResponseHeader('content-length') || 0;
          if (full > prev) { bump(full - prev); this.__netPrev = full; }
        });
      } catch (e) {}
      return open.apply(this, arguments);
    };
  }
  installImageCount();
  const orig = window.fetch;
  if (typeof orig !== 'function') return;
  window.fetch = function (input, init) {
    const p = orig.call(this, input, init);
    p.then((res) => {
      try {
        if (!res) return;
        const len = +res.headers.get('content-length') || 0;
        /* THE DENOMINATOR IS WHAT THE PAGE HAS ACTUALLY ASKED FOR, not a guess at the
           whole site: every started request adds its own length, so the bar measures
           real progress on real requests and reaches the end when they are done. */
        if (len > 0) { total += len; fire(); }
        try { const nm = String((input && input.url) || input || '').split('/').pop().split('?')[0]; if (nm) counted.add(nm); } catch (e) {}
        if (!res.body || typeof res.clone !== 'function') { if (len > 0) bump(len); return; }
        const type = String(res.headers.get('content-type') || '');
        if (/json|text\/html/i.test(type)) { if (len > 0) bump(len); return; }
        const clone = res.clone();
        (async () => {
          const reader = clone.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) bump(value.byteLength);
          }
        })().catch(() => {});
      } catch (e) {}
    }).catch(() => {});
    return p;
  };
}
