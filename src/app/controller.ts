import { createGame, getMover, isLegalMove, playAction, undo } from '../game/engine';
import { displayName } from '../game/names';
import { chooseTimeUpAction } from '../game/timeUp';
import type { Action, Board, GameState, MoveResult, Position, Wave } from '../game/types';
import { createLocalSession } from './session';
import type { GameSession, Pause } from './session';
import type { GameSettings } from './settings';
import { TurnClock } from './turnClock';

/** The 3D board. */
export interface BoardView {
  /** Shows a position immediately, cancelling any running animation. */
  showBoard(board: Board): void;
  /** Resolves when the move has finished animating, or was cancelled. */
  animateMove(result: MoveResult, onWave: (wave: Wave) => void): Promise<void>;
  setHoverCell(position: Position | null): void;
  setSelectedCell(position: Position | null): void;
  setAmoledMode(enabled: boolean): void;
}

export interface HudStatus {
  /** Whether the move is up to an AI or someone on another device. */
  waiting: boolean;
  canUndo: boolean;
  online: boolean;
  you: number | null;
  away: ReadonlySet<number>;
  /** When the time to move runs out, or null if it is not limited. */
  turnEndsAt: number | null;
  /** Null while the game is running. */
  pause: Pause | null;
  canPause: boolean;
  pausesLeft: number;
}

/** The menus and heads-up display. */
export interface GameUI {
  showSetup(): void;
  showGame(): void;
  showGameOver(winnerName: string, online: boolean): void;
  updateHud(state: GameState, status: HudStatus): void;
}

export interface GameAudio {
  setEnabled(enabled: boolean): void;
  playPlace(): void;
  playCapture(): void;
  playExplosion(): void;
  playWin(): void;
}

/** Runs a game: whose turn it is, when input is accepted, and what is shown. */
export class GameController {
  private state: GameState | null = null;
  private session: GameSession = createLocalSession(0, 'ai');
  /** True while a move is animating or someone else's move is awaited. */
  private busy = false;
  private waiting = false;
  private pendingCell: Position | null = null;
  private readonly clock = new TurnClock(() => this.handleTimeUp());
  private hidden = false;
  /** Aborted when a game starts or ends, so work from the old one can stop. */
  private game = new AbortController();

  constructor(
    private readonly view: BoardView,
    private readonly ui: GameUI,
    private readonly audio: GameAudio,
    private settings: GameSettings,
  ) {
    this.applySettings(settings);
  }

  /** Applies display and sound preferences straight away. */
  applySettings(settings: GameSettings) {
    this.settings = settings;
    this.audio.setEnabled(settings.soundEnabled);
    this.view.setAmoledMode(settings.amoledMode);
  }

  /** Starts a game shared on this device. */
  startGame(settings: GameSettings) {
    this.applySettings(settings);
    const { playerCount, aiCount, boardSize, playerNames, turnSeconds, timeUp } = settings;
    const state = createGame(playerCount, aiCount, boardSize, playerNames);
    this.play(state, createLocalSession(turnSeconds, timeUp));
  }

  /** Shows a game, which may already be under way, and plays it from there. */
  play(state: GameState, session: GameSession) {
    this.stop();
    this.state = state;
    this.session = session;
    this.updatePaused();
    this.view.showBoard(state.board);
    this.ui.showGame();
    void this.takeTurns(state);
  }

  /** Ends the current game, if any, without changing what is on screen. */
  stop() {
    this.game.abort();
    this.game = new AbortController();
    this.clock.stop();
    this.state = null;
    this.busy = false;
    this.waiting = false;
    this.select(null);
    this.view.setHoverCell(null);
  }

  openSetup() {
    this.stop();
    this.ui.showSetup();
  }

  undo() {
    if (!this.state || !this.canUndo(this.state)) return;
    this.state = undo(this.state);
    this.select(null);
    this.view.showBoard(this.state.board);
    this.ui.showGame();
    this.startClock(this.state);
    this.refreshHud();
  }

  setPaused(paused: boolean) {
    if (!this.state) return;
    this.session.setPaused(paused);
    this.sessionChanged();
  }

  /** Call when the page goes out of sight or comes back. */
  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.sessionChanged();
  }

  hoverCell(position: Position | null) {
    this.view.setHoverCell(position && this.canTap(position) ? position : null);
  }

  tapCell(position: Position) {
    if (!this.state || !this.canTap(position)) return;

    const confirmed = this.pendingCell?.x === position.x && this.pendingCell.y === position.y;
    if (this.settings.tapToConfirm && !confirmed) {
      this.select(position);
      return;
    }
    void this.takeTurns(this.state, position);
  }

  /** Call when something the session reports, such as who is away, has changed. */
  sessionChanged() {
    this.updatePaused();
    if (this.session.pause) this.view.setHoverCell(null);
    this.refreshHud();
  }

  private refreshHud() {
    if (!this.state) return;
    const { online, you, away, pausesLeft } = this.session;
    const isPlaying = this.state.phase === 'playing';
    const pause = isPlaying ? this.session.pause : null;
    this.ui.updateHud(this.state, {
      waiting: this.waiting,
      canUndo: this.canUndo(this.state),
      online,
      you,
      away,
      turnEndsAt: this.clock.endsAt,
      pause,
      canPause: isPlaying && !pause && pausesLeft > 0,
      pausesLeft,
    });
  }

  private canUndo(state: GameState): boolean {
    return !this.busy && !this.session.pause && this.session.canUndo(state);
  }

  private startClock(state: GameState) {
    this.clock.start(getMover(state).isAI ? null : this.session.startTurn(state));
  }

  private updatePaused() {
    const { pause, online } = this.session;
    // Online, other people are waiting, so looking away does not stop the clock.
    this.clock.setPaused(pause !== null || (this.hidden && !online));
  }

  private handleTimeUp() {
    // Someone on another device is timed there. Here, the clock is only for show.
    if (!this.state || this.busy || !this.session.isLocalTurn(this.state)) return;
    void this.takeTurns(this.state, chooseTimeUpAction(this.state, this.session.timeUp));
  }

  private canTap(position: Position): boolean {
    return (
      this.state !== null &&
      !this.busy &&
      !this.session.pause &&
      this.session.isLocalTurn(this.state) &&
      isLegalMove(this.state, position)
    );
  }

  /** Plays `localAction` if given, then every turn up to the next local one. */
  private async takeTurns(state: GameState, localAction?: Action) {
    const { signal } = this.game;
    const { session } = this;

    this.busy = true;
    this.select(null);
    this.view.setHoverCell(null);

    let action = localAction ?? null;
    while (state.phase === 'playing') {
      if (!action) {
        this.startClock(state);
        if (session.isLocalTurn(state)) break;
        this.waiting = true;
        this.refreshHud();
        action = await session.nextAction(state, signal);
        if (signal.aborted) return;
        this.waiting = false;
      }

      const result = playAction(state, action);
      if (!result) throw new Error(`Illegal action by player ${state.moverId}`);

      this.clock.stop();
      session.actionPlayed(action, state, result.state);
      action = null;
      if (result.move) {
        this.refreshHud();
        this.audio.playPlace();
        await this.view.animateMove(result.move, (wave) => {
          this.audio.playExplosion();
          if (wave.captured) this.audio.playCapture();
        });
        if (signal.aborted) return;
      }
      this.state = state = result.state;
    }

    this.busy = false;
    this.refreshHud();
    if (state.winnerId !== null) {
      this.audio.playWin();
      this.ui.showGameOver(displayName(state.players[state.winnerId]), session.online);
    }
  }

  private select(position: Position | null) {
    this.pendingCell = position;
    this.view.setSelectedCell(position);
  }
}
