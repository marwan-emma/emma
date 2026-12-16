/* Placement mode: the user's own editor.
   Open the same build with ?place=1 on the end of the address. Everything is where the
   build put it; click a piece to pick it up, drag it across the floor, Q and E to turn it,
   and Export to download the placements as a file. It changes nothing in the game unless
   the export is applied, and it never touches play mode.

   Minimal on purpose: no model import, no piece list, no snapping. Those come after this
   version is in his hands. */
export function enablePlaceMode({ THREE, scene, camera, renderer, root, onPick }) {
  if (document.getElementById('placeUI')) return null;

  const style = document.createElement('style');
  style.textContent = `
    #placeUI{position:fixed;left:12px;bottom:12px;z-index:9999;font:14px/1.5 system-ui,sans-serif;
      background:rgba(12,12,14,.88);color:#e8e2d4;border:1px solid #4a443a;border-radius:10px;
      padding:12px 14px;max-width:340px;box-shadow:0 6px 24px rgba(0,0,0,.5)}
    #placeUI b{color:#f4ead6}
    #placeUI .row{margin-top:8px;display:flex;gap:8px;flex-wrap:wrap}
    #placeUI button{font:inherit;padding:7px 11px;border-radius:8px;border:1px solid #6a6152;
      background:#241f19;color:#f4ead6}
    #placeUI button:active{background:#3a332a}
    #placePick{color:#9ef0b0}
  `;
  document.head.appendChild(style);

  const ui = document.createElement('div');
  ui.id = 'placeUI';
  ui.innerHTML = '<b>Placement mode</b><br>'
    + 'Tap a piece to pick it up. Drag to move it across the floor.<br>'
    + 'Q and E turn it. Esc puts it down.<br>'
    + '<div class="row"><button id="placeExport">Export placements</button>'
    + '<button id="placeReset">Put back</button></div>'
    + '<div class="row"><span id="placePick">nothing picked</span></div>';
  document.body.appendChild(ui);

  const ray = new THREE.Raycaster();
  ray.camera = camera;
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();
  let picked = null, dragFrom = null, dragOffset = new THREE.Vector3();
  const original = new Map();

  /* a piece is the highest ancestor under root: the group the build placed */
  const pieceOf = (obj) => {
    let o = obj;
    while (o && o.parent && o.parent !== root) o = o.parent;
    return (o && o.parent === root) ? o : null;
  };

  const setNdc = (ev) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  };

  const label = () => {
    const el = document.getElementById('placePick');
    if (!el) return;
    if (!picked) { el.textContent = 'nothing picked'; return; }
    const p = picked.position;
    el.textContent = (picked.name || 'piece') + '  x ' + p.x.toFixed(2)
      + '  z ' + p.z.toFixed(2) + '  turn ' + Math.round(picked.rotation.y * 180 / Math.PI) + ' deg';
  };

  const down = (ev) => {
    if (ev.target.closest && ev.target.closest('#placeUI')) return;
    setNdc(ev);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObject(root, true).filter((h) => h.object.visible !== false);
    if (!hits.length) { picked = null; label(); return; }
    const piece = pieceOf(hits[0].object);
    if (!piece) { picked = null; label(); return; }
    picked = piece;
    if (!original.has(piece)) {
      original.set(piece, { p: piece.position.clone(), r: piece.rotation.y });
    }
    plane.constant = -piece.position.y;
    if (ray.ray.intersectPlane(plane, hitPoint)) {
      dragOffset.copy(piece.position).sub(hitPoint);
      dragFrom = true;
    }
    if (typeof onPick === 'function') onPick(piece);
    label();
  };

  const move = (ev) => {
    if (!picked || !dragFrom) return;
    setNdc(ev);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, hitPoint)) return;
    picked.position.x = hitPoint.x + dragOffset.x;
    picked.position.z = hitPoint.z + dragOffset.z;
    label();
  };

  const up = () => { dragFrom = null; };

  const key = (ev) => {
    if (!picked) return;
    if (ev.code === 'KeyQ' || ev.code === 'KeyE') {
      picked.rotation.y += (ev.code === 'KeyQ' ? 1 : -1) * Math.PI / 12;
      label();
      ev.preventDefault();
    } else if (ev.code === 'Escape') { picked = null; label(); }
  };

  const exportJSON = () => {
    const out = [];
    root.children.forEach((o) => {
      if (!o.isMesh && !o.isGroup) return;
      if (o.userData && o.userData.shell) return;
      const bb = new THREE.Box3().setFromObject(o);
      const size = bb.getSize(new THREE.Vector3());
      if (size.length() < 0.02) return;             /* lights, helpers, empties */
      out.push({
        name: o.name || (o.userData && o.userData.source) || 'piece',
        pos: [+o.position.x.toFixed(3), +o.position.y.toFixed(3), +o.position.z.toFixed(3)],
        rotY: +o.rotation.y.toFixed(4),
        scale: [+o.scale.x.toFixed(3), +o.scale.y.toFixed(3), +o.scale.z.toFixed(3)],
      });
    });
    const data = { scene: 'emma-house', placedAt: new Date().toISOString(), pieces: out };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'emma-placements.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  };

  const reset = () => {
    original.forEach((v, o) => { o.position.copy(v.p); o.rotation.y = v.r; });
    label();
  };

  renderer.domElement.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('keydown', key);
  document.getElementById('placeExport').addEventListener('click', exportJSON);
  document.getElementById('placeReset').addEventListener('click', reset);

  if (typeof window !== 'undefined') window.__placeMode = { exportJSON, get picked() { return picked; } };
  return { exportJSON, reset };
}
