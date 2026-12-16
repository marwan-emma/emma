/* Story beats: spoken lines fired by where the player is.

   A line fires once, when the player comes inside its radius, and lines never
   overlap - a line waits for the one before it to finish. Silence is the point,
   so the queue is short and nothing repeats.
*/
export function makeBeats(audio, lines, opts) {
  const o = opts || {};
  const say = o.say || (() => {});
  const base = o.base || './assets/voice/';
  const seq = !!o.seq;
  const done = new Set();
  const firedAt = {};
  let pending = null, holdUntil = 0, timer = null;

  function fire(l) {
    done.add(l.file);
    if (typeof window !== 'undefined') (window.__beatLog = window.__beatLog || []).push(l.file);
    firedAt[l.file] = performance.now() / 1000;
    const dur = audio.playVoice(l.file, l.opts || {});
    if (l.text) say(l.text, Math.max(2.2, (dur || 2.2) + 0.6));
    /* a line can carry its own side effect: the phone starts ringing on the line where
       Emma finds it, not on a timer that could drift out of step with the voice */
    if (typeof l.onFire === 'function') { try { l.onFire(); } catch (e) {} }
    if (l.after) timer = setTimeout(l.after, (dur || 1) * 1000 + 400);
  }

  return {
    async preload(progress) {
      for (let i = 0; i < lines.length; i++) {
        await audio.loadVoice(lines[i].file, base + lines[i].file);
        if (progress) progress((i + 1) / lines.length);
      }
    },
    update(pos, now) {
      if (pending && now >= holdUntil) { fire(pending); pending = null; }
      if (pending || audio.voiceBusy()) return;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        const d = Math.hypot(pos.x - l.at[0], pos.z - l.at[2]);
        if (seq) {
          /* linear chapter: only the next unheard line is eligible, so walking
             back through a room cannot replay or reorder the story */
          let next = -1;
          for (let k = 0; k < lines.length; k++) if (!done.has(lines[k].file)) { next = k; break; }
          if (next !== i) continue;
          /* CATCH-UP. A line only fires inside its own radius, so a player who walks
             past a spot without stopping used to stall the queue for good: the next
             line was unreachable, and with it every line after it and the phone they
             trigger. If the player has reached a LATER line's spot, this one is behind
             them and fires now. */
          if (d > l.r) {
            let past = false;
            for (let k = i + 1; k < lines.length; k++) {
              const q = lines[k];
              if (Math.hypot(pos.x - q.at[0], pos.z - q.at[2]) <= q.r) { past = true; break; }
            }
            if (!past) continue;
          }
        }
        if (done.has(l.file)) continue;
        /* a line can be held back until the scene that owns its moment has finished,
           so chapter dialogue never talks over the opening beat */
        if (typeof l.when === 'function' && !l.when()) continue;
        if (l.afterFile) {
          const t0 = firedAt[l.afterFile];
          if (t0 === undefined || (now - t0) < (l.delay || 0)) continue;
        }
        if (l.y !== undefined && Math.abs(pos.y - l.y) > 1.5) continue;
        if (d <= l.r) { pending = l; holdUntil = now + 0.4; return; }
        if (seq && d > l.r) { pending = l; holdUntil = now + 0.4; return; }
      }
    },
    reset() { done.clear(); pending = null; if (timer) clearTimeout(timer); },
    done,
  };
}
