import { describe, expect, it } from 'vitest';
import { HELP_TOPICS } from './app/helpCards';
import { COURSES } from './app/lessons';
import { DEFAULT_SETTINGS, pickOptions } from './app/settings';
import { REPLIES } from './game/aiEmotes';
import { findFeats } from './game/awards';
import { allPositions, createBoard, getCells, getCriticalMass, getNeighbors } from './game/board';
import type { Difficulty } from './game/difficulty';
import { EMOTES } from './game/emotes';
import { canUndo, createGame, playAction, undo } from './game/engine';
import { NAMES } from './game/names';
import { formatState } from './game/notation';
import { chooseAction } from './game/partyAI';
import { isCatchingUp } from './game/party';
import { nextRandom } from './game/random';
import { scoreGame } from './game/score';
import { BOARD_SHAPES, getCube, getSides } from './game/shapes';
import type { BoardShape } from './game/shapes';
import { fingerprint, seededRandom } from './game/testing';
import { POWER_UPS } from './game/types';
import type { Action, GameState, PartyOptions } from './game/types';
import { getZoneAreas } from './game/zones';
import { PROTOCOL_VERSION, parseGuestMessage, parseHostMessage, toWire } from './net/protocol';
import { THEMES, getHintColor } from './theme';
import { POWER_UP_TEXTS } from './ui/powerUpTexts';

/**
 * Keeps the files in `docs/design/data` true. They are for versions of the game that are not written
 * in TypeScript, to check that they play exactly the same. If one of these tests fails, the game
 * changed. Only if that was the plan, run `npx vitest run designData -u` to write the files again.
 */
const FOLDER = '../docs/design/data';

const write = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;

/** One line for every item, which keeps long lists readable. */
function writeList(items: readonly unknown[]): string {
  return `[\n${items.map((item) => `  ${JSON.stringify(item)}`).join(',\n')}\n]\n`;
}

/** One line for every part of every item. */
function writeParts(items: readonly object[]): string {
  const texts = items.map((item) => {
    const parts = Object.entries(item).map(
      ([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`,
    );
    return `  {\n${parts.join(',\n')}\n  }`;
  });
  return `[\n${texts.join(',\n')}\n]\n`;
}

const SIZES = [5, 7, 9, 11];

interface Setup {
  name: string;
  size: number;
  shape: BoardShape;
  /** One per player, whether or not a person. */
  levels: Difficulty[];
  /** How many of the players count as people, which only matters for undoing. */
  people: number;
  first: number;
  /** For the choices of the AI, and for the party. */
  seed: number;
  party: Partial<PartyOptions> | null;
}

const ALL: Partial<PartyOptions> = { hasCrates: true, zones: 'mixed', hasSpecialCells: true };
const NOTHING: Partial<PartyOptions> = { hasCrates: false, zones: 'none', hasSpecialCells: false };

function setUp(name: string, size: number, shape: BoardShape, levels: string, more: Partial<Setup> = {}): Setup {
  const names: Record<string, Difficulty> = {
    v: 'veryEasy',
    e: 'easy',
    m: 'medium',
    h: 'hard',
    x: 'veryHard',
  };
  const base = { people: 0, first: 0, party: null };
  return { name, size, shape, levels: [...levels].map((id) => names[id]), seed: size, ...base, ...more };
}

const SETUPS: readonly Setup[] = [
  setUp('classic-square', 5, 'square', 'mx', { people: 1 }),
  setUp('classic-first', 7, 'square', 'hmev', { first: 2, seed: 2 }),
  setUp('classic-l', 7, 'l', 'mem', { seed: 3 }),
  setUp('classic-ring', 9, 'ring', 'mmm', { seed: 4, people: 2 }),
  setUp('classic-cross', 7, 'cross', 'hh', { seed: 5 }),
  setUp('classic-diamond', 7, 'diamond', 'xmh', { seed: 6 }),
  setUp('classic-bridge', 9, 'bridge', 'mmmm', { seed: 7 }),
  setUp('classic-fold', 7, 'fold', 'hmm', { seed: 8, first: 1 }),
  setUp('classic-corner', 9, 'corner', 'mmmmm', { seed: 9 }),
  setUp('classic-big', 11, 'square', 'mmmmmm', { seed: 10 }),
  setUp('party-plain', 5, 'square', 'mm', { seed: 11, party: NOTHING, people: 1 }),
  setUp('party-crates', 7, 'l', 'mem', { seed: 12, party: { ...NOTHING, hasCrates: true } }),
  setUp('party-closed', 7, 'square', 'mmm', { seed: 13, party: { ...NOTHING, zones: 'closed' }, people: 2 }),
  setUp('party-clear', 7, 'ring', 'mmm', { seed: 14, party: { ...NOTHING, zones: 'clear' } }),
  setUp('party-freeze', 7, 'diamond', 'mmmm', { seed: 15, party: { ...NOTHING, zones: 'freeze' } }),
  setUp('party-special', 7, 'cross', 'mmm', { seed: 16, party: { ...NOTHING, hasSpecialCells: true } }),
  setUp('party-all', 7, 'square', 'mmmm', { seed: 4000000007, party: ALL, first: 3, people: 1 }),
  setUp('party-hard', 5, 'square', 'hmx', { seed: 18, party: ALL }),
  setUp('party-bridge', 9, 'bridge', 'mve', { seed: 19, party: ALL }),
  setUp('party-fold', 7, 'fold', 'mmmmm', { seed: 20, party: ALL }),
  setUp('party-corner', 7, 'corner', 'mhm', { seed: 21, party: ALL }),
  setUp('party-big', 11, 'square', 'mmmmmm', { seed: 22, party: ALL }),
  setUp('party-no-stack', 7, 'square', 'mhm', { seed: 23, party: { ...ALL, stackSize: 0 }, people: 1 }),
  setUp('party-stack', 7, 'bridge', 'mmmm', { seed: 24, party: { ...ALL, stackSize: 3, usesPerTurn: 3 } }),
  setUp('party-catch-up', 7, 'square', 'mmme', { seed: 25, party: { ...ALL, stackSize: 1, hasCatchUp: true } }),
  setUp('party-trailing', 7, 'l', 'mmh', {
    ...{ seed: 26, first: 1 },
    party: { ...ALL, usesPerTurn: 2, hasCatchUp: true, trailing: [1] },
  }),
];

interface RecordedGame {
  setup: Setup;
  start: GameState;
  actions: Action[];
  /** The one before any action, and the one after each. */
  states: GameState[];
}

/** Has the AI play a whole game. Now and then, someone asks for a hint or runs out of time. */
function record(setup: Setup): RecordedGame {
  const { size, shape, levels, people, first, seed, party } = setup;
  const random = seededRandom(seed);
  const count = levels.length;
  const start = createGame(count, count - people, size, [], shape, party && { ...party, seed }, first);
  const states = [start];
  const actions: Action[] = [];
  for (let state = start; state.phase === 'playing'; ) {
    const turn = actions.length;
    const odd = turn % 9 === 5 ? 'hint' : turn % 13 === 7 ? 'handOver' : turn % 17 === 11 ? 'skip' : null;
    const oddResult = odd && playAction(state, odd);
    const action = oddResult ? odd : chooseAction(state, random, levels[state.moverId])!;
    state = (oddResult || playAction(state, action)!).state;
    actions.push(action);
    states.push(state);
  }
  return { setup, start, actions, states };
}

const games = SETUPS.map(record);
const check = (state: GameState) => fingerprint(formatState(state));

describe('Data of the design', () => {
  it('has the numbers that luck comes from', async () => {
    const data = [0, 1, 12345, 4294967295].map((seed) => {
      const steps = [];
      for (let i = 0, state = seed; i < 5; i++) {
        const next = nextRandom(state);
        state = next.state;
        steps.push({ state: state >>> 0, value: next.value });
      }
      return { seed, steps };
    });
    await expect(writeParts(data)).toMatchFileSnapshot(`${FOLDER}/random.json`);
  });

  it('has every board', async () => {
    const data = BOARD_SHAPES.flatMap((shape) =>
      SIZES.map((size) => {
        const board = createBoard(size, shape);
        const masses = board.cells.map((row, y) =>
          row.map((cell, x) => (cell ? getCriticalMass(board, { x, y }) : '.')).join(''),
        );
        const areas = getZoneAreas(board).map(({ x, y, width, height }) => [x, y, width, height]);
        const isBent = getSides(shape).length > 1;
        const cubes = allPositions(board).map((position) => {
          const { x, y, z } = getCube(shape, size, position);
          return [x, y, z];
        });
        return {
          shape,
          size,
          cells: getCells(board).length,
          masses,
          neighbors: allPositions(board).map((p) => getNeighbors(board, p).map(({ x, y }) => y * size + x)),
          ...(isBent ? { cubes } : {}),
          zoneAreas: areas.length,
          zoneAreasCheck: fingerprint(areas.map((area) => area.join('.')).join(' ')),
        };
      }),
    );
    await expect(writeParts(data)).toMatchFileSnapshot(`${FOLDER}/boards.json`);
  });

  it('has whole games', { timeout: 60_000 }, async () => {
    const data = games.map(({ setup, start, actions, states }) => {
      const undone = states.flatMap((state, i) => {
        if (setup.people === 0 || i % 10 !== 0 || !canUndo(state)) return [];
        const after = undo(state);
        return [{ after: i, actionsLeft: after.actions.length, check: check(after) }];
      });
      return {
        ...setup,
        actions: actions.map((action) => toWire(action, setup.size)),
        checks: states.map(check).join(' '),
        middle: formatState(states[Math.floor(states.length / 2)]),
        end: formatState(states.at(-1)!),
        scores: scoreGame(start, actions).map(({ points, wins }) => [points, wins]),
        feats: findFeats(start, actions),
        ...(undone.length > 0 ? { undone } : {}),
      };
    });
    await expect(writeParts(data)).toMatchFileSnapshot(`${FOLDER}/games.json`);
  });

  it('plays everything that can happen in those games', () => {
    const seen = new Set<string>();
    for (const { actions, states } of games) {
      for (const action of actions) {
        if (typeof action === 'string') seen.add(action);
        else if ('use' in action) seen.add(`use ${action.use}`);
      }
      for (const { party, board } of states) {
        if (party?.zone) seen.add(`zone ${party.zone.kind}`);
        if (party?.crates.length) seen.add('crate');
        if (party?.missed.length) seen.add('missed');
        if (party && party.used > 1) seen.add('several used');
        if (party && party.points.some((_, id) => isCatchingUp(party, board, id))) seen.add('catching up');
        if (party) for (const { special } of getCells(board)) if (special) seen.add(special.kind);
      }
    }
    expect([...seen].sort()).toEqual(
      [
        ...POWER_UPS.map((powerUp) => `use ${powerUp}`),
        ...['skip', 'handOver', 'hint'],
        ...['zone closed', 'zone clear', 'zone freeze', 'crate', 'missed'],
        ...['unstable', 'sturdy', 'block', 'several used', 'catching up'],
      ].sort(),
    );
  });

  it('has what AI players choose on big boards', { timeout: 60_000 }, async () => {
    const levels: Difficulty[] = ['medium', 'hard', 'veryHard'];
    const data = ['classic-big', 'party-big', 'classic-ring', 'party-fold'].flatMap((name) => {
      const { setup, states } = games.find((game) => game.setup.name === name)!;
      return [0.25, 0.5, 0.75].flatMap((part) => {
        // An AI player that decides for itself, which is what takes the longest.
        const isFit = (state: GameState) => state.moverId === state.currentPlayerId;
        const from = Math.floor(states.length * part);
        const after = from + states.slice(from).findIndex(isFit);
        return levels.map((level) => {
          const action = chooseAction(states[after], seededRandom(1), level)!;
          return { game: name, after, level, seed: 1, action: toWire(action, setup.size) };
        });
      });
    });
    await expect(writeList(data)).toMatchFileSnapshot(`${FOLDER}/choices.json`);
  });

  it('has the words, lessons and colours', async () => {
    const powerUps = POWER_UP_TEXTS;
    const texts = { names: NAMES, emotes: EMOTES, emoteReplies: REPLIES, powerUps, help: HELP_TOPICS };
    const themes = Object.entries(THEMES).map(([id, theme]) => ({ id, ...theme, hint: getHintColor(theme) }));
    await expect(write(texts)).toMatchFileSnapshot(`${FOLDER}/texts.json`);
    await expect(write(COURSES)).toMatchFileSnapshot(`${FOLDER}/lessons.json`);
    await expect(write(themes)).toMatchFileSnapshot(`${FOLDER}/themes.json`);
  });
  it('has messages of every type, and some that are refused', async () => {
    const options = pickOptions(DEFAULT_SETTINGS);
    const tally = { points: 2, wins: 1 };
    const feats = { chain: 12, captures: 20, comeback: null };
    const score = { name: 'Ada', isAI: false, game: null, series: tally, room: tally, trophies: 0, feats };
    const series = { length: 3, played: 1 };
    const lobby = {
      ...{ ...options, aiCount: 1, gameCount: 3 },
      ...{ players: ['Ada', 'Joe'], you: 0, first: 2, startsVote: false, inGame: false, coHost: null },
      // Joe is on top, then Zoe and Ada.
      ...{ aiNames: ['Zoe'], order: [1, 2, 0] },
      ...{ scores: [{ ...score, seat: 2 }], series, break: { msLeft: 8000, ready: [0] }, vote: null },
    };
    const party = { hasCrates: true, zones: 'freeze', hasSpecialCells: false };
    const choices = [
      { mode: 'party', boardSize: 7, boardShape: 'ring', ...party },
      { mode: 'classic', boardSize: 9, boardShape: 'l', ...party },
      { mode: 'party', boardSize: 5, boardShape: 'fold', ...party, zones: 'none' },
    ];
    const vote = { id: 1, choices, votes: [[0], [2], []], winner: null, msLeft: 9000 };
    const voting = { ...lobby, hasVotes: true, startsVote: true, break: { msLeft: null, ready: [] }, vote };
    const game = {
      ...{ ...options, mode: 'party', aiCount: 1, pausedBy: null, pauseMsLeft: 0, pausesLeft: 3 },
      ...{ gameId: 1, sync: 1, seed: 12345, first: 1, hintSeats: null, trailing: [], you: 1 },
      ...{ names: ['Zoe', 'Joe', 'Ada'], aiSeats: [0], actions: [0, 8, 24] },
      ...{ away: [], turnMsLeft: 30000 },
    };
    const succession = {
      members: [
        { name: 'Ada', token: 'secret-a', hasLeft: false },
        { name: 'Joe', token: 'secret-b', hasLeft: false },
      ],
      ...{ order: [0, 'secret-b'], seats: [0, 'secret-b', 'secret-a'] },
      ...{ pausesUsed: [0, 1, 0], lastGameId: 1 },
      scores: [{ ...score, owner: 'secret-a', lastStart: 1 }],
      ...{ series, past: [{ mode: 'classic', boardSize: 7, boardShape: 'ring' }] },
    };
    const hello = { type: 'hello', version: PROTOCOL_VERSION, name: 'Joe', token: 'secret-b' };
    const action = { type: 'action', gameId: 1, sync: 1, index: 3, action: 'steal:10' };
    const samples: [from: 'guest' | 'host', isValid: boolean, message: object][] = [
      ['guest', true, hello],
      ['guest', true, action],
      ['guest', true, { ...action, action: 48 }],
      ['guest', true, { type: 'pause', gameId: 1, paused: true }],
      ['guest', true, { type: 'emote', gameId: 1, emote: 'wow' }],
      ['guest', true, { type: 'ready' }],
      ['guest', true, { type: 'vote', voteId: 1, choice: 2 }],
      ['guest', true, { type: 'leave' }],
      ['guest', false, { ...hello, token: '' }],
      ['guest', false, { ...action, index: -1 }],
      ['guest', false, { ...action, action: 'steal' }],
      ['guest', false, { ...action, action: 'scatter:3' }],
      ['guest', false, { ...action, action: 'pick:bomb' }],
      ['guest', false, { type: 'emote', gameId: 1, emote: 'Any text' }],
      ['guest', false, { type: 'vote', voteId: 1, choice: 3 }],
      ['guest', false, { type: 'kick' }],
      ['host', true, { type: 'lobby', lobby }],
      ['host', true, { type: 'lobby', lobby: voting }],
      ['host', true, { type: 'game', game }],
      ['host', true, { type: 'action', gameId: 1, index: 3, action: 'grounded:2' }],
      ['host', true, { type: 'away', players: [1] }],
      ['host', true, { type: 'pause', gameId: 1, pausedBy: 0, pauseMsLeft: 120000, pausesLeft: 2 }],
      ['host', true, { type: 'emote', gameId: 1, player: 2, emote: 'cool' }],
      ['host', true, { type: 'rejected', reason: 'full' }],
      ['host', true, { type: 'scoreCleared' }],
      ['host', true, { type: 'succession', succession }],
      ['host', true, { type: 'succession', succession: null }],
      ['host', true, { type: 'handOff', isLeaving: true }],
      ['host', false, { type: 'lobby', lobby: { ...lobby, aiNames: [] } }],
      ['host', false, { type: 'lobby', lobby: { ...lobby, boardSize: 6 } }],
      ['host', false, { type: 'lobby', lobby: { ...lobby, stackSize: 1, usesPerTurn: 2 } }],
      ['host', false, { type: 'lobby', lobby: { ...lobby, order: [0, 1, 1] } }],
      ['host', false, { type: 'lobby', lobby: { ...voting, vote: { ...vote, votes: [[0], [0], []] } } }],
      ['host', false, { type: 'game', game: { ...game, seed: null } }],
      ['host', false, { type: 'game', game: { ...game, you: 0 } }],
      ['host', false, { type: 'away', players: [6] }],
    ];
    for (const [from, isValid, message] of samples) {
      const parse = from === 'guest' ? parseGuestMessage : parseHostMessage;
      expect(parse(message), JSON.stringify(message)).toEqual(isValid ? message : null);
    }
    const data = samples.map(([from, isValid, message]) => ({ from, isValid, message }));
    await expect(writeList(data)).toMatchFileSnapshot(`${FOLDER}/messages.json`);
  });
});
