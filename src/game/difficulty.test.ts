import { describe, expect, it } from 'vitest';
import { chooseMove } from './ai';
import { COMMON_DIFFICULTIES } from './difficulty';
import type { Difficulty } from './difficulty';
import { createGame, isLegalMove, playAction } from './engine';
import { chooseAction } from './partyAI';
import { BOARD_SHAPES } from './shapes';
import { seededRandom } from './testing';
import type { GameState, Position } from './types';

/** Plays whole games between one player and some opponents, and counts the ones it wins. */
function countWins(
  player: Difficulty,
  opponents: Difficulty,
  { games, boardSize = 5, playerCount = 2, isParty = false }: {
    games: number;
    boardSize?: number;
    playerCount?: number;
    isParty?: boolean;
  },
): number {
  let wins = 0;
  for (let seed = 1; seed <= games; seed++) {
    const random = seededRandom(seed);
    const seat = seed % playerCount;
    const party = isParty ? { seed } : null;
    let state = createGame(playerCount, playerCount, boardSize, [], 'square', party);
    while (state.phase === 'playing') {
      const difficulty = state.currentPlayerId === seat ? player : opponents;
      state = playAction(state, chooseAction(state, random, difficulty)!)!.state;
    }
    if (state.winnerId === seat) wins++;
  }
  return wins;
}

// These play many whole games, which takes several times longer on GitHub's machines.
describe('AI difficulty', { timeout: 60_000 }, () => {
  it.each([
    ['easy', 'veryEasy', 40, 30],
    ['medium', 'easy', 40, 28],
    ['hard', 'medium', 40, 28],
    ['veryHard', 'hard', 12, 9],
  ] as const)('makes %s beat %s one-on-one', (stronger, weaker, games, enough) => {
    expect(countWins(stronger, weaker, { games })).toBeGreaterThanOrEqual(enough);
  });

  it('makes hard beat medium in Party games too', () => {
    const wins = countWins('hard', 'medium', { games: 60, isParty: true });
    expect(wins).toBeGreaterThanOrEqual(38);
  });

  it('makes it harder to win against three AI players, in both modes', () => {
    for (const isParty of [false, true]) {
      const options = { games: 24, playerCount: 4, boardSize: 5, isParty };
      const wins = (['veryEasy', 'easy', 'hard'] as const).map((opponents) =>
        countWins('medium', opponents, options),
      );
      expect(wins[0], `${wins}`).toBeGreaterThan(wins[1]);
      expect(wins[1], `${wins}`).toBeGreaterThan(wins[2]);
    }
  });

  it.each(COMMON_DIFFICULTIES)('plays %s by the rules on every board, in both modes', (difficulty) => {
    BOARD_SHAPES.forEach((shape, i) => {
      for (const party of [null, { seed: i + 1, zones: 'mixed', hasSpecialCells: true } as const]) {
        const random = seededRandom(i);
        let state = createGame(2 + (i % 3), 0, 5, [], shape, party);
        for (let turn = 0; turn < 20 && state.phase === 'playing'; turn++) {
          // Now and then, the next player has to move instead.
          const handed = turn % 9 === 8 ? playAction(state, 'handOver') : null;
          if (handed) state = handed.state;
          const action = chooseAction(state, random, difficulty)!;
          const result = playAction(state, action);
          expect(result, `${shape}: ${JSON.stringify(action)}`).not.toBeNull();
          state = result!.state;
        }
      }
    });
  });

  it('keeps medium as the AI was before there was a choice', () => {
    let state: GameState = createGame(3, 3, 7);
    const random = seededRandom(5);
    for (let turn = 1; state.phase === 'playing'; turn++) {
      const expected = chooseMove(state, seededRandom(turn));
      expect(chooseAction(state, seededRandom(turn), 'medium')).toEqual(expected);
      expect(chooseAction(state, seededRandom(turn))).toEqual(expected);
      state = playAction(state, chooseMove(state, random)!)!.state;
    }
  });

  it('has even very easy players use power-ups and place a ball every turn', () => {
    let uses = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const random = seededRandom(seed);
      let state = createGame(2, 2, 5, [], 'square', { seed });
      while (state.phase === 'playing') {
        const action = chooseAction(state, random, 'veryEasy')!;
        if (typeof action === 'object' && 'use' in action) uses++;
        else if (typeof action === 'object' && 'x' in action) {
          expect(isLegalMove(state, action satisfies Position)).toBe(true);
        }
        state = playAction(state, action)!.state;
      }
    }
    expect(uses).toBeGreaterThan(0);
  });
});
