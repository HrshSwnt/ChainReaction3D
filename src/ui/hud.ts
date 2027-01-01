import type { HudStatus } from '../app/controller';
import { getCurrentPlayer, getMover, isAlive } from '../game/engine';
import { nameSuffix } from '../game/names';
import type { GameState, Player } from '../game/types';
import { PLAYER_COLORS } from '../theme';
import { Countdown } from './countdown';
import { createElement, query } from './dom';

/** When the countdown changes colour. */
const HURRY_MS = 10_000;

interface HudHandlers {
  onPause(): void;
  onUndo(): void;
  /** Ends a game on this device, or leaves an online room. */
  onQuit(): void;
}

/** In-game overlay: whose turn it is, who is still in, and the controls. */
export class Hud {
  readonly element: HTMLElement;
  private readonly currentPlayer: HTMLElement;
  private readonly currentName: HTMLElement;
  private readonly note: HTMLElement;
  private readonly thinking: HTMLElement;
  private readonly timeLeft: HTMLElement;
  private readonly countdown = new Countdown((msLeft) => {
    this.timeLeft.textContent = String(Math.ceil(msLeft / 1000));
    this.timeLeft.classList.toggle('hurry', msLeft <= HURRY_MS);
  });
  private readonly pauseButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly quitButton: HTMLButtonElement;
  private readonly players: HTMLElement;
  private online = false;
  /** Runs out if leaving is not confirmed. */
  private confirmTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly handlers: HudHandlers) {
    this.element = createElement(`
      <div class="hud-panel">
        <div class="hud-top">
          <div class="current-player">
            <span class="player-dot"></span>
            <div class="current-text" aria-live="polite">
              <span class="player-label"></span>
              <span class="turn-note"></span>
            </div>
            <span class="ai-thinking" role="img" aria-label="Thinking">
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
            </span>
            <span class="countdown" role="timer" aria-label="Seconds left"></span>
          </div>
          <div class="hud-controls">
            <button type="button" class="hud-btn pause-btn" aria-label="Pause">
              <svg viewBox="0 0 10 12" aria-hidden="true"><path d="M1 0h3v12H1zM6 0h3v12H6z" /></svg>
              <span class="btn-label">Pause</span>
            </button>
            <button type="button" class="hud-btn undo-btn" title="Undo your last move" aria-label="Undo">
              ↶ <span class="btn-label">Undo</span>
            </button>
            <button type="button" class="hud-btn quit-btn"></button>
          </div>
        </div>
        <div class="hud-players"></div>
      </div>
    `);
    this.currentPlayer = query(this.element, '.current-player');
    this.currentName = query(this.element, '.current-player .player-label');
    this.note = query(this.element, '.turn-note');
    this.thinking = query(this.element, '.ai-thinking');
    this.timeLeft = query(this.element, '.countdown');
    this.pauseButton = query<HTMLButtonElement>(this.element, '.pause-btn');
    this.undoButton = query<HTMLButtonElement>(this.element, '.undo-btn');
    this.players = query(this.element, '.hud-players');

    this.pauseButton.addEventListener('click', handlers.onPause);
    this.undoButton.addEventListener('click', handlers.onUndo);
    this.quitButton = query<HTMLButtonElement>(this.element, '.quit-btn');
    this.quitButton.addEventListener('click', () => this.handleQuit());
  }

  update(state: GameState, status: HudStatus) {
    const { waiting, canUndo, online, you, away, turnEndsAt, pause, canPause, pausesLeft } = status;
    const current = getCurrentPlayer(state);
    const mover = getMover(state);
    this.currentPlayer.style.setProperty('--player-color', PLAYER_COLORS[mover.id].hex);
    const suffix = (player: Player) => {
      if (away.has(player.id)) return ' (Away)';
      return player.id === you ? ' (You)' : nameSuffix(player);
    };
    setPlayerLabel(this.currentName, mover.name, suffix(mover));
    this.showNote(state);
    // Someone who has gone is played by the AI, so their time does not matter.
    const countTo = away.has(mover.id) ? null : turnEndsAt;
    this.timeLeft.hidden = countTo === null;
    this.countdown.set(countTo);
    this.thinking.hidden = !waiting || countTo !== null || pause !== null;
    this.pauseButton.disabled = !canPause;
    this.pauseButton.title = online ? `Pause the game (${pausesLeft} left)` : 'Pause the game';
    this.undoButton.hidden = online;
    this.undoButton.disabled = !canUndo;
    if (this.online !== online || !this.quitButton.textContent) this.resetQuit(online);

    this.players.replaceChildren(
      ...state.players.map((player) => {
        const item = createElement(`
          <div class="player-item">
            <span class="player-dot"></span>
            <span class="player-label"></span>
          </div>
        `);
        setPlayerLabel(query(item, '.player-label'), player.name, suffix(player));
        item.style.setProperty('--player-color', PLAYER_COLORS[player.id].hex);
        item.classList.toggle('active', player.id === current.id);
        item.classList.toggle('eliminated', !isAlive(state, player.id));
        return item;
      }),
    );
  }

  /** Explains a turn that did not simply pass to the next player. */
  private showNote(state: GameState) {
    const current = getCurrentPlayer(state);
    const last = state.actions.at(-1);
    let about: Player | null = null;
    if (state.moverId !== current.id) about = current;
    else if (last?.action === 'skip') about = state.players[last.moverId];

    this.note.hidden = about === null;
    if (!about) return;
    this.note.style.setProperty('--player-color', PLAYER_COLORS[about.id].hex);
    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = about.name;
    this.note.replaceChildren(about === current ? 'Moving for ' : 'Skipped ', name);
  }

  /** Leaving affects other people online, so there it takes a second tap. */
  private handleQuit() {
    if (!this.online || this.confirmTimer !== undefined) {
      this.resetQuit(this.online);
      this.handlers.onQuit();
      return;
    }
    this.quitButton.textContent = 'Really leave?';
    this.confirmTimer = setTimeout(() => this.resetQuit(this.online), 3000);
  }

  private resetQuit(online: boolean) {
    clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    this.online = online;
    this.quitButton.textContent = online ? 'Leave' : '⟳ New';
  }
}

/**
 * Shows a name that shortens to fit, keeping what follows it in full. Names are typed by
 * players, so they are only ever inserted as text.
 */
function setPlayerLabel(label: HTMLElement, name: string, suffix: string) {
  const nameElement = document.createElement('span');
  nameElement.className = 'player-name';
  nameElement.textContent = name;
  label.replaceChildren(nameElement, suffix);
  label.title = name;
}
