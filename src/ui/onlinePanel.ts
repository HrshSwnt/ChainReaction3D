import type { RoomView } from '../app/online';
import { AI_COUNTS } from '../app/settings';
import { MAX_PLAYERS } from '../game/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import type { RoomErrorReason } from '../net/connection';
import { pickOptions } from '../net/protocol';
import type { Lobby, LobbyScore, RoomOptions } from '../net/protocol';
import { createRoomLink, parseRoomCode } from '../net/roomCode';
import { playerColor } from '../theme';
import { AISetting, describeAIs } from './aiSetting';
import { BoardSetting, describeBoard } from './boardSetting';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { ModeSetting, describeMode } from './modeSetting';
import { PlayerDialog } from './playerDialog';
import { SeriesSetting, describeSeries } from './seriesSetting';
import { createTrophies, hasScores, isSeriesOn } from './standings';
import { TimerSetting, describeTimer } from './timerSetting';

const ERROR_TEXT: Record<RoomErrorReason, string> = {
  'code-taken': 'Could not find a free room code. Please try again.',
  'not-found': 'No room with that code. Check it with the host.',
  unreachable: 'Could not connect. Check your internet connection and try again.',
  full: 'That room is full.',
  version: 'You and the host have different versions of the game. Both reload the page.',
  replaced: 'You joined this room from another tab.',
  lost: 'Lost the connection to the host.',
};

export interface OnlinePanelHandlers {
  onCreate(name: string): void;
  onJoin(code: string, name: string): void;
  onOptions(options: RoomOptions): void;
  /** Players are given by index in the lobby's list. Null means no co-host. */
  onCoHost(index: number | null): void;
  onHandOver(index: number): void;
  onStart(): void;
  onEndSeries(): void;
  onClearScore(): void;
  /** Leaves the room, or stops connecting to one. */
  onLeave(): void;
  onBack(): void;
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
  private readonly helpButton: HTMLButtonElement;
  private readonly copyButton: HTMLButtonElement;
  private readonly startButton: HTMLButtonElement;
  private readonly mode = new ModeSetting((options) => this.changeOptions(options));
  private readonly board = new BoardSetting((options) => this.changeOptions(options));
  private readonly ai = new AISetting(AI_COUNTS.slice(0, MAX_PLAYERS), (options) =>
    this.changeOptions(options),
  );
  private readonly timer = new TimerSetting((options) => this.changeOptions(options));
  private readonly series = new SeriesSetting((options) => this.changeOptions(options));
  private readonly clearButton: HTMLButtonElement;
  private readonly endButton: HTMLButtonElement;
  /** Keeps saying when the next game of a series starts. */
  private readonly countdown = new Countdown(() => this.showOptions());
  private readonly playerDialog: PlayerDialog;
  private room: RoomView | null = null;
  private connecting = false;

  constructor(
    private readonly handlers: OnlinePanelHandlers,
    onHelp: () => void,
    onOpenThemes: () => void,
  ) {
    this.element = createElement(`
      <div class="menu-panel">
        <div class="menu-content">
          <div class="menu-header">
            <h1>Play Online</h1>
            <div>
              <button type="button" class="link-btn help-btn">Help</button>
              <button type="button" class="link-btn theme-link">Theme</button>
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
            <div class="setting-group room-names">
              <div class="setting-label">
                Players
                <span class="label-choice"></span>
              </div>
              <div class="name-list room-players" aria-live="polite"></div>
            </div>
            <div class="host-options"></div>
            <p class="guest-options"></p>
            <div class="start-row">
              <button type="button" class="primary-btn start-btn">Start Game</button>
            </div>
            <div class="room-actions">
              <button type="button" class="text-btn clear-btn">Clear Score</button>
              <button type="button" class="text-btn end-btn">End Series</button>
              <button type="button" class="text-btn leave-btn">Leave Room</button>
            </div>
          </div>
        </div>
      </div>
    `);
    this.content = query(this.element, '.menu-content');
    this.entry = query(this.element, '.online-entry');
    this.roomView = query(this.element, '.online-room');
    this.nameInput = query<HTMLInputElement>(this.element, '.online-name');
    this.codeInput = query<HTMLInputElement>(this.element, '.room-code-input');
    this.helpButton = query<HTMLButtonElement>(this.element, '.help-btn');
    this.status = query(this.element, '.online-status');
    this.copyButton = query<HTMLButtonElement>(this.element, '.copy-btn');
    this.startButton = query<HTMLButtonElement>(this.element, '.start-btn');

    query(this.element, '.host-options').append(
      this.mode.element,
      this.board.element,
      this.ai.element,
      this.timer.element,
    );

    this.clearButton = query<HTMLButtonElement>(this.element, '.clear-btn');
    this.endButton = query<HTMLButtonElement>(this.element, '.end-btn');
    query(this.element, '.room-names .label-choice').append(this.series.scoring);
    this.startButton.before(this.series.gameCount, this.series.surprise);

    const indexOf = (name: string) => this.room?.lobby.players.indexOf(name) ?? -1;
    this.playerDialog = new PlayerDialog({
      onCoHost: (name) => handlers.onCoHost(name === null ? null : indexOf(name)),
      onHandOver: (name) => handlers.onHandOver(indexOf(name)),
    });
    this.element.append(this.playerDialog.element);

    this.helpButton.addEventListener('click', onHelp);
    query(this.element, '.theme-link').addEventListener('click', onOpenThemes);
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
    query(this.element, '.leave-btn').addEventListener('click', () => handlers.onLeave());
    this.copyButton.addEventListener('click', () => void this.copyLink());
    this.startButton.addEventListener('click', () => handlers.onStart());
    this.clearButton.addEventListener('click', () => handlers.onClearScore());
    this.endButton.addEventListener('click', () => handlers.onEndSeries());
    this.showEntry({ connecting: false, error: null });
  }

  /** Fills in what is already known, without overwriting anything typed. */
  prefill({ name, code }: { name: string; code?: string }) {
    if (!this.nameInput.value) this.nameInput.value = name;
    if (code) this.codeInput.value = code;
  }

  showEntry({ connecting, error }: { connecting: boolean; error: RoomErrorReason | null }) {
    this.room = null;
    this.countdown.set(null);
    this.playerDialog.keepOnlyFor([]);
    this.connecting = connecting;
    this.content.classList.remove('hosting');
    this.entry.hidden = false;
    this.roomView.hidden = true;
    this.helpButton.hidden = true;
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
    this.helpButton.hidden = false;
    const { lobby, isHost, code, canStart } = room;
    // The host's settings need the space.
    this.content.classList.toggle('hosting', isHost);

    query(this.roomView, '.room-code').textContent = code;
    const isScored = hasScores(lobby);
    const addScore = (row: HTMLElement, score: LobbyScore | undefined) => {
      if (!score || !isScored) return row;
      if (score.trophies > 0) query(row, '.player-badges').append(createTrophies(score.trophies));
      const points = createElement('<span class="player-score"></span>');
      points.textContent = String(score.room[lobby.scoring]);
      points.title = lobby.scoring === 'wins' ? 'Games won' : 'Points';
      row.append(points);
      return row;
    };
    const scoreOf = (seat: number) => lobby.scores.find((score) => score.seat === seat);
    query(this.roomView, '.room-players').replaceChildren(
      ...lobby.players.map((name, seat) => {
        const row = createPlayerRow(name, seat, seat === lobby.you ? 'You' : '');
        const badges = query(row, '.player-badges');
        if (seat === 0) badges.append(createBadge('👑', 'Host'));
        if (seat === lobby.coHost) badges.append(createBadge('⭐', 'Co-host'));
        addScore(row, scoreOf(seat));
        if (isHost && seat !== lobby.you) {
          const button = createElement('<button type="button" class="player-menu-btn">⋯</button>');
          button.setAttribute('aria-label', `Options for ${name}`);
          row.append(button);
          // The whole row is easier to hit, and includes the button.
          row.classList.add('has-menu');
          row.addEventListener('click', () =>
            this.playerDialog.open(name, seat === lobby.coHost),
          );
        }
        return row;
      }),
      ...lobby.aiNames.map((name, i) => {
        const seat = lobby.players.length + i;
        return addScore(createPlayerRow(name, seat, 'AI'), scoreOf(seat));
      }),
      // People who left, in case they come back.
      ...lobby.scores
        .filter((score) => score.seat === null)
        .map((score) => {
          const row = createPlayerRow(score.name, null, score.isAI ? 'AI' : '');
          return addScore(row, score);
        }),
    );

    this.playerDialog.keepOnlyFor(isHost ? lobby.players : []);

    query(this.roomView, '.host-options').hidden = !isHost;
    query(this.roomView, '.guest-options').hidden = isHost;
    this.startButton.hidden = !isHost;
    this.mode.update(lobby);
    this.board.update(lobby);
    this.ai.update(lobby, MAX_PLAYERS - lobby.players.length);
    this.timer.update(lobby);
    this.series.update(lobby);
    this.series.scoring.hidden = !isHost;
    this.clearButton.hidden = !isHost || !isScored;
    // The length of a series is settled once it has begun.
    const isGoingOn = isSeriesOn(lobby);
    this.series.gameCount.hidden = !isHost || isGoingOn;
    this.series.surprise.hidden = !isHost || (!isGoingOn && lobby.gameCount === 1);
    this.endButton.hidden = !isHost || !isGoingOn;
    this.startButton.disabled = !canStart;
    this.startButton.textContent = canStart ? describeStart(lobby) : 'Waiting for Players…';
    this.showOptions();
  }

  /** Tells guests what they are about to play, and when. */
  private showOptions() {
    if (!this.room) return;
    const { lobby, nextGameAt } = this.room;
    const options = `${describeMode(lobby)}, ${describeBoard(lobby)}, ${describeAIs(lobby)}, ${describeTimer(lobby)}${describeSeries(lobby)}`;
    let status = 'Waiting for the host to start…';
    if (nextGameAt !== null) {
      const seconds = Math.ceil(Math.max(0, nextGameAt - Date.now()) / 1000);
      status = `The next game starts in ${seconds}.`;
    }
    query(this.roomView, '.guest-options').textContent = lobby.inGame
      ? 'A game is still being played. You can join the next one.'
      : `${options}. ${status}`;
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

  private changeOptions(change: Partial<RoomOptions>) {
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
function createBadge(icon: string, meaning: string): HTMLElement {
  return createElement(
    `<span class="player-badge" role="img" aria-label="${meaning}" title="${meaning}">${icon}</span>`,
  );
}

function describeStart({ series, gameCount }: Lobby): string {
  if (series && series.played < series.length) {
    return `Start Game ${series.played + 1} of ${series.length}`;
  }
  return gameCount > 1 ? 'Start Series' : 'Start Game';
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
    </div>
  `);
  query(row, '.name-suffix').hidden = !note;
  row.classList.toggle('absent', seat === null);
  row.style.setProperty('--player-color', seat === null ? 'var(--border)' : playerColor(seat));
  query(row, '.player-name').textContent = name;
  query(row, '.name-suffix').textContent = note && `(${note})`;
  return row;
}
