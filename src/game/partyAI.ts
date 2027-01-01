import { PARTY_VALUES, chooseMove, evaluateParty, isThreatened, scoreFor } from './ai';
import { allPositions, getCell } from './board';
import { SKILLS, notice } from './difficulty';
import type { Difficulty } from './difficulty';
import { canUsePowerUp, getLegalMoves, playAction, playMove } from './engine';
import { MAX_SAVED, withoutSurprises } from './party';
import { isValidUse } from './powerUps';
import { searchMove } from './search';
import type { SearchLimits } from './search';
import { POWER_UPS } from './types';
import type { Action, GameState, Position, PowerUp, PowerUpUse } from './types';

/** How many ways to aim each power-up are looked at closely. */
const SHORTLIST = 3;
/** How closely AI players that look ahead check what each way of using a power-up leads to. */
const USE_SEARCH: SearchLimits = { turns: 3, effort: 40_000 };
/** They know how to make more of a power-up, so they wait for a better moment. */
const AHEAD_VALUES = { ...PARTY_VALUES, savedPowerUp: 25 };

/**
 * What an AI player does next with its turn. In a Party game that can be picking or using
 * a power-up, after which it is still its turn.
 */
export function chooseAction(
  state: GameState,
  random: () => number = Math.random,
  difficulty: Difficulty = 'medium',
): Action | null {
  const { party, currentPlayerId } = state;
  if (!party || state.moverId !== currentPlayerId) return chooseBall(state, random, difficulty);

  const { attention, search } = SKILLS[difficulty];
  const limits = search && USE_SEARCH;
  const offer = party.offers[currentPlayerId];
  if (offer && party.saved[currentPlayerId].length < MAX_SAVED) {
    const [noticed = offer[0], other] = notice([...offer], attention, random);
    return { pick: other ? choosePick(state, offer, random, limits) : noticed };
  }
  return chooseUse(state, random, attention, limits) ?? chooseBall(state, random, difficulty);
}

function chooseBall(
  state: GameState,
  random: () => number,
  difficulty: Difficulty,
): Position | null {
  const { attention, search } = SKILLS[difficulty];
  // The search is about winning. Moving for someone else is about making them lose.
  if (search && state.moverId === state.currentPlayerId) {
    return searchBall(state, search, random)?.position ?? null;
  }
  if (attention === 1) return chooseMove(state, random);
  const moves = getLegalMoves(state);
  const noticed = notice(moves, attention, random);
  const anyMove = moves[Math.floor(random() * moves.length)];
  return chooseMove(state, random, state.moverId, noticed.length ? noticed : [anyMove]);
}

function searchBall(state: GameState, limits: SearchLimits, random: () => number) {
  const getBonus = (position: Position) =>
    state.party
      ? evaluateParty(playMove(state, position)!.state, state.currentPlayerId, AHEAD_VALUES)
      : 0;
  return searchMove(state, limits, random, getBonus);
}

/** Takes whichever power-up would help more now, even if it is too late to use it this turn. */
function choosePick(
  state: GameState,
  offer: readonly PowerUp[],
  random: () => number,
  limits: SearchLimits | null,
): PowerUp {
  const playerId = state.currentPlayerId;
  const rated = offer.map((pick) => {
    const after = playAction(state, { pick })!.state;
    const picked = { ...after, party: { ...after.party!, hasUsedPowerUp: false } };
    const uses = shortlist(picked, pick, random);
    const values = uses.map((use) => foresee(tryUse(picked, use, random), playerId, random, limits));
    return { pick, value: Math.max(-Infinity, ...values) };
  });
  return rated[1].value > rated[0].value ? rated[1].pick : rated[0].pick;
}

/** The best power-up to use now, or null if it is better to save them. */
function chooseUse(
  state: GameState,
  random: () => number,
  attention: number,
  limits: SearchLimits | null,
): PowerUpUse | null {
  const playerId = state.currentPlayerId;
  let best: PowerUpUse | null = null;
  let bestValue: number | null = null;
  for (const powerUp of POWER_UPS) {
    if (!canUsePowerUp(state, powerUp)) continue;
    for (const use of notice(shortlist(state, powerUp, random), attention, random)) {
      bestValue ??= foresee(state, playerId, random, limits);
      const value = foresee(tryUse(state, use, random), playerId, random, limits);
      if (value > bestValue) [best, bestValue] = [use, value];
    }
  }
  return best;
}

/**
 * How good things look for a player after their best ball and the reply to it. With `limits`,
 * that is the worst reply there is, rather than the likeliest.
 */
function foresee(
  state: GameState,
  playerId: number,
  random: () => number,
  limits: SearchLimits | null,
): number {
  // A power-up can leave them without a move, which ends the turn.
  if (state.currentPlayerId !== playerId) return scoreFor(state, playerId);
  if (limits && state.phase === 'playing') return searchBall(state, limits, random)!.score;
  let after = withoutSurprises(state);
  for (let i = 0; i < 2 && after.phase === 'playing'; i++) {
    after = playMove(after, chooseMove(after, random)!)!.state;
  }
  return scoreFor(after, playerId);
}

/** The most promising ways to aim a power-up, judged without looking ahead. */
function shortlist(state: GameState, use: PowerUp, random: () => number): PowerUpUse[] {
  const { board, players, currentPlayerId } = state;
  let options: PowerUpUse[];
  if (use === 'scatter') options = [{ use }];
  else if (use === 'grounded') {
    // Whoever is next is the biggest danger.
    const inOrder = players.map((_, i) => (currentPlayerId + 1 + i) % players.length);
    options = inOrder.map((playerId) => ({ use, playerId }));
  } else options = allPositions(board).map((at) => ({ use, at }));

  const valid = options.filter((option) => isValidUse(state, option));
  if (use === 'scatter') return valid;
  if (use === 'grounded') return valid.slice(0, 1);
  const rated = valid.map((option) => ({ option, value: rate(option) }));
  rated.sort((a, b) => b.value - a.value);
  return rated.slice(0, SHORTLIST).map(({ option }) => option);

  function rate(option: PowerUpUse): number {
    if (option.use !== 'shield') {
      return scoreFor(tryUse(state, option, random), currentPlayerId) + random() * 0.5;
    }
    const isInDanger = isThreatened(state, option.at, currentPlayerId);
    return getCell(board, option.at)!.count + (isInDanger ? 10 : 0) + random() * 0.5;
  }
}

/** Tries out a power-up with made-up luck, so that the AI cannot know what would really happen. */
function tryUse(state: GameState, use: PowerUpUse, random: () => number): GameState {
  const luck = Math.floor(random() * 2 ** 32);
  const { party } = withoutSurprises(state);
  return playAction({ ...state, party: { ...party!, random: luck } }, use)!.state;
}
