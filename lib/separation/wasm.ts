import * as ort from 'onnxruntime-web/wasm';

// StemSplitio's MIT-licensed export of Meta HTDemucs, pinned by revision and digest.
const modelUrl = 'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx';
const digest = 'd05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a';
const bytes = 165612636;
const size = 343980;
const overlap = Math.floor(size / 4);
const stride = size - overlap;

export type Progress = (stage: 'cache' | 'verify' | 'store' | 'retry' | 'download' | 'initialize' | 'separate', fraction: number, segment?: number, segments?: number) => void;
export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

async function download(progress: Progress, attempt: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), 20000);
  }
  let offset = 0, last = 0;
  progress('download', 0, attempt, 3);
  watch();
  try {
    const response = await fetch(modelUrl, { signal: controller.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const reader = response.body.getReader();
    const incoming = new Uint8Array(bytes);
    try {
      while (true) {
        const data = await reader.read();
        if (data.done) break;
        if (!data.value.byteLength) continue;
        watch();
        incoming.set(data.value, offset);
        offset += data.value.byteLength;
        if (performance.now() - last >= 120 || offset === bytes) {
          last = performance.now();
          progress('download', offset / bytes, attempt, 3);
        }
      }
    } finally { reader.releaseLock(); }
    if (offset !== bytes) throw new Error('truncated');
    return incoming.buffer;
  } catch (error) {
    console.warn('Model transfer', attempt, offset, controller.signal.aborted ? 'stalled' : String(error));
    throw new Error(controller.signal.aborted ? 'model-stalled' : 'model-download');
  } finally {
    clearTimeout(timer!);
    controller.abort();
  }
}

async function verified(buffer: ArrayBuffer, progress: Progress) {
  progress('verify', 0);
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), n => n.toString(16).padStart(2, '0')).join('');
  return actual === digest && buffer.byteLength === bytes;
}

async function model(progress: Progress) {
  progress('cache', 0);
  const cache = await globalThis.caches?.open('drum-remover-models-v1').catch(() => undefined);
  const cached = await cache?.match(modelUrl).catch(() => undefined);
  if (cached) {
    const data = await cached.arrayBuffer().catch(() => null);
    if (data && await verified(data, progress)) { console.info('Verified model cache hit', data.byteLength); return data; }
    await cache?.delete(modelUrl).catch(() => {});
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const buffer = await download(progress, attempt);
      console.info('Model downloaded', buffer.byteLength);
      if (!await verified(buffer, progress)) throw new Error('model-integrity');
      if (cache) {
        progress('store', 0);
        try { await cache.put(modelUrl, new Response(buffer)); console.info('Model cached', buffer.byteLength); }
        catch { console.warn('Model cache write unavailable'); }
      }
      return buffer;
    } catch (error) {
      if (attempt >= 3) throw error;
      progress('retry', 0, attempt + 1, 3);
      await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
    }
  }
}

async function load(progress: Progress) {
  const buffer = await model(progress);
  progress('initialize', 0);
  ort.env.wasm.wasmPaths = new URL('/inference/', self.location.href).href;
  ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const session = await ort.InferenceSession.create(buffer, { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', enableCpuMemArena: false, enableMemPattern: false });
  progress('initialize', 1);
  return session;
}

let sessionPromise: Promise<ort.InferenceSession> | undefined;
export async function separateWasm(input: Stereo, progress: Progress) {
  const length = input[0].length;
  if (!length || input[1].length !== length) throw new Error('audio-empty');
  sessionPromise ??= load(progress).catch(error => { sessionPromise = undefined; throw error; });
  const session = await sessionPromise;
  const drums: Stereo = [new Float32Array(length), new Float32Array(length)];
  const backing: Stereo = [new Float32Array(length), new Float32Array(length)];
  const segments = Math.max(1, 1 + Math.ceil((length - size) / stride));
  const chunk = new Float32Array(size * 2);
  for (let index = 0; index < segments; index++) {
    const offset = index * stride;
    const valid = Math.min(size, length - offset);
    progress('separate', index / segments, index + 1, segments);
    chunk.fill(0);
    chunk.set(input[0].subarray(offset, offset + valid));
    chunk.set(input[1].subarray(offset, offset + valid), size);
    const tensor = new ort.Tensor('float32', chunk, [1, 2, size]);
    const { stems } = await session.run({ mix: tensor }).finally(() => tensor.dispose());
    try {
      if (!stems || stems.type !== 'float32' || stems.data.length !== 8 * size) throw new Error('model-shape');
      const out = stems.data as Float32Array;
      for (const channel of [0, 1] as const) {
        const base = channel * size;
        for (let sample = 0; sample < valid; sample++) {
          const weight = index > 0 && sample < overlap ? (sample + 0.5) / overlap
            : index < segments - 1 && sample >= stride ? (size - sample - 0.5) / overlap : 1;
          const pos = base + sample;
          drums[channel][offset + sample] += weight * out[pos];
          backing[channel][offset + sample] += weight * (out[pos + size * 2] + out[pos + size * 4] + out[pos + size * 6]);
        }
      }
    } finally {
      stems?.dispose();
    }
  }
  progress('separate', 1, segments, segments);
  return { drums, backing };
}
