/**
 * Measures how fast the game is on this device. `docs/design/8-speed.md` describes the same
 * measurements for versions of the game in other languages. Run `npm run dev` and open `/bench/`.
 */
import choices from '../docs/design/data/choices.json';
import games from '../docs/design/data/games.json';
import { createBoard, getCriticalMass } from '../src/game/board';
import type { Difficulty } from '../src/game/difficulty';
import { createGame, playAction } from '../src/game/engine';
import { formatState } from '../src/game/notation';
import { PARTY_DEFAULTS } from '../src/game/party';
import { chooseAction } from '../src/game/partyAI';
import { continueReaction } from '../src/game/reaction';
import type { BoardShape } from '../src/game/shapes';
import { seededRandom } from '../src/game/testing';
import type { Action, Board, GameState, PartyOptions } from '../src/game/types';
import { fromWire, toWire } from '../src/net/protocol';
import type { WireAction } from '../src/net/protocol';
import cppFile from '../wasm/build/cpp.wasm?url';
import rustFile from '../wasm/build/rust.wasm?url';
import { WasmRules, encodeAction } from '../wasm/rules';

type RecordedGame = (typeof games)[number];
/** Gets a position ready. What it returns makes the choice. */
type Prepare = (game: RecordedGame, after: number, level: Difficulty, seed: number) => () => Action;

const BOARD_SIZE = 11;
const WAVES = 200;
const FRAMES = 240;
/** The same rules in other languages. */
const WASM_FILES = { 'C++': cppFile, Rust: rustFile };
/** Some browsers only count whole milliseconds, so everything is repeated until it takes this long. */
const MIN_MS = 20;

/** Returns how long something takes once: the middle of several times, after warming up. */
function measure(run: () => void, times = 5): number {
  // Twice, because code gets faster while it is being tried.
  const repeats = findRepeats(run, findRepeats(run, 1));
  return middle(Array.from({ length: times }, () => time(run, repeats))) / repeats;
}

function findRepeats(run: () => void, repeats: number): number {
  for (;;) {
    const ms = time(run, repeats);
    if (ms >= MIN_MS) return repeats;
    repeats = Math.ceil(repeats * Math.min(10, (1.5 * MIN_MS) / Math.max(ms, 1)));
  }
}

function time(run: () => void, repeats: number): number {
  const start = performance.now();
  for (let i = 0; i < repeats; i++) run();
  return performance.now() - start;
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function open({ levels, people, size, shape, party, seed, first }: RecordedGame): GameState {
  const options = party && { ...PARTY_DEFAULTS, ...(party as Partial<PartyOptions>), seed };
  const count = levels.length;
  return createGame(count, count - people, size, [], shape as BoardShape, options, first);
}

function replay(game: RecordedGame, length = game.actions.length): GameState {
  let state = open(game);
  for (const action of game.actions.slice(0, length)) {
    state = playAction(state, fromWire(action as WireAction, game.size))!.state;
  }
  return state;
}

/** Every cell holds `extra` balls more or less than make it explode. */
function fill(extra: number): Board {
  const board = createBoard(BOARD_SIZE);
  board.cells.forEach((row, y) =>
    row.forEach((cell, x) => Object.assign(cell!, { owner: 0, count: getCriticalMass(board, { x, y }) + extra })),
  );
  return board;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const results: Record<string, number> = {};
/** Safari does without its fast compilers on such pages, which makes everything many times slower. */
const WARNING = window.isSecureContext ? '' : ' These results do not count: open this page with https, because some browsers run others far slower.';
const status = document.getElementById('status')!;

/** Says what comes next, and waits until that can be read. */
async function announce(step: number, text: string) {
  status.textContent = `Step ${step} of 5: ${text}. Keep this page in view, and tap it now and then so that the screen stays on.${WARNING}`;
  await wait(100);
}

function report(name: string, value: number, unit: string) {
  results[`${name} (${unit})`] = Number(value.toPrecision(3));
  const row = document.querySelector('tbody')!.insertRow();
  row.insertCell().textContent = name;
  row.insertCell().textContent = `${Number(value.toPrecision(3))} ${unit}`;
}

function measureRules() {
  for (const game of games) {
    if (formatState(replay(game)) !== game.end) throw new Error(`${game.name} ends differently`);
  }
  const count = games.reduce((sum, { actions }) => sum + actions.length, 0);
  const ms = measure(() => games.forEach((game) => replay(game)));
  report('Rules: actions of recorded games', (count / ms) * 1000, 'per second');
}

async function measureWasm(language: string, file: string) {
  const bytes = await (await fetch(file)).arrayBuffer();
  const start = performance.now();
  const rules = await WasmRules.load(bytes);
  report(`${language}: getting ready`, performance.now() - start, 'ms');

  const begin = ({ size, shape, levels, first, party, seed }: RecordedGame) =>
    rules.start({
      ...{ size, first, shape: shape as BoardShape, players: levels.length },
      party: party && { ...PARTY_DEFAULTS, ...(party as Partial<PartyOptions>), seed },
    });
  const play = (game: RecordedGame, after: () => void) => {
    begin(game);
    for (const action of game.actions) {
      if (!rules.play(fromWire(action as WireAction, game.size))) throw new Error(`${language}: refused`);
      after();
    }
  };
  const encoded = games.map((game) => {
    const toNumbers = (action: string | number) =>
      encodeAction(fromWire(action as WireAction, game.size), game.size);
    return { game, actions: new Int32Array(game.actions.flatMap(toNumbers)) };
  });
  for (const game of games) {
    play(game, () => {});
    if (formatState(rules.getState()) !== game.end) throw new Error(`${language}: ${game.name} ends differently`);
  }

  const count = games.reduce((sum, { actions }) => sum + actions.length, 0);
  const reportActions = (name: string, run: () => void) =>
    report(`${language}: actions, ${name}`, (count / measure(run)) * 1000, 'per second');
  reportActions('one in each call', () => games.forEach((game) => play(game, () => {})));
  reportActions('reading the state after each', () => games.forEach((game) => play(game, () => rules.getState())));
  reportActions('whole games in a call', () =>
    encoded.forEach(({ game, actions }) => {
      begin(game);
      if (rules.playAll(actions) !== game.actions.length) throw new Error(`${language}: refused`);
    }),
  );

  const reportWaves = (name: string, run: () => void) =>
    report(`${language}: waves of an endless chain, ${name}`, (WAVES / measure(run)) * 1000, 'per second');
  reportWaves('reading each', () => {
    rules.startFullChain(BOARD_SIZE, 'square', 0);
    for (let wave = 0; wave < WAVES; wave++) {
      rules.playChain(1);
      rules.getWaves();
    }
  });
  reportWaves('all in a call', () => {
    rules.startFullChain(BOARD_SIZE, 'square', 0);
    if (rules.playChain(WAVES) === 0) throw new Error(`${language}: nothing exploded`);
  });

  const prepare = (game: RecordedGame, after: number, level: Difficulty, seed: number) => {
    begin(game);
    for (const action of game.actions.slice(0, after)) rules.play(fromWire(action as WireAction, game.size));
    return () => {
      rules.setLuck(seed);
      return rules.chooseAction(level);
    };
  };
  await measureAI(language, prepare);
  await measureGrandmaster(language, prepare);
}

/** In the same positions. Only once each, because every choice takes long. */
async function measureGrandmaster(language: string, prepare: Prepare) {
  const times = new Map<string, number>();
  for (const { game: name, after, level, seed } of choices) {
    if (level !== 'veryHard') continue;
    const choose = prepare(games.find((game) => game.name === name)!, after, 'grandmaster', seed);
    times.set(name, Math.max(times.get(name) ?? 0, time(choose, 1)));
    await wait(0);
  }
  for (const [name, ms] of times) report(`${language} AI: grandmaster, ${name}`, ms, 'ms at most');
}

/** Measures every recorded choice. */
async function measureAI(language: string, prepare: Prepare) {
  const times = new Map<string, number[]>();
  for (const { game: name, after, level, seed, action } of choices) {
    const game = games.find((candidate) => candidate.name === name)!;
    const choose = prepare(game, after, level as Difficulty, seed);
    if (toWire(choose(), game.size) !== action) throw new Error(`${language}: another choice in ${name}`);
    const key = `${language} AI: ${level}, ${name}`;
    times.set(key, [...(times.get(key) ?? []), measure(choose)]);
    await wait(0);
  }
  for (const [name, values] of times) report(name, Math.max(...values), 'ms at most');
}

const prepareInTypeScript = (game: RecordedGame, after: number, level: Difficulty, seed: number) => {
  const state = replay(game, after);
  return () => chooseAction(state, seededRandom(seed), level)!;
};

function measureChain() {
  const board = fill(0);
  const ms = measure(() => {
    let wave = 0;
    for (const _ of continueReaction(board, 0)) if (++wave === WAVES) break;
  });
  report('Endless chain: waves', (WAVES / ms) * 1000, 'per second');
}

/** How long the page is busy for each frame, apart from what the graphics chip does. */
async function measureFrames() {
  const busy: number[] = [];
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    request((time) => {
      const start = performance.now();
      callback(time);
      busy.push(performance.now() - start);
    });
  // Loaded only now, so that it uses the function above.
  const { Renderer } = await import('../src/render/renderer');
  const renderer = new Renderer(document.getElementById('board')!, () => {});

  async function watch(name: string) {
    await wait(1000);
    busy.length = 0;
    const start = performance.now();
    while (busy.length < FRAMES) {
      await wait(50);
      if (performance.now() - start > 20_000) throw new Error('This page has to be in view');
    }
    report(`Frames: ${name}`, (busy.length / (performance.now() - start)) * 1000, 'per second');
    // Each is too short for a coarse clock, but the errors even out.
    report(`Frames: ${name}, page busy`, average(busy), 'ms each');
  }
  renderer.showBoard(fill(-1));
  await watch('full board');
  const board = fill(0);
  renderer.showBoard(board);
  renderer.continueReaction(board, 0);
  await watch('endless chain');
}

try {
  await announce(1, 'rules');
  measureRules();
  measureChain();
  await announce(2, 'AI players in TypeScript');
  await measureAI('TypeScript', prepareInTypeScript);
  for (const [index, [language, file]] of Object.entries(WASM_FILES).entries()) {
    await announce(index + 3, language);
    await measureWasm(language, file);
  }
  await announce(5, 'drawing');
  document.getElementById('board')!.scrollIntoView({ block: 'end' });
  await measureFrames();
  status.scrollIntoView({ block: 'end' });
  status.textContent = `Done.${WARNING}`;
} catch (error) {
  status.textContent = `Stopped: ${(error as Error).message}`;
}
document.querySelector('pre')!.textContent = JSON.stringify({ browser: navigator.userAgent, results }, null, 2);
