import { $, el, putFiles, takeFiles, hasFiles } from './common.js';
import { TOOLS, GROUPS, extOf } from './tools.js';
import { toolIcon } from './icons.js';

takeFiles().catch(() => {}); // 清掉上次沒用到的暫存
const cards = new Map(), tabs = new Map(), sections = new Map();
for (const g of GROUPS) {
  const ul = el('ul', { class: 'cards' });
  for (const t of TOOLS.filter((x) => x.group === g)) {
    const plate = el('div', { class: 'plate' }); plate.innerHTML = toolIcon(t.id);
    const a = el('a', { class: 'card', href: `tool.html?t=${t.id}` }, plate, el('h3', { textContent: t.name }), el('p', { textContent: t.desc }));
    cards.set(t, a); ul.append(el('li', {}, a));
    a.addEventListener('click', (e) => { if (held.length && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (fits(t, held)) open(t, held); } });
  }
  const sec = el('section', { class: 'group' }, el('h2', { textContent: g }), ul), tab = el('button', { type: 'button', textContent: g });
  tab.addEventListener('click', () => choose(g));
  tab.addEventListener('dragenter', () => choose(g)); // 拖著檔案滑過分類，就切過去
  tabs.set(g, tab); sections.set(g, sec); $('tabs').append(tab); $('groups').append(sec);
}

// 平常只看一個分類；手上有檔案還沒選工具時，三類全攤開，才不會漏看能用的
let group = GROUPS[0];
try { const saved = localStorage.getItem('svtools.group'); if (GROUPS.includes(saved)) group = saved; } catch { /* 不給存就從第一類開始 */ }
function show(all) {
  $('tabs').hidden = all; $('groups').classList.toggle('all', all);
  $('tabs').style.setProperty('--n', GROUPS.indexOf(group));
  for (const g of GROUPS) { tabs.get(g).setAttribute('aria-pressed', g === group); sections.get(g).hidden = !all && g !== group; }
}
function choose(g) { group = g; try { localStorage.setItem('svtools.group', g); } catch { /* 同上 */ } show(false); }
show(false);

let held = [], depth = 0;
const fits = (t, files) => files.every((f) => t.exts.includes(extOf(f))) && (t.multi || files.length === 1);
const MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf', 'text/csv': 'csv', 'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx' };

function mark(test) { for (const [t, a] of cards) { a.classList.toggle('yes', !!test && test(t)); a.classList.toggle('no', !!test && !test(t)); if (held.length && !test?.(t)) a.setAttribute('aria-disabled', 'true'); else a.removeAttribute('aria-disabled'); } }
const over = (a) => { for (const c of cards.values()) c.classList.toggle('over', c === a); };
function rest() { over(null); mark(held.length ? (t) => fits(t, held) : null); }

async function open(t, files) {
  try { await putFiles(files); location.href = `tool.html?t=${t.id}#files`; }
  catch { location.href = `tool.html?t=${t.id}`; } // 瀏覽器不給暫存（例：無痕視窗）：照樣進工具頁，重新選檔
}
function hold(files) {
  held = files; $('tray').hidden = !files.length; show(!!files.length); rest();
  if (!files.length) return;
  const what = files.length === 1 ? `「${files[0].name}」` : `${files.length} 個檔案`;
  $('trayText').textContent = [...cards.keys()].some((t) => fits(t, files)) ? `${what}要用哪個工具？` : `沒有工具可以${files.length > 1 ? '一起' : ''}處理${what}。`;
}
$('trayClear').addEventListener('click', () => hold([]));

addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return; e.preventDefault();
  if (depth++) return;
  const ex = [...e.dataTransfer.items || []].filter((i) => i.kind === 'file').map((i) => MIME[i.type]);
  if (ex.length && ex.every(Boolean)) mark((t) => ex.every((x) => t.exts.includes(x)) && (t.multi || ex.length === 1)); // 有些瀏覽器拖曳中不透露類型，就不標
});
addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); over(e.target.closest?.('.card')); } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; rest(); } });
addEventListener('drop', (e) => {
  if (!hasFiles(e)) return; e.preventDefault(); depth = 0;
  const files = [...e.dataTransfer.files], a = e.target.closest?.('.card'), t = [...cards].find(([, c]) => c === a)?.[0];
  if (t && files.length && fits(t, files)) { rest(); open(t, files); } else hold(files);
});
addEventListener('paste', (e) => { const f = [...e.clipboardData?.files || []]; if (f.length) hold(f); });
addEventListener('pageshow', (e) => { if (e.persisted) hold([]); });
