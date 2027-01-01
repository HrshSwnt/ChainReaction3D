import { describe, expect, it } from 'vitest';
import { chooseMove } from './ai';
import { createGame, isLegalMove, playAction } from './engine';
import { parseBoard } from './notation';
import { chooseAction } from './partyAI';
import { BOARD_SHAPES } from './shapes';
import { seededRandom } from './testing';
import type { Action, GameState, Move, PartyState } from './types';

/** A Party game already past its first round, with player 0 to move. */
function party(rows: string[], changes: Partial<PartyState> = {}, playerCount = 2): GameState {
  const game = createGame(playerCount, playerCount, rows.length, [], 'square', 1);
  const moves = game.players.map(({ id }): Move => ({ x: 0, y: 0, playerId: id }));
  return { ...game, board: parseBoard(...rows), moves, party: { ...game.party!, ...changes } };
}

const QUIET = ['a1 .. .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. b1'];

describe('the AI in a Party game', () => {
  it.each(BOARD_SHAPES)('plays whole games by the rules on a %s board', (shape) => {
    for (const seed of [1, 2, 3]) {
      const random = seededRandom(seed);
      let state = createGame(1 + seed, 1 + seed, 7, [], shape, seed);
      const kinds = new Set<string>();
      while (state.phase === 'playing') {
        const action = chooseAction(state, random)!;
        if (typeof action === 'object') kinds.add(Object.keys(action)[0]);
        const result = playAction(state, action);
        expect(result, JSON.stringify(action)).not.toBeNull();
        state = result!.state;
      }
      expect(kinds).toContain('use');
    }
  });

  it('wins with a power-up when it can', () => {
    const rows = ['a1 b1 .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. ..'];
    const state = party(rows, { saved: [['scatter', 'fuse'], []] });
    const after = playAction(state, chooseAction(state, seededRandom(1))!)!.state;
    expect(after.winnerId).toBe(0);
  });

  it('saves a power-up that would not help yet', () => {
    const state = party(QUIET, { saved: [['shield'], []] });
    expect(isLegalMove(state, chooseAction(state, seededRandom(1)) as Move)).toBe(true);
  });

  it('picks from a full bar, even after using a power-up this turn', () => {
    const offers: PartyState['offers'] = [['fuse', 'steal'], null];
    const state = party(QUIET, { points: [6, 0], offers, hasUsedPowerUp: true });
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

  it('cannot tell what its luck will be', () => {
    const choose = (luck: number): Action | null => {
      const crates = [{ x: 2, y: 1, isLocked: false }];
      const saved: PartyState['saved'] = [['scatter', 'double'], []];
      // The last turn before crates land.
      const state = party(QUIET, { random: luck, round: 4, crates, saved });
      return chooseAction({ ...state, currentPlayerId: 1, moverId: 1 }, seededRandom(1));
    };
    const choices = [1, 2, 3, 4, 5, 6].map(choose);
    expect(new Set(choices.map((choice) => JSON.stringify(choice))).size).toBe(1);
  });
});
