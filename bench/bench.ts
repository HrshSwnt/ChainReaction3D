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
import { chooseAction } from '../src/game/partyAI';
import { continueReaction } from '../src/game/reaction';
import type { BoardShape } from '../src/game/shapes';
import { seededRandom } from '../src/game/testing';
import type { Board, GameState, PartyOptions } from '../src/game/types';
import { fromWire, toWire } from '../src/net/protocol';
import type { WireAction } from '../src/net/protocol';

type RecordedGame = (typeof games)[number];

const BOARD_SIZE = 11;
const WAVES = 200;
const FRAMES = 240;

/** Runs something several times, after a few to warm up, and returns the times in the middle. */
function measure(run: () => void, { warmUp = 3, times = 9 } = {}): number {
  for (let i = 0; i < warmUp; i++) run();
  const results = Array.from({ length: times }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return middle(results);
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

function open({ levels, people, size, shape, party, seed, first }: RecordedGame): GameState {
  const options = party && { ...(party as Omit<PartyOptions, 'seed'>), seed };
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

async function measureAI() {
  const times = new Map<string, number[]>();
  for (const { game: name, after, level, seed, action } of choices) {
    const game = games.find((candidate) => candidate.name === name)!;
    const state = replay(game, after);
    const choose = () => chooseAction(state, seededRandom(seed), level as Difficulty)!;
    if (toWire(choose(), game.size) !== action) throw new Error(`${name}: another choice`);
    const key = `AI: ${level}, ${name}`;
    times.set(key, [...(times.get(key) ?? []), measure(choose, { warmUp: 1, times: 5 })]);
    await wait(0);
  }
  for (const [name, values] of times) report(name, Math.max(...values), 'ms at most');
}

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
    report(`Frames: ${name}, page busy`, middle(busy), 'ms each');
  }
  renderer.showBoard(fill(-1));
  await watch('full board');
  const board = fill(0);
  renderer.showBoard(board);
  renderer.continueReaction(board, 0);
  await watch('endless chain');
}

const status = document.getElementById('status')!;
try {
  await wait(500);
  measureRules();
  await wait(0);
  await measureAI();
  measureChain();
  await measureFrames();
  status.textContent = 'Done.';
} catch (error) {
  status.textContent = `Stopped: ${(error as Error).message}`;
}
document.querySelector('pre')!.textContent = JSON.stringify({ browser: navigator.userAgent, results }, null, 2);
