import { $ } from './common.js';
// 前後對比：左邊原圖、右邊壓縮後
const dlg = $('cmp'), stage = $('stage'), pic = $('pic'), bar = $('split'), range = $('cmpRange');
let urls = [], size = [1, 1], at = .5, full = false;

function lay() {
  if (!dlg.open) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  const k = full ? 1 : Math.min(1, w / size[0], h / size[1]);
  pic.style.width = `${size[0] * k}px`; pic.style.height = `${size[1] * k}px`; cut();
}
// 看得到的圖範圍（實際大小時圖比框大，分隔線只在框裡走）
function view() { const s = stage.getBoundingClientRect(), p = pic.getBoundingClientRect(); return { s, p, l: Math.max(s.left, p.left), r: Math.min(s.left + stage.clientWidth, p.right), t: Math.max(s.top, p.top), b: Math.min(s.top + stage.clientHeight, p.bottom) }; }
function cut() {
  const v = view(), d = dlg.getBoundingClientRect(), x = v.l + (v.r - v.l) * at;
  $('imgA').style.clipPath = `inset(0 ${Math.max(0, v.p.right - x)}px 0 0)`; $('imgB').style.clipPath = `inset(0 0 0 ${Math.max(0, x - v.p.left)}px)`;
  Object.assign(bar.style, { left: `${x - d.left}px`, top: `${v.t - d.top}px`, height: `${v.b - v.t}px` });
  range.value = Math.round(at * 100); range.style.setProperty('--fill', `${at * 100}%`);
}
const follow = (e) => { const v = view(); at = Math.min(1, Math.max(0, (e.clientX - v.l) / (v.r - v.l || 1))); cut(); };
function drag(e) {
  if (e.button || (e.currentTarget === stage && full && e.pointerType !== 'mouse')) return;
  e.preventDefault(); const n = e.currentTarget; n.setPointerCapture(e.pointerId);
  if (n === stage) follow(e);
  const mv = (m) => follow(m), up = () => { n.removeEventListener('pointermove', mv); n.removeEventListener('pointerup', up); n.removeEventListener('pointercancel', up); };
  n.addEventListener('pointermove', mv); n.addEventListener('pointerup', up); n.addEventListener('pointercancel', up);
}
stage.addEventListener('pointerdown', drag); bar.addEventListener('pointerdown', drag);
stage.addEventListener('scroll', cut); addEventListener('resize', lay);
range.addEventListener('input', () => { at = range.value / 100; cut(); });
const zoom = (f) => { full = f; dlg.classList.toggle('full', f); $('cmpFit').setAttribute('aria-pressed', !f); $('cmpFull').setAttribute('aria-pressed', f); lay(); };
$('cmpFit').addEventListener('click', () => zoom(false)); $('cmpFull').addEventListener('click', () => zoom(true));
$('cmpClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (e) => { if (e.target !== dlg) return; const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); });
dlg.addEventListener('close', () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; $('imgA').removeAttribute('src'); $('imgB').removeAttribute('src'); });

export function compare(file, res, fmt) {
  urls = [URL.createObjectURL(file), URL.createObjectURL(res.blob)];
  const a = $('imgA'); a.onload = () => { size = [a.naturalWidth || 1, a.naturalHeight || 1]; lay(); };
  a.src = urls[0]; $('imgB').src = urls[1];
  $('cmpName').textContent = file.name; $('capA').textContent = `原圖 ${fmt(file.size)}`; $('capB').textContent = `壓縮後 ${fmt(res.size)}`;
  at = .5; dlg.showModal(); zoom(false);
}
