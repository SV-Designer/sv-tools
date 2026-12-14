import { $, el, IC, takeFiles, hasFiles } from './common.js';
import { TOOLS, GROUPS, extOf, kinds } from './tools.js';
import { DEFS } from './defs.js';
import { sortable, moveTile } from './sort.js';
import { compare } from './compare.js';
import { lucide } from './icons.js';

const tool = TOOLS.find((t) => t.id === new URLSearchParams(location.search).get('t'));
if (!tool) { location.replace('index.html'); throw new Error('沒有這個工具，回首頁'); }
const def = DEFS[tool.id], imgs = !tool.exts.includes('pdf') && tool.id !== 'excel-to-md';
const unit = def.unit || '份';

/* ---------- 頁面殼 ---------- */
document.title = `${tool.name} - SV Tools`;
$('title').textContent = tool.name;
// 畫面上只放上傳圖示，文字留給螢幕朗讀；手機、平板沒有「拖進來」這回事，改說選檔
const touch = matchMedia('(pointer:coarse),(max-width:600px)').matches, what = imgs ? '圖' : tool.id === 'excel-to-md' ? '表格' : ' PDF';
$('dzTitle').innerHTML = lucide('upload');
$('dzTitle').append(el('span', { class: 'sr', textContent: touch ? `選${tool.multi ? '幾' : '一'}${imgs ? '張' : '份'}${what}` : `把${what}${what === ' PDF' ? ' ' : ''}拖進來` }));
$('dzSub').append(el('span', { textContent: `收 ${kinds(tool)}${imgs && !touch ? '，也可以直接貼上圖' : ''}` }), el('strong', { textContent: '檔案只在這台裝置裡處理，不會上傳' }));
$('file').accept = tool.exts.map((e) => `.${e}`).concat(tool.exts.includes('jpg') ? '.jpeg' : []).join(',');
$('file').multiple = tool.multi;
$('noticeClose').innerHTML = $('cmpClose').innerHTML = IC.x;
const iconBtn = (n, icon, name) => { n.classList.add('round'); n.innerHTML = lucide(icon); n.title = name; n.setAttribute('aria-label', name); };
if (def.add) iconBtn($('add'), 'plus', def.add); else $('add').textContent = '換一個檔';
iconBtn($('clear'), 'broom', '清空');

const menu = $('menu'), sw = $('switch');
for (const g of GROUPS) menu.append(el('div', {}, el('p', { textContent: g }), ...TOOLS.filter((t) => t.group === g).map((t) => { const a = el('a', { href: `tool.html?t=${t.id}`, textContent: t.name }); if (t === tool) a.setAttribute('aria-current', 'page'); return a; })));
const openMenu = (on) => { menu.classList.toggle('open', on); sw.setAttribute('aria-expanded', on); };
sw.addEventListener('click', () => openMenu(!menu.classList.contains('open')));
addEventListener('pointerdown', (e) => { if (!menu.contains(e.target) && !sw.contains(e.target)) openMenu(false); });
menu.addEventListener('focusout', (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== sw) openMenu(false); });
addEventListener('keydown', (e) => {
  if (!menu.classList.contains('open')) return;
  if (e.key === 'Escape') { openMenu(false); sw.focus(); return; }
  const links = [...menu.querySelectorAll('a')], i = links.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); links[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + links.length) % links.length].focus(); }
});

/* ---------- 狀態 ---------- */
let E = null, items = [], result = null, job = null, failed = '', seq = 0, gsReady = false, leftover = false, chain = Promise.resolve();
const o = {}; for (const f of def.opts) o[f.k] = f.def;
const loading = import('../engine/engine.js').then((m) => (E = m));
loading.catch(() => say(['工具載入失敗，請檢查網路後重新整理。']));
const good = () => items.filter((i) => !i.bad);
const live = (t) => { $('live').textContent = t; };

/* ---------- 選項 ---------- */
const fields = [];
let rangeInput;
for (const f of def.opts) {
  const box = el(['num', 'text', 'range'].includes(f.type) ? 'div' : 'fieldset'), id = `o-${f.k}`;
  const set = (v) => { o[f.k] = v; failed = ''; paint(); };
  if (f.type === 'seg' || f.type === 'pick') {
    const wrap = el('div', { class: f.type });
    f.of.forEach(([v, t, d], n) => {
      const input = el('input', { type: 'radio', name: f.k, value: String(n), checked: v === f.def, onchange: () => { set(v); if (f.k === 'mode') anchor = null; } });
      wrap.append(f.type === 'seg' ? el('label', {}, input, t) : el('label', {}, input, el('i'), el('span', { textContent: t }), d ? el('small', { textContent: d }) : null));
    });
    box.append(el('legend', { textContent: f.label }), wrap);
  } else if (f.type === 'sheets') {
    box.append(el('legend', { textContent: f.label }), el('div', { class: 'chk', id: 'sheets' }));
  } else {
    const lab = el('label', { class: 'lab', htmlFor: id, textContent: f.label });
    const input = el('input', { id, type: f.type === 'num' ? 'number' : f.type });
    if (f.type === 'range') {
      const out = el('output', { textContent: f.def }); lab.append(out);
      Object.assign(input, { min: f.min, max: f.max, value: f.def });
      const fill = () => input.style.setProperty('--fill', `${(input.value - f.min) / (f.max - f.min) * 100}%`); fill();
      input.addEventListener('input', () => { out.textContent = input.value; fill(); set(+input.value); });
      box.append(lab, input);
    } else if (f.type === 'num') {
      Object.assign(input, { className: 'txt', min: f.step < 1 ? 0 : f.min, max: f.max, step: f.step, value: f.def, inputMode: f.step < 1 ? 'decimal' : 'numeric' });
      input.addEventListener('input', () => set(input.value === '' ? NaN : +input.value));
      box.append(lab, el('div', { class: 'unit' }, input, f.unit));
    } else {
      rangeInput = Object.assign(input, { className: 'txt', placeholder: f.ph, autocomplete: 'off' });
      input.addEventListener('input', () => { anchor = null; set(input.value); });
      box.append(lab, input, el('p', { class: 'tip', id: 'rangeTip' }));
      input.setAttribute('aria-describedby', 'rangeTip');
    }
    f.input = input;
  }
  if (f.tip) box.append(el('p', { class: 'tip', textContent: f.tip }));
  f.box = box; fields.push(f); $('opts').append(box);
}
const shown = (f) => !f.when || !!f.when(o, items);
function buildSheets(item) {
  const list = item.sheets; o.sheets = null; $('sheets').replaceChildren();
  if (list.length < 2) return;
  const on = new Set(list.map((s) => s.name)); o.sheets = [...on];
  for (const s of list) {
    const input = el('input', { type: 'checkbox', checked: true, onchange: () => { if (input.checked) on.add(s.name); else on.delete(s.name); o.sheets = list.map((x) => x.name).filter((n) => on.has(n)); failed = ''; paint(); } });
    $('sheets').append(el('label', {}, input, el('i'), el('span', { textContent: s.name }), el('small', { textContent: s.rows ? `${s.rows} 列` : '空的' })));
  }
}

/* ---------- 頁碼與縮圖 ---------- */
let anchor = null, pageBtns = [], pageRun = 0;
// 目前選項會切成哪幾份；err＝頁碼寫錯
function groups() {
  const total = items[0]?.pages; if (!total || !E) return { g: [] };
  const all = Array.from({ length: total }, (_, i) => i + 1);
  if (tool.id === 'split-pdf') {
    if (o.mode === 'each') return { g: all.map((n) => [n]) };
    if (o.mode === 'every') { const n = o.every; return { g: n >= 1 ? Array.from({ length: Math.ceil(total / n) }, (_, i) => all.slice(i * n, i * n + n)) : [] }; }
    if (!o.ranges.trim()) return { g: [], need: '先選要的頁' };
  } else if (!o.ranges.trim()) return { g: [all], whole: true };
  try { const g = E.parseRanges(o.ranges, total); return { g: tool.id === 'split-pdf' && o.mode === 'ranges' ? g : [g.flat()] }; } catch (e) { return { g: [], err: e.message }; }
}
const write = (segs) => segs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
function pack(nums) { const out = []; for (const n of [...new Set(nums)].sort((a, b) => a - b)) { if (out.length && out.at(-1)[1] === n - 1) out.at(-1)[1] = n; else out.push([n, n]); } return out; }
function pickPage(n) {
  const { g } = groups(); let segs;
  if (tool.id === 'split-pdf' && o.mode === 'ranges') {
    segs = g.map((x) => [x[0], x.at(-1)]);
    const at = segs.findIndex(([a, b]) => n >= Math.min(a, b) && n <= Math.max(a, b));
    if (anchor === n) anchor = null;
    else if (at >= 0) { segs.splice(at, 1); anchor = null; }
    else if (anchor) { const i = segs.findIndex(([a, b]) => a === anchor && b === anchor); segs[i < 0 ? segs.length : i] = [Math.min(anchor, n), Math.max(anchor, n)]; anchor = null; }
    else { segs.push([n, n]); anchor = n; }
  } else {
    const now = new Set(o.ranges.trim() ? g.flat() : []);
    if (now.has(n)) now.delete(n); else now.add(n);
    segs = pack(now);
  }
  o.ranges = rangeInput.value = write(segs); failed = ''; paint();
}
async function showPages(item) {
  const mine = ++pageRun; pageBtns = [];
  const grid = el('div', { class: 'pgs' });
  for (let n = 1; n <= item.pages; n++) {
    const b = el('button', { class: 'pg', type: 'button', onclick: () => pickPage(n) }, el('span'), el('b', { hidden: true }), el('i', { textContent: n }));
    b.setAttribute('aria-label', `第 ${n} 頁`); pageBtns.push(b); grid.append(b);
  }
  $('pages').replaceChildren(grid); $('pages').hidden = false; paintPages();
  await E.pdfThumbs(item.file, { width: 224, max: 200 }, (n, url) => {
    if (mine !== pageRun) { URL.revokeObjectURL(url); return false; }
    const im = el('img', { alt: '', src: url, draggable: false }); im.onload = () => URL.revokeObjectURL(url);
    pageBtns[n - 1].firstChild.replaceChildren(im);
  }).catch(() => {}); // 縮圖失敗不影響拆分本身
}
function paintPages() {
  if (!pageBtns.length) return;
  const { g, whole } = groups(), split = tool.id === 'split-pdf';
  const free = !split || o.mode === 'ranges' || o.mode === 'extract', many = split && o.mode !== 'extract';
  const of = new Map(); g.forEach((x, i) => x.forEach((n) => of.set(n, [...(of.get(n) || []), i + 1])));
  pageBtns.forEach((b, i) => {
    const k = whole ? null : of.get(i + 1), tag = b.children[1];
    b.disabled = !free; if (free) b.setAttribute('aria-pressed', !!k); else b.removeAttribute('aria-pressed');
    tag.hidden = !k; tag.textContent = k ? (many ? `第 ${k.join('、')} 份` : '選取') : '';
  });
}

/* ---------- 檔案 ---------- */
function say(lines) {
  $('notice').hidden = !lines.length;
  const more = lines.length > 4 ? [`還有 ${lines.length - 4} 個檔案也沒加進來。`] : [];
  $('noticeText').replaceChildren(...lines.slice(0, 4).concat(more).map((t) => el('div', { textContent: t })));
}
$('noticeClose').addEventListener('click', () => say([]));

function why(f) {
  const e = extOf(f);
  if (!tool.exts.includes(e)) {
    if (e === 'heic' || e === 'heif') return `「${f.name}」是 iPhone 的 HEIC 格式，請先另存成 JPG。`;
    return `「${f.name}」沒加進來，這裡只收 ${kinds(tool)}。`;
  }
  return f.size ? '' : `「${f.name}」是空的檔案。`;
}
async function addFiles(list) {
  try { await loading; } catch { return; }
  const bad = [], ok = [];
  for (const f of list) { const w = why(f); if (w) bad.push(w); else ok.push(f); }
  if (!tool.multi && ok.length > 1) { bad.push(`這個工具一次做一份，先用「${ok[0].name}」。`); ok.length = 1; }
  say(bad);
  if (!ok.length) return;
  if (!tool.multi) wipe();
  for (const file of ok) {
    const it = { id: ++seq, file, ext: extOf(file), delay: null };
    items.push(it); build(it); chain = chain.then(() => inspect(it));
  }
  failed = ''; live(`加了 ${ok.length} 個檔案`); paint();
}
// 讀縮圖、頁數；讀不出來的當場標出來，不拖垮整批
async function inspect(it) {
  if (!items.includes(it)) return;
  try {
    if (tool.id === 'excel-to-md') { const { sheets } = await E.excelInfo(it.file); if (!items.includes(it)) return; it.sheets = sheets; buildSheets(it); }
    else if (it.ext === 'pdf') { 
      try { it.pages = await E.pdfThumbs(it.file, { width: 320, max: 1 }, (n, url) => thumb(it, url)); }
      catch { it.pages = (await E.pdfInfo(it.file)).pages; } // 縮圖畫不出來不等於檔案壞了；真的壞或有密碼，這行會再丟錯
      if (def.pages && items.includes(it)) showPages(it); }
    else {
      const bmp = await createImageBitmap(it.file), s = Math.min(1, 360 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      it.dim = `${bmp.width} × ${bmp.height}`; c.width = Math.max(1, bmp.width * s); c.height = Math.max(1, bmp.height * s);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
      const b = await new Promise((r) => c.toBlob(r)); if (b) thumb(it, URL.createObjectURL(b));
    }
  } catch (e) { it.bad = e.name === 'ToolError' ? e.message : '這個檔案讀不出來，可能壞了'; }
  paint();
}
function thumb(it, url) { const im = el('img', { alt: '', src: url, draggable: false }); im.onload = im.onerror = () => URL.revokeObjectURL(url); it.th.replaceChildren(im); }

function build(it) {
  it.th = el('div', { class: 'th' }); it.meta = el('p', { class: 'fm' });
  const name = el('p', { class: 'fn', textContent: it.file.name, title: it.file.name });
  const x = el('button', { class: 'ico x', type: 'button', 'aria-label': `移除 ${it.file.name}`, onclick: () => drop(it) }); x.innerHTML = IC.x;
  if (def.layout === 'tiles') {
    it.num = el('span', { class: 'num' });
    const grip = el('button', { class: 'ico grip', type: 'button', onkeydown: (e) => nudge(e, it) }); grip.innerHTML = IC.grip; it.grip = grip;
    const foot = el('div', { class: 'tf' });
    if (tool.id === 'gif') {
      it.sec = el('input', { class: 'txt', type: 'number', min: 0, max: 60, step: .25, inputMode: 'decimal', 'aria-label': `${it.file.name} 停留秒數，留空就照整體設定`, oninput: () => { it.delay = it.sec.value === '' ? null : +it.sec.value; failed = ''; paint(); } });
      foot.append(el('label', { class: 'tsec' }, it.sec, '秒'));
    } else foot.append(it.meta);
    foot.append(grip);
    if (def.tall) foot.prepend(it.num); // PDF 頁面上方常是標題，編號放下面才不會蓋到
    it.el = el('div', { class: `tile${def.tall ? ' tall' : ''}` }, it.th, def.tall ? null : it.num, x, name, foot);
  } else {
    it.save = el('div', { class: 'save' });
    it.acts = el('div', { class: 'acts' });
    if (tool.id === 'compress-image') it.acts.append(it.cmp = el('button', { class: 'btn small', type: 'button', textContent: '對比', hidden: true, 'aria-label': `對比 ${it.file.name} 前後`, onclick: () => compare(it.file, it.res, E.formatSize) }));
    if (def.batch) { it.dl = el('button', { class: 'ico', type: 'button', hidden: true, 'aria-label': `下載 ${it.file.name}`, onclick: () => E.download(it.res) }); it.dl.innerHTML = IC.down; it.acts.append(it.dl); }
    it.acts.append(x);
    it.el = el('div', { class: `row${def.batch ? '' : ' single'}` }, it.th, el('div', { style: 'min-width:0' }, name, it.meta), it.save, it.acts);
    if (tool.id === 'excel-to-md') { it.th.textContent = it.ext; it.th.classList.add('fm'); }
  }
  put(it.el);
}
function wipe() { stop(); items.forEach((i) => i.el.remove()); items = []; pageRun++; pageBtns = []; $('pages').hidden = true; $('pages').replaceChildren(); result = null; failed = ''; anchor = null; if (rangeInput) o.ranges = rangeInput.value = ''; if ('sheets' in o) o.sheets = null; }
function drop(it) {
  const i = items.indexOf(it);
  if (!tool.multi || items.length === 1) wipe(); else { items.splice(i, 1); it.el.remove(); }
  failed = ''; paint(); live(`移除了 ${it.file.name}`);
  (items.length ? items[Math.min(i, items.length - 1)].el.querySelector('.x') : $('dz')).focus();
}
let undo = null, undoT;
$('clear').addEventListener('click', () => {
  const was = items, res = result; wipe(); paint(); say([]);
  undo = () => { if (items.length) { items = [...was, ...items]; } else { items = [...was]; result = res; } put(...items.map((i) => i.el)); was.filter((i) => !i.dim && !i.pages && !i.bad).forEach((i) => { chain = chain.then(() => inspect(i)); }); paint(); };
  $('toastText').textContent = `清空了 ${was.length} ${unit}`; $('toast').hidden = false;
  clearTimeout(undoT); undoT = setTimeout(() => { $('toast').hidden = true; undo = null; }, 8000); $('dz').focus();
});
$('undo').addEventListener('click', () => { undo?.(); undo = null; $('toast').hidden = true; });

// 可以加檔的工具：「＋」跟在最後一個檔案後面（格子版佔下一格、列表版在清單下方），都置中
const tail = def.add && def.layout === 'tiles' ? el('div', { class: 'addcell' }, $('add')) : null;
if (tail) $('list').append(tail); else if (def.add) $('list').after($('add'));
function put(...els) { if (tail) tail.before(...els); else $('list').append(...els); }
if (def.layout === 'tiles') { $('list').className = 'tiles'; sortable($('list'), reorder); } else $('list').className = 'rows';
function reorder() { const by = new Map(items.map((i) => [i.el, i])); items = [...$('list').children].filter((n) => n !== tail).map((n) => by.get(n)); failed = ''; paint(); }
function nudge(e, it) {
  const i = items.indexOf(it), to = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: items.length - 1 }[e.key];
  if (to == null) return; e.preventDefault();
  if (moveTile($('list'), it.el, to)) { reorder(); it.el.scrollIntoView({ block: 'nearest' }); live(`${it.file.name} 移到第 ${items.indexOf(it) + 1} 個`); }
}

const choose = () => { $('file').value = ''; $('file').click(); };
$('dz').addEventListener('click', choose); $('add').addEventListener('click', choose);
$('file').addEventListener('change', () => addFiles([...$('file').files]));
let depth = 0;
const veil = (on) => { $('drop').classList.toggle('on', on); if (on) $('dropText').textContent = !tool.multi && items.length ? '放開就換成這份' : '放開就加入'; };
addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; veil(true); } });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; veil(false); } });
addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; veil(false); if (!$('cmp').open) addFiles([...e.dataTransfer.files]); });
addEventListener('paste', (e) => {
  const f = [...e.clipboardData?.files || []]; if (!f.length || $('cmp').open) return; e.preventDefault();
  addFiles(f.map((x, i) => (/^image\.\w+$/.test(x.name) ? new File([x], `貼上的圖${seq + i + 1}.${extOf(x)}`, { type: x.type }) : x)));
});

/* ---------- 執行 ---------- */
// 選項＋順序的指紋：改了就要重做，改回來就不用
const key = () => JSON.stringify([fields.filter(shown).map((f) => o[f.k]), def.batch ? 0 : [good().map((i) => i.id), def.key?.(good())]]);
function blocked() {
  for (const f of fields) if (shown(f) && f.type === 'num') { const v = o[f.k]; if (!(v >= f.min && v <= f.max) || (f.step === 1 && !Number.isInteger(v))) return `${f.label}請填 ${f.min} 到 ${f.max}${f.step === 1 ? ' 的整數' : ''}`; }
  if (items.some((i) => i.delay != null && !(i.delay >= .02 && i.delay <= 60))) return '單張秒數請填 0.02 到 60';
  if (def.pages && items[0]?.pages) { const { err, need } = groups(); if (err || need) return err || need; }
  return def.stop?.(good(), o) || '';
}
const gone = () => Object.assign(new Error('已取消'), { code: 'CANCELLED' });
function stop() { if (!job) return; job.dead = leftover = true; E.cancelAll(); job.halt(gone()); }
$('cancel').addEventListener('click', stop);

async function start() {
  if (job || blocked()) return;
  const my = job = { text: def.busy, done: 0, total: 0 }, off = new Promise((_, no) => { my.halt = no; }); off.catch(() => {});
  const or = (p) => { p.catch(() => {}); return Promise.race([p, off]); };
  const tick = (d, t) => { if (my.dead) throw gone(); my.done = d; my.total = t; my.text = `${def.busy} ${d}／${t}`; paintRun(); };
  const hadFocus = document.activeElement === $('go');
  failed = ''; my.note = !gsReady && def.firstNote; paint();
  if (leftover) { E.cancelAll(); leftover = false; } // 只清上次取消後的殘餘；平常不關引擎，免得重新載入
  if (hadFocus) $('cancel').focus(); live(def.busy);
  try {
    await or(chain);
    const k = key(), opt = { ...o };
    if (def.batch) {
      const todo = good().filter((i) => i.key !== k || i.err);
      my.total = todo.length;
      for (const [n, it] of todo.entries()) {
        if (!items.includes(it)) continue;
        my.done = n; my.text = todo.length > 1 ? `${def.busy} ${n + 1}／${todo.length}` : def.busy; my.now = it; it.err = ''; paint();
        try { it.res = await or(def.one(E, it, opt)); it.key = k; gsReady = true; my.note = ''; }
        catch (e) { if (e.code === 'CANCELLED') throw e; it.err = e.name === 'ToolError' ? e.message : '處理失敗，檔案可能太大或已損壞'; it.res = null; it.key = k; }
      }
      const bad = good().filter((i) => i.err).length;
      live(bad ? `完成，有 ${bad} ${unit}失敗` : '完成，可以下載了');
    } else {
      if (!good().length) throw Object.assign(new Error(items[0]?.bad || '沒有可以處理的檔案'), { name: 'ToolError' });
      if (blocked()) throw Object.assign(new Error(blocked()), { name: 'ToolError' });
      const at = [...good()], list = await or(def.run(E, at, opt, tick));
      if (at.some((i) => items.includes(i))) setResult({ key: k, list });
      live('完成，可以下載了');
    }
  } catch (e) {
    if (e.code !== 'CANCELLED') { failed = e.name === 'ToolError' ? e.message : '處理失敗，檔案可能太大或已損壞'; console.warn(e); }
  }
  const back = document.activeElement === $('cancel');
  job = null; paint(); if (back) ($('dl').hidden ? $('go') : $('dl')).focus();
  if (result && innerWidth <= 900) (tool.id === 'gif' ? $('out') : def.md ? $('text') : $('results')).scrollIntoView?.({ block: 'nearest' });
}
$('go').addEventListener('click', start);

let outUrl;
function setResult(r) {
  result = r; const first = r.list[0];
  if (tool.id === 'gif') {
    URL.revokeObjectURL(outUrl); outUrl = URL.createObjectURL(first.blob);
    $('out').replaceChildren(el('img', { src: outUrl, alt: '做好的 GIF 預覽' }));
  }
  if (def.md) $('pre').textContent = first.text.length > 2e5 ? `${first.text.slice(0, 2e5)}\n\n（太長了，這裡只顯示前面一段，複製和下載都是完整的）` : first.text;
  if (def.pages) {
    const ul = el('ul', { class: 'res' });
    for (const x of r.list) {
      const p = x.pages, b = el('button', { class: 'ico', type: 'button', 'aria-label': `下載 ${x.name}`, onclick: () => E.download(x) }); b.innerHTML = IC.down;
      ul.append(el('li', {}, el('div', {}, el('p', { class: 'fn', textContent: x.name, title: x.name }), el('p', { class: 'fm', textContent: `${p ? `${p.length} 頁` : `${x.width} × ${x.height}`}，${E.formatSize(x.size)}` })), b));
    }
    $('results').replaceChildren(el('div', { class: 'boxh' }, el('h2', { textContent: `做好 ${r.list.length} ${tool.id === 'split-pdf' ? '份' : '張'}` })), ul);
  }
}
const ready = () => (def.batch ? good().filter((i) => i.res) : result?.list || []);
$('dl').addEventListener('click', async () => {
  const list = def.batch ? ready().map((i) => i.res) : ready();
  if (list.length === 1) return E.download(list[0]);
  $('dl').disabled = true; $('dl').textContent = '打包中';
  try { E.download(await E.zip(list, def.batch ? def.zip : `${items[0].file.name.replace(/\.[^.]+$/, '')}_${def.zip}`)); failed = ''; }
  catch { failed = '打包失敗，檔案可能太大，請改用單檔下載。'; }
  $('dl').disabled = false; paint();
});
let copyT;
$('copy').addEventListener('click', async () => {
  const text = result.list[0].text; let ok = true;
  try { await navigator.clipboard.writeText(text); } catch {
    const t = el('textarea', { value: text, class: 'sr' }); document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove(); $('copy').focus();
  }
  $('copy').textContent = ok ? '已複製' : '複製失敗，請手動選取'; live($('copy').textContent);
  clearTimeout(copyT); copyT = setTimeout(() => { $('copy').textContent = '複製全文'; }, 1800);
});

/* ---------- 畫面 ---------- */
function paintRun() {
  if (!job) return;
  const wait = job.total <= 1; $('runText').textContent = job.text; $('track').classList.toggle('wait', wait);
  $('fill').style.transform = wait ? '' : `scaleX(${job.done / job.total})`;
  if (wait) $('track').removeAttribute('aria-valuenow'); else $('track').setAttribute('aria-valuenow', Math.round(job.done / job.total * 100));
  $('runNote').hidden = !job.note; $('runNote').textContent = job.note || '';
}
const btn = (n, text, main) => { n.textContent = text; n.classList.toggle('main', main); };
function paint() {
  const has = items.length > 0, ok = good(), k = key();
  $('work').classList.toggle('empty', !has);
  $('dz').hidden = has; $('list').hidden = $('bar').hidden = $('add').hidden = !has; $('clear').hidden = !tool.multi;
  $('count').textContent = has && tool.multi ? `${items.length} ${unit}，${E.formatSize(items.reduce((s, i) => s + i.file.size, 0))}` : '';
  for (const f of fields) {
    f.box.hidden = !shown(f);
    if (f.type === 'num') f.input.setAttribute('aria-invalid', !(o[f.k] >= f.min && o[f.k] <= f.max));
  }
  $('opts').hidden = fields.every((f) => !shown(f));
  $('work').classList.toggle('bare', $('opts').hidden);
  if (rangeInput) { const { err } = groups(); $('rangeTip').textContent = err || def.tip(o); $('rangeTip').classList.toggle('bad', !!err); rangeInput.setAttribute('aria-invalid', !!err); }
  items.forEach((i, n) => paintItem(i, n, k)); paintPages();

  const list = ready(), fresh = def.batch ? ok.filter((i) => i.key !== k) : [], broke = def.batch ? ok.filter((i) => i.err && i.key === k) : [];
  const done = def.batch ? list.length > 0 && !fresh.length : result?.key === k;
  const stop = has ? blocked() : '';

  $('run').hidden = !job; $('go').hidden = !!job || (done && !broke.length); $('dl').hidden = !!job || !list.length;
  paintRun();
  const redo = def.batch ? fresh.length > 0 && fresh.every((i) => i.res || i.err) : !!result && !done;
  let label = def.label(ok.length);
  if (redo) label = (def.again || (() => `重新${def.label()}`))(def.batch ? fresh.length : ok.length);
  else if (def.batch && fresh.length) label = def.label(fresh.length);
  else if (broke.length) label = `再試 ${broke.length} ${unit}`;
  else if (def.pages && has && !stop) { const { g } = groups(); if (g.length) label = tool.id === 'pdf-to-image' ? `轉成 ${g[0].length} 張圖` : o.mode === 'extract' ? `取出 ${g[0].length} 頁` : `拆成 ${g.length} 份`; }
  btn($('go'), ok.length ? label : '沒有可以處理的檔案', !done);
  $('go').disabled = !ok.length || !!stop;
  $('dl').textContent = !done ? (def.batch ? `下載已完成的 ${list.length} ${unit}` : '下載剛才的結果') : list.length > 1 ? '全部下載（zip）' : '下載'; $('dl').classList.toggle('main', done);

  let s = '';
  if (has && done && !job) {
    if (def.batch) { const a = list.reduce((n, i) => n + i.res.before, 0), b = list.reduce((n, i) => n + i.res.size, 0); s = `${E.formatSize(a)} → ${E.formatSize(b)}${saved(a, b)}`; }
    else { const z = list.reduce((n, r) => n + r.size, 0); s = `${list.length > 1 ? `${list.length} 個檔案` : list[0].name}，${E.formatSize(z)}${tool.id === 'gif' ? `，${list[0].width} × ${list[0].height}` : ''}`; }
  } else if (ok.length && !stop) s = def.sum?.(ok, o) || '';
  $('sum').textContent = job ? '' : s;
  $('msg').hidden = job || !(failed || stop); $('msg').textContent = failed || stop;
  $('msg').classList.toggle('soft', !failed);

  $('out').hidden = !(tool.id === 'gif' && result); $('out').classList.toggle('old', !done);
  $('text').hidden = !(def.md && result); $('results').hidden = !(def.pages && result); $('results').classList.toggle('old', !done);
  const hint = def.hint?.(ok, o) || (def.md && result ? def.after?.(result.list[0]) : '') || '';
  $('hint').hidden = !hint; $('hint').textContent = hint; $('hint').style.whiteSpace = 'pre-line';
}
const pct = (a, b) => Math.round((1 - b / a) * 100);
const saved = (a, b) => { const p = pct(a, b); return p > 0 ? `，省 ${p}%` : p < 0 ? `，變大 ${-p}%` : ''; };
function paintItem(i, n, k) {
  const size = E.formatSize(i.file.size), info = [i.dim || (i.pages ? `${i.pages} 頁` : ''), size].filter(Boolean).join('，');
  i.meta.classList.toggle('bad', !!(i.bad || i.err));
  if (i.num) {
    i.num.textContent = n + 1; i.grip.setAttribute('aria-label', `第 ${n + 1} 個，拖曳或按方向鍵調整順序`);
    if (i.sec) { i.sec.placeholder = Number.isFinite(o.delay) ? o.delay : ''; if (i.bad && !i.told) { i.told = true; i.sec.parentNode.replaceWith(i.meta); } }
    i.meta.textContent = i.bad || (def.tall && i.pages ? `${i.pages} 頁` : info); return;
  }
  if (!def.batch) { i.meta.textContent = i.bad || info; return; }
  const busy = job?.now === i, r = i.res;
  i.meta.textContent = i.bad || i.err || (r ? `${E.formatSize(r.before)} → ${E.formatSize(r.size)}` : info);
  const p = r ? pct(r.before, r.size) : 0;
  i.save.textContent = busy ? '壓縮中' : !r ? '' : r.unchanged ? '已經是最小了' : p > 0 ? `省 ${p}%` : p < 0 ? `變大 ${-p}%` : '大小差不多';
  i.save.classList.toggle('old', !busy && !!r && i.key !== k);
  i.dl.hidden = !r || busy; if (i.cmp) i.cmp.hidden = !r || busy || r.unchanged;
}

paint();
if (location.hash === '#files') { history.replaceState(null, '', location.pathname + location.search); takeFiles().then((f) => f.length && addFiles(f)).catch(() => {}); }
