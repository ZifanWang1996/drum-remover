import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Runtime binaries come from the exact ORT version in package-lock.json.
const assets = {
  'ort-wasm-simd-threaded.mjs': '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
  'ort-wasm-simd-threaded.wasm': '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
};
const output = new URL('../dist/inference/', import.meta.url);
await mkdir(output, { recursive: true });
for (const [file, expected] of Object.entries(assets)) {
  const data = await readFile(new URL(`../node_modules/onnxruntime-web/dist/${file}`, import.meta.url));
  if (createHash('sha256').update(data).digest('hex') !== expected) throw new Error(`Unexpected ONNX Runtime asset: ${file}`);
  await writeFile(new URL(file, output), data);
}

// Next's static exporter copies URL assets verbatim, including TypeScript.
import { build } from 'esbuild';
await build({ entryPoints: ['lib/separation/worker.ts'], bundle: true, format: 'esm', target: 'es2022', outfile: 'dist/inference/separate.js' });
