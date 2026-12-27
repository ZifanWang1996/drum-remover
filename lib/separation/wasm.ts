import * as ort from 'onnxruntime-web/wasm';

// StemSplitio's MIT-licensed export of Meta HTDemucs, pinned by revision and digest.
const modelUrl = 'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx';
const digest = 'd05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a';
const bytes = 165612636;
const size = 343980;
const overlap = Math.floor(size / 4);
const stride = size - overlap;

export type Progress = (stage: 'download' | 'initialize' | 'separate', fraction: number, segment?: number, segments?: number) => void;
export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

async function load(progress: Progress) {
  const cache = await caches.open('drum-remover-models-v1').catch(() => null);
  const cached = await cache?.match(modelUrl).catch(() => undefined);
  let buffer: ArrayBuffer;
  if (cached) {
    buffer = await cached.arrayBuffer();
  } else {
    const response = await fetch(modelUrl, { referrerPolicy: 'no-referrer' });
    if (!response.ok || !response.body) throw new Error('model-download');
    const reader = response.body.getReader();
    const incoming = new Uint8Array(bytes);
    let offset = 0;
    try {
      while (true) {
        const data = await reader.read();
        if (data.done) break;
        incoming.set(data.value, offset);
        offset += data.value.byteLength;
        progress('download', offset / bytes);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (offset !== bytes) throw new Error('model-truncated');
    buffer = incoming.buffer;
  }
  progress('initialize', 0);
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), n => n.toString(16).padStart(2, '0')).join('');
  if (actual !== digest || buffer.byteLength !== bytes) {
    await cache?.delete(modelUrl).catch(() => {});
    throw new Error('model-integrity');
  }
  progress('initialize', 0.5);
  if (!cached && cache) void cache.put(modelUrl, new Response(buffer)).catch(() => {});
  ort.env.wasm.wasmPaths = '/inference/';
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
