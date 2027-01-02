import { GAME_MODES } from '../app/settings';
import type { GameOptions } from '../app/settings';
import { BOARD_SHAPES } from '../game/shapes';
import { ZONE_CHOICES } from '../game/types';
import type { Owner } from './scoreKeeper';
import { pickSize } from './surprise';
import type { Setup } from './surprise';

/** How long people in a room have to vote, unless all of them are done sooner. */
export const VOTE_MS = 15_000;
/** How long the host then has to turn the result down. */
export const CONFIRM_MS = 5_000;
export const CHOICE_COUNT = 3;

/** A game that people can vote for. */
export interface Choice extends Setup, Pick<GameOptions, 'hasCrates' | 'zones' | 'hasSpecialCells'> {}

/** A vote on the next game in a room, as everyone sees it. */
export interface Vote {
  /** Tells apart votes in the same room. */
  id: number;
  choices: Choice[];
  /** The seats of everyone who voted for each of them. */
  votes: number[][];
  /** Index of the choice that was picked, or null while people can still vote. */
  winner: number | null;
  /** Until the voting ends, or until the next game starts once it has. */
  msLeft: number;
}

/**
 * Comes up with games to vote on. They are all on different shapes, which prefer what has come up
 * least, and there is at least one in each mode.
 */
export function drawChoices(
  past: readonly Setup[],
  current: Choice,
  playerCount: number,
  random: () => number = Math.random,
): Choice[] {
  const pick = <T>(options: readonly T[]): T => options[Math.floor(random() * options.length)];
  const shuffle = <T>(items: readonly T[]): T[] =>
    items
      .map((item) => ({ item, rank: random() }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ item }) => item);

  const countOf = (shape: string) => past.filter(({ boardShape }) => boardShape === shape).length;
  const shapes = shuffle(BOARD_SHAPES.filter((shape) => shape !== current.boardShape))
    .sort((a, b) => countOf(a) - countOf(b))
    .slice(0, CHOICE_COUNT);
  const modes = shuffle([...GAME_MODES, pick(GAME_MODES)]);
  return shapes.map((boardShape, i) => {
    const mode = modes[i];
    const boardSize = pickSize(past, boardShape, playerCount, random);
    // Whatever the host chose for Party games stays as it is for the next one.
    const { hasCrates, zones, hasSpecialCells } = current;
    if (mode === 'classic') return { mode, boardSize, boardShape, hasCrates, zones, hasSpecialCells };
    return {
      ...{ mode, boardSize, boardShape },
      hasCrates: random() < 0.5,
      zones: pick(ZONE_CHOICES),
      hasSpecialCells: random() < 0.5,
    };
  });
}

/** The choices with the most votes, which are all of them if nobody voted. */
export function findLeaders(votes: readonly (readonly unknown[])[]): number[] {
  const most = Math.max(...votes.map(({ length }) => length));
  return votes.flatMap(({ length }, i) => (length === most ? [i] : []));
}

/** Collects the votes of a room, and keeps track of the time. */
export class Ballot {
  winner: number | null = null;
  private readonly votes = new Map<Owner, number>();
  private timer: ReturnType<typeof setTimeout>;
  private endsAt: number;

  constructor(
    readonly id: number,
    readonly choices: Choice[],
    private readonly events: {
      /** The voting is over, and the host can turn the result down. */
      onDecided(): void;
      /** The host let that time pass. */
      onApproved(): void;
    },
    private readonly random: () => number = Math.random,
  ) {
    this.endsAt = Date.now() + VOTE_MS;
    this.timer = setTimeout(() => this.decide(), VOTE_MS);
  }

  get msLeft(): number {
    return Math.max(0, this.endsAt - Date.now());
  }

  hasVoted(owner: Owner): boolean {
    return this.votes.has(owner);
  }

  /** People can change their mind until the voting ends. Returns whether anything changed. */
  cast(owner: Owner, choice: number): boolean {
    if (this.winner !== null || !this.choices[choice] || this.votes.get(owner) === choice) return false;
    this.votes.set(owner, choice);
    return true;
  }

  /** The vote of someone who is gone does not count. */
  withdraw(owner: Owner) {
    if (this.winner === null) this.votes.delete(owner);
  }

  /** The seats of everyone who voted for each choice, given who has which seat. */
  countVotes(owners: readonly Owner[]): number[][] {
    return this.choices.map((_, choice) =>
      owners.flatMap((owner, seat) => (this.votes.get(owner) === choice ? [seat] : [])),
    );
  }

  /** Picks the choice with the most votes. Luck decides between several. */
  decide() {
    if (this.winner !== null) return;
    const votes = [...this.votes.values()];
    const leaders = findLeaders(this.choices.map((_, i) => votes.filter((choice) => choice === i)));
    this.winner = leaders[Math.floor(this.random() * leaders.length)];
    clearTimeout(this.timer);
    this.endsAt = Date.now() + CONFIRM_MS;
    this.timer = setTimeout(() => this.events.onApproved(), CONFIRM_MS);
    this.events.onDecided();
  }

  stop() {
    clearTimeout(this.timer);
  }
}
