import { separateWasm, type Stereo } from './wasm';

let running = false;
self.addEventListener('message', async (event: MessageEvent<{ input: Stereo }>) => {
  if (running) return;
  running = true;
  try {
    const result = await separateWasm(event.data.input, (stage, fraction, segment, segments) => {
      self.postMessage({ kind: 'progress', stage, fraction, segment, segments });
    });
    self.postMessage({ kind: 'success', result }, { transfer: [...result.drums, ...result.backing].map(samples => samples.buffer) });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    self.postMessage({ kind: 'error', code: error instanceof Error && /^(audio-|model-)[a-z-]+$/.test(error.message) ? error.message : 'inference-failed' });
  } finally {
    running = false;
  }
});
