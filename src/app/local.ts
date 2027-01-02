import { createGame } from '../game/engine';
import type { GameState } from '../game/types';
import { BREAK_MS, Contest, findHintSeats } from '../match/contest';
import type { Match, SavedContest } from '../match/contest';
import type { Entrant } from '../match/scoreKeeper';
import type { GameController } from './controller';
import { createLocalSession } from './session';
import { pickOptions } from './settings';
import type { GameSettings } from './settings';
import { TurnClock } from './turnClock';

export interface LocalView {
  settings: GameSettings;
  match: Match;
  /** When the next game of a series starts, or null if nothing is counting down to that. */
  nextGameAt: number | null;
}

/** The menu and result of games on one device. */
export interface LocalUI {
  showSetup(): void;
  /** The settings or the score changed. They show in the menu, whether or not it is open. */
  updateSetup(view: LocalView): void;
  /** The same, for a game or its result on screen. */
  updateLocalGame(view: LocalView): void;
}

/**
 * Runs games on one device: the settings, the score, and series. For games in a room, see
 * `OnlinePlay`.
 */
export class LocalPlay {
  private contest = new Contest();
  /** How things were before the game being played, in case it is given up. */
  private before: SavedContest | null = null;
  private stage: 'menu' | 'game' | 'result' = 'menu';
  /** Counts down to the next game of a series. */
  private readonly break = new TurnClock(() => this.start());

  constructor(
    private readonly controller: GameController,
    private readonly ui: LocalUI,
    private current: GameSettings,
    private readonly random: () => number = Math.random,
  ) {
    this.change({});
  }

  get settings(): GameSettings {
    return this.current;
  }

  change(changes: Partial<GameSettings>) {
    const settings = { ...this.current, ...changes };
    this.current = { ...settings, aiCount: Math.min(settings.aiCount, settings.playerCount) };
    this.controller.applySettings(this.current);
    this.refresh();
  }

  /** Starts a game, or the next one of a series. */
  start() {
    this.break.stop();
    this.before = this.contest.saved;
    const first = this.contest.startGame(this.entrants, this.current.gameCount);
    const start = createLocalGame(this.current, first, this.random);
    this.stage = 'game';
    this.refresh();
    const session = createLocalSession(
      this.current,
      (end) => this.finish(start, end),
      findHintSeats({
        ...this.current,
        scores: this.contest.listScores(this.entrants),
        series: this.contest.series,
      }),
    );
    this.controller.play(start, session);
  }

  /** Nobody needs the rest of the break. */
  setReady() {
    if (this.break.msLeft !== null) this.start();
  }

  /** Goes back to the menu to change something before a series goes on. */
  hold() {
    this.returnToMenu();
  }

  endSeries() {
    if (this.stage === 'game') return;
    this.break.stop();
    this.contest.endSeries();
    this.refresh();
  }

  clearScore() {
    if (this.stage === 'game') return;
    this.contest.clear();
    this.refresh();
  }

  returnToMenu() {
    this.stop();
    this.ui.showSetup();
  }

  /** Ends whatever is going on, without changing what is on screen. An unfinished game does not count. */
  stop() {
    this.break.stop();
    this.controller.stop();
    if (this.before) this.contest = new Contest(this.before);
    this.before = null;
    this.stage = 'menu';
    this.refresh();
  }

  /** Call when the page goes out of sight or comes back. The next game waits for people to look. */
  setHidden(hidden: boolean) {
    this.break.setPaused(hidden);
    this.refresh();
  }

  /** Everyone in the next game, by seat. People and AI players in the same seat are kept apart. */
  private get entrants(): Entrant[] {
    const { playerCount, aiCount, playerNames } = this.current;
    return playerNames.slice(0, playerCount).map((name, seat) => ({
      name,
      owner: seat < playerCount - aiCount ? `seat ${seat}` : seat,
    }));
  }

  private finish(start: GameState, end: GameState) {
    this.before = null;
    this.stage = 'result';
    const actions = end.actions.map(({ action }) => action);
    this.contest.finishGame(this.entrants, start, actions, this.current);
    const next = this.contest.pickNext(this.current, this.current.playerCount);
    this.current = { ...this.current, ...next };
    if (this.contest.isSeriesOn) this.break.start(Date.now() + BREAK_MS);
    this.refresh();
  }

  private refresh() {
    const { entrants, contest, current: settings } = this;
    contest.setPresent(entrants);
    const { msLeft, endsAt } = this.break;
    const view = {
      settings,
      match: {
        ...pickOptions(settings),
        you: null,
        inGame: this.stage === 'game',
        scores: contest.listScores(entrants),
        series: contest.series,
        break: msLeft === null ? null : { msLeft, ready: [] },
      },
      nextGameAt: endsAt,
    };
    this.ui.updateSetup(view);
    if (this.stage !== 'menu') this.ui.updateLocalGame(view);
  }
}

/** `first` is the seat of whoever has the first turn. */
export function createLocalGame(
  settings: GameSettings,
  first = 0,
  random: () => number = Math.random,
): GameState {
  const { playerCount, aiCount, boardSize, boardShape, playerNames } = settings;
  const { mode, hasCrates, zones, hasSpecialCells } = settings;
  const party =
    mode === 'party'
      ? { seed: Math.floor(random() * 2 ** 32), hasCrates, zones, hasSpecialCells }
      : null;
  return createGame(playerCount, aiCount, boardSize, playerNames, boardShape, party, first);
}
