import type { Progress, Stereo } from './wasm';

export const sampleRate = 44100;

export async function decodeSong(file: File, maxSeconds: number): Promise<Stereo> {
  // Decode at the model's sample rate, preserving the decoded running time.
  const context = new OfflineAudioContext(2, 1, sampleRate);
  const audio = await context.decodeAudioData(await file.arrayBuffer());
  if (!audio.length) throw new Error('audio-empty');
  if (audio.length > maxSeconds * sampleRate) throw new Error('audio-duration');
  const left = new Float32Array(audio.getChannelData(0));
  const right = audio.numberOfChannels > 1 ? new Float32Array(audio.getChannelData(1)) : left.slice();
  return [left, right];
}

export type Stems = { drums: Stereo; backing: Stereo };
export type EngineProgress = {
  kind: 'progress';
  stage: Parameters<Progress>[0];
  fraction: number;
  segment?: number;
  segments?: number;
};
type WorkerResult = EngineProgress | { kind: 'success'; result: Stems } | { kind: 'error'; code: string };

export function createSeparator() {
  const worker = new Worker('/inference/separate.js', { type: 'module' });
  let pending: ((error: Error) => void) | undefined;
  let closed = false;
  return {
    run(input: Stereo, onProgress: (event: EngineProgress) => void): Promise<Stems> {
      if (closed || pending) return Promise.reject(new Error('inference-unavailable'));
      return new Promise((resolve, reject) => {
        let timeout: ReturnType<typeof setTimeout>;
        function finish() {
          clearTimeout(timeout);
          pending = undefined;
          worker.removeEventListener('message', message);
          worker.removeEventListener('error', failed);
          worker.removeEventListener('messageerror', failed);
        }
        function rejectWith(error: Error) { finish(); reject(error); }
        function restartTimeout() {
          clearTimeout(timeout);
          timeout = setTimeout(() => {
            worker.terminate();
            closed = true;
            rejectWith(new Error('inference-timeout'));
          }, 120_000);
        }
        function failed() { rejectWith(new Error('inference-unavailable')); }
        function message(event: MessageEvent<WorkerResult>) {
          const data = event.data;
          if (data.kind === 'progress') { restartTimeout(); onProgress(data); }
          else if (data.kind === 'success') { finish(); resolve(data.result); }
          else rejectWith(new Error(data.code));
        }
        pending = rejectWith;
        worker.addEventListener('message', message);
        worker.addEventListener('error', failed);
        worker.addEventListener('messageerror', failed);
        restartTimeout();
        // Retain the original samples for synchronized comparison.
        const copied: Stereo = [input[0].slice(), input[1].slice()];
        try { worker.postMessage({ input: copied }, copied.map(channel => channel.buffer)); }
        catch { failed(); }
      });
    },
    dispose() {
      if (closed) return;
      closed = true;
      worker.terminate();
      pending?.(new Error('inference-cancelled'));
    },
  };
}

export function encodeWav(audio: Stereo): Blob {
  const frames = audio[0].length;
  const bytes = new ArrayBuffer(44 + frames * 4);
  const view = new DataView(bytes);
  view.setUint32(0, 0x52494646); // RIFF
  view.setUint32(4, bytes.byteLength - 8, true);
  view.setUint32(8, 0x57415645); // WAVE
  view.setUint32(12, 0x666d7420); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461); // data
  view.setUint32(40, frames * 4, true);
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of [0, 1] as const) {
      const s = Math.max(-1, Math.min(1, audio[channel][frame]));
      view.setInt16(44 + frame * 4 + channel * 2, Math.round(s * (s < 0 ? 32768 : 32767)), true);
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
