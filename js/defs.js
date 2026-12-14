// 每個工具的選項、文案、怎麼叫引擎
const seg = (k, label, def, of, more) => ({ type: 'seg', k, label, def, of, ...more });
const num = (k, label, unit, def, min, max, step, more) => ({ type: 'num', k, label, unit, def, min, max, step, ...more });
const ranges = (label, when) => ({ type: 'text', k: 'ranges', label, def: '', ph: '例：1-3, 5', when });
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const sec = (n) => `${+n.toFixed(2)} 秒`;

export const DEFS = {
  gif: {
    unit: '張', layout: 'tiles', add: '加圖',
    opts: [
      num('delay', '每張停留', '秒', 1.25, .02, 60, .25, { tip: '想讓某一張久一點，直接改那張圖下面的秒數。' }),
      seg('plays', '播放次數', 0, [[0, '無限'], [1, '1 次'], [3, '3 次']]),
      seg('maxEdge', '最長邊', 800, [[600, '600'], [800, '800'], [1200, '1200'], ['custom', '自訂']]),
      num('customEdge', '自訂最長邊', 'px', 1000, 16, 4000, 1, { when: (o) => o.maxEdge === 'custom' }),
      seg('fit', '比例不同時', 'contain', [['contain', '留邊'], ['cover', '裁滿']], { tip: '畫面比例照第一張圖。' }),
      seg('background', '底色', '#ffffff', [['#ffffff', '白'], ['#000000', '黑'], [null, '透明']]),
    ],
    label: (n) => `把 ${n} 張做成 GIF`, again: () => '重新做 GIF', busy: '製作中',
    sum: (items, o) => `播一輪 ${sec(sum(items, (i) => i.delay ?? o.delay))}`,
    key: (items) => items.map((i) => i.delay),
    run: async (E, items, o, p) => [await E.makeGif(items.map((i) => i.file), { delays: items.map((i) => Math.round((i.delay ?? o.delay) * 1000)), plays: o.plays, maxEdge: o.maxEdge === 'custom' ? o.customEdge : o.maxEdge, fit: o.fit, background: o.background }, p)],
  },
  'compress-image': {
    unit: '張', layout: 'rows', batch: true, add: '加圖', zip: '壓縮圖.zip',
    opts: [
      { type: 'range', k: 'quality', label: '品質', def: 75, min: 1, max: 100, tip: '越低檔案越小。PNG、WebP 拉到 100 是無損。' },
      seg('format', '輸出格式', 'keep', [['keep', '原格式'], ['jpg', 'JPG'], ['webp', 'WebP'], ['png', 'PNG']]),
      seg('maxEdge', '最長邊', 0, [[0, '不縮'], [2000, '2000'], [1200, '1200']]),
    ],
    label: (n) => `壓縮 ${n} 張`, again: (n) => `重新壓縮 ${n} 張`, busy: '壓縮中',
    hint: (items, o) => (o.format !== 'keep' && items.some((i) => i.ext === 'gif') ? 'GIF 轉成其他格式只會留下第一格，動畫會不見。' : ''),
    one: (E, item, o) => E.compressImage(item.file, { quality: o.quality, format: o.format, maxEdge: o.maxEdge }),
  },
  'compress-pdf': {
    unit: '份', layout: 'rows', batch: true, add: '加 PDF', zip: '壓縮 PDF.zip',
    opts: [{ type: 'pick', k: 'level', label: '壓縮程度', def: 'medium', of: [['light', '輕度', '300 dpi，保留 CMYK。還要送印選這個'], ['medium', '建議', '150 dpi，轉成 RGB。寄信、螢幕看'], ['strong', '最小', '96 dpi，轉成 RGB。圖會明顯變糊']] }],
    label: (n) => `壓縮 ${n} 份`, again: (n) => `重新壓縮 ${n} 份`, busy: '壓縮中',
    firstNote: '第一次壓縮要先下載 16 MB 的壓縮引擎，請稍等一下，之後就快了。',
    one: (E, item, o) => E.compressPdf(item.file, { level: o.level }),
  },
  'merge-pdf': {
    unit: '份', layout: 'tiles', tall: true, add: '加 PDF', opts: [],
    label: (n) => `合併 ${n} 份`, again: (n) => `重新合併 ${n} 份`, busy: '合併中',
    sum: (items) => (items.every((i) => i.pages) ? `合併後共 ${sum(items, (i) => i.pages)} 頁` : ''),
    stop: (items) => (items.length < 2 ? '至少要 2 份才能合併' : ''),
    run: async (E, items, o, p) => [await E.mergePdf(items.map((i) => i.file), p)],
  },
  'split-pdf': {
    layout: 'single', pages: true, zip: '拆分.zip',
    opts: [
      { type: 'pick', k: 'mode', label: '怎麼拆', def: 'each', of: [['each', '每頁一份'], ['every', '每幾頁一份'], ['ranges', '自訂範圍', '每一段存成一份'], ['extract', '只取這幾頁', '選到的頁合成一份']] },
      num('every', '幾頁一份', '頁', 2, 1, 9999, 1, { when: (o) => o.mode === 'every' }),
      ranges('頁碼', (o) => o.mode === 'ranges' || o.mode === 'extract'),
    ],
    tip: (o) => ({ ranges: '也可以點縮圖：點第一頁、再點最後一頁，就是一份。同一頁點兩下是單獨一份，再點一次拿掉。', extract: '也可以直接點縮圖選頁。' })[o.mode] || '',
    label: () => '拆分', busy: '拆分中',
    run: (E, [i], o, p) => E.splitPdf(i.file, { mode: o.mode, ranges: o.ranges, every: o.every }, p),
  },
  'image-to-pdf': {
    unit: '張', layout: 'tiles', add: '加圖',
    opts: [
      seg('page', '頁面大小', 'fit', [['fit', '跟圖一樣'], ['a4', 'A4']]),
      seg('orientation', '方向', 'auto', [['auto', '自動'], ['portrait', '直'], ['landscape', '橫']], { when: (o) => o.page === 'a4' }),
      seg('margin', '留白', 0, [[0, '無'], [20, '小'], [40, '大']]),
    ],
    label: (n) => `把 ${n} 張轉成 PDF`, again: () => '重新轉成 PDF', busy: '轉檔中',
    run: async (E, items, o, p) => [await E.imagesToPdf(items.map((i) => i.file), { page: o.page, orientation: o.orientation, margin: o.margin }, p)],
  },
  'pdf-to-image': {
    layout: 'single', pages: true, zip: '圖.zip',
    opts: [
      seg('format', '格式', 'jpg', [['jpg', 'JPG'], ['png', 'PNG']]),
      seg('dpi', '解析度（dpi）', 150, [[72, '72'], [150, '150'], [300, '300']]),
      ranges('頁碼'),
    ],
    tip: () => '留空是全部。也可以直接點縮圖選頁。',
    label: () => '轉成圖', busy: '轉檔中',
    run: (E, [i], o, p) => E.pdfToImages(i.file, { format: o.format, dpi: o.dpi, ranges: o.ranges }, p),
  },
  'pdf-to-md': {
    layout: 'single', md: true, opts: [], label: () => '轉成 md', busy: '讀取文字',
    run: async (E, [i], o, p) => [await E.pdfToMarkdown(i.file, p)],
    after: (r) => ['表格是照版面推測，複雜的請對一下原檔。', r.emptyPages?.length ? `第 ${r.emptyPages.join('、')} 頁沒有文字，可能是掃描或圖，沒有轉出來。` : ''].filter(Boolean).join('\n'),
  },
  'excel-to-md': {
    layout: 'single', md: true, opts: [{ type: 'sheets', k: 'sheets', label: '工作表', def: null, when: (o, i) => i[0]?.sheets?.length > 1 }],
    label: () => '轉成 md', busy: '轉檔中',
    stop: (items, o) => (o.sheets && !o.sheets.length ? '至少勾一張工作表' : ''),
    run: async (E, [i], o) => [await E.excelToMarkdown(i.file, o.sheets ? { sheets: o.sheets } : {})],
  },
};
