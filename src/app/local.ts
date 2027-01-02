import { createGame } from '../game/engine';
import type { GameState } from '../game/types';
import { BREAK_MS, Contest, findHintSeats, findTrailing } from '../match/contest';
import type { Match, SavedContest } from '../match/contest';
import { isOrder } from '../match/order';
import type { Entrant } from '../match/scoreKeeper';
import type { GameController } from './controller';
import { createLocalSession } from './session';
import { pickOptions, pickPartyRules } from './settings';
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

  /** Has everyone take turns in another order, given as the seats they have now. */
  setOrder(seats: readonly number[]) {
    const { order, playerCount } = this.current;
    if (this.stage === 'game' || !isOrder(seats, playerCount)) return;
    const seated = getSeated(this.current);
    const others = order.filter((player) => player >= playerCount);
    this.contest.restartTurns();
    this.change({ order: [...seats.map((seat) => seated[seat]), ...others] });
  }

  /** Starts a game, or the next one of a series. */
  start() {
    this.break.stop();
    this.before = this.contest.saved;
    const first = this.contest.startGame(this.entrants, this.current.gameCount);
    const { entrants } = this;
    const standing = {
      ...this.current,
      scores: this.contest.listScores(entrants),
      series: this.contest.series,
    };
    const start = createLocalGame(this.current, first, this.random, findTrailing(standing));
    this.stage = 'game';
    this.refresh();
    const session = createLocalSession(
      this.current,
      (end) => this.finish(start, end),
      findHintSeats(standing),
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

  /** Everyone in the next game, by seat. People and AI players by the same name are kept apart. */
  private get entrants(): Entrant[] {
    const { playerCount, aiCount, playerNames } = this.current;
    return getSeated(this.current).map((player) => ({
      name: playerNames[player],
      owner: player < playerCount - aiCount ? `seat ${player}` : player,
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
        first: contest.findFirst(entrants),
        inGame: this.stage === 'game',
        scores: contest.listScores(entrants),
        series: contest.series,
        break: msLeft === null ? null : { msLeft, ready: [] },
        vote: null,
      },
      nextGameAt: endsAt,
    };
    this.ui.updateSetup(view);
    if (this.stage !== 'menu') this.ui.updateLocalGame(view);
  }
}

/** Who has each seat, as indexes in `playerNames`. */
export function getSeated({ order, playerCount }: GameSettings): number[] {
  return order.filter((player) => player < playerCount);
}

/** `first` is the seat of whoever has the first turn, and `trailing` has those who are last in a series. */
export function createLocalGame(
  settings: GameSettings,
  first = 0,
  random: () => number = Math.random,
  trailing: readonly number[] = [],
): GameState {
  const { mode, playerCount, aiCount, boardSize, boardShape, playerNames } = settings;
  const party =
    mode === 'party'
      ? { ...pickPartyRules(settings), seed: Math.floor(random() * 2 ** 32), trailing }
      : null;
  const seated = getSeated(settings);
  const names = seated.map((player) => playerNames[player]);
  const aiSeats = seated.flatMap((player, seat) => (player >= playerCount - aiCount ? [seat] : []));
  return createGame(playerCount, aiSeats, boardSize, names, boardShape, party, first);
}
