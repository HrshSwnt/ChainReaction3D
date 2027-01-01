import { chooseMove } from '../game/ai';
import { canUndo, createGame, getCurrentPlayer, isLegalMove, playMove, undo } from '../game/engine';
import { displayName } from '../game/names';
import type { Board, GameState, MoveResult, Position, Wave } from '../game/types';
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
  aiThinking: boolean;
  canUndo: boolean;
}

/** The menus and heads-up display. */
export interface GameUI {
  showSetup(): void;
  showGame(): void;
  showGameOver(winnerName: string): void;
  updateHud(state: GameState, status: HudStatus): void;
}

export interface GameAudio {
  setEnabled(enabled: boolean): void;
  playPlace(): void;
  playCapture(): void;
  playExplosion(): void;
  playWin(): void;
}

export const AI_THINK_MS = 500;

/** Runs a game: whose turn it is, when input is accepted, and what is shown. */
export class GameController {
  private state: GameState | null = null;
  /** True while a move is animating or an AI player is thinking. */
  private busy = false;
  private pendingCell: Position | null = null;
  /** Changes whenever a game starts or ends, so work from an old game can stop. */
  private session = 0;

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

  startGame(settings: GameSettings) {
    this.applySettings(settings);
    this.endSession();
    this.state = createGame(
      settings.playerCount,
      settings.aiCount,
      settings.boardSize,
      settings.playerNames,
    );
    this.view.showBoard(this.state.board);
    this.ui.showGame();
    void this.takeTurns(this.state);
  }

  openSetup() {
    this.endSession();
    this.state = null;
    this.ui.showSetup();
  }

  undo() {
    if (!this.state || this.busy || !canUndo(this.state)) return;
    this.state = undo(this.state);
    this.select(null);
    this.view.showBoard(this.state.board);
    this.ui.showGame();
    this.updateHud(this.state);
  }

  hoverCell(position: Position | null) {
    this.view.setHoverCell(position && this.canHumanPlay(position) ? position : null);
  }

  tapCell(position: Position) {
    if (!this.state || !this.canHumanPlay(position)) return;

    const confirmed = this.pendingCell?.x === position.x && this.pendingCell.y === position.y;
    if (this.settings.tapToConfirm && !confirmed) {
      this.select(position);
      return;
    }
    void this.takeTurns(this.state, position);
  }

  private canHumanPlay(position: Position): boolean {
    return (
      this.state !== null &&
      !this.busy &&
      !getCurrentPlayer(this.state).isAI &&
      isLegalMove(this.state, position)
    );
  }

  /** Plays `humanMove` if given, then every AI turn up to the next human one. */
  private async takeTurns(state: GameState, humanMove?: Position) {
    const session = this.session;
    const isStale = () => session !== this.session;

    this.busy = true;
    this.select(null);
    this.view.setHoverCell(null);

    let move = humanMove ?? null;
    while (state.phase === 'playing') {
      if (!move) {
        if (!getCurrentPlayer(state).isAI) break;
        this.updateHud(state, true);
        await delay(AI_THINK_MS);
        if (isStale()) return;
        move = chooseMove(state);
      }

      const result = move && playMove(state, move);
      if (!result) throw new Error(`No legal move for player ${state.currentPlayerId}`);
      move = null;

      this.updateHud(state);
      this.audio.playPlace();
      await this.view.animateMove(result, (wave) => {
        this.audio.playExplosion();
        if (wave.captured) this.audio.playCapture();
      });
      if (isStale()) return;
      this.state = state = result.state;
    }

    this.busy = false;
    this.updateHud(state);
    if (state.winnerId !== null) {
      this.audio.playWin();
      this.ui.showGameOver(displayName(state.players[state.winnerId]));
    }
  }

  private endSession() {
    this.session++;
    this.busy = false;
    this.select(null);
    this.view.setHoverCell(null);
  }

  private select(position: Position | null) {
    this.pendingCell = position;
    this.view.setSelectedCell(position);
  }

  private updateHud(state: GameState, aiThinking = false) {
    this.ui.updateHud(state, { aiThinking, canUndo: !this.busy && canUndo(state) });
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
