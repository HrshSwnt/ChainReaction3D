import { ALL_DOOMED } from './ai';
import { allPositions, getCell, getCriticalMass, getNeighbors } from './board';
import { getLegalMoves, hasMoved } from './engine';
import { countTurns } from './party';
import type { GameState, Position } from './types';
import { isClosedIn, isInArea, isWallIn } from './zones';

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
  /** How many balls make it explode. */
  masses: Int8Array;
  /** What the number over a special cell is at. 0 for normal cells. */
  specialsLeft: Uint8Array;
  /** Per player. */
  balls: Int32Array;
  hasMoved: Uint8Array;
}

/** Whose turn it is at some point ahead. */
interface Turn {
  playerId: number;
  round: number;
  /** How many more turns the round takes. */
  turnsLeft: number;
  /** Whether everyone who moved so far did so for the first time since the start. */
  isFirstRound: boolean;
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
 * It knows about shields, grounded players, special cells and the zone on the board, but not about
 * the luck in a Party game.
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
  const isBlock = cells.map((position) => getCell(board, position)!.special?.kind === 'block');
  const shieldedBy = new Int8Array(cells.length).fill(NOBODY);
  for (const shield of party?.shields ?? []) shieldedBy[indexOf(shield)] = shield.playerId;
  const zone = party?.zone ?? null;
  const inZone = cells.map((position) => zone !== null && isInArea(zone, position));

  const { round, turnsLeft } = party ?? { round: 0, turnsLeft: playerCount };
  const start: Turn = { playerId: you, round, turnsLeft, isFirstRound: true };
  /** One board per turn ahead, used over and over. */
  const nodes = Array.from({ length: turns + 1 }, () => createNode(cells.length, playerCount));
  /** Cells about to explode at the same moment, and the ones that a ball has reached since. */
  const full: number[] = [];
  const touched = new Set<number>();
  /** Balls each player has outside a wall, while there is one. */
  const outside = new Int32Array(playerCount);
  let effortLeft = effort;

  cells.forEach((position, i) => {
    const { owner, count, special } = getCell(board, position)!;
    nodes[0].owners[i] = owner ?? NOBODY;
    nodes[0].counts[i] = count;
    nodes[0].masses[i] = getCriticalMass(board, position);
    nodes[0].specialsLeft[i] = special?.left ?? 0;
    if (owner !== null) nodes[0].balls[owner] += count;
  });
  state.players.forEach(({ id }) => (nodes[0].hasMoved[id] = hasMoved(state, id) ? 1 : 0));

  const moves = getLegalMoves(state).map((position) => {
    const at = indexOf(position);
    play(0, at, start);
    const bonus = getBonus(position) + random() * 0.5;
    return { at, position, bonus, score: rate(nodes[1], you, NOBODY, start.round) + bonus };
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
      play(0, move.at, start);
      const next = passTurn(nodes[1], start);
      const value = judge(1, next, depth - 1, highest - move.bonus, Infinity);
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

  /** What the board after `turn` turns is worth, with `depth` turns left to try. */
  function judge(turn: number, next: Turn, depth: number, low: number, high: number): number {
    const node = nodes[turn];
    // Sooner is better for a win, and later for a loss.
    if (!isAlive(node, you)) return turn - WIN;
    if (getNext(node, you) === you) return WIN - turn;
    if (depth === 0) return rate(node, you, next.playerId, next.round);
    return lookAhead(turn, next, depth, low, high);
  }

  /** The same while the game goes on. Stops once `low` or `high` is clearly out of reach. */
  function lookAhead(turn: number, now: Turn, depth: number, low: number, high: number): number {
    const isYou = now.playerId === you;
    let value = isYou ? -Infinity : Infinity;
    for (const at of listMoves(turn, now, depth)) {
      if (effortLeft <= 0) break;
      play(turn, at, now);
      const result = judge(turn + 1, passTurn(nodes[turn + 1], now), depth - 1, low, high);
      if (isYou) low = Math.max(low, (value = Math.max(value, result)));
      else high = Math.min(high, (value = Math.min(value, result)));
      if (low >= high) break;
    }
    // Without any effort left, nothing was tried.
    return Number.isFinite(value) ? value : rate(nodes[turn], you, now.playerId, now.round);
  }

  /** A player's moves, the most promising first so that the rest can often be left out. */
  function listMoves(turn: number, now: Turn, depth: number): number[] {
    const { counts, masses } = nodes[turn];
    const canPlace = getPlacementRule(nodes[turn], now);
    const options: number[] = [];
    const quiet: number[] = [];
    for (let at = 0; at < cells.length; at++) {
      if (canPlace(at)) (counts[at] >= masses[at] - 1 ? options : quiet).push(at);
    }
    options.push(...quiet);
    // At the end, trying a move out costs no more than sorting it.
    if (depth === 1) return options;

    const scores = new Map<number, number>();
    for (const at of options) {
      play(turn, at, now);
      scores.set(at, rate(nodes[turn + 1], now.playerId, NOBODY, now.round));
    }
    return options.sort((a, b) => scores.get(b)! - scores.get(a)!);
  }

  function getPlacementRule({ owners, specialsLeft }: Node, { playerId, round, isFirstRound }: Turn) {
    const isGrounded = isFirstRound && party?.grounded.includes(playerId);
    const isClosed = isClosedIn(zone, round);
    return (at: number) =>
      (owners[at] === playerId || (owners[at] === NOBODY && !isGrounded)) &&
      !(isBlock[at] && specialsLeft[at] > 0) &&
      !(isClosed && inZone[at]);
  }

  /**
   * Finds who is next, and brings `node` up to date with any new round. Like in the game, whoever
   * has no move misses their turn.
   */
  function passTurn(node: Node, { playerId, round, turnsLeft, isFirstRound }: Turn): Turn {
    for (;;) {
      const nextId = getNext(node, playerId);
      const last = round;
      ({ round, turnsLeft } = countTurns({ round, turnsLeft }, playerId, nextId, playerCount));
      if (round > last && zone?.kind === 'clear' && round === zone.closesAt) clearZone(node);
      isFirstRound &&= nextId !== you;
      playerId = nextId;
      const next = { playerId, round, turnsLeft, isFirstRound };
      if (!party || getNext(node, playerId) === playerId) return next;
      if (!isAlive(node, playerId)) continue;
      const canPlace = getPlacementRule(node, next);
      for (let at = 0; at < cells.length; at++) if (canPlace(at)) return next;
    }
  }

  function clearZone({ owners, counts, balls, masses, specialsLeft }: Node) {
    if (owners.every((owner, at) => owner === NOBODY || inZone[at])) return;
    for (let at = 0; at < cells.length; at++) {
      if (!inZone[at]) continue;
      specialsLeft[at] = 0;
      masses[at] = neighbors[at].length;
      if (owners[at] === NOBODY) continue;
      balls[owners[at]] -= counts[at];
      owners[at] = NOBODY;
      counts[at] = 0;
    }
  }

  /** Places a ball on the board after `turn` turns, and writes the result to the next one. */
  function play(turn: number, at: number, { playerId, round, isFirstRound }: Turn) {
    const next = nodes[turn + 1];
    copyNode(nodes[turn], next);
    const { owners, counts, masses, balls } = next;
    next.hasMoved[playerId] = 1;
    owners[at] = playerId;
    counts[at]++;
    balls[playerId]++;
    effortLeft--;

    full.length = 0;
    if (counts[at] < masses[at]) return;
    full.push(at);
    const isWall = isWallIn(zone, round);
    if (isWall) countOutside(next);
    // What is left to capture. Anyone with nothing outside a wall cannot be knocked out.
    let others = 0;
    for (let id = 0; id < playerCount; id++) {
      if (id !== playerId) others += (isWall && outside[id]) || balls[id];
    }
    while (full.length > 0 && others > 0) {
      touched.clear();
      for (const from of full) {
        effortLeft--;
        const sent = neighbors[from].length;
        // An unstable cell makes up for the ball it is short of.
        const created = Math.max(0, sent - counts[from]);
        balls[playerId] += created;
        counts[from] += created - sent;
        if (counts[from] === 0) owners[from] = NOBODY;
        wearDown(next, from);
        touched.add(from);
      }
      for (const from of full) {
        for (const to of neighbors[from]) {
          const owner = owners[to];
          const isStopped = isWall && inZone[to];
          const isBlocked = isBlock[to] && next.specialsLeft[to] > 0;
          const isRepelled =
            isFirstRound && owner !== playerId && owner !== NOBODY && isShielded(to, owner, playerId);
          if (isStopped || isBlocked || isRepelled) {
            balls[playerId]--;
            if (isBlocked && !isStopped) wearDown(next, to);
            continue;
          }
          if (owner !== playerId) {
            if (owner !== NOBODY) {
              balls[owner] -= counts[to];
              balls[playerId] += counts[to];
              others -= counts[to];
            }
            owners[to] = playerId;
          }
          counts[to]++;
          touched.add(to);
        }
      }
      full.length = 0;
      for (const cell of touched) if (counts[cell] >= masses[cell]) full.push(cell);
    }
    if (isWall && zone.kind === 'freeze') takeFrozenBalls(next, playerId);
  }

  function wearDown({ masses, specialsLeft }: Node, at: number) {
    if (specialsLeft[at] > 0 && --specialsLeft[at] === 0) masses[at] = neighbors[at].length;
  }

  function countOutside({ owners, counts }: Node) {
    outside.fill(0);
    for (let at = 0; at < cells.length; at++) {
      if (owners[at] !== NOBODY && !inZone[at]) outside[owners[at]] += counts[at];
    }
  }

  /** Needs `outside` to be what it was before the move. */
  function takeFrozenBalls(node: Node, playerId: number) {
    const { owners, counts, balls } = node;
    const isBeaten = Array.from(outside, (count, id) => id !== playerId && count > 0);
    countOutside(node);
    for (let at = 0; at < cells.length; at++) {
      const owner = owners[at];
      if (owner === NOBODY || !inZone[at] || !isBeaten[owner] || outside[owner] > 0) continue;
      balls[owner] -= counts[at];
      balls[playerId] += counts[at];
      owners[at] = playerId;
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
  function rate(node: Node, playerId: number, nextId: number, round: number): number {
    if (!isAlive(node, playerId)) return -WIN;
    if (getNext(node, playerId) === playerId) return WIN;
    const { owners, counts, masses } = node;
    const isWall = isWallIn(zone, round);
    const isClearing = zone?.kind === 'clear' && round < zone.closesAt;
    let isAllDoomed = isClearing;
    let score = 0;
    for (let at = 0; at < cells.length; at++) {
      const owner = owners[at];
      if (owner === NOBODY || (isClearing && inZone[at])) continue;
      if (owner !== playerId) {
        score -= counts[at];
        continue;
      }
      isAllDoomed = false;
      score += counts[at];
      let threats = 0;
      if (nextId !== playerId && !(isWall && inZone[at])) {
        for (const from of neighbors[at]) {
          const other = owners[from];
          if (isWall && inZone[from]) continue;
          if (other !== playerId && other !== NOBODY && counts[from] >= masses[from] - 1) threats++;
        }
      }
      if (threats > 0) score -= threats * (5 - masses[at]);
      else score += 4 - masses[at] + (counts[at] >= masses[at] - 1 ? 2 : 0);
    }
    return isAllDoomed ? score - ALL_DOOMED : score;
  }
}

function createNode(cellCount: number, playerCount: number): Node {
  return {
    owners: new Int8Array(cellCount),
    counts: new Uint8Array(cellCount),
    masses: new Int8Array(cellCount),
    specialsLeft: new Uint8Array(cellCount),
    balls: new Int32Array(playerCount),
    hasMoved: new Uint8Array(playerCount),
  };
}

function copyNode(from: Node, to: Node) {
  to.owners.set(from.owners);
  to.counts.set(from.counts);
  to.masses.set(from.masses);
  to.specialsLeft.set(from.specialsLeft);
  to.balls.set(from.balls);
  to.hasMoved.set(from.hasMoved);
}
