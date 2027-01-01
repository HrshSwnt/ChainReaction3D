import { allPositions, getCell, getNeighbors } from './board';
import { getLegalMoves, hasMoved } from './engine';
import type { GameState, Position } from './types';

/** Beyond any score, including what a caller adds to one. */
const WIN = 1e6;
const NOBODY = -1;

export interface SearchLimits {
  /** How many turns to look ahead, counting everyone's. */
  turns: number;
  /** How many balls and explosions to try out before settling for the best move so far. */
  effort: number;
}

/** The board boiled down to numbers, because the search goes through many thousands of them. */
interface Node {
  /** Per cell. */
  owners: Int8Array;
  counts: Uint8Array;
  /** Per player. */
  balls: Int32Array;
  hasMoved: Uint8Array;
}

export interface RatedMove {
  position: Position;
  /** What the board is worth after it and the best replies, including any bonus. */
  score: number;
}

/**
 * Finds the current player's best move by trying out every move, every answer to it and so
 * on, assuming that everyone else plays against them. Returns null if they cannot move.
 *
 * It knows about shields and grounded players, but not about the luck in a Party game.
 * `getBonus` is for anything else that makes a move worth more.
 */
export function searchMove(
  state: GameState,
  { turns, effort }: SearchLimits,
  random: () => number = Math.random,
  getBonus: (position: Position) => number = () => 0,
): RatedMove | null {
  const { board, party } = state;
  const you = state.currentPlayerId;
  const playerCount = state.players.length;
  const cells = allPositions(board);
  const toKey = ({ x, y }: Position) => y * board.size + x;
  const indexes = new Map(cells.map((position, i) => [toKey(position), i]));
  const indexOf = (position: Position) => indexes.get(toKey(position))!;
  const neighbors = cells.map((position) => getNeighbors(board, position).map(indexOf));
  const masses = neighbors.map((list) => list.length);
  const shieldedBy = new Int8Array(cells.length).fill(NOBODY);
  for (const shield of party?.shields ?? []) shieldedBy[indexOf(shield)] = shield.playerId;

  /** One board per turn ahead, used over and over. */
  const nodes = Array.from({ length: turns + 1 }, () => createNode(cells.length, playerCount));
  /** Cells waiting to explode. Each is added once for every time it fills up. */
  const full: number[] = [];
  let effortLeft = effort;

  cells.forEach((position, i) => {
    const { owner, count } = getCell(board, position)!;
    nodes[0].owners[i] = owner ?? NOBODY;
    nodes[0].counts[i] = count;
    if (owner !== null) nodes[0].balls[owner] += count;
  });
  state.players.forEach(({ id }) => (nodes[0].hasMoved[id] = hasMoved(state, id) ? 1 : 0));

  const moves = getLegalMoves(state).map((position) => {
    const at = indexOf(position);
    play(0, at, you, true);
    const bonus = getBonus(position) + random() * 0.5;
    return { at, position, bonus, score: rate(nodes[1], you, NOBODY) + bonus };
  });
  const sortMoves = () => moves.sort((a, b) => b.score - a.score);
  sortMoves();
  if (moves.length < 2) return moves[0] ?? null;

  let best = moves[0];
  const aliveCount = state.players.filter(({ id }) => isAlive(nodes[0], id)).length;
  // One-on-one, it is misleading to stop before the other player has answered.
  const step = aliveCount === 2 ? 2 : 1;
  for (let depth = 2; depth <= turns && Math.abs(best.score) < WIN / 2; depth += step) {
    let highest = -Infinity;
    for (const move of moves) {
      play(0, move.at, you, true);
      const nextId = getNext(nodes[1], you);
      const value = lookAhead(1, nextId, depth - 1, highest - move.bonus, Infinity, nextId !== you);
      // What was not finished says nothing. The best so far is still the best.
      if (effortLeft <= 0) return best;
      move.score = value + move.bonus;
      if (move.score > highest) {
        highest = move.score;
        best = move;
      }
    }
    sortMoves();
  }
  return best;

  /**
   * What the board after `turn` turns is worth, with `playerId` to move and `depth` turns
   * left to try. Stops as soon as it is clear that `low` or `high` is out of reach.
   */
  function lookAhead(
    turn: number,
    playerId: number,
    depth: number,
    low: number,
    high: number,
    isFirstRound: boolean,
  ): number {
    const isYou = playerId === you;
    const next = nodes[turn + 1];
    let value = isYou ? -Infinity : Infinity;
    for (const at of listMoves(turn, playerId, depth, isFirstRound)) {
      if (effortLeft <= 0) break;
      play(turn, at, playerId, isFirstRound);
      const nextId = getNext(next, playerId);
      let result: number;
      // Sooner is better for a win, and later for a loss.
      if (nextId === playerId) result = isYou ? WIN - turn : turn - WIN;
      else if (!isAlive(next, you)) result = turn - WIN;
      else if (depth === 1) result = rate(next, you, nextId);
      else {
        const isSameRound = isFirstRound && nextId !== you;
        result = lookAhead(turn + 1, nextId, depth - 1, low, high, isSameRound);
      }
      if (isYou) low = Math.max(low, (value = Math.max(value, result)));
      else high = Math.min(high, (value = Math.min(value, result)));
      if (low >= high) break;
    }
    // Someone grounded without any cells has no move, which rarely matters.
    return Number.isFinite(value) ? value : rate(nodes[turn], you, playerId);
  }

  /** A player's moves, the most promising first so that the rest can often be left out. */
  function listMoves(turn: number, playerId: number, depth: number, isFirstRound: boolean) {
    const { owners, counts } = nodes[turn];
    const isGrounded = isFirstRound && party?.grounded.includes(playerId);
    const options: number[] = [];
    const quiet: number[] = [];
    for (let at = 0; at < cells.length; at++) {
      if (owners[at] !== playerId && (owners[at] !== NOBODY || isGrounded)) continue;
      (counts[at] === masses[at] - 1 ? options : quiet).push(at);
    }
    options.push(...quiet);
    // At the end, trying a move out costs no more than sorting it.
    if (depth === 1) return options;

    const scores = new Map<number, number>();
    for (const at of options) {
      play(turn, at, playerId, isFirstRound);
      scores.set(at, rate(nodes[turn + 1], playerId, NOBODY));
    }
    return options.sort((a, b) => scores.get(b)! - scores.get(a)!);
  }

  /** Places a ball on the board after `turn` turns, and writes the result to the next one. */
  function play(turn: number, at: number, playerId: number, isFirstRound: boolean) {
    const next = nodes[turn + 1];
    copyNode(nodes[turn], next);
    const { owners, counts, balls } = next;
    next.hasMoved[playerId] = 1;
    owners[at] = playerId;
    counts[at]++;
    balls[playerId]++;
    effortLeft--;

    let others = 0;
    for (let id = 0; id < playerCount; id++) if (id !== playerId) others += balls[id];
    full.length = 0;
    if (counts[at] >= masses[at]) full.push(at);
    while (full.length > 0 && others > 0) {
      const from = full.pop()!;
      effortLeft--;
      counts[from] -= masses[from];
      if (counts[from] === 0) owners[from] = NOBODY;
      for (const to of neighbors[from]) {
        const owner = owners[to];
        if (owner !== playerId) {
          if (isFirstRound && owner !== NOBODY && isShielded(to, owner, playerId)) {
            balls[playerId]--;
            continue;
          }
          if (owner !== NOBODY) {
            balls[owner] -= counts[to];
            balls[playerId] += counts[to];
            others -= counts[to];
          }
          owners[to] = playerId;
        }
        counts[to]++;
        if (counts[to] % masses[to] === 0) full.push(to);
      }
    }
  }

  /** In the first round, whether a shield is still up. It ends when its owner's turn starts. */
  function isShielded(at: number, owner: number, playerId: number): boolean {
    const turnsUntil = (id: number) => (id - you + playerCount) % playerCount;
    return shieldedBy[at] === owner && (owner === you || turnsUntil(owner) > turnsUntil(playerId));
  }

  function isAlive({ hasMoved, balls }: Node, playerId: number): boolean {
    return hasMoved[playerId] === 0 || balls[playerId] > 0;
  }

  /** Whoever is next, which is the same player again once nobody else is left. */
  function getNext(node: Node, playerId: number): number {
    let id = playerId;
    do id = (id + 1) % playerCount;
    while (id !== playerId && !isAlive(node, id));
    return id;
  }

  /**
   * The same as `evaluateBoard`, except that cells cannot be in danger if it is their
   * owner's turn, `nextId`.
   */
  function rate(node: Node, playerId: number, nextId: number): number {
    if (!isAlive(node, playerId)) return -WIN;
    if (getNext(node, playerId) === playerId) return WIN;
    const { owners, counts } = node;
    let score = 0;
    for (let at = 0; at < cells.length; at++) {
      const owner = owners[at];
      if (owner === NOBODY) continue;
      if (owner !== playerId) {
        score -= counts[at];
        continue;
      }
      score += counts[at];
      let threats = 0;
      if (nextId !== playerId) {
        for (const from of neighbors[at]) {
          const other = owners[from];
          if (other !== playerId && other !== NOBODY && counts[from] === masses[from] - 1) threats++;
        }
      }
      if (threats > 0) score -= threats * (5 - masses[at]);
      else score += 4 - masses[at] + (counts[at] === masses[at] - 1 ? 2 : 0);
    }
    return score;
  }
}

function createNode(cellCount: number, playerCount: number): Node {
  return {
    owners: new Int8Array(cellCount),
    counts: new Uint8Array(cellCount),
    balls: new Int32Array(playerCount),
    hasMoved: new Uint8Array(playerCount),
  };
}

function copyNode(from: Node, to: Node) {
  to.owners.set(from.owners);
  to.counts.set(from.counts);
  to.balls.set(from.balls);
  to.hasMoved.set(from.hasMoved);
}
