// perf-budget.js - the numbers EMMA is allowed to spend on a Redmi 10C, checked live.
//   import { checkBudget, mountOverlay } from './perf-budget.js';
//   mountOverlay(renderer);                       // dev only: small corner readout
//   const r = checkBudget(renderer, frameMs);     // {ok, problems[]}
export const BUDGET = {
  drawCalls: 120,        // hard ceiling 200
  triangles: 250000,     // in view, Lambert/unlit. Use 120000 if any Standard/PBR material is on screen
  frameMs: 25,           // 33 ms is 30 fps; stay under 25 in the busiest room
  pixelRatio: 1.25,      // panel is 1650x720; above this you are paying for pixels you cannot see
};

export function checkBudget(renderer, frameMs) {
  const info = renderer && renderer.info && renderer.info.render ? renderer.info.render : { calls: 0, triangles: 0 };
  const pr = renderer && renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
  const problems = [];
  if (info.calls > BUDGET.drawCalls) problems.push(`draw calls ${info.calls} over ${BUDGET.drawCalls}`);
  if (info.triangles > BUDGET.triangles) problems.push(`triangles ${info.triangles} over ${BUDGET.triangles}`);
  if (frameMs && frameMs > BUDGET.frameMs) problems.push(`frame ${frameMs.toFixed(1)} ms over ${BUDGET.frameMs}`);
  if (pr > BUDGET.pixelRatio) problems.push(`pixelRatio ${pr} over ${BUDGET.pixelRatio}`);
  return { ok: problems.length === 0, calls: info.calls, triangles: info.triangles, pixelRatio: pr, problems };
}

export function mountOverlay(renderer) {
  if (typeof document === 'undefined') return null;
  const el = document.createElement('div');
  /* MEASURED: this overlay sat at left 8, top 8, which is exactly where the objective panel
     sits (left 12, top 12), so turning the frame counter on in Settings put the numbers on
     top of the mission lines he needs to read. Moved to the top right, below the gear, where
     nothing else is drawn. */
  el.style.cssText = 'position:fixed;right:8px;top:56px;z-index:9999;font:12px monospace;padding:4px 6px;' +
    'background:rgba(0,0,0,.55);color:#0f0;border-radius:4px;pointer-events:none;white-space:pre';
  document.body.appendChild(el);
  let last = performance.now(), worst = 0;
  const tick = () => {
    const now = performance.now();
    const ms = now - last; last = now;
    worst = Math.max(worst * 0.98, ms);
    const r = checkBudget(renderer, ms);
    el.textContent = `${(1000 / ms).toFixed(0)} fps  ${ms.toFixed(1)} ms\n${r.calls} calls  ${r.triangles} tris\ndpr ${r.pixelRatio}`;
    el.style.color = r.ok ? '#0f0' : '#f44';
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return el;
}
