import { greet, reactTo, replyTo } from '../game/aiEmotes';
import type { AIEmote } from '../game/aiEmotes';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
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
  /**
   * After a win, lets the reaction carry on for show from the board already on screen,
   * forever if it never settles. Showing a board ends it.
   */
  continueReaction(board: Board, winnerId: number): void;
  setHoverCell(position: Position | null): void;
  setSelectedCell(position: Position | null): void;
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
  /** Whether anyone here can send emotes at all, and whether they can right now. */
  hasEmotes: boolean;
  canEmote: boolean;
}

/** The menus and heads-up display. */
export interface GameUI {
  showSetup(): void;
  showGame(): void;
  showGameOver(winnerName: string, online: boolean): void;
  updateHud(state: GameState, status: HudStatus): void;
  showEmote(playerId: number, emote: Emote): void;
}

export interface GameAudio {
  setEnabled(enabled: boolean): void;
  playPlace(): void;
  playCapture(): void;
  playExplosion(): void;
  playWin(): void;
  playEmote(): void;
}

/** AI players take a moment to respond, and keep quiet for a while afterwards. */
export const AI_EMOTE_DELAY_MS = 900;
export const AI_EMOTE_GAP_MS = 6000;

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
  /** When each of these may next happen. */
  private emoteReadyAt = 0;
  private aiEmoteReadyAt = 0;
  private areOthersMuted = false;
  /** Aborted when a game starts or ends, so work from the old one can stop. */
  private game = new AbortController();

  constructor(
    private readonly view: BoardView,
    private readonly ui: GameUI,
    private readonly audio: GameAudio,
    private settings: GameSettings,
    private readonly random: () => number = Math.random,
  ) {
    this.applySettings(settings);
  }

  /** Applies sound and input preferences straight away. */
  applySettings(settings: GameSettings) {
    this.settings = settings;
    this.audio.setEnabled(settings.soundEnabled);
  }

  /** Starts a game shared on this device. */
  startGame(settings: GameSettings) {
    this.applySettings(settings);
    const { playerCount, aiCount, boardSize, boardShape, playerNames } = settings;
    const state = createGame(playerCount, aiCount, boardSize, playerNames, boardShape);
    this.play(state, createLocalSession(settings.turnSeconds, settings.timeUp));
  }

  /** Shows a game, which may already be under way, and plays it from there. */
  play(state: GameState, session: GameSession) {
    this.stop();
    this.state = state;
    this.session = session;
    this.updatePaused();
    this.view.showBoard(state.board);
    this.ui.showGame();
    // A new host picks up the game in the middle.
    if (state.actions.length === 0) this.sendAIEmote(greet(state, this.random));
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

  get isGameOver(): boolean {
    return this.state?.phase === 'gameover';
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

  /** Says something on behalf of the person using this device. */
  sendEmote(emote: Emote) {
    const playerId = this.state && this.getSpeaker(this.state);
    if (playerId === null || Date.now() < this.emoteReadyAt) return;
    this.emoteReadyAt = Date.now() + EMOTE_COOLDOWN_MS;
    const { signal } = this.game;
    setTimeout(() => signal.aborted || this.refreshHud(), EMOTE_COOLDOWN_MS);
    this.session.sendEmote(playerId, emote);
    this.showEmote(playerId, emote);
    this.refreshHud();
    this.answerEmote(playerId, emote);
  }

  /** Call when someone on another device, or an AI player there, said something. */
  receiveEmote(playerId: number, emote: Emote) {
    if (!this.state || !this.state.players[playerId]) return;
    if (!this.areOthersMuted) this.showEmote(playerId, emote);
    if (!this.state.players[playerId].isAI) this.answerEmote(playerId, emote);
  }

  /** Hides what everyone except the person using this device says. */
  setOthersMuted(muted: boolean) {
    this.areOthersMuted = muted;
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
      hasEmotes: this.getSpeaker(this.state) !== null,
      canEmote: Date.now() >= this.emoteReadyAt,
    });
  }

  private canUndo(state: GameState): boolean {
    return !this.busy && !this.session.pause && this.session.canUndo(state);
  }

  /** Who an emote sent from this device is from. On a shared device, whoever is up or was last. */
  private getSpeaker(state: GameState): number | null {
    if (this.session.you !== null) return this.session.you;
    const recent = [state.moverId, ...state.moves.map((move) => move.playerId).reverse()];
    const isPerson = (id: number) => !state.players[id].isAI;
    return recent.find(isPerson) ?? state.players.find(({ id }) => isPerson(id))?.id ?? null;
  }

  private showEmote(playerId: number, emote: Emote) {
    this.audio.playEmote();
    this.ui.showEmote(playerId, emote);
  }

  private answerEmote(senderId: number, emote: Emote) {
    this.sendAIEmote(replyTo(this.state!, senderId, emote, this.random));
  }

  private sendAIEmote(reaction: AIEmote | null) {
    if (!reaction || !this.session.runsAI || Date.now() < this.aiEmoteReadyAt) return;
    this.aiEmoteReadyAt = Date.now() + AI_EMOTE_GAP_MS;
    const { playerId, emote } = reaction;
    const { signal } = this.game;
    setTimeout(() => {
      if (signal.aborted) return;
      this.session.sendEmote(playerId, emote);
      if (!this.areOthersMuted) this.showEmote(playerId, emote);
    }, AI_EMOTE_DELAY_MS);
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
      const reaction = reactTo(action, state, result.state, this.random);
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
      // The last word is always allowed.
      if (state.phase === 'gameover') this.aiEmoteReadyAt = 0;
      this.sendAIEmote(reaction);
    }

    this.busy = false;
    this.refreshHud();
    if (state.winnerId !== null) {
      this.audio.playWin();
      this.view.continueReaction(state.board, state.winnerId);
      this.ui.showGameOver(displayName(state.players[state.winnerId]), session.online);
    }
  }

  private select(position: Position | null) {
    this.pendingCell = position;
    this.view.setSelectedCell(position);
  }
}
