import type { HudStatus } from '../app/controller';
import type { Emote } from '../game/emotes';
import { getCurrentPlayer, getMover, hasHint } from '../game/engine';
import type { GameState, Player, PowerUp, ZoneKind } from '../game/types';
import { getRoundsClosed } from '../game/zones';
import type { Match } from '../match/contest';
import { playerColor } from '../theme';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { icon, withIcons } from './icons/icons';
import { PlayerList, playerSuffix, setPlayerLabel } from './playerList';
import { PowerTray } from './powerTray';
import type { PowerTrayHandlers } from './powerTray';
import { QuitButton } from './quitButton';

/** What is in square brackets is left out on small screens. Curly brackets are icons. */
const ZONE_NOTES: Record<ZoneKind, { soon: string; now: string }> = {
  closed: { soon: '{closed} Closes', now: '{closed} [Closed for ]' },
  clear: { soon: '{clear} Clears', now: '{clear} [Wall for ]' },
  freeze: { soon: '{freeze} Freezes', now: '{freeze} [Frozen for ]' },
};

/** When the countdown changes colour. */
const HURRY_MS = 10_000;

interface HudHandlers extends PowerTrayHandlers {
  onOpenEmotes(): void;
  onOpenSettings(): void;
  onPause(): void;
  onUndo(): void;
  onHint(): void;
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
  }, true);
  private readonly pauseButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly hintButton: HTMLButtonElement;
  private readonly quitButton: QuitButton;
  private readonly emoteButton: HTMLButtonElement;
  private readonly players = new PlayerList();
  private readonly powerTray: PowerTray;
  /** The markup of the note on screen. */
  private shownNote = '';
  /** Which game of a series this is, if it is one. */
  private gameNumber = '';

  constructor(handlers: HudHandlers) {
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
              ${icon('say')} <span class="btn-label">Say</span>
            </button>
            <button type="button" class="hud-btn pause-btn" aria-label="Pause">
              ${icon('pause')} <span class="btn-label">Pause</span>
            </button>
            <button type="button" class="hud-btn undo-btn" title="Undo your last move" aria-label="Undo">
              ${icon('undo')} <span class="btn-label">Undo</span>
            </button>
            <button type="button" class="hud-btn hint-btn">
              ${icon('hint')} <span class="btn-label">Hint</span> <b class="hints-left"></b>
            </button>
          </div>
        </div>
        <button type="button" class="hud-btn settings-open-btn" title="Settings" aria-label="Settings">
          ${icon('settings')}
        </button>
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

    query(this.element, '.settings-open-btn').addEventListener('click', handlers.onOpenSettings);
    this.pauseButton.addEventListener('click', handlers.onPause);
    this.undoButton.addEventListener('click', handlers.onUndo);
    this.hintButton = query<HTMLButtonElement>(this.element, '.hint-btn');
    this.hintButton.addEventListener('click', handlers.onHint);
    this.quitButton = new QuitButton(handlers.onQuit);
    query(this.element, '.hud-controls').append(this.quitButton.element);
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
    this.quitButton.setOnline(online);
    this.showHints(status);
    this.showNote(state);

    this.players.update(state, status);
    this.powerTray.update(state, status);
  }

  private showHints({ hasHints, canHint, hintsLeft, hint }: HudStatus) {
    const isLimited = hintsLeft !== Infinity;
    this.hintButton.hidden = !hasHints;
    this.hintButton.disabled = !canHint;
    this.hintButton.classList.toggle('active', hint !== null);
    query(this.hintButton, '.hints-left').textContent = isLimited ? String(hintsLeft) : '';
    const left = isLimited ? ` (${hintsLeft} left)` : '';
    this.hintButton.title = this.hintButton.ariaLabel = `Show me a good move${left}`;
  }

  setMatch({ series, inGame }: Match) {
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
      this.setNote('{grounded} Grounded[, no blasts]');
      return;
    }
    if (state.phase === 'playing' && hasHint(state)) {
      this.setNote('{hint} [With a ]hint');
      return;
    }
    const missed = state.party?.missed.at(-1);
    if (state.moverId !== current.id) this.setPlayerNote('Moving for ', current);
    else if (missed !== undefined && state.party!.skipped[missed] === 'done') {
      this.setPlayerNote('{skip} Skipped ', state.players[missed]);
    } else if (missed !== undefined) this.setPlayerNote('{noMove} [No move for ]', state.players[missed]);
    else if (last?.action === 'skip') this.setPlayerNote('Skipped ', state.players[last.moverId]);
    else this.setNote(describeZone(state) || this.gameNumber);
  }

  private setPlayerNote(text: string, { id, name: playerName }: Player) {
    this.note.hidden = false;
    this.note.style.setProperty('--player-color', playerColor(id));
    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = playerName;
    this.note.innerHTML = this.shownNote = toNoteHtml(text);
    this.note.append(name);
    this.shownNote += name.outerHTML;
  }

  /** Shows a text, if there is one. */
  private setNote(text: string) {
    this.note.hidden = !text;
    const html = toNoteHtml(text);
    // Setting the same note again could have it read out again.
    if (this.shownNote !== html) this.note.innerHTML = this.shownNote = html;
  }
}

/** What is in square brackets is left out on small screens. Curly brackets are icons. */
function toNoteHtml(text: string): string {
  return withIcons(text).replace('[', '<span class="note-detail">').replace(']', '</span>');
}

function describeZone(state: GameState): string {
  const { party, phase } = state;
  if (!party?.zone || phase !== 'playing') return '';
  const rounds = getRoundsClosed(party);
  const { soon, now } = ZONE_NOTES[party.zone.kind];
  if (rounds === 0) return `${soon}[ next round]`;
  return `${now}${rounds} round${rounds === 1 ? '' : 's'}`;
}
