// 排序：拖曳時格子貼著指標走，其他格子從「畫面上現在的位置」讓位，所以中途反悔也不會跳
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const slide = (n, dx, dy) => { if (!calm.matches && (dx || dy)) n.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }); };

const tiles = (grid) => [...grid.querySelectorAll(':scope > .tile')]; // 最後那格「＋」不參加排序

export function moveTile(grid, tile, to) {
  const kids = tiles(grid), from = kids.indexOf(tile);
  to = Math.max(0, Math.min(kids.length - 1, to));
  if (from < 0 || from === to) return false;
  const others = kids.filter((k) => k !== tile), was = others.map((k) => k.getBoundingClientRect());
  others.forEach((k) => k.getAnimations?.().forEach((a) => a.cancel()));
  // 只搬旁邊的格子、不搬手上這格，焦點和觸控才不會斷
  if (to > from) tile.before(...kids.slice(from + 1, to + 1)); else tile.after(...kids.slice(to, from));
  others.forEach((k, i) => { const r = k.getBoundingClientRect(); slide(k, was[i].left - r.left, was[i].top - r.top); });
  return true;
}

export function sortable(grid, onChange) {
  let d = null;
  const place = () => {
    const g = grid.getBoundingClientRect();
    d.tile.style.transform = `translate(${d.x - d.gx - g.left - d.tile.offsetLeft}px,${d.y - d.gy - g.top - d.tile.offsetTop}px)`;
    const cx = d.x - d.gx - g.left + d.tile.offsetWidth / 2, cy = d.y - d.gy - g.top + d.tile.offsetHeight / 2;
    const kids = tiles(grid);
    const hit = kids.findIndex((k) => k !== d.tile && cx > k.offsetLeft && cx < k.offsetLeft + k.offsetWidth && cy > k.offsetTop && cy < k.offsetTop + k.offsetHeight);
    if (hit >= 0 && moveTile(grid, d.tile, hit)) { onChange(); place(); }
  };
  const tick = () => {
    if (!d?.on) return;
    const edge = 72, v = d.y < edge + 52 ? d.y - edge - 52 : d.y > innerHeight - edge ? d.y - innerHeight + edge : 0;
    if (v) { scrollBy(0, v / 6); place(); }
    requestAnimationFrame(tick);
  };
  const move = (e) => {
    if (e.pointerId !== d?.id) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.on) {
      if (Math.hypot(d.x - d.sx, d.y - d.sy) < 6) return;
      d.on = true; d.tile.classList.add('lift'); requestAnimationFrame(tick);
    }
    place();
  };
  const end = (e) => {
    if (!d || (e.pointerId != null && e.pointerId !== d.id)) return;
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', esc, true);
    const { tile, on, start } = d;
    if (on) {
      if (e.type !== 'pointerup') { moveTile(grid, tile, start); onChange(); }
      const was = tile.getBoundingClientRect(); tile.style.transform = ''; tile.classList.remove('lift');
      const r = tile.getBoundingClientRect(); slide(tile, was.left - r.left, was.top - r.top);
    }
    d = null;
  };
  const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); end({ type: 'cancel' }); } };
  grid.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('.tile');
    if (d || !tile || e.button || e.target.closest('input,.x')) return;
    if (e.pointerType !== 'mouse' && !e.target.closest('.grip')) return; // 手指：格子留給捲動，拖把手才排序
    const r = tile.getBoundingClientRect();
    d = { id: e.pointerId, tile, start: tiles(grid).indexOf(tile), sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, gx: e.clientX - r.left, gy: e.clientY - r.top, on: false };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', esc, true);
  });
}
