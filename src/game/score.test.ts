import { describe, expect, it } from 'vitest';
import { createFeats } from './awards';
import { createGame, isAlive, playAction, undo } from './engine';
import { parseBoard } from './notation';
import { chooseAction } from './partyAI';
import { compareTallies, getLeaders, scoreGame } from './score';
import type { Score, Tally } from './score';
import { seededRandom } from './testing';
import type { GameState } from './types';

/** A game already past its first round, with the given board and player 0 to move. */
function midGame(playerCount: number, ...rows: string[]): GameState {
  const moves = Array.from({ length: playerCount }, (_, playerId) => ({ x: 0, y: 0, playerId }));
  return { ...createGame(playerCount, 0, rows.length), board: parseBoard(...rows), moves };
}

function createScore(name: string, series: Tally): Score {
  return { name, isAI: false, game: null, series, room: { points: 9, wins: 9 }, trophies: 0, feats: createFeats() };
}

describe('scoreGame', () => {
  it('gives the same to everyone who goes out in one reaction', () => {
    const start = midGame(3, 'a1 b1 ..', 'c1 .. ..', '.. .. ..');
    expect(scoreGame(start, [{ x: 0, y: 0 }])).toEqual([
      { points: 2, wins: 1 },
      { points: 0, wins: 0 },
      { points: 0, wins: 0 },
    ]);
  });

  it('adds up for whole games in both modes, whoever goes first', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = seededRandom(seed);
      const count = 2 + (seed % 5);
      const party = seed % 2 ? { seed, zones: 'mixed' as const, hasSpecialCells: true } : null;
      const start = createGame(count, count, 5, [], 'square', party, seed % count);
      expect(start.currentPlayerId).toBe(seed % count);
      let state = start;
      const outOrder: number[][] = [];
      while (state.phase === 'playing') {
        const before = state;
        state = playAction(state, chooseAction(state, random)!)!.state;
        const out = state.players.filter(({ id }) => isAlive(before, id) && !isAlive(state, id));
        if (out.length > 0) outOrder.push(out.map(({ id }) => id));
      }
      const tallies = scoreGame(start, state.actions.map(({ action }) => action));
      let earlier = 0;
      for (const group of outOrder) {
        for (const id of group) expect(tallies[id]).toEqual({ points: earlier, wins: 0 });
        earlier += group.length;
      }
      expect(tallies[state.winnerId!]).toEqual({ points: count - 1, wins: 1 });
    }
  });
});

describe('going first', () => {
  it('passes on from any player, and is kept when undoing to the start', () => {
    const start = createGame(3, 0, 5, [], 'square', null, 2);
    const state = playAction(start, { x: 0, y: 0 })!.state;
    expect(state.currentPlayerId).toBe(0);
    expect(undo(state)).toEqual(start);
  });

  it('keeps the rounds of a Party game the same length', () => {
    for (const firstId of [0, 1, 2]) {
      let state = createGame(3, 0, 7, [], 'square', { seed: 1 }, firstId);
      for (let turn = 1; turn <= 6; turn++) {
        state = playAction(state, { x: turn, y: turn % 2 })!.state;
        expect(state.party!.round).toBe(Math.floor(turn / 3));
      }
    }
  });
});

describe('comparing scores', () => {
  const steady = { points: 8, wins: 1 };
  const bold = { points: 6, wins: 2 };

  it('goes by points or by wins', () => {
    expect(compareTallies(steady, bold, 'points')).toBeLessThan(0);
    expect(compareTallies(steady, bold, 'wins')).toBeGreaterThan(0);
  });

  it('puts whoever won more ahead when points are equal', () => {
    expect(compareTallies(steady, { points: 8, wins: 2 }, 'points')).toBeGreaterThan(0);
  });

  it('finds everyone in first place', () => {
    const scores = [createScore('A', steady), createScore('B', bold), createScore('C', steady)];
    const names = (scoring: 'points' | 'wins') =>
      getLeaders(scores, 'series', scoring).map(({ name }) => name);
    expect(names('points')).toEqual(['A', 'C']);
    expect(names('wins')).toEqual(['B']);
    expect(getLeaders(scores, 'room', 'points')).toHaveLength(3);
    expect(getLeaders([createScore('A', { points: 0, wins: 0 })], 'series', 'points')).toEqual([]);
    expect(getLeaders([], 'series', 'points')).toEqual([]);
  });
});
