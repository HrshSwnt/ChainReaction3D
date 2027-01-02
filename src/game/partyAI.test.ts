import { describe, expect, it } from 'vitest';
import { chooseMove } from './ai';
import { COMMON_DIFFICULTIES } from './difficulty';
import type { Difficulty } from './difficulty';
import { createGame, isLegalMove, playAction, playMove } from './engine';
import { parseBoard } from './notation';
import { chooseAction } from './partyAI';
import { BOARD_SHAPES } from './shapes';
import { seededRandom } from './testing';
import type { Action, GameState, Move, PartyState } from './types';

/** A Party game already past its first round, with player 0 to move. */
function party(rows: string[], changes: Partial<PartyState> = {}, playerCount = 2): GameState {
  const game = createGame(playerCount, playerCount, rows.length, [], 'square', { seed: 1 });
  const moves = game.players.map(({ id }): Move => ({ x: 0, y: 0, playerId: id }));
  return { ...game, board: parseBoard(...rows), moves, party: { ...game.party!, ...changes } };
}

const QUIET = ['a1 .. .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. b1'];

describe('the AI in a Party game', () => {
  it.each(BOARD_SHAPES)('plays whole games by the rules on a %s board', (shape) => {
    const kinds = new Set<string>();
    for (const seed of [1, 2, 3]) {
      const random = seededRandom(seed);
      let state = createGame(1 + seed, 1 + seed, 7, [], shape, { seed, zones: 'mixed' });
      while (state.phase === 'playing') {
        const action = chooseAction(state, random)!;
        if (typeof action === 'object') kinds.add(Object.keys(action)[0]);
        const result = playAction(state, action);
        expect(result, JSON.stringify(action)).not.toBeNull();
        state = result!.state;
      }
    }
    expect(kinds).toContain('use');
  });

  it.each(['medium', 'hard', 'veryHard'] as const)('wins with a power-up at %s', (difficulty) => {
    const rows = ['a1 b1 .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. ..'];
    const state = party(rows, { saved: [['scatter', 'fuse'], []] });
    const action = chooseAction(state, seededRandom(1), difficulty)!;
    const after = playAction(state, action)!.state;
    expect(after.winnerId).toBe(0);
  });

  it.each(['medium', 'hard', 'veryHard'] as const)(
    'saves a power-up that would not help yet at %s',
    (difficulty) => {
      const state = party(QUIET, { saved: [['shield'], []] });
      const action = chooseAction(state, seededRandom(1), difficulty);
      expect(isLegalMove(state, action as Move)).toBe(true);
    },
  );

  it('has better players wait for a better moment', () => {
    const countUses = (difficulty: Difficulty) => {
      let uses = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const random = seededRandom(seed);
        let state = createGame(2, 2, 5, [], 'square', { seed });
        for (let i = 0; i < 24 && state.phase === 'playing'; i++) state = playMove(state, chooseMove(state, random)!)!.state;
        if (state.phase !== 'playing') continue;
        const saved: PartyState['saved'] = [['double', 'steal'], ['double', 'steal']];
        const action = chooseAction({ ...state, party: { ...state.party!, points: [0, 0], offers: [null, null], saved } }, random, difficulty);
        if (typeof action === 'object' && action && 'use' in action) uses++;
      }
      return uses;
    };
    const [medium, hard] = [countUses('medium'), countUses('hard')];
    expect(hard, `${hard} and ${medium}`).toBeLessThan(medium * 0.8);
    expect(hard).toBeGreaterThan(0);
  });

  it('picks from a full bar, even after using a power-up this turn', () => {
    const offers: PartyState['offers'] = [['fuse', 'steal'], null];
    const state = party(QUIET, { points: [6, 0], offers, used: 1 });
    expect(['fuse', 'steal']).toContain((chooseAction(state) as { pick: string }).pick);

    const isFull = party(QUIET, { points: [6, 0], offers, saved: [['shield', 'shield'], []] });
    expect(chooseAction(isFull)).not.toHaveProperty('pick');
  });

  it('only places a ball when moving for someone else', () => {
    const state = playAction(party(QUIET, { saved: [['fuse'], ['fuse']] }), 'handOver')!.state;
    expect(chooseAction(state, seededRandom(1))).toEqual(chooseMove(state, seededRandom(1)));
  });

  it('goes for crates', () => {
    for (const isLocked of [true, false]) {
      const state = party(QUIET, { crates: [{ x: 1, y: 2, isLocked }] });
      expect(chooseAction(state, seededRandom(1))).toEqual({ x: 1, y: 2 });
    }
  });

  it.each(COMMON_DIFFICULTIES)('cannot tell what its luck will be at %s', (difficulty) => {
    const choose = (luck: number): Action | null => {
      const crates = [{ x: 2, y: 1, isLocked: false }];
      const saved: PartyState['saved'] = [['scatter', 'double'], []];
      // The last turn before crates land.
      const state = party(QUIET, { random: luck, round: 4, crates, saved });
      return chooseAction({ ...state, currentPlayerId: 1, moverId: 1 }, seededRandom(1), difficulty);
    };
    const choices = [1, 2, 3, 4, 5, 6].map(choose);
    expect(new Set(choices.map((choice) => JSON.stringify(choice))).size).toBe(1);
  });
});
