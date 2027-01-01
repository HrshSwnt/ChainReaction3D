import { createGame, isLegalMove, playMove, undo } from '../game/engine';
import { displayName } from '../game/names';
import type { Board, GameState, MoveResult, Position, Wave } from '../game/types';
import { localSession } from './session';
import type { GameSession } from './session';
import type { GameSettings } from './settings';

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
  /** Whether the current player is an AI or someone on another device. */
  waiting: boolean;
  canUndo: boolean;
  online: boolean;
  you: number | null;
  away: ReadonlySet<number>;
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
  private session: GameSession = localSession;
  /** True while a move is animating or someone else's move is awaited. */
  private busy = false;
  private waiting = false;
  private pendingCell: Position | null = null;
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
    const { playerCount, aiCount, boardSize, playerNames } = settings;
    this.play(createGame(playerCount, aiCount, boardSize, playerNames), localSession);
  }

  /** Shows a game, which may already be under way, and plays it from there. */
  play(state: GameState, session: GameSession) {
    this.stop();
    this.state = state;
    this.session = session;
    this.view.showBoard(state.board);
    this.ui.showGame();
    void this.takeTurns(state);
  }

  /** Ends the current game, if any, without changing what is on screen. */
  stop() {
    this.game.abort();
    this.game = new AbortController();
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
    if (!this.state || this.busy || !this.session.canUndo(this.state)) return;
    this.state = undo(this.state);
    this.select(null);
    this.view.showBoard(this.state.board);
    this.ui.showGame();
    this.refreshHud();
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
  refreshHud() {
    if (!this.state) return;
    const { online, you, away } = this.session;
    this.ui.updateHud(this.state, {
      waiting: this.waiting,
      canUndo: !this.busy && this.session.canUndo(this.state),
      online,
      you,
      away,
    });
  }

  private canTap(position: Position): boolean {
    return (
      this.state !== null &&
      !this.busy &&
      this.session.isLocalTurn(this.state) &&
      isLegalMove(this.state, position)
    );
  }

  /** Plays `localMove` if given, then every turn up to the next local one. */
  private async takeTurns(state: GameState, localMove?: Position) {
    const { signal } = this.game;
    const { session } = this;

    this.busy = true;
    this.select(null);
    this.view.setHoverCell(null);

    let move = localMove ?? null;
    while (state.phase === 'playing') {
      if (!move) {
        if (session.isLocalTurn(state)) break;
        this.waiting = true;
        this.refreshHud();
        move = await session.nextMove(state, signal);
        if (signal.aborted) return;
        this.waiting = false;
      }

      const result = playMove(state, move);
      if (!result) throw new Error(`Illegal move by player ${state.currentPlayerId}`);
      move = null;

      session.movePlayed(result);
      this.refreshHud();
      this.audio.playPlace();
      await this.view.animateMove(result, (wave) => {
        this.audio.playExplosion();
        if (wave.captured) this.audio.playCapture();
      });
      if (signal.aborted) return;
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
