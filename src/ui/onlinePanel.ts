import type { RoomView } from '../app/online';
import { AI_COUNTS, pickOptions } from '../app/settings';
import type { GameOptions } from '../app/settings';
import type { EngineId } from '../engines/engine';
import { MAX_PLAYERS } from '../game/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import type { RoomErrorReason } from '../net/connection';
import { createRoomLink, parseRoomCode } from '../net/roomCode';
import { playerColor } from '../theme';
import { describeAIs } from './aiSetting';
import { describeBoard } from './boardSetting';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { GameForm } from './gameForm';
import type { GameFormHandlers } from './gameForm';
import { helpMark } from './helpMark';
import { describeHints } from './hintSetting';
import { describeMode } from './modeSetting';
import { describePowerUpRules } from './partyDialog';
import { icon } from './icons/icons';
import type { IconName } from './icons/icons';
import { PlayerDialog } from './playerDialog';
import { describeSeries } from './seriesSetting';
import { findScore, showScore } from './standings';
import { describeTimer } from './timerSetting';
import { VotePanel } from './votePanel';
import type { VoteHandlers } from './votePanel';

const ERROR_TEXT: Record<RoomErrorReason, string> = {
  'code-taken': 'Could not find a free room code. Please try again.',
  'not-found': 'No room with that code. Check it with the host.',
  unreachable: 'Could not connect. Check your internet connection and try again.',
  full: 'That room is full.',
  version: 'You and the host have different versions of the game. Both reload the page.',
  replaced: 'You joined this room from another tab.',
  lost: 'Lost the connection to the host.',
};

export interface OnlinePanelHandlers extends Omit<GameFormHandlers, 'onChange'>, VoteHandlers {
  onCreate(name: string): void;
  onJoin(code: string, name: string): void;
  onOptions(options: GameOptions): void;
  /** Players are given by index in the lobby's list. Null means no co-host. */
  onCoHost(index: number | null): void;
  onHandOver(index: number): void;
  /** Leaves the room, or stops connecting to one. */
  onLeave(): void;
  onBack(): void;
  /** `inRoom` is whether that leaves out what does not apply to a room. */
  onHelp(): void;
  onSettings(): void;
}

/** Menu for creating or joining a room, and the room itself. */
export class OnlinePanel {
  readonly element: HTMLElement;
  private readonly content: HTMLElement;
  private readonly entry: HTMLElement;
  private readonly roomView: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private readonly codeInput: HTMLInputElement;
  private readonly status: HTMLElement;
  private readonly copyButton: HTMLButtonElement;
  private readonly form: GameForm;
  private readonly vote: VotePanel;
  /** Keeps saying when the next game of a series starts. */
  private readonly countdown = new Countdown(() => this.showOptions());
  private readonly playerDialog: PlayerDialog;
  private room: RoomView | null = null;
  private connecting = false;

  constructor(private readonly handlers: OnlinePanelHandlers) {
    this.element = createElement(`
      <div class="menu-panel">
        <div class="menu-content">
          <div class="menu-header">
            <h1>Play Online</h1>
            <div>
              <button type="button" class="link-btn help-btn">Help</button>
              <button type="button" class="link-btn settings-btn">Settings</button>
            </div>
          </div>
          <div class="online-entry">
            <label class="setting-group field">
              <span class="setting-label">Your Name</span>
              <input type="text" class="text-input online-name" maxlength="${MAX_NAME_LENGTH}"
                autocomplete="off" spellcheck="false" />
            </label>
            <form class="setting-group join-form">
              <label class="field">
                <span class="setting-label">Join a Room</span>
                <input type="text" class="text-input room-code-input" placeholder="Room code"
                  autocomplete="off" autocapitalize="characters" spellcheck="false" />
              </label>
              <button type="submit" class="primary-btn">Join</button>
            </form>
            <div class="divider">or</div>
            <button type="button" class="secondary-btn create-btn">Create a Room</button>
            <p class="online-status" role="status"></p>
            <button type="button" class="text-btn back-btn">Back</button>
          </div>
          <div class="online-room">
            <div class="room-code-row">
              <div>
                <div class="setting-label">Room Code</div>
                <div class="room-code"></div>
              </div>
              <button type="button" class="hud-btn copy-btn">Copy Link</button>
            </div>
            <div class="menu-columns">
              <div class="players-column">
                <div class="setting-label">
                  <span>Players${helpMark('order', 'Players')}</span>
                </div>
                <div class="name-list room-players" aria-live="polite"></div>
              </div>
            </div>
            <p class="guest-options"></p>
          </div>
        </div>
      </div>
    `);
    this.content = query(this.element, '.menu-content');
    this.entry = query(this.element, '.online-entry');
    this.roomView = query(this.element, '.online-room');
    this.nameInput = query<HTMLInputElement>(this.element, '.online-name');
    this.codeInput = query<HTMLInputElement>(this.element, '.room-code-input');
    this.status = query(this.element, '.online-status');
    this.copyButton = query<HTMLButtonElement>(this.element, '.copy-btn');

    const formHandlers = {
      ...handlers,
      onChange: (change: Partial<GameOptions>) => this.changeOptions(change),
    };
    this.form = new GameForm(AI_COUNTS.slice(0, MAX_PLAYERS), formHandlers, true);
    this.vote = new VotePanel(handlers);
    const leaveButton = createElement(
      '<button type="button" class="text-btn leave-btn">Leave Room</button>',
    );
    leaveButton.addEventListener('click', () => handlers.onLeave());
    this.form.actions.append(leaveButton);
    query(this.element, '.players-column .setting-label').append(this.form.playerOptions);
    query(this.element, '.menu-columns').append(this.form.options);
    this.roomView.append(this.vote.element, this.form.startRow, this.form.actions);

    const indexOf = (name: string) => this.room?.lobby.players.indexOf(name) ?? -1;
    this.playerDialog = new PlayerDialog({
      onCoHost: (name) => handlers.onCoHost(name === null ? null : indexOf(name)),
      onHandOver: (name) => handlers.onHandOver(indexOf(name)),
    });
    this.element.append(this.playerDialog.element);

    query(this.element, '.help-btn').addEventListener('click', handlers.onHelp);
    query(this.element, '.settings-btn').addEventListener('click', handlers.onSettings);
    query(this.element, '.join-form').addEventListener('submit', (event) => {
      event.preventDefault();
      this.join();
    });
    query(this.element, '.create-btn').addEventListener('click', () =>
      handlers.onCreate(this.nameInput.value),
    );
    query(this.element, '.back-btn').addEventListener('click', () => {
      if (this.connecting) handlers.onLeave();
      else handlers.onBack();
    });
    this.copyButton.addEventListener('click', () => void this.copyLink());
    this.showEntry({ connecting: false, error: null });
  }

  /** Fills in what is already known. */
  setEngine(id: EngineId) {
    this.form.setEngine(id);
  }

  prefill({ name, code }: { name: string; code?: string }) {
    this.nameInput.value = name;
    if (code) this.codeInput.value = code;
  }

  showEntry({ connecting, error }: { connecting: boolean; error: RoomErrorReason | null }) {
    this.room = null;
    this.countdown.set(null);
    this.playerDialog.keepOnlyFor([]);
    this.connecting = connecting;
    this.content.classList.remove('with-form');
    this.entry.hidden = false;
    this.roomView.hidden = true;
    for (const control of this.entry.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      'input, button:not(.back-btn)',
    )) {
      control.disabled = connecting;
    }
    query(this.entry, '.back-btn').textContent = connecting ? 'Cancel' : 'Back';
    this.setStatus(connecting ? 'Connecting…' : error ? ERROR_TEXT[error] : '', error !== null);
  }

  showRoom(room: RoomView) {
    this.room = room;
    this.countdown.set(room.nextGameAt);
    this.connecting = false;
    this.entry.hidden = true;
    this.roomView.hidden = false;
    const { lobby, isHost, code, canStart, voteEndsAt } = room;
    const { startsVote } = lobby;
    // The host's settings need the space.
    this.content.classList.toggle('with-form', isHost && !lobby.vote);
    this.roomView.classList.toggle('is-voting', lobby.vote !== null);

    query(this.roomView, '.room-code').textContent = code;
    query(this.roomView, '.room-players').replaceChildren(
      ...lobby.order.map((index, seat) => {
        const aiName = lobby.aiNames[index - lobby.players.length];
        const name = aiName ?? lobby.players[index];
        const row = createPlayerRow(name, seat, aiName ? 'AI' : seat === lobby.you ? 'You' : '');
        const badges = query(row, '.player-badges');
        if (index === 0) badges.append(createBadge('host', 'Host'));
        if (index === lobby.coHost) badges.append(createBadge('coHost', 'Co-host'));
        showScore(row, lobby, findScore(lobby, seat));
        if (isHost && !aiName && seat !== lobby.you) {
          const button = createElement(
            `<button type="button" class="player-menu-btn">${icon('more')}</button>`,
          );
          button.setAttribute('aria-label', `Options for ${name}`);
          row.append(button);
          // The whole row is easier to hit, and includes the button.
          row.classList.add('has-menu');
          row.addEventListener('click', () =>
            this.playerDialog.open(name, index === lobby.coHost),
          );
        }
        return row;
      }),
      // People who left, in case they come back.
      ...lobby.scores
        .filter((score) => score.seat === null)
        .map((score) => {
          const row = createPlayerRow(score.name, null, score.isAI ? 'AI' : '');
          showScore(row, lobby, score);
          return row;
        }),
    );

    this.playerDialog.keepOnlyFor(isHost ? lobby.players : []);

    query(this.roomView, '.guest-options').hidden = isHost || lobby.vote !== null;
    this.vote.update({ vote: lobby.vote, voteEndsAt, you: lobby.you, canManage: isHost });
    const maxAI = MAX_PLAYERS - lobby.players.length;
    this.form.update(lobby, { maxAI, canManage: isHost, canStart, startsVote });
    this.showOptions();
  }

  /** Tells guests what they are about to play, and when. */
  private showOptions() {
    if (!this.room) return;
    const { lobby, nextGameAt } = this.room;
    const starter = findScore(lobby, lobby.first)?.name;
    // Votes are not about these, so they are worth knowing before.
    const rules = describePowerUpRules(lobby);
    const setup = lobby.startsVote
      ? `Everyone votes on the mode and board${rules && ` (in Party: ${rules})`}`
      : `${describeMode(lobby)}, ${describeBoard(lobby)}`;
    const options = `${setup}, ${describeAIs(lobby)}, ${describeTimer(lobby)}${describeHints(lobby)}${describeSeries(lobby)}`;
    let status = 'Waiting for the host to start…';
    if (nextGameAt !== null) {
      const seconds = Math.ceil(Math.max(0, nextGameAt - Date.now()) / 1000);
      status = `The next game starts in ${seconds}.`;
    }
    query(this.roomView, '.guest-options').textContent = lobby.inGame
      ? 'A game is still being played. You can join the next one.'
      : `${options}. ${starter} goes first. ${status}`;
  }

  private join() {
    const code = parseRoomCode(this.codeInput.value);
    if (!code) {
      this.setStatus('Enter the 5-character room code, or paste the link.', true);
      return;
    }
    this.codeInput.value = code;
    this.handlers.onJoin(code, this.nameInput.value);
  }

  private changeOptions(change: Partial<GameOptions>) {
    if (!this.room) return;
    this.handlers.onOptions({ ...pickOptions(this.room.lobby), ...change });
  }

  private async copyLink() {
    if (!this.room) return;
    const link = createRoomLink(location.href, this.room.code);
    try {
      await navigator.clipboard.writeText(link);
      this.copyButton.textContent = 'Copied!';
    } catch {
      // No clipboard access; the code on screen still works.
      this.copyButton.textContent = 'Use the code';
    }
    setTimeout(() => (this.copyButton.textContent = 'Copy Link'), 2000);
  }

  private setStatus(text: string, isError: boolean) {
    this.status.textContent = text;
    this.status.classList.toggle('error', isError);
  }
}

/** A picture, because names need the space on phones. */
function createBadge(name: IconName, meaning: string): HTMLElement {
  return createElement(
    `<span class="player-badge" role="img" aria-label="${meaning}" title="${meaning}">${icon(name)}</span>`,
  );
}

/**
 * Names come from other people, so they are only ever inserted as text. The seat is null for
 * someone who is not here any more.
 */
function createPlayerRow(name: string, seat: number | null, note: string): HTMLElement {
  const row = createElement(`
    <div class="name-row">
      <span class="player-dot"></span>
      <span class="player-name"></span>
      <span class="name-suffix"></span>
      <span class="player-badges"></span>
      <span class="player-score"></span>
    </div>
  `);
  query(row, '.name-suffix').hidden = !note;
  row.classList.toggle('absent', seat === null);
  row.style.setProperty('--player-color', seat === null ? 'var(--border)' : playerColor(seat));
  query(row, '.player-name').textContent = name;
  query(row, '.name-suffix').textContent = note && `(${note})`;
  return row;
}
