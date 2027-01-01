import { chooseMove, isThreatened, scoreFor } from './ai';
import { allPositions, getCell } from './board';
import { canUsePowerUp, playAction, playMove } from './engine';
import { MAX_SAVED } from './party';
import { isValidUse } from './powerUps';
import { POWER_UPS } from './types';
import type { Action, GameState, PowerUp, PowerUpUse } from './types';

/** How many ways to aim each power-up are looked at closely. */
const SHORTLIST = 3;

/**
 * What an AI player does next with its turn. In a Party game that can be picking or using
 * a power-up, after which it is still its turn.
 */
export function chooseAction(state: GameState, random: () => number = Math.random): Action | null {
  const { party, currentPlayerId } = state;
  if (!party || state.moverId !== currentPlayerId) return chooseMove(state, random);

  const offer = party.offers[currentPlayerId];
  if (offer && party.saved[currentPlayerId].length < MAX_SAVED) {
    return { pick: choosePick(state, offer, random) };
  }
  return chooseUse(state, random) ?? chooseMove(state, random);
}

/** Takes whichever power-up would help more now, even if it is too late to use it this turn. */
function choosePick(state: GameState, offer: readonly PowerUp[], random: () => number): PowerUp {
  const rated = offer.map((pick) => {
    const after = playAction(state, { pick })!.state;
    const picked = { ...after, party: { ...after.party!, hasUsedPowerUp: false } };
    const uses = shortlist(picked, pick, random);
    const values = uses.map((use) => foresee(tryUse(picked, use, random), random));
    return { pick, value: Math.max(-Infinity, ...values) };
  });
  return rated[1].value > rated[0].value ? rated[1].pick : rated[0].pick;
}

/** The best power-up to use now, or null if it is better to save them. */
function chooseUse(state: GameState, random: () => number): PowerUpUse | null {
  let best: PowerUpUse | null = null;
  let bestValue: number | null = null;
  for (const powerUp of POWER_UPS) {
    if (!canUsePowerUp(state, powerUp)) continue;
    for (const use of shortlist(state, powerUp, random)) {
      bestValue ??= foresee(state, random);
      const value = foresee(tryUse(state, use, random), random);
      if (value > bestValue) [best, bestValue] = [use, value];
    }
  }
  return best;
}

/** How good things look for the current player after their best ball and the reply to it. */
function foresee(state: GameState, random: () => number): number {
  const playerId = state.currentPlayerId;
  let after = state;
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
    const isInDanger = isThreatened(board, option.at, currentPlayerId);
    return getCell(board, option.at)!.count + (isInDanger ? 10 : 0) + random() * 0.5;
  }
}

/** Tries out a power-up with made-up luck, so that the AI cannot know what would really happen. */
function tryUse(state: GameState, use: PowerUpUse, random: () => number): GameState {
  const luck = Math.floor(random() * 2 ** 32);
  return playAction({ ...state, party: { ...state.party!, random: luck } }, use)!.state;
}
