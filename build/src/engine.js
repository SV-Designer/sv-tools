// 給介面用的唯一入口。全部在瀏覽器裡跑，檔案不上傳。
import { ToolError, sniff } from './codecs.js';
import * as docs from './docs.js';
import { pdfPagesToMd, tableMd, trimRows } from './markdown.js';

export { ToolError };
export { parseRanges } from './docs.js';
const here = (p) => new URL(p, import.meta.url).href;

let worker, seq = 0; const jobs = new Map();
function call(fn, args, onProgress) {
  if (!worker) {
    worker = new Worker(here('./worker.js'), { type: 'module' });
    worker.onmessage = ({ data: d }) => {
      const j = jobs.get(d.id); if (!j) return;
      if (d.progress) return j.onProgress?.(...d.progress);
      jobs.delete(d.id);
      if (d.err) { const e = new ToolError(d.err.code, d.err.message); e.detail = d.err.detail; j.no(e); } else j.ok(d.ok);
    };
    worker.onerror = () => { for (const j of jobs.values()) j.no(new ToolError('FAIL', '處理失敗，檔案可能太大，請重新整理後再試')); jobs.clear(); worker.terminate(); worker = null; };
  }
  return new Promise((ok, no) => { const id = ++seq; jobs.set(id, { ok, no, onProgress }); worker.postMessage({ id, fn, args }); });
}
/** 中止目前所有重運算（壓縮、做 GIF） */
export function cancelAll() {
  worker?.terminate(); worker = null;
  for (const j of jobs.values()) j.no(new ToolError('CANCELLED', '已取消'));
  jobs.clear();
}

const stem = (f) => (f.name || 'file').replace(/\.[^.]+$/, '');
const result = (name, blob, extra = {}) => ({ name, blob, size: blob.size, ...extra });

export async function compressImage(file, opts = {}) {
  const type = await sniff(file);
  if (type === 'gif' && (!opts.format || opts.format === 'keep')) {
    const { default: gifsicle } = await import('gifsicle-wasm-browser');
    const q = opts.quality ?? 75;
    const lossy = q >= 100 ? '' : `--lossy=${Math.round((100 - q) * 2)}`;
    const size = opts.maxEdge ? `--resize-fit ${opts.maxEdge}x${opts.maxEdge}` : '';
    const res = await gifsicle.run({ input: [{ file, name: '1.gif' }], command: [`-O3 ${lossy} ${size} 1.gif -o /out/o.gif`] }).catch((e) => { console.warn("gifsicle", e); return null; });
    if (!res?.[0]) throw new ToolError('BAD_IMAGE', '這個 GIF 壓縮失敗，檔案可能壞了');
    const same = res[0].size >= file.size;
    return result(`${stem(file)}_min.gif`, same ? file : new Blob([res[0]], { type: 'image/gif' }), { before: file.size, unchanged: same });
  }
  const r = await call('compressImage', [file, opts]);
  return result(`${stem(file)}_min.${r.ext}`, r.blob, { before: file.size, width: r.width, height: r.height, unchanged: r.unchanged });
}

export async function makeGif(files, opts = {}, onProgress) {
  const r = await call('makeGif', [[...files], opts], onProgress);
  return result(`${stem(files[0])}.gif`, r.blob, { width: r.width, height: r.height });
}

export async function compressPdf(file, opts = {}) {
  // 引擎遇到有密碼或壞掉的檔會吐空白 PDF 還回報成功：先驗原檔，壓完再核對頁數
  const { pages } = await pdfInfo(file);
  const r = await call('compressPdf', [file, opts]);
  const after = r.unchanged ? pages : (await pdfInfo(r.blob).catch(() => ({ pages: 0 }))).pages;
  if (after !== pages) throw new ToolError('PDF_FAIL', '這份 PDF 壓縮失敗，原檔沒有被更動');
  return result(`${stem(file)}_min.pdf`, r.blob, { before: file.size, unchanged: r.unchanged, pages });
}

export async function mergePdf(items, onProgress) {
  return result('合併.pdf', await docs.mergePdf(items, onProgress));
}
export async function splitPdf(file, opts, onProgress) {
  return (await docs.splitPdf(file, opts, onProgress)).map((r) => result(r.name, r.blob, { pages: r.pages }));
}
export async function imagesToPdf(files, opts, onProgress) {
  const re = async (blob, to) => (await call('compressImage', [blob, { format: to, quality: to === 'jpg' ? 92 : 100 }])).blob;
  // 同格式重編碼要強制轉正：先標成別的格式再轉回，會掉畫質；改走 canvas 一次到位
  const upright = async (blob, to) => {
    if (to !== 'jpg') return re(blob, to);
    const bmp = await createImageBitmap(blob); const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
    return c.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
  };
  return result(files.length === 1 ? `${stem(files[0])}.pdf` : '圖合輯.pdf', await docs.imagesToPdf([...files], opts, onProgress, upright));
}

let pdfjs;
async function openPdf(file) {
  if (await sniff(file) !== 'pdf') throw new ToolError('BAD_PDF', '這不是 PDF 檔');
  if (!pdfjs) { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = here('./pdf.worker.mjs'); }
  try {
    return await pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: here('./cmaps/'), cMapPacked: true, standardFontDataUrl: here('./standard_fonts/'), wasmUrl: here('./wasm/'), iccUrl: here('./iccs/'),
    }).promise;
  } catch (e) {
    if (e.name === 'PasswordException') throw new ToolError('PDF_LOCKED', '這份 PDF 有密碼，請先解除密碼再來');
    throw new ToolError('BAD_PDF', '這份 PDF 讀不出來，檔案可能壞了');
  }
}
const close = (doc) => doc.loadingTask.destroy();

async function renderPage(doc, n, scale, type, quality) {
  const page = await doc.getPage(n);
  let vp = page.getViewport({ scale });
  const max = 60e6; // 畫布像素上限，避免瀏覽器直接失敗
  if (vp.width * vp.height > max) vp = page.getViewport({ scale: scale * Math.sqrt(max / (vp.width * vp.height)) });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  await page.render({ canvas: c, viewport: vp, background: '#ffffff' }).promise;
  const blob = await new Promise((ok) => c.toBlob(ok, type, quality));
  const size = { width: c.width, height: c.height };
  c.width = c.height = 0; page.cleanup();
  if (!blob) throw new ToolError('FAIL', '這一頁太大，請把解析度調低');
  return { blob, ...size };
}

export async function pdfInfo(file) { const d = await openPdf(file); const pages = d.numPages; await close(d); return { pages }; }

/** 逐頁縮圖；onThumb(頁碼, blob 網址, 總頁數)。回傳總頁數。用完的網址由介面自己 revoke */
export async function pdfThumbs(file, { width = 240, max = Infinity } = {}, onThumb) {
  const d = await openPdf(file);
  try {
    for (let n = 1; n <= Math.min(d.numPages, max); n++) {
      const w = (await d.getPage(n)).getViewport({ scale: 1 }).width;
      const { blob } = await renderPage(d, n, width / w, 'image/jpeg', 0.8);
      if (onThumb(n, URL.createObjectURL(blob), d.numPages) === false) break;
    }
    return d.numPages;
  } finally { await close(d); }
}

export async function pdfToImages(file, { format = 'jpg', dpi = 150, quality = 90, ranges = '' } = {}, onProgress = () => {}) {
  const d = await openPdf(file);
  try {
    const list = ranges.trim() ? docs.parseRanges(ranges, d.numPages).flat() : Array.from({ length: d.numPages }, (_, i) => i + 1);
    const out = [], pad = String(d.numPages).length;
    for (const n of list) {
      const r = await renderPage(d, n, dpi / 72, format === 'png' ? 'image/png' : 'image/jpeg', quality / 100);
      out.push(result(`${stem(file)}_${String(n).padStart(pad, '0')}.${format}`, r.blob, { page: n, width: r.width, height: r.height }));
      onProgress(out.length, list.length);
    }
    return out;
  } finally { await close(d); }
}

/** 回傳 {name, blob, text, emptyPages}；emptyPages＝沒有文字層的頁（掃描頁） */
export async function pdfToMarkdown(file, onProgress = () => {}) {
  const d = await openPdf(file);
  try {
    const pages = [], emptyPages = [];
    for (let n = 1; n <= d.numPages; n++) {
      pages.push(await readPage(await d.getPage(n)));
      if (pages.at(-1).items.reduce((s, i) => s + i.str.trim().length, 0) < 5) emptyPages.push(n);
      onProgress(n, d.numPages);
    }
    if (emptyPages.length === d.numPages) throw new ToolError('NO_TEXT', '這份 PDF 是掃描或圖，裡面沒有文字可以轉');
    const text = pdfPagesToMd(pages);
    return result(`${stem(file)}.md`, new Blob([text], { type: 'text/markdown' }), { text, emptyPages });
  } finally { await close(d); }
}
export async function readPage(page) {
  const vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent();
  const items = tc.items.filter((i) => 'str' in i).map((i) => {
    const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
    const font = page.commonObjs.has(i.fontName) ? page.commonObjs.get(i.fontName)?.name : '';
    return { str: i.str, x, y: vp.height - y, w: i.width, size: Math.hypot(i.transform[2], i.transform[3]) || i.height || 10, bold: /bold|black|heavy|semibold|[-_]w[6-9]/i.test(font || '') };
  });
  return { items, width: vp.width, height: vp.height };
}

async function openBook(file) {
  const XLSX = await import('xlsx');
  try {
    const raw = new Uint8Array(await file.arrayBuffer());
    // CSV 沒標編碼時：先當 UTF-8，不是就當 Big5（台灣 Excel 常見）
    if (/\.(csv|tsv)$/i.test(file.name || '')) {
      let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { s = new TextDecoder('big5').decode(raw); }
      return [XLSX, XLSX.read(s, { type: 'string', raw: true })];
    }
    const zip = raw[0] === 0x50 && raw[1] === 0x4b, ole = raw[0] === 0xd0 && raw[1] === 0xcf;
    if (!zip && !ole) throw 0;
    return [XLSX, XLSX.read(raw, { type: 'array', cellDates: false })];
  } catch (e) {
    if (/password|encrypt/i.test(e?.message)) throw new ToolError('XLS_LOCKED', '這份 Excel 有密碼，請先解除密碼再來');
    throw new ToolError('BAD_EXCEL', '這份 Excel 讀不出來，檔案可能壞了');
  }
}
export async function excelInfo(file) {
  const [X, wb] = await openBook(file);
  return { sheets: wb.SheetNames.map((name) => ({ name, rows: trimRows(X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' })).length })) };
}
/** opts.sheets：只轉這幾張工作表（名稱陣列），不給＝全部 */
export async function excelToMarkdown(file, { sheets } = {}) {
  const [X, wb] = await openBook(file);
  const parts = [];
  const names = wb.SheetNames.filter((n) => !sheets || sheets.includes(n));
  for (const name of names) {
    const rows = trimRows(X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }));
    if (rows.length) parts.push((names.length > 1 ? `## ${name}\n\n` : '') + tableMd(rows));
  }
  if (!parts.length) throw new ToolError('EMPTY', '選到的工作表都是空的');
  const text = parts.join('\n\n') + '\n';
  return result(`${stem(file)}.md`, new Blob([text], { type: 'text/markdown' }), { text });
}

export async function zip(results, name = '全部檔案.zip') {
  const { zip: z } = await import('fflate');
  const o = {};
  for (const r of results) {
    let n = r.name, i = 2;
    while (o[n]) n = r.name.replace(/(\.[^.]+)?$/, (e) => ` (${i++})${e}`);
    o[n] = [new Uint8Array(await r.blob.arrayBuffer()), { level: 0 }];
  }
  const bytes = await new Promise((ok, no) => z(o, (e, d) => (e ? no(e) : ok(d))));
  return result(name, new Blob([bytes], { type: 'application/zip' }));
}
export function download({ name, blob }) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function formatSize(n) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 2 : 1)} MB`; }
