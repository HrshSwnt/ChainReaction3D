import cppFile from '../../wasm/build/cpp.wasm?url';
import rustFile from '../../wasm/build/rust.wasm?url';
import { typescriptEngine } from './engine';
import type { Engine, EngineId } from './engine';
import { WasmEngine } from './wasmEngine';

const FILES: Record<Exclude<EngineId, 'typescript'>, string> = { cpp: cppFile, rust: rustFile };

/**
 * The engine that the game runs on. A game is plain data that every engine understands, so this can
 * change at any time, even in the middle of one.
 */
class CurrentEngine implements Engine {
  private engine = typescriptEngine;
  private engineId: EngineId = 'typescript';
  /** The last one asked for, which may still be loading. */
  private wantedId: EngineId = 'typescript';
  private readonly loaded = new Map<EngineId, Promise<Engine>>();
  /** Called when an engine broke and TypeScript took over. */
  onFailure: () => void = () => {};

  get id(): EngineId {
    return this.engineId;
  }

  /**
   * Switches once the engine has loaded. Until then the game goes on with the one before. Rejects if
   * it cannot be loaded. Resolves with whether it is in use, and not another one asked for since.
   */
  async select(id: EngineId, load: (id: EngineId) => Promise<Engine> = loadEngine): Promise<boolean> {
    this.wantedId = id;
    try {
      let loading = this.loaded.get(id);
      if (!loading) this.loaded.set(id, (loading = load(id)));
      const engine = await loading;
      if (this.wantedId !== id) return false;
      this.engine = engine;
      this.engineId = id;
      return true;
    } catch (error) {
      // So that it can be tried again.
      this.loaded.delete(id);
      if (this.wantedId !== id) return false;
      this.wantedId = this.engineId;
      throw error;
    }
  }

  playAction: Engine['playAction'] = (...args) => this.run((engine) => engine.playAction(...args));
  chooseAction: Engine['chooseAction'] = (...args) => this.run((engine) => engine.chooseAction(...args));
  chooseMove: Engine['chooseMove'] = (...args) => this.run((engine) => engine.chooseMove(...args));
  continueReaction: Engine['continueReaction'] = (...args) =>
    this.run((engine) => engine.continueReaction(...args));

  /** If an engine breaks, the game should not stop for it. */
  private run<T>(task: (engine: Engine) => T): T {
    try {
      return task(this.engine);
    } catch (error) {
      if (this.engine === typescriptEngine) throw error;
      console.error(error);
      this.loaded.delete(this.engineId);
      this.engine = typescriptEngine;
      this.engineId = this.wantedId = 'typescript';
      this.onFailure();
      return task(this.engine);
    }
  }
}

export const currentEngine = new CurrentEngine();

export const { playAction, chooseAction, chooseMove, continueReaction } = currentEngine;

async function loadEngine(id: EngineId): Promise<Engine> {
  if (id === 'typescript') return typescriptEngine;
  const response = await fetch(FILES[id]);
  if (!response.ok) throw new Error(`Could not load ${id}: ${response.status}`);
  return WasmEngine.create(await response.arrayBuffer());
}
