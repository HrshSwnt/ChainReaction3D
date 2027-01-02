import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import games from '../../docs/design/data/games.json';
import cppFile from '../../wasm/build/cpp.wasm?url&inline';
import rustFile from '../../wasm/build/rust.wasm?url&inline';
import { COMMON_DIFFICULTIES } from '../game/difficulty';
import { createGame, undo } from '../game/engine';
import { BOARD_SHAPES } from '../game/shapes';
import { seededRandom } from '../game/testing';
import { STACK_SIZES, USE_LIMITS, ZONE_CHOICES } from '../game/types';
import type { ActionResult, GameState, Wave } from '../game/types';
import { chooseAction, currentEngine, playAction } from './current';
import { typescriptEngine } from './engine';
import type { Engine } from './engine';
import type { Answer, Question } from './thinker';
import { WasmEngine } from './wasmEngine';

const FILES = { cpp: cppFile, rust: rustFile };
const loadFile = async (file: string) => WasmEngine.create(await (await fetch(file)).arrayBuffer());

/** TypeScript keeps whatever came with the first position, such as who placed a ball there. */
function tidy(result: ActionResult | null): ActionResult | null {
  const copy = structuredClone(result);
  for (const { explosions } of (copy?.move ?? copy?.effect)?.waves ?? []) {
    for (const explosion of explosions) explosion.from = { x: explosion.from.x, y: explosion.from.y };
  }
  return copy;
}

function take(waves: Iterable<Wave>, count: number): Wave[] {
  const taken: Wave[] = [];
  for (const wave of waves) if (taken.push(wave) === count) break;
  return taken;
}

/** The end of a game whose last reaction goes on for at least ten more waves. */
function findLongReaction(): { state: GameState; waves: Wave[] } {
  const random = seededRandom(3);
  for (;;) {
    let state: GameState = createGame(2, 2, 5);
    while (state.phase === 'playing') {
      const action = typescriptEngine.chooseAction(state, random)!;
      state = typescriptEngine.playAction(state, action)!.state;
    }
    const waves = take(typescriptEngine.continueReaction(state.board, state.winnerId!), 10);
    if (waves.length === 10) return { state, waves };
  }
}

describe.each(['cpp', 'rust'] as const)('The %s engine', (id) => {
  let engine: Engine;
  beforeAll(async () => {
    engine = await loadFile(FILES[id]);
  });

  it('gives back exactly what TypeScript does, whatever it was asked before', { timeout: 60_000 }, () => {
    const random = seededRandom(1);
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const open = (): GameState => {
      const players = pick([2, 3, 4, 6]);
      const party = random() < 0.2 ? null : {
        // Larger seeds work as well, but WebAssembly gives them back as negative numbers.
        ...{ seed: Math.floor(random() * 2 ** 31), zones: pick(ZONE_CHOICES) },
        ...{ hasCrates: random() < 0.8, hasSpecialCells: random() < 0.8 },
        ...{ stackSize: pick(STACK_SIZES), usesPerTurn: pick(USE_LIMITS), hasCatchUp: random() < 0.5 },
        trailing: random() < 0.5 ? [] : [0, players - 1],
      };
      return createGame(players, players, pick([5, 7]), [], pick(BOARD_SHAPES), party);
    };
    // Taking turns between games, as the one behind the menus and hints do.
    const running = Array.from({ length: 4 }, open);
    for (let finished = 0; finished < 40; ) {
      const at = Math.floor(random() * running.length);
      const state = running[at];
      const odd = random() < 0.1 ? pick(['hint', 'skip', 'handOver'] as const) : null;
      const action = odd ?? typescriptEngine.chooseAction(state, random, pick(['veryEasy', 'medium']))!;
      const result = typescriptEngine.playAction(state, action);
      expect(engine.playAction(state, action)).toEqual(tidy(result));
      if (!result) continue;
      running[at] = result.state;
      if (result.state.winnerId === null) continue;

      finished++;
      const { board, winnerId } = result.state;
      const waves = take(typescriptEngine.continueReaction(board, winnerId), 20);
      expect(take(engine.continueReaction(board, winnerId), 20)).toEqual(waves);
      running[at] = open();
    }
  });

  it('chooses the best cell for whoever it should be good for', () => {
    const game = games.find(({ name }) => name === 'classic-first')!;
    const random = seededRandom(2);
    let state: GameState = createGame(game.levels.length, 0, 7);
    while (state.phase === 'playing') {
      for (const playerId of [state.currentPlayerId, (state.currentPlayerId + 1) % 4]) {
        // Nothing random besides ties, which are broken by the same numbers here.
        const luck = Math.floor(random() * 2 ** 32);
        const first = () => luck / 2 ** 32;
        expect(engine.chooseMove(state, first, playerId)).toEqual(
          typescriptEngine.chooseMove(state, seededRandom(luck), playerId),
        );
      }
      state = playAction(state, chooseAction(state, random, 'easy')!)!.state;
    }
    expect(engine.chooseMove(state)).toBeNull();
    expect(engine.chooseAction(state)).toBeNull();
  });

  it('can take over in the middle of a game, and undo it', () => {
    let state: GameState = createGame(3, 2, 5, [], 'square', { seed: 4 });
    const engines = [typescriptEngine, engine];
    for (let i = 0; i < 20; i++) {
      const action = engines[i % 2].chooseAction(state, Math.random, COMMON_DIFFICULTIES[i % 5])!;
      state = engines[(i >> 1) % 2].playAction(state, action)!.state;
    }
    expect(undo(state, engine.playAction.bind(engine))).toEqual(undo(state));
  });

  it('goes on with a reaction while other games are played', () => {
    const { state, waves } = findLongReaction();
    const other = createGame(6, 6, 7, [], BOARD_SHAPES[2], { seed: 1 });
    const seen: Wave[] = [];
    for (const wave of engine.continueReaction(state.board, state.winnerId!)) {
      engine.playAction(other, engine.chooseAction(other)!);
      if (seen.push(wave) === waves.length) break;
    }
    expect(seen).toEqual(waves);
  });

  it('stops a reaction once another one has started', () => {
    const { board, winnerId } = findLongReaction().state;
    const [first, second] = [1, 2].map(() => engine.continueReaction(board, winnerId!)[Symbol.iterator]());
    expect(first.next().done).toBe(false);
    expect(second.next().done).toBe(false);
    expect(first.next().done).toBe(true);
  });
});

describe('Switching engines', () => {
  const state = createGame(2, 2, 5);
  const fake = (): Engine => ({ ...typescriptEngine, chooseAction: vi.fn(() => 'skip' as const) });

  beforeEach(() => currentEngine.select('typescript'));
  afterEach(async () => {
    currentEngine.onFailure = () => {};
    await currentEngine.select('typescript');
  });

  it('uses the one before until the new one has loaded', async () => {
    let finish = (_: Engine) => {};
    const selecting = currentEngine.select('cpp', () => new Promise((resolve) => (finish = resolve)));
    expect(currentEngine.id).toBe('typescript');
    expect(chooseAction(state)).not.toBe('skip');
    finish(fake());
    expect(await selecting).toBe(true);
    expect(currentEngine.id).toBe('cpp');
    expect(chooseAction(state)).toBe('skip');
  });

  it('goes by the last choice, whichever loads first', async () => {
    let finish = (_: Engine) => {};
    const slow = currentEngine.select('rust', () => new Promise((resolve) => (finish = resolve)));
    expect(await currentEngine.select('typescript')).toBe(true);
    finish(fake());
    expect(await slow).toBe(false);
    expect(currentEngine.id).toBe('typescript');
  });

  it('falls back to TypeScript when an engine breaks, and can load it again', async () => {
    const broken = { ...typescriptEngine, chooseAction: () => { throw new WebAssembly.RuntimeError('unreachable'); } };
    // Not the cached ones from above.
    const { currentEngine: other } = await loadAfresh();
    other.onFailure = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await other.select('cpp', async () => broken);
    expect(other.chooseAction(state)).toMatchObject({ x: expect.any(Number) });
    expect(other.id).toBe('typescript');
    expect(other.onFailure).toHaveBeenCalledOnce();
    expect(await other.select('cpp', async () => fake())).toBe(true);
    expect(other.chooseAction(state)).toBe('skip');
  });

  describe('with a grandmaster', () => {
    const move = { x: 1, y: 2 };
    /** Stands in for the worker, which tests do not have. */
    function useWorker(answer: (question: Question) => Omit<Answer, 'id'>) {
      const asked: Question[] = [];
      vi.stubGlobal('Worker', class {
        onmessage = (_: { data: Answer }) => {};
        postMessage(question: Question) {
          asked.push(question);
          queueMicrotask(() => this.onmessage({ data: { id: question.id, ...answer(question) } }));
        }
      });
      return asked;
    }
    afterEach(() => vi.unstubAllGlobals());

    it('has the engine in use decide in the background', async () => {
      const { currentEngine: other } = await loadAfresh();
      const asked = useWorker(() => ({ action: move }));
      await other.select('rust', async () => fake());
      expect(await other.decide(state, 'grandmaster')).toEqual(move);
      expect(asked).toMatchObject([{ file: expect.stringContaining('rust.wasm'), state }]);
      // Everyone else decides at once.
      expect(await other.decide(state, 'veryHard')).toBe('skip');
      expect(asked).toHaveLength(1);
    });

    it('plays like very hard in TypeScript, or if the worker fails', async () => {
      const { currentEngine: other } = await loadAfresh();
      const asked = useWorker(() => ({ error: 'unreachable' }));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await other.decide(state, 'grandmaster')).toMatchObject({ x: expect.any(Number) });
      expect(asked).toHaveLength(0);

      const engine = fake();
      await other.select('cpp', async () => engine);
      expect(await other.decide(state, 'grandmaster')).toBe('skip');
      expect(asked).toHaveLength(1);
      expect(engine.chooseAction).toHaveBeenLastCalledWith(state, Math.random, 'veryHard');
    });
  });

  it('stays with the one before if the new one cannot be loaded', async () => {
    const { currentEngine: other } = await loadAfresh();
    const refuse = async () => { throw new Error('offline'); };
    await expect(other.select('rust', refuse)).rejects.toThrow('offline');
    expect(other.id).toBe('typescript');
    expect(await other.select('rust', async () => fake())).toBe(true);
  });
});

function loadAfresh() {
  vi.resetModules();
  return import('./current');
}
