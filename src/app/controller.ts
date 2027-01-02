import { chooseAction, chooseMove, playAction } from '../engines/current';
import { getCell } from '../game/board';
import { greet, reactTo, replyTo } from '../game/aiEmotes';
import type { AIEmote } from '../game/aiEmotes';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import {
  canUsePowerUp,
  getLegalMoves,
  getMover,
  hasHint,
  isLegalMove,
  isTurnGoingOn,
  undo,
} from '../game/engine';
import { displayName } from '../game/names';
import { countGained } from '../game/party';
import { aimAt, getTargets } from '../game/powerUps';
import { chooseTimeUpAction } from '../game/timeUp';
import type {
  Action,
  Board,
  GameState,
  MoveResult,
  PartyState,
  Position,
  PowerUp,
  PowerUpEffect,
  Wave,
} from '../game/types';
import { countHintsLeft, createLocalSession } from './session';
import type { GameSession, Pause } from './session';
import type { GameSettings } from './settings';
import { TurnClock } from './turnClock';

/** The 3D board. */
export interface BoardView {
  /** Shows a position immediately, cancelling any running animation. */
  showBoard(board: Board, party?: PartyState | null): void;
  /** Resolves when the move has finished animating, or was cancelled. */
  animateMove(result: MoveResult, onWave: (wave: Wave) => void): Promise<void>;
  /** The same for a power-up, which leads to `after`. */
  animatePowerUp(
    effect: PowerUpEffect,
    after: GameState,
    onWave: (wave: Wave) => void,
  ): Promise<void>;
  /**
   * Brings crates, shields and the zone up to date, with effects for whatever changed. Resolves
   * once the balls that this changed can be played on.
   */
  updateParty(after: GameState): Promise<void>;
  /**
   * After a win, lets the reaction carry on for show from the board already on screen,
   * forever if it never settles. Showing a board ends it.
   */
  continueReaction(board: Board, winnerId: number): void;
  setHoverCell(position: Position | null): void;
  setSelectedCell(position: Position | null): void;
  /** Marks the only cells that can be tapped. None are marked if the list is empty. */
  setTargets(positions: readonly Position[]): void;
  /** Points out the cells that a hint is about, if any. */
  setHint(positions: readonly Position[]): void;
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
  /** Whether the person here can pick or use a power-up right now. */
  canUsePowerUps: boolean;
  /** The power-up being aimed, if any. */
  aiming: PowerUp | null;
  /** Whether others only see how many power-ups someone has saved. */
  hidesPowerUps: boolean;
  /** Whether people here can ask for hints at all, and whether they can right now. */
  hasHints: boolean;
  canHint: boolean;
  /** How many more hints whoever is playing here can ask for. */
  hintsLeft: number;
  /** What a hint says to do right now, if there is one. */
  hint: Action | null;
}

/** The menus and heads-up display. */
export interface GameUI {
  /** Call before showing the board, which is fitted to the space that this leaves. */
  showGame(state: GameState): void;
  showGameOver(winnerName: string): void;
  updateHud(state: GameState, status: HudStatus): void;
  showEmote(playerId: number, emote: Emote): void;
  /** Says which power-up someone just used. */
  showPowerUp(playerId: number, powerUp: PowerUp): void;
}

export interface GameAudio {
  setEnabled(enabled: boolean): void;
  setMusicEnabled(enabled: boolean): void;
  /** Quietens the music. */
  setPaused(isPaused: boolean): void;
  playPlace(): void;
  playCapture(): void;
  playExplosion(): void;
  playWin(): void;
  playEmote(): void;
  playPowerUp(): void;
  /** A ball blew up on a shield. */
  playShield(): void;
  /** Someone got a power-up. */
  playCollect(): void;
}

/** AI players take a moment to respond, and keep quiet for a while afterwards. */
export const AI_EMOTE_DELAY_MS = 900;
export const AI_EMOTE_GAP_MS = 6000;

/** Runs a game: whose turn it is, when input is accepted, and what is shown. */
export class GameController {
  private state: GameState | null = null;
  private session: GameSession;
  /** True while a move is animating or someone else's move is awaited. */
  private busy = false;
  private waiting = false;
  private pendingCell: Position | null = null;
  private aiming: PowerUp | null = null;
  private hint: Action | null = null;
  /** Using a power-up does not take time off the turn. */
  private isShowingPowerUp = false;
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
    this.session = createLocalSession(settings);
    this.applySettings(settings);
  }

  /** Applies sound and input preferences straight away. */
  applySettings(settings: GameSettings) {
    this.settings = settings;
    this.audio.setEnabled(settings.soundEnabled);
    this.audio.setMusicEnabled(settings.musicEnabled);
  }

  /** Shows a game, which may already be under way, and plays it from there. */
  play(state: GameState, session: GameSession) {
    this.stop();
    this.state = state;
    this.session = session;
    this.updatePaused();
    this.ui.showGame(state);
    this.view.showBoard(state.board, state.party);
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
    this.aiming = null;
    this.hint = null;
    this.isShowingPowerUp = false;
    this.select(null);
    this.view.setHoverCell(null);
    this.view.setTargets([]);
    this.view.setHint([]);
  }

  get isGameOver(): boolean {
    return this.state?.phase === 'gameover';
  }

  undo() {
    if (!this.state || !this.canUndo(this.state)) return;
    this.state = undo(this.state, playAction);
    this.aiming = null;
    this.select(null);
    this.ui.showGame(this.state);
    this.view.showBoard(this.state.board, this.state.party);
    this.startClock(this.state);
    this.hint = this.findHint(this.state);
    this.refreshHud();
  }

  /** Shows a good move to whoever is moving here, for the rest of their turn. */
  askForHint() {
    if (this.state && this.countHintsLeft(this.state) > 0) this.tryAction('hint');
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
    this.view.setHoverCell(position && this.toAction(position) ? position : null);
  }

  tapCell(position: Position) {
    const action = this.toAction(position);
    if (!action) return;

    const confirmed = this.pendingCell?.x === position.x && this.pendingCell.y === position.y;
    if (this.settings.tapToConfirm && !confirmed) {
      this.select(position);
      return;
    }
    void this.takeTurns(this.state!, action);
  }

  /** Takes one of the power-ups on offer. */
  pickPowerUp(powerUp: PowerUp) {
    this.tryAction({ pick: powerUp });
  }

  /** Starts aiming a saved power-up, which the next tap on the board then uses. */
  aimPowerUp(powerUp: PowerUp) {
    if (!this.state || !this.canAct(this.state) || !canUsePowerUp(this.state, powerUp)) return;
    this.setAiming(powerUp);
  }

  cancelPowerUp() {
    this.setAiming(null);
  }

  /** Uses the chosen power-up, if it is one that needs no aiming. */
  confirmPowerUp() {
    if (this.aiming === 'scatter') this.tryAction({ use: this.aiming });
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
    const canAct = this.canAct(this.state);
    const hintsLeft = this.countHintsLeft(this.state);
    const hint = canAct ? this.hint : null;
    const pause = isPlaying ? this.session.pause : null;
    this.audio.setPaused(pause !== null);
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
      canUsePowerUps: this.state.party !== null && canAct,
      aiming: this.aiming,
      hidesPowerUps: this.session.hidesPowerUps,
      hasHints: this.hasHints(this.state),
      canHint: canAct && hintsLeft > 0 && !hasHint(this.state),
      hintsLeft,
      hint,
    });
    this.view.setHint(hint ? findHintedCells(this.state, hint, this.aiming) : []);
    if (this.state.party) this.view.setTargets(this.findTargets(this.state));
  }

  private hasHints({ players }: GameState): boolean {
    const { you, hintLimit, hintSeats } = this.session;
    const people = players.filter(({ id, isAI }) => (you === null ? !isAI : id === you));
    return hintLimit !== 0 && people.some(({ id }) => !hintSeats || hintSeats.includes(id));
  }

  /** On a shared device, this is about whoever is up or was last. */
  private countHintsLeft(state: GameState): number {
    const playerId = this.getSpeaker(state);
    return playerId === null ? 0 : countHintsLeft(state, playerId, this.session);
  }

  /** What the best AI player would do now, if whoever is moving here has asked for a hint. */
  private findHint(state: GameState): Action | null {
    const isWanted = state.phase === 'playing' && this.session.isLocalTurn(state) && hasHint(state);
    return isWanted ? chooseAction(state, this.random, 'veryHard') : null;
  }

  /** The cells to mark, when there is something unusual about where to tap. */
  private findTargets(state: GameState): Position[] {
    if (!this.canAct(state)) return [];
    if (this.aiming) return getTargets(state, this.aiming);
    const isGrounded = state.party!.grounded.includes(state.currentPlayerId);
    return isGrounded ? getLegalMoves(state) : [];
  }

  private setAiming(powerUp: PowerUp | null) {
    this.aiming = powerUp;
    this.select(null);
    this.view.setHoverCell(null);
    this.refreshHud();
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
    const isOutOfSight = this.hidden && !online;
    this.clock.setPaused(pause !== null || isOutOfSight || this.isShowingPowerUp);
  }

  private handleTimeUp() {
    // Someone on another device is timed there. Here, the clock is only for show.
    if (!this.state || this.busy || !this.session.isLocalTurn(this.state)) return;
    void this.takeTurns(this.state, chooseTimeUpAction(this.state, this.session.timeUp, chooseMove));
  }

  private canAct(state: GameState): boolean {
    return (
      state.phase === 'playing' &&
      !this.busy &&
      !this.session.pause &&
      this.session.isLocalTurn(state)
    );
  }

  /** What tapping a cell would do, or null if nothing. */
  private toAction(position: Position): Action | null {
    if (!this.state || !this.canAct(this.state)) return null;
    if (this.aiming) return aimAt(this.state, this.aiming, position);
    return isLegalMove(this.state, position) ? position : null;
  }

  private tryAction(action: Action) {
    if (!this.state || !this.canAct(this.state) || !playAction(this.state, action)) return;
    void this.takeTurns(this.state, action);
  }

  /** Plays `localAction` if given, then every turn up to the next local one. */
  private async takeTurns(state: GameState, localAction?: Action) {
    const { signal } = this.game;
    const { session } = this;

    this.busy = true;
    this.aiming = null;
    this.hint = null;
    this.select(null);
    this.view.setHoverCell(null);

    let action = localAction ?? null;
    /** Whether power-ups were used or picked, after which the same turn goes on. */
    let isSameTurn = false;
    while (state.phase === 'playing') {
      if (!action) {
        if (!isSameTurn) this.startClock(state);
        if (session.isLocalTurn(state)) break;
        this.waiting = true;
        this.refreshHud();
        action = await session.nextAction(state, signal);
        if (signal.aborted) return;
        this.waiting = false;
      }

      const result = playAction(state, action);
      if (!result) throw new Error(`Illegal action by player ${state.moverId}`);

      isSameTurn = isTurnGoingOn(action, result.state);
      if (!isSameTurn) this.clock.stop();
      session.actionPlayed(action, state, result.state);
      const reaction = reactTo(action, state, result.state, this.random);
      action = null;
      if (result.move) {
        this.refreshHud();
        this.audio.playPlace();
        await this.view.animateMove(result.move, (wave) => this.playWave(wave));
        if (signal.aborted) return;
      }
      if (result.effect) {
        await this.showPowerUp(result.effect, result.state);
        if (signal.aborted) return;
      }
      if (result.state.party && result.state.party !== state.party) {
        if (countGained(state, result) > 0) this.audio.playCollect();
        await this.view.updateParty(result.state);
        if (signal.aborted) return;
      }
      this.state = state = result.state;
      // The last word is always allowed.
      if (state.phase === 'gameover') this.aiEmoteReadyAt = 0;
      this.sendAIEmote(reaction);
    }

    this.busy = false;
    this.hint = this.findHint(state);
    this.refreshHud();
    if (state.winnerId !== null) {
      this.audio.playWin();
      this.view.continueReaction(state.board, state.winnerId);
      this.ui.showGameOver(displayName(state.players[state.winnerId]));
      session.gameEnded(state);
    }
  }

  private async showPowerUp(effect: PowerUpEffect, after: GameState) {
    const { signal } = this.game;
    this.setShowingPowerUp(true);
    this.refreshHud();
    this.ui.showPowerUp(effect.playerId, effect.action.use);
    this.audio.playPowerUp();
    await this.view.animatePowerUp(effect, after, (wave) => this.playWave(wave));
    if (signal.aborted) return;
    this.setShowingPowerUp(false);
  }

  private setShowingPowerUp(isShowing: boolean) {
    this.isShowingPowerUp = isShowing;
    this.session.setShowingPowerUp(isShowing);
    this.updatePaused();
  }

  private playWave(wave: Wave) {
    this.audio.playExplosion();
    if (wave.captured) this.audio.playCapture();
    if (wave.destroyed) this.audio.playShield();
  }

  private select(position: Position | null) {
    this.pendingCell = position;
    this.view.setSelectedCell(position);
  }
}

/** Where to tap to do what a hint says, if that is on the board and not among the power-ups. */
function findHintedCells(state: GameState, hint: Action, aiming: PowerUp | null): Position[] {
  if (typeof hint !== 'object' || 'pick' in hint) return [];
  if ('x' in hint) return aiming ? [] : [hint];
  if (hint.use !== aiming) return [];
  if ('at' in hint) return [hint.at];
  return getTargets(state, hint.use).filter(
    (position) => 'playerId' in hint && getCell(state.board, position)!.owner === hint.playerId,
  );
}
