import type { GameOptions } from '../app/settings';
import { findFeats } from '../game/awards';
import { scoreGame } from '../game/score';
import type { Score, Scoring } from '../game/score';
import type { Action, GameState } from '../game/types';
import { ScoreKeeper } from './scoreKeeper';
import type { Entrant, KeptScore } from './scoreKeeper';
import { pickSurprise } from './surprise';
import type { Setup } from './surprise';
import { drawChoices } from './vote';
import type { Choice, Vote } from './vote';

/** Between the games of a series. */
export const BREAK_MS = 10_000;

/** Several games back to back, for one of `SERIES_LENGTHS` above 1. */
export interface Series {
  length: number;
  /** How many of the games are finished. */
  played: number;
}

/** The time between two games of a series. */
export interface Break {
  /** Until the next game starts, or null while the host is holding the series. */
  msLeft: number | null;
  /** The seats of the people in a room who do not need the rest of it. */
  ready: number[];
}

export interface SeatScore extends Score {
  /** Where they sit in the next game, or null if they are not in it. */
  seat: number | null;
}

/** What is going to be played and how everyone is doing, on one device or in a room. */
export interface Match extends GameOptions {
  /** The seat of the person using this device, or null when several people share it. */
  you: number | null;
  /** The seat of whoever goes first in the next game. */
  first: number;
  /** Whether a game is under way. */
  inGame: boolean;
  /** Everyone in the next game, and those who are not but have points. */
  scores: SeatScore[];
  /** The one being played, or the last one if that was the latest thing to happen. */
  series: Series | null;
  /** Null unless a series is about to go on. */
  break: Break | null;
  /** The vote on the next game in a room, if there is one right now. */
  vote: Vote | null;
}

/** Everything needed to carry on elsewhere. Includes the owners' secrets. */
export interface SavedContest {
  scores: KeptScore[];
  series: Series | null;
  /** What the games of the series were played on so far. */
  past: Setup[];
}

export function isSeriesOn({ series }: { series: Series | null }): boolean {
  return series !== null && series.played < series.length;
}

/**
 * The seats that get hints in the next game, or null if everyone does. The same while that game
 * goes on. In a series, its own score decides who is behind, so nobody is at the start of one.
 */
export function findHintSeats({
  hintsFor,
  scoring,
  gameCount,
  scores,
  series,
}: Pick<Match, 'hintsFor' | 'scoring' | 'gameCount' | 'scores' | 'series'>): number[] | null {
  if (hintsFor === 'all') return null;
  const isOn = isSeriesOn({ series });
  if (!isOn && gameCount > 1) return [];
  const players = listPlayers(scores, isOn ? 'series' : 'room', scoring);
  const best = Math.max(...players.map(({ count }) => count));
  return players.filter(({ count }) => count < best).map(({ seat }) => seat);
}

/**
 * The seats of whoever is last in the series, in order, who get help in a Party game that allows
 * it. That is nobody while everyone has the same.
 */
export function findTrailing({
  mode,
  hasCatchUp,
  scoring,
  scores,
  series,
}: Pick<Match, 'mode' | 'hasCatchUp' | 'scoring' | 'scores' | 'series'>): number[] {
  if (mode !== 'party' || !hasCatchUp || !isSeriesOn({ series })) return [];
  const players = listPlayers(scores, 'series', scoring);
  const counts = players.map(({ count }) => count);
  const last = Math.min(...counts);
  if (last === Math.max(...counts)) return [];
  const trailing = players.filter(({ count }) => count === last);
  return trailing.map(({ seat }) => seat).sort((a, b) => a - b);
}

/** What counts for everyone who is in the next game. */
function listPlayers(scores: readonly SeatScore[], span: 'series' | 'room', scoring: Scoring) {
  return scores.flatMap((score) =>
    score.seat === null ? [] : [{ seat: score.seat, count: score[span][scoring] }],
  );
}

/** The score over any number of games, and the series they may be part of. */
export class Contest {
  private readonly scores: ScoreKeeper;
  private currentSeries: Series | null;
  private past: Setup[];

  constructor({ scores, series, past }: SavedContest = { scores: [], series: null, past: [] }) {
    this.scores = new ScoreKeeper(scores);
    this.currentSeries = series;
    this.past = past;
  }

  get series(): Series | null {
    return this.currentSeries;
  }

  get isSeriesOn(): boolean {
    return isSeriesOn(this);
  }

  /** A copy, which later games do not change. */
  get saved(): SavedContest {
    const { scores, series, past } = this;
    return structuredClone({ scores: [...scores.all], series, past });
  }

  /** Call whenever it changes who is in the next game. */
  setPresent(entrants: readonly Entrant[]) {
    this.scores.setPresent(entrants);
  }

  /** Everyone's score, without the owners, which are secrets. */
  listScores(entrants: readonly Entrant[]): SeatScore[] {
    return this.scores.all.map(({ owner, lastStart: _lastStart, ...score }) => {
      const seat = entrants.findIndex((entrant) => entrant.owner === owner);
      return { ...score, seat: seat === -1 ? null : seat };
    });
  }

  /** The seat of whoever goes first in the next game. */
  findFirst(entrants: readonly Entrant[]): number {
    return this.scores.findFirst(entrants);
  }

  /** Call when the order of turns was changed. Whoever is on top then goes first. */
  restartTurns() {
    this.scores.forgetStarts();
  }

  /**
   * Call when a game starts. Begins a series if that is what was chosen and none is going on.
   * Returns the seat of whoever goes first.
   */
  startGame(entrants: readonly Entrant[], gameCount: number): number {
    if (!this.isSeriesOn) {
      this.currentSeries = gameCount > 1 ? { length: gameCount, played: 0 } : null;
      this.past = [];
      this.scores.startSeries();
    }
    return this.scores.chooseFirst(entrants);
  }

  /** Adds up a finished game, given as how it started and everything that was done in it. */
  finishGame(
    entrants: readonly Entrant[],
    start: GameState,
    actions: readonly Action[],
    { mode, boardSize, boardShape, scoring }: Setup & { scoring: Scoring },
  ) {
    this.scores.addGame(entrants, scoreGame(start, actions), findFeats(start, actions));
    if (!this.currentSeries) return;
    const { length, played } = this.currentSeries;
    this.currentSeries = { length, played: played + 1 };
    this.past = [...this.past, { mode, boardSize, boardShape }];
    if (!this.isSeriesOn) this.scores.awardTrophies(scoring);
  }

  /**
   * Call after a finished game. Returns what to play next, or nothing if it stays the same.
   * This is also picked after the last game, for another series.
   */
  pickNext({ surprise }: Pick<GameOptions, 'surprise'>, playerCount: number): Partial<Setup> {
    if (!this.currentSeries || surprise === 'none') return {};
    return pickSurprise(this.past, surprise, playerCount);
  }

  /** Comes up with games to vote on. */
  drawChoices(current: Choice, playerCount: number): Choice[] {
    return drawChoices(this.past, current, playerCount);
  }

  /** Ends a series before its last game, without a winner. */
  endSeries() {
    if (this.isSeriesOn) this.currentSeries = null;
  }

  /** Takes everyone back to 0, and a series back to its first game. */
  clear() {
    this.scores.clear();
    this.currentSeries = this.isSeriesOn ? { ...this.currentSeries!, played: 0 } : null;
    this.past = [];
  }
}
