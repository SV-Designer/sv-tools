// 本機預覽：node build/serve.mjs → http://localhost:8791
import { createServer } from 'node:http'; import { readFile, stat } from 'node:fs/promises'; import { join, normalize, extname } from 'node:path';
const root = new URL('../', import.meta.url); const base = decodeURIComponent(root.pathname);
const T = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', wasm: 'application/wasm', json: 'application/json', png: 'image/png' };
createServer(async (q, r) => {
  try {
    let p = normalize(join(base, decodeURIComponent(new URL(q.url, 'http://x').pathname))); if (!p.startsWith(base)) throw 0;
    if ((await stat(p)).isDirectory()) { if (!p.endsWith('/')) { r.writeHead(301, { location: new URL(q.url, 'http://x').pathname + '/' }); return r.end(); } p += 'index.html'; }
    const b = await readFile(p); r.writeHead(200, { 'content-type': T[extname(p).slice(1)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(b);
  } catch { r.writeHead(404); r.end('404'); }
}).listen(8791, '127.0.0.1');
