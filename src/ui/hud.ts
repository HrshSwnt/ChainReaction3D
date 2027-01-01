import type { HudStatus } from '../app/controller';
import { getCurrentPlayer, getMover, isAlive } from '../game/engine';
import { nameSuffix } from '../game/names';
import type { GameState, Player } from '../game/types';
import { PLAYER_COLORS } from '../theme';
import { createElement, query } from './dom';

/** When the countdown changes colour. */
const HURRY_MS = 10_000;

interface HudHandlers {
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
  private readonly countdown: HTMLElement;
  private turnEndsAt: number | null = null;
  private tick: ReturnType<typeof setInterval> | undefined;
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
            <button type="button" class="hud-btn undo-btn" title="Undo your last move">↶ Undo</button>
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
    this.countdown = query(this.element, '.countdown');
    this.undoButton = query<HTMLButtonElement>(this.element, '.undo-btn');
    this.players = query(this.element, '.hud-players');

    this.undoButton.addEventListener('click', handlers.onUndo);
    this.quitButton = query<HTMLButtonElement>(this.element, '.quit-btn');
    this.quitButton.addEventListener('click', () => this.handleQuit());
  }

  update(state: GameState, { waiting, canUndo, online, you, away, turnEndsAt }: HudStatus) {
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
    this.setCountdown(away.has(mover.id) ? null : turnEndsAt);
    this.thinking.hidden = !waiting || !this.countdown.hidden;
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

  private setCountdown(turnEndsAt: number | null) {
    this.countdown.hidden = turnEndsAt === null;
    if (turnEndsAt === this.turnEndsAt) return;
    this.turnEndsAt = turnEndsAt;
    clearInterval(this.tick);
    if (turnEndsAt === null) return;

    const show = () => {
      const msLeft = Math.max(0, turnEndsAt - Date.now());
      this.countdown.textContent = String(Math.ceil(msLeft / 1000));
      this.countdown.classList.toggle('hurry', msLeft <= HURRY_MS);
      if (msLeft === 0) clearInterval(this.tick);
    };
    this.tick = setInterval(show, 200);
    show();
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
