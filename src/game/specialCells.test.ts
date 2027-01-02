import { describe, expect, it } from 'vitest';
import { allPositions, countBalls, getCell, getCells, getCriticalMass, getNeighbors } from './board';
import { DIFFICULTIES } from './difficulty';
import { createGame, getLegalMoves, isLegalMove, playAction, playMove, undo } from './engine';
import { formatBoard, parseBoard } from './notation';
import { createParty } from './party';
import { chooseAction } from './partyAI';
import { getTargets } from './powerUps';
import { placeAndReact } from './reaction';
import { BOARD_SHAPES } from './shapes';
import { SPECIAL_COUNT, changeCells, isBlock } from './specialCells';
import { seededRandom } from './testing';
import type { Action, Board, GameState, Move, PartyState, Position, Special } from './types';
import { isClosedOff } from './zones';

const at = (x: number, y: number) => ({ x, y });

function withSpecial(board: Board, { x, y }: Position, kind: Special['kind'], left = SPECIAL_COUNT) {
  getCell(board, { x, y })!.special = { kind, left };
  return board;
}

/** A Party game already past its first round, with player 0 to move. */
function party(board: Board, changes: Partial<PartyState> = {}, playerCount = 2): GameState {
  const options = { seed: 1, hasSpecialCells: true };
  const game = createGame(playerCount, 0, board.size, [], 'square', options);
  const moves = game.players.map(({ id }): Move => ({ x: 0, y: 0, playerId: id }));
  return { ...game, board, moves, party: { ...game.party!, ...changes } };
}

const specialsOf = (board: Board) =>
  allPositions(board).filter((position) => getCell(board, position)!.special);

describe('a special cell', () => {
  it('explodes a ball early when unstable, and makes up for that ball', () => {
    const board = withSpecial(parseBoard('.. .. ..', '.. a2 ..', '.. .. b1'), at(1, 1), 'unstable');
    expect(getCriticalMass(board, at(1, 1))).toBe(3);

    const waves = placeAndReact(board, at(1, 1), 0);
    expect(waves).toHaveLength(1);
    expect(waves[0].explosions[0].to).toHaveLength(4);
    expect(formatBoard(board)).toEqual(['.. a1 ..', 'a1 .. a1', '.. a1 b1']);
    expect(getCell(board, at(1, 1))!.special).toEqual({ kind: 'unstable', left: 2 });
  });

  it('does not make a ball when an unstable cell already has enough', () => {
    const board = withSpecial(parseBoard('.. .. ..', '.. a3 ..', '.. .. b1'), at(1, 1), 'unstable');
    placeAndReact(board, at(1, 1), 0);
    expect(countBalls(board, 0)).toBe(4);
  });

  it('takes a ball more when sturdy, and keeps it', () => {
    const board = withSpecial(parseBoard('.. .. ..', '.. a3 ..', '.. .. b1'), at(1, 1), 'sturdy');
    expect(placeAndReact(board, at(1, 1), 0)).toEqual([]);
    expect(placeAndReact(board, at(1, 1), 0)).toHaveLength(1);
    expect(formatBoard(board)).toEqual(['.. a1 ..', 'a1 a1 a1', '.. a1 b1']);
    expect(getCell(board, at(1, 1))!.special!.left).toBe(2);
  });

  it('swallows balls as a block, breaks at zero, and lets the rest in', () => {
    const board = withSpecial(parseBoard('a1 .. ..', '.. .. ..', '.. .. b1'), at(1, 0), 'block', 1);
    const [wave] = placeAndReact(board, at(0, 0), 0);
    expect(wave.destroyed).toEqual([at(1, 0)]);
    expect(getCell(board, at(1, 0))).toEqual({ owner: null, count: 0 });

    // Two balls arrive at once, and only one of them is needed to break it.
    const both = withSpecial(parseBoard('.. a1 ..', 'a2 .. ..', '.. .. b1'), at(0, 0), 'block', 1);
    getCell(both, at(1, 0))!.count = 3;
    const [first] = placeAndReact(both, at(0, 1), 0);
    expect(first.destroyed).toEqual([at(0, 0)]);
  });

  it('is normal again once its number reaches zero', () => {
    const board = withSpecial(parseBoard('.. .. ..', '.. a2 ..', '.. .. b1'), at(1, 1), 'unstable', 1);
    placeAndReact(board, at(1, 1), 0);
    expect(getCell(board, at(1, 1))).toEqual({ owner: null, count: 0 });
    expect(getCriticalMass(board, at(1, 1))).toBe(4);
  });

  it('waits for the next ball if it is suddenly full', () => {
    const rows = ['.. .. ..', '.. a3 ..', 'b1 .. b1'];
    const state = party(withSpecial(parseBoard(...rows), at(1, 1), 'unstable'));
    const elsewhere = playMove(state, at(0, 0))!;
    expect(elsewhere.waves).toEqual([]);
    expect(getCell(elsewhere.state.board, at(1, 1))!.count).toBe(3);
    expect(playMove(state, at(1, 1))!.waves).toHaveLength(1);

    const fuse = { ...state, party: { ...state.party!, saved: [['fuse' as const], []] } };
    const { effect } = playAction(fuse, { use: 'fuse', at: at(1, 1) })!;
    expect(effect!.landed).toEqual([]);
    expect(effect!.waves).toHaveLength(1);
  });

  it('keeps everyone off a block', () => {
    const board = withSpecial(parseBoard('a1 .. ..', '.. .. ..', '.. .. b1'), at(1, 1), 'block');
    const state = party(board, { saved: [['double', 'scatter'], []] });
    expect(isLegalMove(state, at(1, 1))).toBe(false);
    expect(getTargets(state, 'double')).not.toContainEqual(at(1, 1));
    for (let random = 1; random <= 30; random++) {
      const lucky = { ...state, party: { ...state.party!, random } };
      expect(playAction(lucky, { use: 'scatter' })!.effect!.landed).not.toContainEqual(at(1, 1));
    }
  });
});

describe('new special cells', () => {
  /** Changes the cells of a half-full board many times over, with different luck. */
  function forEachChange(check: (board: Board, state: PartyState) => void, size = 7) {
    for (let seed = 1; seed <= 200; seed++) {
      const shape = BOARD_SHAPES[seed % BOARD_SHAPES.length];
      const { board } = createGame(2, 0, size, [], shape);
      allPositions(board).forEach((position, i) => {
        if (i % 2 === 0) Object.assign(getCell(board, position)!, { owner: i % 4 ? 0 : 1, count: 1 });
      });
      const state = createParty({ seed, hasCrates: true, zones: 'none', hasSpecialCells: true }, 2);
      for (let i = 0; i < 5; i++) {
        changeCells(state, board);
        check(board, state);
      }
    }
  }

  it('are a tenth to a fifth of the board, apart from older blocks', () => {
    forEachChange((board) => {
      const count = specialsOf(board).filter((p) => !isBlock(getCell(board, p))).length;
      expect(count).toBeLessThanOrEqual(Math.round(getCells(board).length * 0.2));
    });
    const counts = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) {
      const { board } = createGame(2, 0, 7);
      changeCells(createParty({ seed, hasCrates: true, zones: 'none', hasSpecialCells: true }, 2), board);
      counts.add(specialsOf(board).length);
    }
    expect([...counts].sort((a, b) => a - b)).toEqual([5, 6, 7, 8, 9, 10]);
  });

  it('include every kind, with blocks only on empty cells and never too many', () => {
    const seen = { unstable: 0, sturdy: 0, block: 0 };
    forEachChange((board) => {
      const specials = specialsOf(board);
      const blocks = specials.filter((position) => isBlock(getCell(board, position)));
      expect(blocks.length).toBeLessThanOrEqual(getCells(board).length * 0.1);
      for (const position of specials) {
        const { owner, special } = getCell(board, position)!;
        seen[special!.kind]++;
        if (special!.kind === 'block') expect(owner).toBeNull();
        if (special!.kind === 'unstable') {
          expect(getNeighbors(board, position).length).toBeGreaterThan(2);
        }
      }
    });
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(100);
  });

  it('replace old ones, except for blocks', () => {
    const board = parseBoard(...Array<string>(5).fill('a1 a1 a1 .. ..'));
    withSpecial(board, at(3, 0), 'block', 2);
    withSpecial(board, at(0, 0), 'sturdy', 1);
    changeCells(createParty({ seed: 3, hasCrates: true, zones: 'none', hasSpecialCells: true }, 2), board);
    expect(getCell(board, at(3, 0))!.special).toEqual({ kind: 'block', left: 2 });
    for (const position of specialsOf(board)) {
      const { left } = getCell(board, position)!.special!;
      expect(left).toBe(position.x === 3 && position.y === 0 ? 2 : SPECIAL_COUNT);
    }
  });

  it('stay away from crates and closed zones', () => {
    const zone = { kind: 'closed', x: 0, y: 0, width: 5, height: 2, closesAt: 7, opensAt: 10 } as const;
    for (let seed = 1; seed <= 100; seed++) {
      const { board } = createGame(2, 0, 5);
      const start = createParty({ seed, hasCrates: true, zones: 'mixed', hasSpecialCells: true }, 2);
      const state = { ...start, round: 8, zone, crates: [{ ...at(2, 3), isLocked: false }] };
      changeCells(state, board);
      for (const position of specialsOf(board)) {
        expect(isClosedOff(state, position)).toBe(false);
        expect(position).not.toEqual(at(2, 3));
      }
    }
  });
});

describe('special cells in a game', () => {
  const play = (state: GameState, action: Action) => playAction(state, action)!.state;

  /** Plays random moves and lists whose turn it is, and in which round, whenever cells change. */
  function findChanges(playerCount: number, seed: number) {
    const random = seededRandom(seed);
    const options = { seed, hasSpecialCells: true };
    let state = createGame(playerCount, 0, 9, [], 'square', options);
    const changes: [round: number, playerId: number][] = [];
    while (state.phase === 'playing' && state.party!.round < 20) {
      const moves = getLegalMoves(state).filter(
        // Nobody reacts, so that nobody is knocked out.
        (p) => getCell(state.board, p)!.count + 1 < getCriticalMass(state.board, p),
      );
      const before = JSON.stringify(specialsOf(state.board));
      state = play(state, moves[Math.floor(random() * moves.length)]);
      if (JSON.stringify(specialsOf(state.board)) !== before) {
        changes.push([state.party!.round, state.currentPlayerId]);
      }
    }
    return changes;
  }

  it.each([
    [2, [0, 1, 0, 1]],
    [3, [0, 1, 2, 0]],
  ])('come every 5 rounds, before a different turn each time (%i players)', (count, order) => {
    expect(findChanges(count, 4)).toEqual(order.map((playerId, i) => [3 + i * 5, playerId]));
  });

  it('stay a secret from the AI until they appear', () => {
    // Both are about to come, and with different luck they would be different ones.
    const kinds = [{ round: 2 }, { round: 5, zones: 'mixed' as const }];
    for (const changes of kinds) {
      const rows = ['a1 .. a2 .. ..', '.. a3 .. b1 ..', '.. .. b2 .. ..', '.. a1 .. b3 ..', '.. .. b2 .. b1'];
      const upcoming = { ...changes, turnsLeft: 1, saved: [['fuse' as const, 'scatter' as const], []] };
      const state = party(parseBoard(...rows), upcoming);
      for (const difficulty of DIFFICULTIES) {
        const choices = [1, 2, 3, 4, 5, 6].map((random) => {
          const lucky = { ...state, party: { ...state.party!, random } };
          return JSON.stringify(chooseAction(lucky, seededRandom(1), difficulty));
        });
        expect(new Set(choices).size, `${difficulty}: ${choices}`).toBe(1);
      }
    }
  });

  it('are gone once someone has won, and do not exist in Classic', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const random = seededRandom(seed);
      const options = { seed, zones: 'mixed', hasSpecialCells: true } as const;
      let state = createGame(2 + (seed % 3), 0, 5, [], 'square', options);
      for (let turn = 0; state.phase === 'playing' && turn < 2000; turn++) {
        const moves = getLegalMoves(state);
        state = play(state, moves[Math.floor(random() * moves.length)]);
      }
      expect(state.phase).toBe('gameover');
      expect(specialsOf(state.board)).toEqual([]);
    }
  });

  it('are the same again after undoing and repeating a move', () => {
    const options = { seed: 9, zones: 'mixed', hasSpecialCells: true } as const;
    let state = createGame(2, 0, 5, [], 'square', options);
    const random = seededRandom(9);
    for (let turn = 0; turn < 16 && state.phase === 'playing'; turn++) {
      const moves = getLegalMoves(state);
      const move = moves[Math.floor(random() * moves.length)];
      const after = play(state, move);
      expect(undo(after).board).toEqual(state.board);
      expect(play(undo(after), move)).toEqual(after);
      state = after;
    }
  });

  it('never have a reaction go on forever, even beside a wall', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const random = seededRandom(seed);
      const { board } = createGame(2, 0, 7);
      const isWall = ({ y }: Position) => y === 2 || y === 3;
      for (const position of allPositions(board)) {
        if (isWall(position)) continue;
        const neighbors = getNeighbors(board, position).length;
        if (neighbors > 2 && random() < 0.5) withSpecial(board, position, 'unstable');
        const count = Math.floor(random() * getCriticalMass(board, position));
        if (count) Object.assign(getCell(board, position)!, { owner: position.y < 2 ? 0 : 1, count });
      }
      const start = allPositions(board).find((p) => getCell(board, p)!.owner === 0)!;
      getCell(board, start)!.count = 3;
      expect(placeAndReact(board, start, 0, { isWall }).length).toBeLessThan(1000);
    }
  });
});
