import { lucide } from './icons.js';

export const $ =(id) => document.getElementById(id);
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter((x) => x != null));
  return n;
}
export const IC = { x: lucide('x'), down: lucide('download'), grip: lucide('grip-vertical', 'solid') };

const btn = $('theme');
const paint = () => btn.setAttribute('aria-pressed', document.documentElement.classList.contains('dark'));
btn.addEventListener('click', () => {
  const dark = document.documentElement.classList.toggle('dark'); paint();
  try { localStorage.setItem('svtools.theme', dark ? 'dark' : 'light'); } catch { /* 無痕視窗存不了就算了 */ }
});
paint();

// 首頁丟的檔案帶到工具頁：暫存在這台電腦的瀏覽器，讀完就刪
function db() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('svtools', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
export async function putFiles(files) {
  const d = await db();
  try { await new Promise((ok, no) => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').put(files, 'x'); t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); }
}
export async function takeFiles() {
  const d = await db();
  try {
    return await new Promise((ok, no) => { const t = d.transaction('files', 'readwrite'), s = t.objectStore('files'), g = s.get('x'); s.delete('x'); t.oncomplete = () => ok(g.result || []); t.onerror = t.onabort = () => no(t.error); });
  } finally { d.close(); }
}
export const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
