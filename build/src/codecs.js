// 重運算：壓圖、做 GIF、壓 PDF。在 worker 裡跑；Node 測試直接 import。
import jpegEncode from '@jsquash/jpeg/encode.js';
import webpEncode from '@jsquash/webp/encode.js';
import initOxi, { optimise as oxiOptimise } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';
import UPNG from 'upng-js';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';

export class ToolError extends Error {
  constructor(code, message) { super(message); this.name = 'ToolError'; this.code = code; }
}

let oxiReady;
const oxi = async (bytes, level = 2) => {
  await (oxiReady ||= initOxi());
  return oxiOptimise(bytes, level, false, true);
};

export async function decode(blob) {
  try { return await createImageBitmap(blob); }            // 瀏覽器會自動照 EXIF 轉正
  catch { throw new ToolError('BAD_IMAGE', '這張圖讀不出來，檔案可能壞了或格式不支援'); }
}

export function fitSize(w, h, maxEdge) {
  if (!maxEdge || Math.max(w, h) <= maxEdge) return [w, h];
  const s = maxEdge / Math.max(w, h);
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

function draw(bmp, w, h, bg, box) {
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  x.imageSmoothingQuality = 'high';
  const [dx, dy, dw, dh] = box || [0, 0, w, h];
  x.drawImage(bmp, dx, dy, dw, dh);
  return x.getImageData(0, 0, w, h);
}

export const sniff = async (blob) => {
  const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const s = String.fromCharCode(...b);
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.startsWith('%PDF')) return 'pdf';
  return null;
};
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

// PNG 品質 → 色數；100 = 完全無損
const colorsFor = (q) => (q >= 100 ? 0 : Math.max(16, Math.min(256, Math.round(256 * Math.min(1, (q + 20) / 100)))));

export async function compressImage(blob, { quality = 75, format = 'keep', maxEdge = 0 } = {}) {
  const src = await sniff(blob);
  if (!src || src === 'pdf') throw new ToolError('BAD_IMAGE', '只支援 JPG、PNG、WebP、GIF');
  const out = format === 'keep' ? src : format;
  const bmp = await decode(blob);
  const [w, h] = fitSize(bmp.width, bmp.height, maxEdge);
  const resized = w !== bmp.width;
  let bytes;
  if (out === 'png' && src === 'png' && quality >= 100 && !resized) {
    bytes = await oxi(new Uint8Array(await blob.arrayBuffer()));
  } else {
    const img = draw(bmp, w, h, out === 'jpg' ? '#ffffff' : null);
    if (out === 'jpg') bytes = new Uint8Array(await jpegEncode(img, { quality }));
    else if (out === 'webp') bytes = new Uint8Array(await webpEncode(img, { quality, lossless: quality >= 100 ? 1 : 0 }));
    else if (out === 'png') {
      bytes = await oxi(new Uint8Array(UPNG.encode([img.data.buffer], w, h, colorsFor(quality))));
    } else throw new ToolError('BAD_FORMAT', '不支援的輸出格式');
  }
  bmp.close?.();
  // 壓了反而變大就還原檔，不給使用者更差的結果
  if (out === src && !resized && bytes.length >= blob.size) {
    return { blob: new Blob([blob], { type: MIME[src] }), ext: src, width: w, height: h, unchanged: true };
  }
  return { blob: new Blob([bytes], { type: MIME[out] }), ext: out, width: w, height: h, unchanged: false };
}

export async function makeGif(blobs, opts = {}, onProgress = () => {}) {
  const { delays = 500, plays = 0, fit = 'contain', background = '#ffffff' } = opts;
  if (!blobs.length) throw new ToolError('EMPTY', '還沒有圖');
  let { width, height } = opts;
  const first = await decode(blobs[0]);
  if (!width || !height) {
    const [fw, fh] = width ? [width, Math.round(first.height * width / first.width)] : fitSize(first.width, first.height, opts.maxEdge ?? 800);
    width = fw; height = Math.max(1, fh);
  }
  const gif = GIFEncoder();
  const repeat = plays === 0 ? 0 : plays === 1 ? -1 : plays - 1;   // GIF 記的是「再重播幾次」
  for (let i = 0; i < blobs.length; i++) {
    const bmp = i ? await decode(blobs[i]) : first;
    const pick = fit === 'cover' ? Math.max : Math.min;
    const s = pick(width / bmp.width, height / bmp.height);
    const dw = fit === 'stretch' ? width : bmp.width * s, dh = fit === 'stretch' ? height : bmp.height * s;
    const img = draw(bmp, width, height, background, [(width - dw) / 2, (height - dh) / 2, dw, dh]);
    bmp.close?.();
    const transparent = !background;
    const fmt = transparent ? 'rgba4444' : 'rgb565';
    const palette = quantize(img.data, 256, transparent ? { format: fmt, oneBitAlpha: true } : { format: fmt });
    const index = applyPalette(img.data, palette, fmt);
    const ti = transparent ? palette.findIndex((c) => c[3] === 0) : -1;
    const delay = Array.isArray(delays) ? delays[i] ?? 500 : delays;
    gif.writeFrame(index, width, height, {
      palette, delay: Math.max(20, delay), repeat,
      transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: transparent ? 2 : -1,
    });
    onProgress(i + 1, blobs.length);
  }
  gif.finish();
  return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), width, height };
}

// q＝JPEG 失真係數（越大越小檔）。-dJPEGQ 對 pdfwrite 無效，要走 setdistillerparams
const pdfArgs = (dpi, q, sub, color, keepJpeg) => {
  const dict = `<< /QFactor ${q} /Blend 1 /HSamples [${sub} 1 1 ${sub}] /VSamples [${sub} 1 1 ${sub}] >>`;
  return [
    '-dDownsampleColorImages=true', '-dDownsampleGrayImages=true', '-dDownsampleMonoImages=true',
    '-dColorImageDownsampleType=/Bicubic', '-dGrayImageDownsampleType=/Bicubic',
    '-dColorImageDownsampleThreshold=1.1', '-dGrayImageDownsampleThreshold=1.1',
    `-dColorImageResolution=${dpi}`, `-dGrayImageResolution=${dpi}`, `-dMonoImageResolution=${Math.max(300, dpi * 2)}`,
    '-dAutoFilterColorImages=false', '-dAutoFilterGrayImages=false',
    '-dColorImageFilter=/DCTEncode', '-dGrayImageFilter=/DCTEncode',
    `-dPassThroughJPEGImages=${keepJpeg}`, `-sColorConversionStrategy=${color}`,
    '-sOutputFile=/out.pdf',
    '-c', `<< /ColorImageDict ${dict} /GrayImageDict ${dict} >> setdistillerparams`, '-f', '/in.pdf',
  ];
};
// light 保留原色彩（含 CMYK），適合還要送印；另外兩段轉 RGB 給螢幕看
export const PDF_LEVELS = {
  light: pdfArgs(300, 0.15, 1, 'LeaveColorUnchanged', true),
  medium: pdfArgs(150, 0.4, 2, 'RGB', false),
  strong: pdfArgs(96, 0.9, 2, 'RGB', false),
};

export async function compressPdf(blob, { level = 'medium' } = {}, loadGs) {
  if (!PDF_LEVELS[level]) throw new ToolError('BAD_LEVEL', '沒有這個壓縮程度');
  if (await sniff(blob) !== 'pdf') throw new ToolError('BAD_PDF', '這不是 PDF 檔');
  let log = '';
  const gs = await loadGs({ print: (t) => { log += t + '\n'; }, printErr: (t) => { log += t + '\n'; } });
  gs.FS.writeFile('/in.pdf', new Uint8Array(await blob.arrayBuffer()));
  let code;
  try {
    code = gs.callMain(['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.6', '-dNOPAUSE', '-dBATCH', '-dSAFER',
      '-dDetectDuplicateImages=true', '-dSubsetFonts=true', '-dCompressFonts=true', '-dAutoRotatePages=/None',
      ...PDF_LEVELS[level]]);
  } catch (e) { code = e?.status ?? -1; log += String(e?.message || e); }
  if (/password/i.test(log)) throw new ToolError('PDF_LOCKED', '這份 PDF 有密碼，請先解除密碼再來');
  let bytes;
  try { bytes = gs.FS.readFile('/out.pdf'); } catch { /* 沒產出 */ }
  if (code || !bytes?.length) throw new ToolError('PDF_FAIL', '這份 PDF 壓縮失敗，檔案可能壞了');
  if (bytes.length >= blob.size) return { blob: new Blob([blob], { type: 'application/pdf' }), unchanged: true };
  return { blob: new Blob([bytes], { type: 'application/pdf' }), unchanged: false };
}
