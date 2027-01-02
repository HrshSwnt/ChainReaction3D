import { describe, expect, it } from 'vitest';
import { allPositions, getCell, getCells, getCriticalMass, getValidMoves } from './board';
import {
  canUndo,
  countHints,
  createGame,
  hasHint,
  isAlive,
  playAction,
  playMove,
  undo,
} from './engine';
import { formatBoard, parseBoard } from './notation';
import { seededRandom } from './testing';
import type { Action, GameState, Move, Position } from './types';

function play(state: GameState, ...moves: [number, number][]): GameState {
  return moves.reduce((current, [x, y]) => {
    const result = playMove(current, { x, y });
    if (!result) throw new Error(`Illegal move ${x},${y}`);
    return result.state;
  }, state);
}

/** A game already past its first round, with the given board and player 0 to move. */
function midGame(playerCount: number, aiCount: number, ...rows: string[]): GameState {
  const moves = Array.from({ length: playerCount }, (_, playerId): Move => ({ x: 0, y: 0, playerId }));
  return { ...createGame(playerCount, aiCount, rows.length), board: parseBoard(...rows), moves };
}

describe('createGame', () => {
  it('seats humans first and AI players last', () => {
    const { players } = createGame(4, 2, 7);
    expect(players.map((p) => p.isAI)).toEqual([false, false, true, true]);
  });

  it('uses the given names and numbers any seat without one', () => {
    const { players } = createGame(3, 1, 7, ['Joe', 'Ada']);
    expect(players.map((p) => p.name)).toEqual(['Joe', 'Ada', 'Player 3']);
  });

  it('rejects impossible player counts', () => {
    expect(() => createGame(1, 0, 7)).toThrow(RangeError);
    expect(() => createGame(7, 0, 7)).toThrow(RangeError);
    expect(() => createGame(2, 3, 7)).toThrow(RangeError);
  });
});

describe('playMove', () => {
  it('passes the turn and leaves the previous state untouched', () => {
    const before = createGame(2, 0, 5);
    const after = playMove(before, { x: 1, y: 1 })!.state;
    expect(after.currentPlayerId).toBe(1);
    expect(after.board.cells[1][1]).toEqual({ owner: 0, count: 1 });
    expect(before).toEqual(createGame(2, 0, 5));
  });

  it('rejects opponent cells, positions off the board and finished games', () => {
    const state = play(createGame(2, 0, 5), [1, 1]);
    expect(playMove(state, { x: 1, y: 1 })).toBeNull();
    expect(playMove(state, { x: 5, y: 0 })).toBeNull();
    expect(playMove(state, { x: 0, y: -1 })).toBeNull();
    expect(playMove({ ...state, phase: 'gameover' }, { x: 0, y: 0 })).toBeNull();
  });

  it('does not count players out before their first turn', () => {
    const state = play(createGame(3, 0, 5), [0, 0]);
    expect(state.phase).toBe('playing');
    expect([0, 1, 2].map((id) => isAlive(state, id))).toEqual([true, true, true]);
  });

  it('skips players who have been eliminated', () => {
    const state = midGame(3, 0, 'a1 b1 ..', '.. .. ..', '.. .. c1');
    const next = play(state, [0, 0]);
    expect(isAlive(next, 1)).toBe(false);
    expect(next.currentPlayerId).toBe(2);
    expect(play(next, [2, 2]).currentPlayerId).toBe(0);
  });

  it('ends the game when one player is left', () => {
    const next = play(midGame(2, 0, 'a1 b1 ..', '.. .. ..', '.. .. ..'), [0, 0]);
    expect(next).toMatchObject({ phase: 'gameover', winnerId: 0 });
  });
});

const act = (state: GameState, ...actions: Action[]) =>
  actions.reduce((current, action) => playAction(current, action)!.state, state);

describe('skipping a turn', () => {
  it('passes the turn on and leaves the board alone', () => {
    const before = play(createGame(3, 0, 5), [0, 0], [1, 1], [2, 2]);
    const after = act(before, 'skip');
    expect(after).toMatchObject({ currentPlayerId: 1, moverId: 1, phase: 'playing' });
    expect(after.board).toEqual(before.board);
    expect(isAlive(after, 0)).toBe(true);
  });

  it('needs a first ball on the board, and a game in progress', () => {
    expect(playAction(createGame(2, 0, 5), 'skip')).toBeNull();
    const over = play(createGame(2, 0, 5), [0, 0], [1, 0], [0, 0]);
    expect(playAction(over, 'skip')).toBeNull();
    expect(playAction(over, 'handOver')).toBeNull();
  });
});

describe('handing over a turn', () => {
  it("has the next player place the current player's ball, then take their own turn", () => {
    const before = play(createGame(3, 0, 5), [0, 0], [1, 1], [2, 2]);
    const handed = act(before, 'handOver');
    expect(handed).toMatchObject({ currentPlayerId: 0, moverId: 1 });
    expect(playMove(handed, { x: 1, y: 1 })).toBeNull();

    const after = play(handed, [4, 4]);
    expect(after.board.cells[4][4]).toEqual({ owner: 0, count: 1 });
    expect(after).toMatchObject({ currentPlayerId: 1, moverId: 1 });
  });

  it('goes past eliminated players, and only happens once a turn', () => {
    const state = play(midGame(3, 0, 'a1 b1 ..', '.. .. ..', '.. .. c1'), [0, 0], [2, 2]);
    const handed = act(state, 'handOver');
    expect(handed.moverId).toBe(2);
    expect(playAction(handed, 'handOver')).toBeNull();
    expect(playAction(handed, 'skip')).toBeNull();
  });
});

describe('hints', () => {
  it('change nothing but the record, and last for the rest of the turn', () => {
    const before = play(createGame(2, 0, 5), [0, 0], [1, 1]);
    const hinted = act(before, 'hint');
    expect({ ...hinted, actions: before.actions }).toEqual(before);
    expect(hasHint(before)).toBe(false);
    expect(hasHint(hinted)).toBe(true);
    expect(playAction(hinted, 'hint')).toBeNull();

    const after = play(hinted, [0, 1]);
    expect(hasHint(after)).toBe(false);
    expect([countHints(after, 0), countHints(after, 1)]).toEqual([1, 0]);
    expect(hasHint(play(after, [3, 3]))).toBe(false);
  });

  it('belong to whoever decides the move', () => {
    const handed = act(play(createGame(2, 0, 5), [0, 0], [1, 1]), 'hint', 'handOver');
    expect(hasHint(handed)).toBe(false);
    const hinted = act(handed, 'hint');
    expect([countHints(hinted, 0), countHints(hinted, 1)]).toEqual([1, 1]);
    expect(hasHint(play(hinted, [4, 4]))).toBe(false);
  });

  it('are over with the game', () => {
    const won = play(createGame(2, 0, 5), [0, 0], [1, 0], [0, 0]);
    expect(playAction(won, 'hint')).toBeNull();
  });
});

describe('undo', () => {
  it('takes back a skipped or handed over turn', () => {
    const before = play(createGame(2, 0, 5), [0, 0], [1, 1]);
    expect(undo(act(before, 'skip'))).toEqual(before);
    const handed = act(before, 'handOver');
    expect(undo(act(handed, { x: 4, y: 4 }))).toEqual(handed);
    expect(undo(handed)).toEqual(before);
  });

  it('goes back past an AI that moved for someone', () => {
    const before = play(createGame(2, 1, 5), [0, 0], [1, 1]);
    const after = act(before, 'handOver', { x: 4, y: 4 }, { x: 3, y: 3 });
    expect(undo(after)).toEqual(before);
  });

  it('takes back one move between humans, including its chain reaction', () => {
    const before = play(createGame(2, 0, 5), [0, 0], [1, 0]);
    const after = play(before, [0, 0]);
    expect(after.board.cells[0][1]!.owner).toBe(0);
    expect(undo(after)).toEqual(before);
  });

  it('goes back to the last human turn, past AI replies', () => {
    const start = createGame(3, 2, 5);
    const state = play(start, [0, 0], [2, 2], [3, 3]);
    expect(undo(state)).toEqual(start);
  });

  it('reopens a finished game', () => {
    const before = play(createGame(2, 0, 5), [0, 0], [1, 0]);
    const won = play(before, [0, 0]);
    expect(won).toMatchObject({ phase: 'gameover', winnerId: 0 });
    expect(undo(won)).toEqual(before);
  });

  it('keeps the hint that the move was made with', () => {
    const hinted = act(play(createGame(2, 0, 5), [0, 0], [1, 1]), 'hint');
    const undone = undo(play(hinted, [0, 0]));
    expect(undone).toEqual(hinted);
    expect(hasHint(undone)).toBe(true);
  });

  it('moves a hint asked for since to the earlier turn, so that it stays spent', () => {
    const start = createGame(2, 1, 5);
    const hinted = act(play(start, [0, 0], [2, 2]), 'hint');
    expect(countHints(undo(hinted), 0)).toBe(1);
    expect(undo(hinted)).toEqual(act(start, 'hint'));
    // One turn never has two.
    const twice = act(play(act(start, 'hint'), [0, 0], [2, 2]), 'hint');
    expect(undo(twice)).toEqual(act(start, 'hint'));
  });

  it('is unavailable before any human has moved', () => {
    expect(canUndo(act(createGame(2, 1, 5), 'hint'))).toBe(false);
    expect(canUndo(createGame(2, 1, 5))).toBe(false);
    const allAI = play(createGame(2, 2, 5), [0, 0], [2, 2]);
    expect(canUndo(allAI)).toBe(false);
    expect(undo(allAI)).toBe(allAI);
  });
});

describe('random full games', () => {
  const setups = [5, 7, 9, 11].flatMap((size) => [2, 3, 6].map((players) => [size, players] as const));

  it.each(setups)('keep every rule on a %i board with %i players', (size, playerCount) => {
    for (let seed = 1; seed <= 15; seed++) {
      const random = seededRandom(seed);
      const pick = (options: Position[]) => options[Math.floor(random() * options.length)];
      let state = createGame(playerCount, 0, size);

      while (state.phase === 'playing') {
        expect(isAlive(state, state.currentPlayerId)).toBe(true);
        state = playMove(state, pick(getValidMoves(state.board, state.currentPlayerId)))!.state;

        const balls = getCells(state.board).reduce((sum, cell) => sum + cell.count, 0);
        expect(balls).toBe(state.moves.length);
        if (state.phase === 'playing') {
          const overfull = allPositions(state.board).filter(
            (p) => getCell(state.board, p)!.count >= getCriticalMass(state.board, p),
          );
          expect(overfull, formatBoard(state.board).join('\n')).toEqual([]);
        }
      }

      expect(state.winnerId).not.toBeNull();
    }
  });
});
