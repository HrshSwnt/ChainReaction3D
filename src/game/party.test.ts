import { describe, expect, it } from 'vitest';
import { allPositions, countBalls, getCell, getCells, getCriticalMass } from './board';
import {
  canUsePowerUp,
  createGame,
  getLegalMoves,
  isAlive,
  isLegalMove,
  playAction,
  undo,
} from './engine';
import { formatBoard, parseBoard } from './notation';
import {
  BAR_SIZE,
  BEST_POWER_UPS,
  CRATE_ROUNDS,
  canPick,
  countTurns,
  getRoom,
  getsHelp,
  isCatchingUp,
} from './party';
import { aimAt, getTargets, isUseful, isValidUse } from './powerUps';
import { BOARD_SHAPES } from './shapes';
import type { BoardShape } from './shapes';
import { seededRandom } from './testing';
import { POWER_UPS, ZONE_CHOICES, isAimedAtPlayer } from './types';
import type { Action, GameState, Move, PartyState, PowerUp, PowerUpUse, SpecialKind } from './types';

/** A Party game already past its first round, with player 0 to move. */
function party(rows: string[], changes: Partial<PartyState> = {}, playerCount = 2): GameState {
  const game = createGame(playerCount, 0, rows.length, [], 'square', { seed: 1 });
  const moves = game.players.map(({ id }): Move => ({ x: 0, y: 0, playerId: id }));
  return { ...game, board: parseBoard(...rows), moves, party: { ...game.party!, ...changes } };
}

function act(state: GameState, action: Action): GameState {
  const result = playAction(state, action);
  if (!result) throw new Error(`Not allowed: ${JSON.stringify(action)}`);
  return result.state;
}

const holding = (...powerUps: PowerUp[]) => ({ saved: [powerUps, []] });
const at = (x: number, y: number) => ({ x, y });

const QUIET = ['a1 .. ..', '.. .. ..', '.. .. b1'];

describe('the power bar', () => {
  it('fills faster while less than half of the board is taken', () => {
    const early = act(party(QUIET), at(0, 0));
    expect(early.party!.points).toEqual([3, 0]);

    const late = act(party(['a1 a1 a1', 'a1 a1 ..', '.. .. b1']), at(0, 0));
    expect(late.party!.points).toEqual([1, 0]);
  });

  it('earns nothing without a reaction', () => {
    expect(act(party(QUIET), at(1, 1)).party!.points).toEqual([0, 0]);
  });

  it('offers two different power-ups when full, and earns nothing more until one is picked', () => {
    const full = act(party(QUIET, { points: [4, 0] }), at(0, 0));
    const offer = full.party!.offers[0]!;
    expect(full.party!.points[0]).toBe(7);
    expect(new Set(offer).size).toBe(2);

    const again = act(party(QUIET, { points: [7, 0], offers: [offer, null] }), at(0, 0));
    expect(again.party!.points[0]).toBe(7);
  });

  it('saves the chosen power-up and keeps the points left over', () => {
    const offer: [PowerUp, PowerUp] = ['fuse', 'steal'];
    const state = party(QUIET, { points: [7, 0], offers: [offer, null] });
    expect(playAction(state, { pick: 'double' })).toBeNull();

    const picked = act(state, { pick: 'steal' });
    expect(picked.party).toMatchObject({ points: [1, 0], offers: [null, null] });
    expect(picked.party!.saved[0]).toEqual(['steal']);
    expect(picked.currentPlayerId).toBe(0);
  });

  it('waits when there is no room to save another', () => {
    const state = party(QUIET, {
      points: [BAR_SIZE, 0],
      offers: [['fuse', 'steal'], null],
      ...holding('scatter', 'double'),
    });
    expect(playAction(state, { pick: 'fuse' })).toBeNull();
    expect(playAction(act(state, { use: 'scatter' }), { pick: 'fuse' })).not.toBeNull();
  });
});

describe('turns without a reaction', () => {
  const after = (quietTurns: number, changes: Partial<PartyState> = {}) => {
    const state = party(QUIET, { points: [5, 5], quietTurns: [quietTurns, 0], ...changes });
    return act(state, at(1, 1)).party!;
  };

  it('drain the bar from the third in a row, and more each time', () => {
    expect([0, 1, 2, 3, 4].map((before) => after(before).points[0])).toEqual([5, 5, 4, 3, 2]);
    expect(after(3).points[1]).toBe(5);
  });

  it('never take a bar below zero, or anything from a full one', () => {
    expect(after(9).points[0]).toBe(0);
    expect(after(9, { points: [6, 0], offers: [['fuse', 'steal'], null] }).points[0]).toBe(6);
  });

  it('are counted from the last reaction, even one from a power-up', () => {
    const state = party(QUIET, { quietTurns: [4, 0], ...holding('fuse') });
    expect(act(state, at(0, 0)).party!.quietTurns[0]).toBe(0);
    expect(act(state, { use: 'fuse', at: at(0, 0) }).party!.quietTurns[0]).toBe(0);
  });

  it('include missed turns, but count a turn that was handed over only once', () => {
    const state = party(QUIET, { points: [5, 0], quietTurns: [2, 0] });
    expect(act(state, 'skip').party).toMatchObject({ points: [4, 0], quietTurns: [3, 0] });
    const handedOver = act(act(state, 'handOver'), at(1, 1));
    expect(handedOver.party).toMatchObject({ points: [4, 0], quietTurns: [3, 0] });
  });
});

describe('the stack', () => {
  const offer: [PowerUp, PowerUp] = ['fuse', 'steal'];

  it.each([1, 2, 3] as const)('has room for %i', (stackSize) => {
    const offers: PartyState['offers'] = [offer, null];
    const fill = (count: number) => holding(...Array<PowerUp>(count).fill('scatter'));
    const almost = party(QUIET, { stackSize, offers, points: [6, 0], ...fill(stackSize - 1) });
    expect(act(almost, { pick: 'fuse' }).party!.saved[0]).toHaveLength(stackSize);
    const full = party(QUIET, { stackSize, offers, points: [6, 0], ...fill(stackSize) });
    expect(playAction(full, { pick: 'fuse' })).toBeNull();
  });

  describe('of 0', () => {
    const start = (changes: Partial<PartyState>) => party(QUIET, { stackSize: 0, ...changes });

    it('loses what was not used once the ball is placed', () => {
      expect(act(start(holding('scatter')), at(1, 1)).party!.saved[0]).toEqual([]);
      expect(act(start(holding('scatter')), 'skip').party!.saved[0]).toEqual([]);
    });

    it('loses the choice from a full bar as well', () => {
      const after = act(start({ points: [7, 0], offers: [offer, null] }), at(1, 1)).party!;
      expect(after).toMatchObject({ points: [1, 0], offers: [null, null] });
    });

    it('allows picking and using something on the same turn', () => {
      const state = start({ points: [6, 0], offers: [offer, null] });
      const used = act(act(state, { pick: 'fuse' }), { use: 'fuse', at: at(0, 0) });
      expect(used.party!.used).toBe(1);
    });

    it('keeps an offer earned this turn for the next one', () => {
      const earned = act(start({ points: [4, 0] }), at(0, 0));
      expect(earned.party!.offers[0]).not.toBeNull();
      expect(canPick(act(earned, at(2, 2)).party!, 0)).toBe(true);
    });

    it('keeps what was found by using something, for the next turn', () => {
      const crates = [{ x: 1, y: 1, isLocked: false }];
      const state = start({ crates, ...holding('double') });
      const found = act(state, { use: 'double', at: at(1, 1) });
      expect(found.party!.saved[0]).toHaveLength(1);
      const next = act(act(found, at(1, 1)), at(2, 2));
      expect(next.party!.saved[0]).toHaveLength(1);
      expect(canUsePowerUp(next, next.party!.saved[0][0])).toBe(true);
    });
  });
});

describe('catching up', () => {
  const BEHIND = ['a1 .. ..', '.. .. ..', '.. b1 b1'];
  const start = (changes: Partial<PartyState> = {}, rows = BEHIND) =>
    party(rows, { hasCatchUp: true, round: 3, ...changes });
  const isHelped = ({ party, board }: GameState) => isCatchingUp(party!, board, 0);

  it('takes at most half of the leader’s balls, from round 3 on, if the option is on', () => {
    expect(isHelped(start())).toBe(true);
    expect(isHelped(start({}, ['a2 .. ..', '.. .. ..', '.. b2 b1']))).toBe(false);
    expect(isHelped(start({ round: 2 }))).toBe(false);
    expect(isHelped(start({ hasCatchUp: false }))).toBe(false);
  });

  it('earns twice as much for reactions, and a point every turn until the bar is full', () => {
    expect(act(start(), at(0, 0)).party!.points[0]).toBe(6);
    const isLate = start({}, ['a1 b1 b1', '.. b1 b1', '.. b1 b1']);
    expect(act(isLate, at(0, 0)).party!.points[0]).toBe(3);
    expect(act(start(), at(1, 1)).party!.points[0]).toBe(1);
    expect(act(start(), 'skip').party!.points[0]).toBe(1);
  });

  it('stops the bar from draining', () => {
    const after = act(start({ points: [3, 0], quietTurns: [6, 0] }), at(1, 1)).party!;
    expect(after).toMatchObject({ points: [4, 0], quietTurns: [0, 0] });
  });

  it('only offers the best power-ups', () => {
    for (let random = 1; random < 40; random++) {
      const offer = act(start({ random, points: [5, 0] }), at(1, 1)).party!.offers[0]!;
      expect(new Set(offer).size).toBe(2);
      expect(BEST_POWER_UPS).toEqual(expect.arrayContaining(offer));
    }
  });

  it('only helps those who are last in a series, if anyone is', () => {
    const state = start({ trailing: [1] });
    expect(isHelped(state)).toBe(false);
    expect(getsHelp(state.party!, state.board, 1)).toBe(true);
    expect(act(state, at(0, 0)).party!.points[0]).toBe(3);

    const last = party(QUIET, { hasCatchUp: true, trailing: [0], quietTurns: [3, 0] });
    expect(act(last, at(0, 0)).party!.points[0]).toBe(6);
    expect(act(last, at(1, 1)).party!.quietTurns[0]).toBe(4);
  });
});

describe('crates', () => {
  const beforeRound = (round: number, changes: Partial<PartyState> = {}) => ({
    ...party(QUIET, { round: round - 1, turnsLeft: 1, ...changes }),
    currentPlayerId: 1,
    moverId: 1,
  });

  it('land locked on empty cells every few rounds', () => {
    const quiet = act(beforeRound(CRATE_ROUNDS - 1), at(1, 1));
    expect(quiet.party!.crates).toEqual([]);

    const { board, party: after } = act(beforeRound(CRATE_ROUNDS), at(1, 1));
    expect(after!.crates).toHaveLength(1);
    expect(after!.crates[0].isLocked).toBe(true);
    expect(getCell(board, after!.crates[0])!.owner).toBeNull();
  });

  it('can be left out, with zones and special cells coming when they always do', () => {
    /** The rounds in which something new appears, up to the third time that crates would land. */
    function findArrivals(hasCrates: boolean) {
      const options = { seed: 5, hasCrates, zones: 'closed', hasSpecialCells: true } as const;
      let state = createGame(2, 0, 9, [], 'square', options);
      const arrivals = { crates: new Set(), zones: new Set(), specials: new Set() };
      while (state.party!.round <= 3 * CRATE_ROUNDS) {
        const quiet = getLegalMoves(state).find(
          (p) => getCell(state.board, p)!.count + 1 < getCriticalMass(state.board, p),
        )!;
        const next = act(state, quiet);
        const { round, crates, zone } = next.party!;
        const listSpecials = ({ board }: GameState) =>
          JSON.stringify(getCells(board).map((cell) => cell.special));
        if (crates.some(({ isLocked }) => isLocked)) arrivals.crates.add(round);
        if (zone && !state.party!.zone) arrivals.zones.add(round);
        if (listSpecials(next) !== listSpecials(state)) arrivals.specials.add(round);
        state = next;
      }
      return arrivals;
    }
    const [withCrates, without] = [true, false].map(findArrivals);
    expect([...withCrates.crates]).toEqual([5, 10, 15]);
    expect(without.crates.size).toBe(0);
    expect(without.zones).toEqual(withCrates.zones);
    expect(without.specials).toEqual(withCrates.specials);
    expect([without.zones.size, without.specials.size]).toEqual([3, 3]);
  });

  it('are more common on larger boards', () => {
    const landed = [5, 7, 9, 11].map((size) => {
      let state = createGame(2, 0, size, [], 'square', { seed: 1 });
      const edge = size - 1;
      const open = Array.from({ length: CRATE_ROUNDS }, (_, i) => i);
      for (const i of open) {
        state = act(act(state, at(i % size, 1)), at(edge - (i % size), edge - 1));
      }
      // The last round before crates is a turn longer.
      expect(state.party!.crates).toEqual([]);
      state = act(state, at(0, 1));
      return state.party!.crates.length;
    });
    expect(landed).toEqual([1, 1, 2, 3]);
  });

  it('land before a different player’s turn each time, even if someone is out', () => {
    for (const out of [null, 1]) {
      let now = { round: 0, turnsLeft: 3 };
      let playerId = 0;
      const first: number[] = [];
      while (now.round < 20) {
        const nextId = (playerId + 1) % 3 === out ? (playerId + 2) % 3 : (playerId + 1) % 3;
        const next = countTurns(now, playerId, nextId, 3);
        if (next.round > now.round && next.round % CRATE_ROUNDS === 0) first.push(nextId);
        [now, playerId] = [next, nextId];
      }
      expect(first).toEqual(out === null ? [1, 2, 0, 1] : [2, 2, 0, 2]);
    }
  });

  it('go to whoever owns the cell when they unlock', () => {
    const state = beforeRound(2, { crates: [{ x: 1, y: 1, isLocked: true }] });
    const claimed = act(state, at(1, 1)).party!;
    expect(claimed.crates).toEqual([]);
    expect(claimed.saved.map((saved) => saved.length)).toEqual([0, 1]);
  });

  it('stay locked until the round is over', () => {
    const state = party(QUIET, { crates: [{ x: 1, y: 1, isLocked: true }] });
    const after = act(state, at(1, 1)).party!;
    expect(after.crates).toHaveLength(1);
    expect(after.saved).toEqual([[], []]);
  });

  it('wait on an empty cell for the first ball, even from a reaction', () => {
    const state = party(QUIET, { crates: [{ x: 1, y: 0, isLocked: false }] });
    expect(act(state, at(2, 0)).party!.crates).toHaveLength(1);
    expect(act(state, at(0, 0)).party!.saved[0]).toHaveLength(1);
  });

  it('are lost on someone with no room', () => {
    const crates = [{ x: 1, y: 1, isLocked: false }];
    const after = act(party(QUIET, { crates, ...holding('fuse', 'steal') }), at(1, 1)).party!;
    expect(after.crates).toEqual([]);
    expect(after.saved[0]).toEqual(['fuse', 'steal']);
  });
});

describe('power-ups', () => {
  it('can be used once a turn, before the ball, and only if saved', () => {
    const state = party(QUIET, holding('double', 'scatter'));
    expect(playAction(state, { use: 'fuse', at: at(0, 0) })).toBeNull();

    const used = act(state, { use: 'double', at: at(1, 1) });
    expect(used).toMatchObject({ currentPlayerId: 0, phase: 'playing' });
    expect(used.party!.saved[0]).toEqual(['scatter']);
    expect(canUsePowerUp(used, 'scatter')).toBe(false);

    const nextTurn = act(act(used, at(1, 1)), at(2, 2));
    expect(canUsePowerUp(nextTurn, 'scatter')).toBe(true);
  });

  it('can be used as often per turn as was chosen', () => {
    const changes = { stackSize: 3, usesPerTurn: 2 } as const;
    const state = party(QUIET, { ...changes, ...holding('double', 'scatter', 'fuse') });
    const once = act(state, { use: 'double', at: at(1, 1) });
    expect(canUsePowerUp(once, 'scatter')).toBe(true);
    const twice = act(once, { use: 'scatter' });
    expect(twice.party!.used).toBe(2);
    expect(canUsePowerUp(twice, 'fuse')).toBe(false);
    expect(act(twice, at(0, 0)).party!.used).toBe(0);
  });

  it('are not for someone moving for another player', () => {
    const state = act(party(QUIET, { saved: [['scatter'], ['scatter']] }), 'handOver');
    expect(playAction(state, { use: 'scatter' })).toBeNull();
  });

  it('earn no points for the reactions they cause', () => {
    const used = act(party(QUIET, holding('fuse')), { use: 'fuse', at: at(0, 0) });
    expect(used.party!.points).toEqual([0, 0]);
  });

  it('can win the game before the ball is placed', () => {
    const state = party(['a1 b1 ..', '.. .. ..', '.. .. ..'], holding('fuse'));
    expect(act(state, { use: 'fuse', at: at(0, 0) })).toMatchObject({
      phase: 'gameover',
      winnerId: 0,
    });
  });

  it('can knock someone out of a larger game', () => {
    const state = party(['a1 b1 ..', '.. .. ..', '.. .. c1'], holding('steal'), 3);
    const after = act(act(state, { use: 'steal', at: at(1, 0) }), at(0, 0));
    expect(isAlive(after, 1)).toBe(false);
    expect(after.currentPlayerId).toBe(2);
  });

  it('Double places an extra ball, which can set off a reaction', () => {
    const { state, effect } = playAction(party(QUIET, holding('double')), {
      use: 'double',
      at: at(0, 0),
    })!;
    expect(formatBoard(state.board)).toEqual(['.. a1 ..', 'a1 .. ..', '.. .. b1']);
    expect(effect!.waves).toHaveLength(1);
    expect(effect!.landed).toEqual([at(0, 0)]);
  });

  it('Fuse makes one of your cells explode, whatever it holds', () => {
    const state = party(['.. .. ..', '.. a1 ..', '.. .. b1'], holding('fuse'));
    expect(isValidUse(state, { use: 'fuse', at: at(2, 2) })).toBe(false);
    expect(isValidUse(state, { use: 'fuse', at: at(0, 0) })).toBe(false);

    const { state: after, effect } = playAction(state, { use: 'fuse', at: at(1, 1) })!;
    expect(formatBoard(after.board)).toEqual(['.. a1 ..', 'a1 .. a1', '.. a1 b1']);
    expect(effect!.landed).toHaveLength(3);
  });

  it('Steal takes a neighbouring cell with its balls, unless it is shielded', () => {
    const state = party(['a1 b2 ..', '.. .. ..', '.. .. b1'], holding('steal'));
    expect(isValidUse(state, { use: 'steal', at: at(2, 2) })).toBe(false);
    expect(isValidUse(state, { use: 'steal', at: at(0, 1) })).toBe(false);
    const after = act(state, { use: 'steal', at: at(1, 0) });
    expect(formatBoard(after.board)[0]).toBe('a1 a2 ..');

    const shields = [{ x: 1, y: 0, playerId: 1 }];
    const shielded = { ...state, party: { ...state.party!, shields } };
    expect(isValidUse(shielded, { use: 'steal', at: at(1, 0) })).toBe(false);
  });

  it('Shield destroys balls from others until your next turn', () => {
    const rows = ['b1 a1 ..', '.. .. ..', '.. .. ..'];
    const shielded = act(party(rows, holding('shield')), { use: 'shield', at: at(1, 0) });
    const { move, state } = playAction(act(shielded, at(2, 2)), at(0, 0))!;
    expect(move!.waves[0].destroyed).toEqual([at(1, 0)]);
    expect(formatBoard(state.board)).toEqual(['.. a1 ..', 'b1 .. ..', '.. .. a1']);
    expect(state.party!.shields).toEqual([]);
  });

  it('Shield is not wasted on a cell that has one', () => {
    const state = party(QUIET, { usesPerTurn: 2, ...holding('shield', 'shield') });
    const shielded = act(state, { use: 'shield', at: at(0, 0) });
    expect(isValidUse(shielded, { use: 'shield', at: at(0, 0) })).toBe(false);
  });

  it('Shield lets your own balls through, and goes when its cell empties', () => {
    const rows = ['a1 a1 ..', '.. .. ..', '.. .. b1'];
    const onNeighbor = act(party(rows, holding('shield')), { use: 'shield', at: at(1, 0) });
    expect(formatBoard(act(onNeighbor, at(0, 0)).board)[0]).toBe('.. a2 ..');

    const onSelf = act(party(rows, holding('shield')), { use: 'shield', at: at(0, 0) });
    expect(act(onSelf, at(0, 0)).party!.shields).toEqual([]);
  });

  describe('Grounded', () => {
    const ground = (playerId: number) => ({ use: 'grounded', playerId }) as const;

    it('keeps an opponent to their own cells for one turn', () => {
      const grounded = act(party(['a1 .. ..', '.. b1 ..', '.. .. ..'], holding('grounded')), ground(1));
      const theirs = act(grounded, at(1, 0));
      expect(getLegalMoves(theirs)).toEqual([at(1, 1)]);
      expect(playAction(theirs, at(0, 2))).toBeNull();

      const later = act(act(theirs, at(1, 1)), at(0, 2));
      expect(isLegalMove(later, at(2, 2))).toBe(true);
    });

    it('keeps them from setting anything off, also with power-ups', () => {
      const rows = ['a1 .. ..', '.. b1 ..', '.. .. b1'];
      const saved: PowerUp[][] = [['grounded'], ['double', 'fuse']];
      const theirs = act(act(party(rows, { saved }), ground(1)), at(0, 1));
      expect(playAction(theirs, at(2, 2))).toBeNull();
      expect(getTargets(theirs, 'double')).toEqual([at(1, 1)]);
      expect(getTargets(theirs, 'fuse')).toEqual([]);
    });

    it('goes by how many balls a special cell needs right now', () => {
      const canAdd = (kind: SpecialKind | null) => {
        const state = party(['a1 .. ..', '.. b2 ..', '.. .. ..'], holding('grounded'));
        if (kind) getCell(state.board, at(1, 1))!.special = { kind, left: 3 };
        const theirs = act(act(state, ground(1)), at(0, 1));
        return theirs.currentPlayerId === 1 && isLegalMove(theirs, at(1, 1));
      };
      expect([null, 'sturdy', 'unstable'].map((kind) => canAdd(kind as SpecialKind | null))).toEqual([true, true, false]);
    });

    it('costs them their turn if every cell they have would explode', () => {
      const after = act(act(party(QUIET, holding('grounded')), ground(1)), at(1, 1));
      expect(after).toMatchObject({ currentPlayerId: 0, party: { missed: [1], grounded: [] } });
    });
  });

  it('Grounded needs an opponent with balls', () => {
    const state = party(['a1 b1 ..', '.. .. ..', '.. .. ..'], holding('grounded'), 3);
    const isValid = (playerId: number) => isValidUse(state, { use: 'grounded', playerId });
    expect([0, 1, 2, 9].map(isValid)).toEqual([false, true, false, false]);
  });

  describe('Skip', () => {
    const skip = (playerId: number) => ({ use: 'skip', playerId }) as const;

    it('makes an opponent miss their next turn, but not the one after', () => {
      const due = act(party(QUIET, holding('skip')), skip(1));
      expect(due).toMatchObject({ currentPlayerId: 0, party: { skipped: [null, 'due'] } });
      const again = act(due, at(0, 2));
      expect(again).toMatchObject({ currentPlayerId: 0, party: { skipped: [null, 'done'], missed: [1] } });
      // It counts as a turn without a reaction.
      expect(again.party!.quietTurns).toEqual([1, 1]);
      const theirs = act(again, at(2, 0));
      expect(theirs).toMatchObject({ currentPlayerId: 1, party: { skipped: [null, null], missed: [] } });
    });

    it('cannot be used on someone twice in a row', () => {
      const state = party(QUIET, { ...holding('skip', 'skip', 'skip'), stackSize: 3, usesPerTurn: 3 });
      const due = act(state, skip(1));
      expect(playAction(due, skip(1))).toBeNull();
      const done = act(due, at(0, 2));
      expect(playAction(done, skip(1))).toBeNull();
      const later = act(act(done, at(2, 0)), at(2, 2));
      expect(playAction(later, skip(1))).not.toBeNull();
    });

    it('only works on opponents with balls', () => {
      const state = party(['a1 b1 ..', '.. .. ..', '.. .. ..'], holding('skip'), 3);
      expect([0, 1, 2, 9].map((id) => isValidUse(state, skip(id)))).toEqual([false, true, false, false]);
      expect(aimAt(state, 'skip', at(1, 0))).toEqual(skip(1));
      expect(aimAt(state, 'skip', at(0, 0))).toBeNull();
    });

    it('can pass over several players in a row', () => {
      const state = party(['a1 b1 c1', '.. .. ..', '.. .. ..'], { ...holding('skip', 'skip'), usesPerTurn: 2 }, 3);
      const again = act(act(act(state, skip(1)), skip(2)), at(1, 1));
      expect(again).toMatchObject({ currentPlayerId: 0, party: { missed: [1, 2] } });
    });

    it('leaves nobody grounded for a turn that they miss', () => {
      const state = party(QUIET, { ...holding('skip', 'grounded', 'skip'), usesPerTurn: 3 });
      const grounded = { use: 'grounded', playerId: 1 } as const;
      expect(playAction(act(state, skip(1)), grounded)).toBeNull();
      const both = act(act(state, grounded), skip(1));
      expect(act(both, at(0, 2)).party).toMatchObject({ grounded: [], missed: [1] });
    });
  });

  it('Scatter drops three balls on empty cells, or as many as fit', () => {
    const { state, effect } = playAction(party(QUIET, holding('scatter')), { use: 'scatter' })!;
    expect(effect!.landed).toHaveLength(3);
    expect(countBalls(state.board, 0)).toBe(4);
    expect(countBalls(state.board, 1)).toBe(1);

    const full = party(['a1 a1 a1', 'a1 a1 a1', 'a1 .. b1'], holding('scatter'));
    expect(playAction(full, { use: 'scatter' })!.effect!.landed).toEqual([at(1, 2)]);
  });
});

describe('a Party game', () => {
  /** Every way the current player could use a power-up now. */
  function getUses(state: GameState): PowerUpUse[] {
    const cells = allPositions(state.board);
    const all = POWER_UPS.flatMap((use): PowerUpUse[] => {
      if (use === 'scatter') return [{ use }];
      if (isAimedAtPlayer(use)) return state.players.map(({ id }) => ({ use, playerId: id }));
      return cells.map((position) => ({ use, at: position }));
    });
    return all.filter((action) => canUsePowerUp(state, action.use) && isValidUse(state, action));
  }

  function freeze<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  }

  /** Plays random turns to the end, checking the rules on the way. Returns what was used. */
  function playRandomGame(shape: BoardShape, seed: number): Set<PowerUp> {
    const random = seededRandom(seed);
    const choose = <T>(options: readonly T[]) => options[Math.floor(random() * options.length)];
    const start = createGame(2 + (seed % 3), 0, 7, [], shape, { seed, zones: ZONE_CHOICES[seed % 5] });
    const used = new Set<PowerUp>();
    let state = freeze(start);

    for (let i = 0; state.phase === 'playing' && i < 3000; i++) {
      const offer = state.party!.offers[state.currentPlayerId];
      const uses = getUses(state);
      let action: Action = choose(getLegalMoves(state));
      if (offer && state.party!.saved[state.currentPlayerId].length < getRoom(state.party!)) {
        action = { pick: choose(offer) };
      } else if (uses.length > 0 && random() < 0.5) {
        action = choose(uses);
        used.add(action.use);
      }
      // Frozen, so changing an earlier state would throw.
      state = freeze(playAction(state, action)!.state);

      const { points, saved, offers } = state.party!;
      expect(Math.min(...points)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...saved.map((list) => list.length))).toBeLessThanOrEqual(getRoom(state.party!));
      expect(offers.map((o) => o !== null)).toEqual(points.map((p) => p >= BAR_SIZE));
      if (state.phase === 'playing') {
        expect(getLegalMoves(state).length).toBeGreaterThan(0);
        const isStable = allPositions(state.board).every(
          (p) => getCell(state.board, p)!.count < getCriticalMass(state.board, p),
        );
        expect(isStable).toBe(true);
      }
      expect(getCells(state.board).every((c) => (c.owner === null) === (c.count === 0))).toBe(true);
    }

    expect(state.phase).toBe('gameover');
    const replayed = state.actions.reduce(
      (current, { action }) => act(current, action),
      start,
    );
    expect(replayed).toEqual(state);
    const { action } = state.actions.at(-1)!;
    expect(act(undo(state), action)).toEqual(state);
    return used;
  }

  it.each(BOARD_SHAPES)('follows the rules and can be replayed on a %s board', (shape) => {
    const games = Array.from({ length: 20 }, (_, seed) => playRandomGame(shape, seed));
    const used = new Set(games.flatMap((game) => [...game]));
    expect([...used].sort()).toEqual([...POWER_UPS].sort());
  });

  it('has the same luck for the same seed only', () => {
    const scatter = (seed: number) => {
      const state = party(QUIET, { random: seed, ...holding('scatter') });
      return formatBoard(act(state, { use: 'scatter' }).board).join();
    };
    expect(scatter(1)).toBe(scatter(1));
    expect(new Set([1, 2, 3, 4, 5].map(scatter)).size).toBeGreaterThan(1);
  });

  it('is the only kind of game with power-ups', () => {
    const classic = createGame(2, 0, 5);
    expect(classic.party).toBeNull();
    expect(playAction(classic, { use: 'scatter' })).toBeNull();
    expect(playAction(classic, { pick: 'fuse' })).toBeNull();
    expect(act(classic, at(0, 0)).actions).toEqual([{ action: at(0, 0), moverId: 0 }]);
  });
});

describe('aiming', () => {
  const state = party(['a1 b1 ..', '.. .. ..', '.. .. b1']);

  it('finds the cells that each power-up can be pointed at', () => {
    expect(getTargets(state, 'fuse')).toEqual([at(0, 0)]);
    expect(getTargets(state, 'shield')).toEqual([at(0, 0)]);
    expect(getTargets(state, 'steal')).toEqual([at(1, 0)]);
    expect(getTargets(state, 'double')).toHaveLength(7);
    expect(getTargets(state, 'scatter')).toEqual([]);
  });

  it('grounds whoever owns the cell', () => {
    expect(aimAt(state, 'grounded', at(2, 2))).toEqual({ use: 'grounded', playerId: 1 });
    expect(aimAt(state, 'grounded', at(0, 0))).toBeNull();
    expect(aimAt(state, 'grounded', at(1, 1))).toBeNull();
  });

  it('knows when a power-up would be of no use', () => {
    expect(isUseful(state, 'steal')).toBe(true);
    expect(isUseful(party(QUIET), 'steal')).toBe(false);
    expect(isUseful(state, 'scatter')).toBe(true);
  });
});
