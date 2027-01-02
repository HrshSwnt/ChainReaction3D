import { loadWasmEngine } from './wasmEngine';
import type { WasmEngine } from './wasmEngine';
import type { Answer, Question } from './thinker';

/** By file. Usually that is only one. */
const engines = new Map<string, Promise<WasmEngine>>();

addEventListener('message', async ({ data: { id, file, state } }: MessageEvent<Question>) => {
  let answer: Answer;
  try {
    let loading = engines.get(file);
    if (!loading) engines.set(file, (loading = loadWasmEngine(file)));
    answer = { id, action: (await loading).chooseAction(state, Math.random, 'grandmaster') };
  } catch (error) {
    // So that it starts afresh next time.
    engines.delete(file);
    answer = { id, error: String(error) };
  }
  postMessage(answer);
});
