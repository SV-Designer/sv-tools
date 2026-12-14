// Node 替身：讓打包後的 engine.js／worker.js 以為自己在瀏覽器
import { createCanvas, loadImage, ImageData, Path2D, DOMMatrix } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
Object.assign(globalThis, { ImageData, Path2D, DOMMatrix });
globalThis.__dirname = '/'; const req = createRequire(import.meta.url), fs = req('fs');
globalThis.require = (m) => (m === 'fs' ? { ...fs, readFileSync: (f, o) => fs.readFileSync(String(f).startsWith('file:') ? fileURLToPath(String(f).replace(/^file:\/*/, 'file:///')) : f, o) } : req(m));
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => String(u?.url || u).startsWith('file:') ? new Response(await readFile(fileURLToPath(String(u?.url || u))), { headers: { 'content-type': 'application/wasm' } }) : realFetch(u, o);
globalThis.createImageBitmap = async (b) => loadImage(Buffer.from(await b.arrayBuffer()));
globalThis.OffscreenCanvas = class { constructor(w, h) { const c = createCanvas(w, h); c.convertToBlob = async ({ type, quality }) => new Blob([c.toBuffer(type, (quality || .9) * 100)], { type }); return c; } };
globalThis.document = { createElement: () => { const c = createCanvas(1, 1); c.toBlob = (cb, t, q) => cb(new Blob([c.toBuffer(t, (q || .9) * 100)], { type: t })); return c; } };
globalThis.Element = class {};
// worker 在同一個執行緒裡跑
globalThis.Worker = class {
  constructor(url) {
    this.ready = (async () => {
      if (String(url).startsWith('blob:')) {
        const code = await (await realFetch(url)).text();
        const scope = { postMessage: (d) => this.onmessage?.({ data: d }), location: { href: 'blob:x' } };
        new Function('postMessage', 'process', 'importScripts', 'self', 'document', code.replace('onmessage=function', 'self.onmessage=function'))(scope.postMessage, undefined, () => {}, scope);
        return scope;
      }
      const scope = { postMessage: (d) => this.onmessage?.({ data: d }), location: { href: String(url) } };
      Object.defineProperty(globalThis, 'self', { get: () => scope, set() {}, configurable: false });
      await import(url);
      // 讓引擎走「瀏覽器 worker」那條路，才測得到真正會用的載入方式
      globalThis.importScripts = () => {};
      return scope;
    })();
  }
  async postMessage(d) {
    const s = await this.ready, v = process.versions.node;
    const set = (value) => Object.defineProperty(process.versions, 'node', { value, configurable: true, enumerable: true, writable: true });
    if (d.fn !== 'compressPdf') return s.onmessage({ data: d });
    set(undefined); try { await s.onmessage({ data: d }); } finally { set(v); }
  }
  terminate() {}
};
// 引擎載 wasm 的退路用 XHR；這裡改讀本機檔
globalThis.XMLHttpRequest = class {
  open(m, u, async) { this.u = u; this.async = async; }
  send() {
    const b = fs.readFileSync(fileURLToPath(this.u)); this.status = 200;
    this.response = this.responseType === 'arraybuffer' ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : b.toString();
    if (this.async !== false) queueMicrotask(() => this.onload?.());
  }
};
