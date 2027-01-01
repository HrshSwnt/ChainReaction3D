import type { HudStatus } from '../app/controller';
import type { Emote } from '../game/emotes';
import { getCurrentPlayer, getMover } from '../game/engine';
import type { GameState, Player, PowerUp, ZoneKind } from '../game/types';
import { getRoundsClosed } from '../game/zones';
import type { Lobby } from '../net/protocol';
import { playerColor } from '../theme';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { PlayerList, playerSuffix, setPlayerLabel } from './playerList';
import { PowerTray } from './powerTray';
import type { PowerTrayHandlers } from './powerTray';

/** What is in square brackets is left out on small screens. */
const ZONE_NOTES: Record<ZoneKind, { soon: string; now: string }> = {
  closed: { soon: '🚧 Closes', now: '🚧 [Closed for ]' },
  clear: { soon: '🧱 Clears', now: '🧱 [Wall for ]' },
  freeze: { soon: '❄️ Freezes', now: '❄️ [Frozen for ]' },
};

/** When the countdown changes colour. */
const HURRY_MS = 10_000;

/** An open door, with a hole for its handle. */
const DOOR_ICON = `
  <svg class="door-icon" viewBox="0 0 16 16" aria-hidden="true">
    <path fill-rule="evenodd" d="M3 2l7-2v16l-7-2zM7.2 7v2h1.3V7z" />
    <path d="M11 2h3v12h2v1.5h-5V14h1.5V3.5H11zM0 14h2v1.5H0z" />
  </svg>`;

interface HudHandlers extends PowerTrayHandlers {
  onOpenEmotes(): void;
  onOpenThemes(): void;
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
  private readonly emoteButton: HTMLButtonElement;
  private readonly players = new PlayerList();
  private readonly powerTray: PowerTray;
  private online = false;
  /** Which game of a series this is, if it is one. */
  private gameNumber = '';
  /** Runs out if leaving is not confirmed. */
  private confirmTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly handlers: HudHandlers) {
    this.element = createElement(`
      <div class="hud-panel">
        <div class="hud-top">
          <div class="current-player">
            <span class="player-dot"></span>
            <span class="player-label" aria-live="polite"></span>
            <span class="ai-thinking" role="img" aria-label="Thinking">
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
            </span>
            <span class="countdown" role="timer" aria-label="Seconds left"></span>
            <span class="turn-note" aria-live="polite"></span>
          </div>
          <div class="hud-controls">
            <button type="button" class="hud-btn emote-open-btn" aria-label="Send a message">
              😊 <span class="btn-label">Say</span>
            </button>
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
        <button type="button" class="hud-btn theme-open-btn" title="Theme" aria-label="Theme">🎨</button>
      </div>
    `);
    this.currentPlayer = query(this.element, '.current-player');
    this.currentName = query(this.element, '.current-player .player-label');
    this.note = query(this.element, '.turn-note');
    this.thinking = query(this.element, '.ai-thinking');
    this.timeLeft = query(this.element, '.countdown');
    this.pauseButton = query<HTMLButtonElement>(this.element, '.pause-btn');
    this.undoButton = query<HTMLButtonElement>(this.element, '.undo-btn');
    this.powerTray = new PowerTray(handlers);
    this.element.append(this.players.element, this.powerTray.element);
    this.emoteButton = query<HTMLButtonElement>(this.element, '.emote-open-btn');
    this.emoteButton.addEventListener('click', handlers.onOpenEmotes);

    query(this.element, '.theme-open-btn').addEventListener('click', handlers.onOpenThemes);
    this.pauseButton.addEventListener('click', handlers.onPause);
    this.undoButton.addEventListener('click', handlers.onUndo);
    this.quitButton = query<HTMLButtonElement>(this.element, '.quit-btn');
    this.quitButton.addEventListener('click', () => this.handleQuit());
  }

  update(state: GameState, status: HudStatus) {
    const { waiting, canUndo, online, away, turnEndsAt, pause, canPause, pausesLeft } = status;
    const mover = getMover(state);
    this.currentPlayer.style.setProperty('--player-color', playerColor(mover.id));
    setPlayerLabel(this.currentName, mover.name, playerSuffix(mover, status));
    // Someone who has gone is played by the AI, so their time does not matter.
    const countTo = away.has(mover.id) ? null : turnEndsAt;
    this.timeLeft.hidden = countTo === null;
    this.countdown.set(countTo);
    this.thinking.hidden = !waiting || countTo !== null || pause !== null;
    this.pauseButton.disabled = !canPause;
    this.pauseButton.title = online ? `Pause the game (${pausesLeft} left)` : 'Pause the game';
    this.emoteButton.hidden = !status.hasEmotes;
    this.emoteButton.disabled = !status.canEmote;
    this.undoButton.hidden = online;
    this.undoButton.disabled = !canUndo;
    if (this.online !== online || !this.quitButton.textContent) this.resetQuit(online);
    this.showNote(state);

    this.players.update(state, status);
    this.powerTray.update(state, status);
  }

  setSeries({ series, inGame }: Lobby) {
    // The game is over as soon as the last move is made, but that is still being shown.
    if (!inGame) return;
    this.gameNumber = series ? `Game ${series.played + 1} of ${series.length}` : '';
  }

  showPowerUp(playerId: number, powerUp: PowerUp) {
    this.players.showPowerUp(playerId, powerUp);
  }

  showEmote(playerId: number, emote: Emote) {
    this.players.showEmote(playerId, emote);
  }

  /** Explains a turn that is not like any other. */
  private showNote(state: GameState) {
    const current = getCurrentPlayer(state);
    const last = state.actions.at(-1);
    if (state.moverId === current.id && state.party?.grounded.includes(current.id)) {
      this.setNote('⛓️ [Only their ]own cells');
      return;
    }
    const missed = state.party?.missed.at(-1);
    if (state.moverId !== current.id) this.setPlayerNote('Moving for ', current);
    else if (missed !== undefined) this.setPlayerNote('🚫 [No move for ]', state.players[missed]);
    else if (last?.action === 'skip') this.setPlayerNote('Skipped ', state.players[last.moverId]);
    else this.setNote(describeZone(state) || (this.online ? this.gameNumber : ''));
  }

  private setPlayerNote(text: string, { id, name: playerName }: Player) {
    this.note.hidden = false;
    this.note.style.setProperty('--player-color', playerColor(id));
    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = playerName;
    this.note.innerHTML = toNoteHtml(text);
    this.note.append(name);
  }

  /** Shows a text, if there is one. */
  private setNote(text: string) {
    this.note.hidden = !text;
    const html = toNoteHtml(text);
    // Setting the same note again could have it read out again.
    if (this.note.innerHTML !== html) this.note.innerHTML = html;
  }

  /** Leaving affects other people online, so there it takes a second tap. */
  private handleQuit() {
    if (!this.online || this.confirmTimer !== undefined) {
      this.resetQuit(this.online);
      this.handlers.onQuit();
      return;
    }
    this.quitButton.innerHTML = 'Really<span class="btn-label"> leave</span>?';
    this.quitButton.ariaLabel = 'Really leave?';
    this.confirmTimer = setTimeout(() => this.resetQuit(this.online), 3000);
  }

  private resetQuit(online: boolean) {
    clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    this.online = online;
    const label = online ? 'Leave' : 'Exit';
    this.quitButton.innerHTML = `${DOOR_ICON} <span class="btn-label">${label}</span>`;
    this.quitButton.title = online ? 'Leave the room' : 'Exit to the menu';
    this.quitButton.ariaLabel = this.quitButton.title;
  }
}

/** What is in square brackets is left out on small screens. */
function toNoteHtml(text: string): string {
  return text.replace('[', '<span class="note-detail">').replace(']', '</span>');
}

function describeZone(state: GameState): string {
  const { party, phase } = state;
  if (!party?.zone || phase !== 'playing') return '';
  const rounds = getRoundsClosed(party);
  const { soon, now } = ZONE_NOTES[party.zone.kind];
  if (rounds === 0) return `${soon}[ next round]`;
  return `${now}${rounds} round${rounds === 1 ? '' : 's'}`;
}
