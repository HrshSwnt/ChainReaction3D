import { addFeats, createFeats } from '../game/awards';
import type { Feats } from '../game/awards';
import { createTally, getLeaders } from '../game/score';
import type { Score, Scoring, Tally } from '../game/score';

/** With more than this, the scores of people who left are forgotten, oldest first. */
export const MAX_SCORES = 20;

/** Who a score belongs to: text for a person, such as their secret, or a number for an AI player. */
export type Owner = string | number;

/** Someone playing, or about to. */
export interface Entrant {
  owner: Owner;
  name: string;
}

export interface KeptScore extends Score {
  owner: Owner;
  /** Higher the later they last had the first turn. 0 if they never had it. */
  lastStart: number;
}

/** Everyone's points. Those who leave keep theirs, in case they come back. */
export class ScoreKeeper {
  constructor(private scores: KeptScore[] = []) {}

  /** Includes the owners' secrets, so this is only for whoever takes over the room. */
  get all(): readonly KeptScore[] {
    return this.scores;
  }

  /** Makes sure that everyone here has a score, and forgets those who left without any points. */
  setPresent(entrants: readonly Entrant[]) {
    for (const { owner, name } of entrants) {
      const score = this.find(owner);
      if (score) score.name = name;
      else this.scores.push(createScore(owner, name));
    }
    const isPresent = ({ owner }: KeptScore) => entrants.some((entrant) => entrant.owner === owner);
    this.scores = this.scores.filter((score) => isPresent(score) || hasPoints(score));
    while (this.scores.length > MAX_SCORES) {
      this.scores.splice(this.scores.findIndex((score) => !isPresent(score)), 1);
    }
  }

  /** The seat of whoever has waited longest for the first turn. */
  findFirst(entrants: readonly Entrant[]): number {
    const waits = entrants.map(({ owner }) => this.find(owner)?.lastStart ?? 0);
    return waits.indexOf(Math.min(...waits));
  }

  /** Gives that first turn to them, and returns their seat. */
  chooseFirst(entrants: readonly Entrant[]): number {
    const seat = this.findFirst(entrants);
    const score = this.find(entrants[seat].owner);
    if (score) score.lastStart = 1 + Math.max(...this.scores.map(({ lastStart }) => lastStart));
    return seat;
  }

  /** From now on, the first turn goes down the list from the top. */
  forgetStarts() {
    for (const score of this.scores) score.lastStart = 0;
  }

  /** Adds up a finished game, given by seat. */
  addGame(entrants: readonly Entrant[], tallies: readonly Tally[], feats: readonly Feats[]) {
    this.setPresent([...this.scores, ...entrants]);
    for (const score of this.scores) {
      const seat = entrants.findIndex(({ owner }) => owner === score.owner);
      score.game = seat === -1 ? null : tallies[seat];
      if (!score.game) continue;
      score.series = add(score.series, score.game);
      score.room = add(score.room, score.game);
      score.feats = addFeats(score.feats, feats[seat]);
    }
  }

  startSeries() {
    for (const score of this.scores) {
      score.series = createTally();
      score.feats = createFeats();
    }
  }

  awardTrophies(scoring: Scoring) {
    for (const score of getLeaders(this.scores, 'series', scoring)) score.trophies++;
  }

  clear() {
    this.scores = this.scores.map(({ owner, name, lastStart }) => ({
      ...createScore(owner, name),
      lastStart,
    }));
  }

  private find(owner: Owner): KeptScore | undefined {
    return this.scores.find((score) => score.owner === owner);
  }
}

function createScore(owner: Owner, name: string): KeptScore {
  return {
    owner,
    name,
    isAI: typeof owner === 'number',
    game: null,
    series: createTally(),
    room: createTally(),
    trophies: 0,
    feats: createFeats(),
    lastStart: 0,
  };
}

/** Whether there is anything to lose, or to show for the last game. */
function hasPoints({ room, trophies, game }: KeptScore): boolean {
  return room.points > 0 || trophies > 0 || game !== null;
}

function add(a: Tally, b: Tally): Tally {
  return { points: a.points + b.points, wins: a.wins + b.wins };
}
