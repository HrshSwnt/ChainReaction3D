import { describe, expect, it } from 'vitest';
import { addFeats, createFeats, findFeats, getAwards } from './awards';
import { createGame, playAction } from './engine';
import { parseBoard } from './notation';
import { chooseAction } from './partyAI';
import { seededRandom } from './testing';
import type { Action, GameState } from './types';

/** A game already past its first round, with the given board and player 0 to move. */
function midGame(playerCount: number, ...rows: string[]): GameState {
  const moves = Array.from({ length: playerCount }, (_, playerId) => ({ x: 0, y: 0, playerId }));
  return { ...createGame(playerCount, 0, rows.length), board: parseBoard(...rows), moves };
}

describe('findFeats', () => {
  it('counts the explosions and the captured cells of a reaction', () => {
    // The corner sets off the edge, which captures the last cell. The game ends there.
    const start = midGame(2, 'a1 b2 b1', '.. .. ..', '.. .. ..');
    expect(findFeats(start, [{ x: 0, y: 0 }])).toEqual([
      { chain: 2, captures: 2, comeback: null },
      createFeats(),
    ]);
  });

  it('gives a ball placed by the next player to whoever it belongs to', () => {
    const start = midGame(2, 'a1 b1 ..', '.. .. ..', '.. .. ..');
    const feats = findFeats(start, ['handOver', { x: 0, y: 0 }]);
    expect(feats.map(({ chain, captures }) => [chain, captures])).toEqual([[1, 1], [0, 0]]);
  });

  it('counts a stolen cell', () => {
    const start = midGame(2, 'a1 b1 ..', '.. .. ..', '.. .. ..');
    const party = createGame(2, 0, 3, [], 'square', { seed: 1 }).party!;
    party.saved[0] = ['steal'];
    const feats = findFeats({ ...start, party }, [{ use: 'steal', at: { x: 1, y: 0 } }]);
    expect(feats[0]).toMatchObject({ chain: 0, captures: 1 });
  });

  it('only calls it a comeback for a winner who was far behind', () => {
    // Player 0 is down to 2 of 11 balls, then sweeps the board.
    const behind = midGame(2, 'a1 b2 b1', 'b2 b3 ..', '.. .. ..');
    const actions: Action[] = [{ x: 2, y: 2 }, { x: 2, y: 1 }, { x: 0, y: 0 }];
    const [winner, loser] = findFeats(behind, actions);
    expect(winner.comeback).toBe(18);
    expect(loser.comeback).toBeNull();
    const ahead = midGame(2, 'a1 b1 ..', '.. .. ..', 'a1 a1 a1');
    expect(findFeats(ahead, [{ x: 0, y: 0 }])[0].comeback).toBeNull();
  });

  it('ignores how few balls there are while people are still having their first turn', () => {
    const start = createGame(2, 0, 3);
    const actions: Action[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }];
    expect(findFeats(start, actions)[0].comeback).toBeNull();
  });

  it('stays within bounds for whole games in both modes', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = seededRandom(seed);
      const count = 2 + (seed % 5);
      const party = seed % 2 ? { seed, zones: 'mixed' as const, hasSpecialCells: true } : null;
      const start = createGame(count, count, 5, [], 'square', party);
      let state = start;
      while (state.phase === 'playing') state = playAction(state, chooseAction(state, random)!)!.state;
      const feats = findFeats(start, state.actions.map(({ action }) => action));
      expect(feats[state.winnerId!].chain).toBeGreaterThan(0);
      feats.forEach(({ comeback }, id) => {
        if (id !== state.winnerId) expect(comeback).toBeNull();
        if (comeback !== null) expect(comeback).toBeLessThanOrEqual(25);
      });
    }
  });
});

describe('getAwards', () => {
  const ana = { name: 'Ana', feats: { chain: 12, captures: 30, comeback: null } };
  const joe = { name: 'Joe', feats: { chain: 12, captures: 9, comeback: 8 } };
  const pia = { name: 'Pia', feats: { chain: 5, captures: 9, comeback: 3 } };

  it('goes to the longest chain, the most captures and the lowest share', () => {
    expect(getAwards([ana, joe, pia])).toEqual([
      { kind: 'chain', value: 12, winners: [ana, joe] },
      { kind: 'captures', value: 30, winners: [ana] },
      { kind: 'comeback', value: 3, winners: [pia] },
    ]);
  });

  it('leaves out what nobody earned', () => {
    expect(getAwards([ana]).map(({ kind }) => kind)).toEqual(['chain', 'captures']);
    expect(getAwards([{ feats: createFeats() }])).toEqual([]);
    expect(getAwards([])).toEqual([]);
  });

  it('keeps the best of several games, and adds up captures', () => {
    expect(addFeats(joe.feats, pia.feats)).toEqual({ chain: 12, captures: 18, comeback: 3 });
    expect(addFeats(ana.feats, pia.feats).comeback).toBe(3);
    expect(addFeats(ana.feats, ana.feats).comeback).toBeNull();
  });
});
