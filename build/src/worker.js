import * as codecs from './codecs.js';
const loadGs = async (o) => { // 引擎 16MB，第一次壓 PDF 才下載
  const { default: create } = await import('@jspawn/ghostscript-wasm/gs.js');
  return create({ ...o, noInitialRun: true, locateFile: (f) => new URL(f, import.meta.url).href });
};
self.onmessage = async ({ data: { id, fn, args } }) => {
  const progress = (done, total) => self.postMessage({ id, progress: [done, total] });
  try {
    const extra = fn === 'compressPdf' ? loadGs : progress;
    self.postMessage({ id, ok: await codecs[fn](...args, extra) });
  } catch (e) {
    self.postMessage({ id, err: { code: e.code || 'FAIL', message: e.name === 'ToolError' ? e.message : '處理失敗，檔案可能太大或已損壞', detail: String(e?.message || e) } });
  }
};
