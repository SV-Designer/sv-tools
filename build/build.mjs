import { build } from 'esbuild';
import { cpSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
const out = '../engine', nm = 'node_modules/';
if (process.argv.includes('--clean')) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({ entryPoints: ['src/engine.js', 'src/worker.js'], outdir: out, bundle: true, splitting: true, format: 'esm', minify: true, platform: 'browser', target: 'es2022', external: ['fs', 'path', 'crypto', 'module'], logLevel: 'info' });
for (const f of ['@jspawn/ghostscript-wasm/gs.wasm', '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm', '@jsquash/webp/codec/enc/webp_enc.wasm', '@jsquash/webp/codec/enc/webp_enc_simd.wasm', '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm']) copyFileSync(nm + f, `${out}/${f.split('/').pop()}`);
copyFileSync(nm + 'pdfjs-dist/legacy/build/pdf.worker.min.mjs', `${out}/pdf.worker.mjs`);
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(`${nm}pdfjs-dist/${d}`, `${out}/${d}`, { recursive: true });
