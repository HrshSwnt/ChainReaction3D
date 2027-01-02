import { beforeAll, describe, expect, it } from 'vitest';
import boards from '../docs/design/data/boards.json';
import choices from '../docs/design/data/choices.json';
import games from '../docs/design/data/games.json';
import { COMMON_DIFFICULTIES } from '../src/game/difficulty';
import type { Difficulty } from '../src/game/difficulty';
import { PARTY_VALUES, evaluateParty } from '../src/game/ai';
import { createGame, getLegalMoves, playAction, playMove } from '../src/game/engine';
import { formatState } from '../src/game/notation';
import { PARTY_DEFAULTS } from '../src/game/party';
import { chooseAction } from '../src/game/partyAI';
import { continueReaction } from '../src/game/reaction';
import { searchMove } from '../src/game/search';
import { BOARD_SHAPES } from '../src/game/shapes';
import type { BoardShape } from '../src/game/shapes';
import { fingerprint, seededRandom } from '../src/game/testing';
import { POWER_UPS, STACK_SIZES, USE_LIMITS, ZONE_CHOICES, isAimedAtPlayer } from '../src/game/types';
import type { Action, GameState, PartyOptions, Position, Wave } from '../src/game/types';
import { fromWire, toWire } from '../src/net/protocol';
import type { WireAction } from '../src/net/protocol';
import { WasmRules, encodeAction } from './rules';
import type { FlatWave, Setup } from './rules';

/** In how many random games every version has to do the same as the one in TypeScript. */
const RANDOM_GAMES = 150;
/** The same for games between AI players, which take much longer. */
const AI_GAMES = 40;
/** In how many it compares what looking ahead finds, after every action. */
const RATED_GAMES = 120;
/** How much grandmasters try out here, which is far less than in a game. */
const PLAN_EFFORT = 20_000;

type RecordedGame = (typeof games)[number];

const toSetup = ({ size, shape, levels, first, seed, party }: RecordedGame): Setup => ({
  ...{ size, first, shape: shape as BoardShape, players: levels.length },
  party: party && { ...PARTY_DEFAULTS, ...(party as Partial<PartyOptions>), seed },
});

const toActions = ({ actions, size }: RecordedGame) =>
  actions.map((action) => fromWire(action as WireAction, size));

function toFlat(waves: Iterable<Wave>, size: number): FlatWave[] {
  const toNumber = ({ x, y }: Position) => y * size + x;
  return Array.from(waves, ({ explosions, captured, destroyed = [] }) => ({
    exploded: explosions.map(({ from }) => toNumber(from)),
    captured,
    destroyed: destroyed.map(toNumber),
  }));
}

/** Any options that a Party game can have, and some that only the rules allow. */
function drawParty(random: () => number, players: number): PartyOptions {
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  return {
    ...{ seed: Math.floor(random() * 2 ** 32), zones: pick(ZONE_CHOICES) },
    ...{ hasCrates: random() < 0.8, hasSpecialCells: random() < 0.8 },
    ...{ stackSize: pick(STACK_SIZES), usesPerTurn: pick(USE_LIMITS), hasCatchUp: random() < 0.5 },
    trailing: random() < 0.6 ? [] : Array.from({ length: players }, (_, id) => id).filter(() => random() < 0.4),
  };
}

function* take<T>(items: Iterable<T>, count: number) {
  if (count === 0) return;
  for (const item of items) {
    yield item;
    if (--count === 0) return;
  }
}

/** Checks one language. Each has its own test file, so that they run at the same time. */
export function describeRules(language: string, url: string) {
  describe(`Rules in WebAssembly, from ${language}`, () => {
    let rules: WasmRules;
    beforeAll(async () => {
      const file = await fetch(url);
      rules = await WasmRules.load(await file.arrayBuffer());
    });

    it('has the same boards', () => {
      for (const { shape, size, masses, neighbors, zoneAreas, zoneAreasCheck } of boards) {
        const board = rules.getBoard(size, shape as BoardShape);
        expect(board.neighbors.map((list) => list.length || '.').join('')).toBe(masses.join(''));
        expect(board.neighbors.filter((list) => list.length > 0)).toEqual(neighbors);
        expect(board.areas).toHaveLength(zoneAreas);
        expect(fingerprint(board.areas.map((area) => area.join('.')).join(' '))).toBe(zoneAreasCheck);
      }
    });

    it.each(games)('plays $name the same', (game) => {
      const actions = toActions(game);
      const checks = game.checks.split(' ');
      rules.start(toSetup(game));
      expect(fingerprint(formatState(rules.getState()))).toBe(checks[0]);
      actions.forEach((action, i) => {
        expect(rules.play(action), `action ${i}`).toBe(true);
        const text = formatState(rules.getState());
        expect(fingerprint(text), `after action ${i}: ${text}`).toBe(checks[i + 1]);
        if (i + 1 === Math.floor(checks.length / 2)) expect(text).toBe(game.middle);
      });
      expect(formatState(rules.getState())).toBe(game.end);

      const scores = rules.getScores();
      expect(scores.map(({ points, wins }) => [points, wins])).toEqual(game.scores);
      expect(scores.map(({ chain, captures, comeback }) => ({ chain, captures, comeback }))).toEqual(game.feats);
    });

    it.each(games)('chooses what AI players did in $name', (game) => {
      rules.start(toSetup(game));
      rules.setLuck(game.seed);
      toActions(game).forEach((action, i) => {
        if (typeof action === 'object') {
          const level = game.levels[rules.getState().moverId] as Difficulty;
          expect(rules.chooseAction(level), `action ${i}, ${level}`).toEqual(action);
        }
        rules.play(action);
      });
    });

    it('chooses the same on big boards', () => {
      for (const { game: name, after, level, seed, action } of choices) {
        const game = games.find((candidate) => candidate.name === name)!;
        rules.start(toSetup(game));
        for (const played of toActions(game).slice(0, after)) rules.play(played);
        rules.setLuck(seed);
        expect(toWire(rules.chooseAction(level as Difficulty), game.size), `${name} ${after} ${level}`).toBe(action);
      }
    });

    it('has grandmasters choose the same in every language', async () => {
      const plans = games.flatMap((game) => {
        const actions = toActions(game);
        return [0.1, 0.4, 0.7, 0.9].map((part) => {
          const after = Math.floor(actions.length * part);
          rules.start(toSetup(game));
          for (const action of actions.slice(0, after)) rules.play(action);
          rules.setLuck(after);
          const action = rules.planAction(PLAN_EFFORT);
          expect(rules.play(action), `${game.name} ${after}`).toBe(true);
          return { game: game.name, after, seed: after, effort: PLAN_EFFORT, action: toWire(action, game.size) };
        });
      });
      const list = plans.map((plan) => `  ${JSON.stringify(plan)}`).join(',\n');
      await expect(`[\n${list}\n]\n`).toMatchFileSnapshot('../docs/design/data/plans.json');
    });

    // At full strength they also win nearly every game against very hard, but that takes minutes.
    it.each([null, { ...PARTY_DEFAULTS, seed: 1 }])('has grandmasters win, even in a hurry', (party) => {
      let wins = 0;
      for (let seed = 0; seed < 20; seed++) {
        rules.start({ size: 5, shape: 'square', players: 2, first: seed % 2, party: party && { ...party, seed } });
        rules.setLuck(seed);
        // So that not all games are the same.
        rules.play({ x: seed % 5, y: seed % 4 });
        while (rules.getState().phase === 'playing') {
          const isGrandmaster = rules.getState().moverId === 0;
          rules.play(isGrandmaster ? rules.planAction(PLAN_EFFORT) : rules.chooseAction('easy'));
        }
        if (rules.getState().winnerId === 0) wins++;
      }
      expect(wins).toBeGreaterThan(15);
    });

    it('chooses the same as TypeScript in random games', { timeout: 120_000 }, () => {
      const random = seededRandom(2);
      const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
      for (let i = 0; i < AI_GAMES; i++) {
        const size = pick([5, 5, 7, 7, 9]);
        const shape = pick(BOARD_SHAPES);
        const players = 2 + Math.floor(random() * 5);
        const levels = Array.from({ length: players }, () => pick(COMMON_DIFFICULTIES));
        const party = random() < 0.2 ? null : drawParty(random, players);
        let state: GameState = createGame(players, players, size, [], shape, party);
        rules.start({ size, shape, players, first: 0, party });
        // Both use up the same random numbers, or they would soon choose differently.
        const luck = seededRandom(i);
        rules.setLuck(i);
        while (state.phase === 'playing') {
          // Moving for someone else is rare, so make it happen.
          if (random() < 0.1 && state.moverId === state.currentPlayerId) {
            state = playAction(state, 'handOver')!.state;
            rules.play('handOver');
          }
          const level = levels[state.moverId];
          const action = chooseAction(state, luck, level)!;
          const text = `game ${i}, action ${state.actions.length}, ${level}`;
          expect(rules.chooseAction(level), text).toEqual(action);
          state = playAction(state, action)!.state;
          rules.play(action);
        }
        expect(formatState(rules.getState())).toBe(formatState(state));
      }
    });

    it('finds moves to be worth exactly the same when looking ahead', { timeout: 120_000 }, () => {
      const random = seededRandom(133);
      const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
      for (let i = 0; i < RATED_GAMES; i++) {
        const size = pick([5, 5, 7]);
        const shape = pick(BOARD_SHAPES);
        const players = pick([2, 3, 3, 3, 4, 5, 6]);
        const party = drawParty(random, players);
        let state: GameState = createGame(players, players, size, [], shape, party);
        rules.start({ size, shape, players, first: 0, party });
        for (let seed = 0; state.phase === 'playing'; seed++) {
          // With little effort, one explosion more or less already leads somewhere else.
          const limits = { turns: 2 + Math.floor(random() * 5), effort: Math.floor(100 + random() ** 4 * 40_000) };
          const values = { ...PARTY_VALUES, savedPowerUp: 25 };
          const getBonus = (position: Position) =>
            evaluateParty(playMove(state, position)!.state, state.currentPlayerId, values);
          rules.setLuck(seed);
          const text = `game ${i}, action ${state.actions.length}, ${JSON.stringify(limits)}`;
          expect(rules.rateBestMove(limits), text).toBe(
            searchMove(state, limits, seededRandom(seed), getBonus)!.score,
          );
          const action = findLasting(state) ?? chooseAction(state, random, pick(['veryEasy', 'medium']))!;
          state = playAction(state, action)!.state;
          rules.play(action);
        }
      }

      /** AI players rarely use what lasts for a turn, so do that whenever there is a way. */
      function findLasting(state: GameState): Action | null {
        const cells = getLegalMoves(state);
        const options: Action[] = [
          ...[{ pick: 'shield' }, { pick: 'grounded' }] as const,
          ...state.players.map(({ id }) => ({ use: 'grounded', playerId: id }) as const),
          ...state.players.map(({ id }) => ({ use: 'skip', playerId: id }) as const),
          ...[0, 1, 2].map(() => ({ use: 'shield', at: pick(cells) }) as const),
        ];
        return options.find((action) => playAction(state, action)) ?? null;
      }
    });

    it.each(games.filter(({ undone }) => undone))('takes back actions of $name the same', (game) => {
      const actions = toActions(game);
      const people = Array.from({ length: game.people }, (_, id) => id);
      for (const { after, actionsLeft, check } of game.undone!) {
        rules.start(toSetup(game));
        for (const action of actions.slice(0, after)) rules.play(action);
        expect(rules.undo(people)).toBe(true);
        expect(rules.getActionCount()).toBe(actionsLeft);
        expect(fingerprint(formatState(rules.getState()))).toBe(check);
      }
    });

    it('plays a whole game in one call', () => {
      for (const game of games) {
        rules.start(toSetup(game));
        const encoded = toActions(game).flatMap((action) => encodeAction(action, game.size));
        expect(rules.playAll(encoded)).toBe(game.actions.length);
        expect(formatState(rules.getState())).toBe(game.end);
      }
    });

    it('allows and refuses the same as TypeScript in random games', { timeout: 60_000 }, () => {
      const random = seededRandom(1);
      const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
      const refused = new Set<string>();
      for (let i = 0; i < RANDOM_GAMES; i++) {
        const size = pick([5, 7, 9, 11]);
        const shape = pick(BOARD_SHAPES);
        const players = 2 + Math.floor(random() * 5);
        const first = Math.floor(random() * players);
        const party = random() < 0.2 ? null : drawParty(random, players);
        let state: GameState = createGame(players, 0, size, [], shape, party, first);
        rules.start({ size, shape, players, first, party });

        const anyCell = () => ({ x: Math.floor(random() * size), y: Math.floor(random() * size) });
        const anyAction = (): Action => {
          const chance = random();
          if (chance < 0.03) return pick(['skip', 'handOver', 'hint']);
          if (chance < 0.15) return { pick: pick(POWER_UPS) };
          if (chance > 0.4) return anyCell();
          const use = pick(POWER_UPS);
          if (use === 'scatter') return { use };
          return isAimedAtPlayer(use) ? { use, playerId: Math.floor(random() * players) } : { use, at: anyCell() };
        };
        for (let tries = 0; tries < 1500 && state.phase === 'playing'; tries++) {
          const action = anyAction();
          const result = playAction(state, action);
          const text = `game ${i}, try ${tries}, ${JSON.stringify(action)}`;
          expect(rules.play(action), text).toBe(result !== null);
          if (!result) {
            refused.add(encodeAction(action, size)[0].toString());
            continue;
          }
          state = result.state;
          const waves = result.move?.waves ?? result.effect?.waves ?? [];
          expect(rules.getWaves(), text).toEqual(toFlat(waves, size));
          expect(formatState(rules.getState()), text).toBe(formatState(state));
        }
        expect(rules.getActionCount()).toBe(state.actions.length);

        if (state.winnerId === null) continue;
        rules.startChain();
        rules.playChain(20);
        expect(rules.getWaves()).toEqual(toFlat(take(continueReaction(state.board, state.winnerId), 20), size));
      }
      // Everything but a hint, which is refused too rarely to rely on it here.
      expect(refused.size).toBeGreaterThanOrEqual(10);
    });
  });
}
