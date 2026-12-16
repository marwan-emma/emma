/* CREDITS — one config object, nothing clever. He has not confirmed the wording yet, so a
   change must be one edit here and nothing else. Rules from him: English capitals, no
   reference to the girl or her name anywhere, and the chapter two voice over is credited
   to nobody, with exclamation marks instead of a name. That last entry is deliberate. */
export const CREDITS = {
  title: 'EMMA',
  roles: [
    { name: 'MARWAN', role: 'Voice Over' },
    { name: 'AMMAR', role: 'Voice Over' },
    { name: 'CHAPTER TWO VOICE OVER', role: '!!!' },
    /* CC BY requires the attribution to travel with the work, so the room model is named
       here. Wording is mine and unapproved, like the rest of this card. */
    { name: 'EVAN', role: 'ROOM MODEL "THE BATHROOM (FREE)" - SKETCHFAB - CC BY' },
  ],
  footer: 'THANK YOU FOR PLAYING',
};

export function mountCredits() {
  const old = document.getElementById('creditsCard');
  if (old) old.remove();
  const card = document.createElement('div');
  card.id = 'creditsCard';
  card.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;' +
    'align-items:center;justify-content:center;gap:18px;background:#04060a;color:#e8e2d6;' +
    'font-family:inherit;letter-spacing:.18em;text-align:center;padding:24px;overflow:auto';
  const rows = CREDITS.roles.map((r) => (
    '<div style="margin:10px 0"><div style="font-size:20px">' + r.name + '</div>' +
    '<div style="font-size:12px;opacity:.6;margin-top:6px">' + r.role + '</div></div>'
  )).join('');
  card.innerHTML = '<div style="font-size:13px;opacity:.5">' + CREDITS.title + '</div>' + rows +
    '<div style="font-size:11px;opacity:.4;margin-top:18px">' + CREDITS.footer + '</div>';
  card.addEventListener('click', () => card.remove());
  document.body.appendChild(card);
  return card;
}

if (typeof window !== 'undefined') {
  window.__credits = CREDITS;
  window.__mountCredits = mountCredits;
  if (/[?&]credits=1/.test(location.search)) {
    const go = () => mountCredits();
    if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(go, 1200);
    else window.addEventListener('load', () => setTimeout(go, 1200));
  }
}
