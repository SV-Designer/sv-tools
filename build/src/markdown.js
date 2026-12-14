// 純運算：PDF 文字項目 → md、Excel → md。不碰瀏覽器 API。
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;
const join = (a, b) => {
  if (!a) return b; if (!b) return a;
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return CJK.test(a.at(-1)) || CJK.test(b[0]) ? a + b : a + ' ' + b;
};
const cell = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').trim();

export function tableMd(rows) {
  const n = Math.max(0, ...rows.map((r) => r.length));
  if (!n) return '';
  const line = (r) => '| ' + Array.from({ length: n }, (_, i) => cell(r[i])).join(' | ') + ' |';
  return [line(rows[0]), '|' + ' --- |'.repeat(n), ...rows.slice(1).map(line)].join('\n');
}

// items: {str,x,y,w,size,bold}；y 往上為正。回傳行：{y,size,bold,x,right,cells:[{x,right,text}]}
// 有些 PDF 把「一」存成外觀相同的部首字「⼀」，換回一般字才搜尋得到
const radicals = (t) => t.replace(/[\u2e80-\u2fdf]/g, (c) => c.normalize('NFKC'));
const lone = /^([•●○◦▪■‧·∙➤►–—-]|\d{1,3}[.)、])$/;
function toLines(items) {
  const its = items.map((i) => ({ ...i, str: radicals(i.str) })).filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups = [];
  for (const it of its) {
    const g = groups.at(-1);
    if (g && Math.abs(g.y - it.y) < Math.max(2, Math.min(g.size, it.size) * 0.45)) { g.items.push(it); g.size = Math.max(g.size, it.size); }
    else groups.push({ y: it.y, size: it.size, items: [it] });
  }
  return groups.map((g) => {
    g.items.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const it of g.items) {
      const c = cells.at(-1), gap = c ? it.x - c.right : 0;
      if (c && gap < g.size * 1.5) {
        const space = gap > g.size * 0.18 || /\s$/.test(c.raw) || /^\s/.test(it.str);
        const t = it.str.trim();
        c.text += (space && !(CJK.test(c.text.at(-1) || '') && CJK.test(t[0] || '')) ? ' ' : '') + t;
        c.raw = it.str; c.right = Math.max(c.right, it.x + it.w);
      } else cells.push({ x: it.x, right: it.x + it.w, text: it.str.trim(), raw: it.str });
    }
    if (cells.length > 1 && lone.test(cells[0].text)) {   // 項目符號離內文太遠，接回去
      const [b, n] = cells.splice(0, 2);
      cells.unshift({ x: b.x, right: n.right, text: `${b.text} ${n.text}` });
    }
    return { y: g.y, size: g.size, bold: g.items.every((i) => i.bold), x: cells[0].x, right: cells.at(-1).right, cells };
  });
}

// 雙欄內文：中間有一條沒有字穿過的空白帶，而且兩側都是長句
function splitColumns(items, width) {
  const body = items.filter((i) => i.str.trim());
  if (body.length < 20) return [items];
  for (let gx = width * 0.42; gx <= width * 0.58; gx += width * 0.01) {
    const cross = body.filter((i) => i.x < gx - 2 && i.x + i.w > gx + 2);
    const L = body.filter((i) => i.x + i.w <= gx + 2), R = body.filter((i) => i.x >= gx - 2);
    if (cross.length > body.length * 0.06 || L.length < 8 || R.length < 8) continue;
    const wide = (a) => { const ls = toLines(a); return ls.length >= 8 && ls.filter((l) => l.cells.length === 1 && l.right - l.x > width * 0.28).length / ls.length > 0.55; };
    if (!wide(L) || !wide(R)) continue;
    const top = Math.max(...L.concat(R).map((i) => i.y));
    const head = cross.filter((i) => i.y > top), rest = cross.filter((i) => i.y <= top);
    return [head, L, R, rest].filter((a) => a.length);
  }
  return [items];
}

const bullet = /^\s*[•●○◦▪■‧·∙➤►–—-]\s*(?=\S)/;
export function pdfPagesToMd(pages) {
  const paged = pages.map((p) => splitColumns(p.items, p.width).flatMap((c) => { const ls = toLines(c), edge = Math.max(0, ...ls.map((l) => l.right)), left = Math.min(...ls.map((l) => l.x)); ls.forEach((l) => { l.short = edge - l.right > (edge - left) * 0.25; }); return [...ls, null]; }));
  // 內文字級＝字數最多的那個
  const hist = {};
  for (const l of paged.flat()) if (l) { const k = Math.round(l.size * 2) / 2; hist[k] = (hist[k] || 0) + l.cells.reduce((n, c) => n + c.text.length, 0); }
  const body = +(Object.entries(hist).sort((a, b) => b[1] - a[1])[0]?.[0] || 12);
  const heads = Object.keys(hist).map(Number).filter((s) => s >= body * 1.15).sort((a, b) => b - a).slice(0, 4);
  // 每頁重複的頁首頁尾、頁碼拿掉
  const key = (l) => l.cells.map((c) => c.text).join(' ').replace(/\d+/g, '#');
  const seen = {};
  const edge = (l, p) => l.y > p.height * 0.92 || l.y < p.height * 0.08;
  paged.forEach((ls, i) => new Set(ls.filter((l) => l && edge(l, pages[i])).map(key)).forEach((k) => { seen[k] = (seen[k] || 0) + 1; }));
  const isRunning = (l, p) => edge(l, p) && (/^[\s\-–—]*\d+(\s*\/\s*\d+)?[\s\-–—]*$/.test(l.cells.map((c) => c.text).join(' ')) || (pages.length > 2 && seen[key(l)] > pages.length / 2));

  const out = [];
  paged.forEach((ls, pi) => {
    const lines = ls.filter((l) => !l || !isRunning(l, pages[pi]));
    let para = '', prev = null, paraHead = 0, list = false;
    const flush = () => { if (para) out.push({ t: list || /^\d+\. /.test(para) ? 'li' : 'p', s: (paraHead ? '#'.repeat(paraHead) + ' ' : list ? '- ' : '') + para }); para = ''; paraHead = 0; list = false; };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l) { flush(); prev = null; continue; }
      // 連續 2 行以上、每行 2 格以上、左緣或右緣對得上 → 表格
      if (l.cells.length >= 2) {
        let j = i; const block = [];
        while (lines[j] && (lines[j].cells.length >= 2 || (block.length && lines[j].cells.length === 1 && lines[j].x > l.x + l.size && block.at(-1).y - lines[j].y < lines[j].size * 1.8))) block.push(lines[j++]);
        const multi = block.filter((b) => b.cells.length >= 2);
        if (multi.length >= 2) {
          const base = multi.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
          const cols = base.cells.map((c) => ({ x: c.x, right: c.right }));
          const near = (c) => {
            let best = 0, bd = Infinity;
            cols.forEach((k, n) => { const d = Math.min(Math.abs(c.x - k.x), Math.abs(c.right - k.right), Math.abs((c.x + c.right) / 2 - (k.x + k.right) / 2)); if (d < bd) { bd = d; best = n; } });
            return best;
          };
          flush();
          const rows = [];
          for (const b of block) {
            const cont = b.cells.length === 1;          // 儲存格內換行，接回上一列
            const r = cont ? rows.at(-1) : Array(cols.length).fill('');
            for (const c of b.cells) { const n = near(c); r[n] = join(r[n], c.text); }
            if (!cont) rows.push(r);
          }
          out.push({ t: 'table', s: tableMd(rows) });
          i = j - 1; prev = null; continue;
        }
      }
      const text = l.cells.map((c) => c.text).join(' ');
      const hi = heads.findIndex((h) => Math.abs(h - Math.round(l.size * 2) / 2) < 0.6);
      const level = hi >= 0 && text.length < 120 ? hi + 1 : 0;
      const isLi = !level && bullet.test(text) && text.replace(bullet, '').length > 0;
      const isNum = !level && /^\s*(\d{1,3}[.)、]|[（(]?[一二三四五六七八九十]+[、)）])\s*\S/.test(text);
      const gap = prev ? prev.y - l.y : 0;
      const newPara = !prev || isLi || isNum || level !== paraHead || gap > l.size * 2 || (prev.bold !== l.bold && !level)
        || (!list && !level && l.x - prev.x > l.size * 1.2) || (!level && prev.short);
      if (newPara) { flush(); paraHead = level; list = isLi; para = isLi ? text.replace(bullet, '') : isNum ? text.replace(/^\s*(\d+)[)、]\s*/, '$1. ') : text; }
      else para = join(para, text);
      prev = l;
    }
    flush();
  });
  let md = '';
  out.forEach((b, i) => { md += (i ? (b.t === 'li' && out[i - 1].t === 'li' ? '\n' : '\n\n') : '') + b.s; });
  return md ? md + '\n' : '';
}

export function trimRows(rows) {
  const full = (v) => String(v ?? '').trim() !== '';
  let r = rows.filter((x) => x.some(full));
  if (!r.length) return [];
  const n = Math.max(...r.map((x) => x.length));
  const keep = Array.from({ length: n }, (_, i) => r.some((x) => full(x[i])));
  return r.map((x) => keep.flatMap((k, i) => (k ? [x[i] ?? ''] : [])));
}
