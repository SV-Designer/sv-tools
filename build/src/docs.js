// PDF 合併／拆分／圖轉 PDF：純 pdf-lib，瀏覽器與 Node 通用
import { PDFDocument } from 'pdf-lib';
import { ToolError, sniff } from './codecs.js';

const open = async (blob) => {
  if (await sniff(blob) !== 'pdf') throw new ToolError('BAD_PDF', '這不是 PDF 檔');
  try { return await PDFDocument.load(await blob.arrayBuffer()); }
  catch (e) {
    if (/encrypt/i.test(e.message)) throw new ToolError('PDF_LOCKED', '這份 PDF 有密碼，請先解除密碼再來');
    throw new ToolError('BAD_PDF', '這份 PDF 讀不出來，檔案可能壞了');
  }
};
const save = async (doc) => new Blob([await doc.save()], { type: 'application/pdf' });

// "1-3, 5, 8-" → [[1,2,3],[5],[8..total]]
export function parseRanges(text, total) {
  const parts = String(text).replace(/[，、;；\s]+/g, ',').replace(/[–—~～]/g, '-').split(',').filter(Boolean);
  if (!parts.length) throw new ToolError('BAD_RANGE', '請輸入頁碼，例如 1-3, 5');
  return parts.map((p) => {
    const m = p.match(/^(\d+)?(-)?(\d+)?$/);
    if (!m || (!m[1] && !m[3])) throw new ToolError('BAD_RANGE', `看不懂「${p}」，請用像 1-3, 5 的寫法`);
    const a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : total) : a;
    if (a < 1 || b > total || a > total) throw new ToolError('BAD_RANGE', `「${p}」超出範圍，這份共 ${total} 頁`);
    const s = a <= b ? 1 : -1;
    return Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + i * s);
  });
}

export async function mergePdf(items, onProgress = () => {}) {
  const out = await PDFDocument.create();
  for (let i = 0; i < items.length; i++) {
    const it = items[i].file ? items[i] : { file: items[i] };
    const doc = await open(it.file);
    const idx = it.pages ? it.pages.map((p) => p - 1) : doc.getPageIndices();
    for (const p of await out.copyPages(doc, idx)) out.addPage(p);
    onProgress(i + 1, items.length);
  }
  return save(out);
}

export async function splitPdf(file, { mode = 'each', ranges = '', every = 1 } = {}, onProgress = () => {}) {
  const doc = await open(file);
  const total = doc.getPageCount();
  let groups;
  if (mode === 'each') groups = doc.getPageIndices().map((i) => [i + 1]);
  else if (mode === 'every') {
    const n = Math.max(1, Math.floor(every) || 1);
    groups = Array.from({ length: Math.ceil(total / n) }, (_, i) => Array.from({ length: Math.min(n, total - i * n) }, (_, j) => i * n + j + 1));
  } else if (mode === 'ranges') groups = parseRanges(ranges, total);
  else if (mode === 'extract') groups = [parseRanges(ranges, total).flat()];
  else throw new ToolError('BAD_MODE', '沒有這種拆法');
  const stem = (file.name || 'file.pdf').replace(/\.pdf$/i, '');
  const pad = String(total).length, out = [];
  for (const g of groups) {
    const d = await PDFDocument.create();
    for (const p of await d.copyPages(doc, g.map((n) => n - 1))) d.addPage(p);
    const z = (n) => String(n).padStart(pad, '0');
    const label = mode === 'extract' ? '擷取' : g.length > 1 ? `${z(g[0])}-${z(g.at(-1))}` : z(g[0]);
    out.push({ name: `${stem}_${label}.pdf`, blob: await save(d), pages: g });
    onProgress(out.length, groups.length);
  }
  return out;
}

// EXIF 方向（1＝正）
function jpegOrientation(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 2;
  while (o + 4 < b.length && b[o] === 0xff) {
    const m = b[o + 1], len = v.getUint16(o + 2);
    if (m === 0xe1 && o + 18 < b.length && v.getUint32(o + 4) === 0x45786966) {
      const t = o + 10, le = v.getUint16(t) === 0x4949, d = t + v.getUint32(t + 4, le);
      if (d + 2 > b.length) return 1;
      for (let i = 0, n = v.getUint16(d, le); i < n && d + 14 + i * 12 <= b.length; i++) if (v.getUint16(d + 2 + i * 12, le) === 0x112) return v.getUint16(d + 10 + i * 12, le);
      return 1;
    }
    if (m === 0xda) break;
    o += 2 + len;
  }
  return 1;
}

// reencode(blob, 'jpg'|'png') 由外面給：處理要轉正的 JPG 與 WebP／GIF
export async function imagesToPdf(files, { page = 'fit', orientation = 'auto', margin = 0 } = {}, onProgress = () => {}, reencode) {
  const out = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    let blob = files[i], type = await sniff(blob);
    if (!type || type === 'pdf') throw new ToolError('BAD_IMAGE', `「${files[i].name || '檔案'}」不是支援的圖`);
    let bytes = new Uint8Array(await blob.arrayBuffer());
    if ((type === 'jpg' && jpegOrientation(bytes) !== 1) || type === 'webp' || type === 'gif') {
      const to = type === 'jpg' ? 'jpg' : 'png';
      bytes = new Uint8Array(await (await reencode(blob, to)).arrayBuffer()); type = to;
    }
    let img;
    try { img = type === 'jpg' ? await out.embedJpg(bytes) : await out.embedPng(bytes); }
    catch { throw new ToolError('BAD_IMAGE', `「${files[i].name || '檔案'}」讀不出來`); }
    let pw, ph;
    if (page === 'a4') {
      const land = orientation === 'landscape' || (orientation === 'auto' && img.width > img.height);
      [pw, ph] = land ? [841.89, 595.28] : [595.28, 841.89];
    } else { pw = img.width * 0.75 + margin * 2; ph = img.height * 0.75 + margin * 2; }   // 96dpi → pt
    const s = Math.min((pw - margin * 2) / img.width, (ph - margin * 2) / img.height);
    const w = img.width * s, h = img.height * s;
    out.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    onProgress(i + 1, files.length);
  }
  return save(out);
}
