import type { Action, GameState } from '../game/types';

/** What the worker is asked. `file` is where to find the engine. */
export interface Question {
  id: number;
  file: string;
  state: GameState;
}

/** Without an `action`, something went wrong. */
export interface Answer {
  id: number;
  action?: Action | null;
  error?: string;
}

/** Has grandmasters think in the background, so that the page keeps moving. */
export class Thinker {
  private worker: Worker | null = null;
  private lastId = 0;
  private readonly waiting = new Map<number, { resolve(action: Action | null): void; reject(error: Error): void }>();

  /** Rejects if that is not possible here. */
  think(file: string, state: GameState): Promise<Action | null> {
    return new Promise((resolve, reject) => {
      this.worker ??= this.start();
      const id = ++this.lastId;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, file, state } satisfies Question);
    });
  }

  private start(): Worker {
    const worker = new Worker(new URL('./thinker.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, action, error } }: MessageEvent<Answer>) => {
      const asked = this.waiting.get(id);
      this.waiting.delete(id);
      if (action === undefined) asked?.reject(new Error(error));
      else asked?.resolve(action);
    };
    // It could not be loaded, for example. The next question tries again.
    worker.onerror = ({ message }) => {
      worker.terminate();
      this.worker = null;
      for (const { reject } of this.waiting.values()) reject(new Error(message || 'The worker failed'));
      this.waiting.clear();
    };
    return worker;
  }
}
