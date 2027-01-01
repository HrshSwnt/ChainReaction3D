import { Gate } from '../app/gate';
import { AI_THINK_MS, thinkAndChoose } from '../app/session';
import type { GameSession } from '../app/session';
import { TurnClock } from '../app/turnClock';
import { chooseMove } from '../game/ai';
import { findFeats } from '../game/awards';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { MAX_PLAYERS, MIN_PLAYERS, getMover, isTurnGoingOn, playAction } from '../game/engine';
import { MAX_NAME_LENGTH, generateNames } from '../game/names';
import { scoreGame } from '../game/score';
import { chooseTimeUpAction } from '../game/timeUp';
import type { TimeUpRule } from '../game/timeUp';
import type { Action, GameState } from '../game/types';
import { keepAlive } from './connection';
import type { Connection } from './connection';
import type { Inheritance } from './guestRoom';
import {
  BREAK_MS,
  MAX_PAUSE_MS,
  PAUSES_PER_PLAYER,
  PROTOCOL_VERSION,
  SEEDS,
  cleanName,
  fromWire,
  openGame,
  parseGuestMessage,
  restoreGame,
  toWire,
} from './protocol';
import type {
  GameSnapshot,
  HostMessage,
  Lobby,
  Member,
  PauseStatus,
  RejectReason,
  RoomOptions,
  Series,
  Succession,
  WireAction,
} from './protocol';
import { ScoreKeeper } from './scoreKeeper';
import type { Entrant } from './scoreKeeper';
import { pickSurprise } from './surprise';
import type { Setup } from './surprise';

/** How long a disconnected player has to return before the AI plays for them. */
export const RETURN_GRACE_MS = 20_000;
/**
 * A guest's own device acts when their time is up. This is how much longer to wait
 * to hear from it, in case their device is behind or has stopped responding.
 */
export const LATE_MOVE_MS = 5000;
/** How long a new connection has to introduce itself. */
const HELLO_TIMEOUT_MS = 10_000;

/** Less than the real cooldown, because messages can bunch up on the way. */
const MIN_EMOTE_GAP_MS = EMOTE_COOLDOWN_MS * 0.7;

/** More than anyone can do in a row while the host is still showing the first of them. */
const MAX_SENT = 8;

/** How long people have to follow to a new host before they lose their place in the room. */
const FOLLOW_MS = 15_000;

interface Guest extends Member {
  /** Null while disconnected. */
  connection: Connection | null;
  /** Whether that was on purpose. */
  hasLeft: boolean;
  /** When the AI may play for them; only meaningful while disconnected. */
  aiTakesOverAt: number;
  /** What they did, by position in the game, held until the game gets to it. */
  sent: Map<number, WireAction>;
  /** How many times they have been sent a whole game. */
  sync: number;
  lastEmoteAt: number;
}

interface RunningGame {
  snapshot: Omit<GameSnapshot, 'sync' | 'you' | 'away' | 'turnMsLeft' | keyof PauseStatus>;
  /** Stopped when the turn is not timed or has yet to begin. */
  clock: TurnClock;
  /** People by seat, with null for the host. AI players are not included. */
  seats: (Guest | null)[];
  hostSeat: number;
  /** Live view of who is disconnected, shared with the session. */
  away: Set<number>;
  /** Re-examines whether the awaited player can move now. */
  recheck: (() => void) | null;
  /** A connected guest who was just too late, whose device does not know that yet. */
  overruled: Guest | null;
  pause: { by: number; endsAt: number; timer: ReturnType<typeof setTimeout> } | null;
  isShowingPowerUp: boolean;
  /** By seat. */
  pausesUsed: number[];
  /** Keeps AI players waiting during a pause. */
  gate: Gate;
}

interface HostRoomEvents {
  onLobby(lobby: Lobby): void;
  /** Who is away, or whether the game is paused, has changed. */
  onStatus(): void;
  onEmote(playerId: number, emote: Emote): void;
  /** The break is over, so the host's device has to start the next game of the series. */
  onNextGame(): void;
}

/**
 * The host's side of a room. The host decides who is in which seat, checks every
 * move, passes moves on to the other guests, and runs the AI players.
 */
export class HostRoom {
  private guests: Guest[] = [];
  private options: RoomOptions;
  /** Enough for every seat, so that an AI player who is removed and added again keeps its name. */
  private aiNames: string[] = [];
  private game: RunningGame | null = null;
  /** Stays after the game ends, so that people can still talk over the result. */
  private latestGame: RunningGame | null = null;
  private lastGameId = 0;
  private closed = false;
  private scores = new ScoreKeeper();
  private series: Series | null = null;
  /** What the games of the series were played on so far. */
  private past: Setup[] = [];
  /** The countdown to the next game of a series. `endsAt` is null while it is on hold. */
  private nextGame: { endsAt: number | null; timer: ReturnType<typeof setTimeout> } | null = null;
  /** Secrets of everyone who is done with the result of the last game. */
  private ready = new Set<string>();
  private coHost: Guest | null = null;
  /** Who has been told how to take over. */
  private heir: Guest | null = null;

  constructor(
    private readonly host: Member,
    options: RoomOptions,
    private readonly events: HostRoomEvents,
  ) {
    this.options = this.fitOptions(options);
    this.nameAIs();
    this.scores.setPresent(this.entrants);
  }

  /** Carries on a room whose host is gone. Everyone else has yet to connect. */
  static takeOver(
    { token, options, aiNames, succession, hasHostLeft, game }: Inheritance,
    events: HostRoomEvents,
  ): HostRoom {
    const { members, seats, pausesUsed, lastGameId, scores, series, past } = succession;
    const host = members.find((member) => member.token === token)!;
    const room = new HostRoom(host, options, events);
    const graceEndsAt = Date.now() + RETURN_GRACE_MS;
    const [oldHost, ...others] = members.map(
      (member): Guest => ({
        ...member,
        connection: null,
        aiTakesOverAt: graceEndsAt,
        sent: new Map(),
        sync: 0,
        lastEmoteAt: 0,
      }),
    );
    if (hasHostLeft) Object.assign(oldHost, { aiTakesOverAt: 0, hasLeft: true });
    // The old host now counts as the last to have joined.
    room.guests = [...others, oldHost].filter((guest) => guest.token !== token);
    room.lastGameId = lastGameId;
    room.scores = new ScoreKeeper(scores);
    room.series = series;
    room.past = past;
    room.aiNames = aiNames;
    room.nameAIs();

    if (game && seats) {
      const everyone = [oldHost, ...others];
      const people = seats.map((i) => (everyone[i].token === token ? null : everyone[i]));
      game.snapshot.away.forEach((seat) => people[seat] && (people[seat].aiTakesOverAt = 0));
      const {
        sync: _sync,
        you: _you,
        away: _away,
        turnMsLeft: _turnMsLeft,
        ...snapshot
      } = game.snapshot;
      const running = room.beginGame(snapshot, people);
      running.pausesUsed = [...pausesUsed];
      const { pause } = game;
      const isPauserGone = pause !== null && hasHostLeft && people[pause.by!] === oldHost;
      if (pause && !isPauserGone) room.pause(running, pause.by!, pause.endsAt! - Date.now());
      room.updateAway(running);
    } else {
      room.guests = room.guests.filter((guest) => !guest.hasLeft);
      setTimeout(() => room.forgetAbsent(), FOLLOW_MS);
    }
    room.scores.setPresent(room.entrants);
    room.startBreak();
    return room;
  }

  get lobby(): Lobby {
    return this.lobbyFor(0);
  }

  get canStart(): boolean {
    return (
      this.game === null &&
      // During a series, the AI plays for anyone who is missing.
      (this.isSeriesOn || this.guests.every((guest) => guest.connection)) &&
      this.entrants.length >= MIN_PLAYERS
    );
  }

  private get isSeriesOn(): boolean {
    return this.series !== null && this.series.played < this.series.length;
  }

  /** Everyone who is in the next game, by seat. */
  private get entrants(): Entrant[] {
    return [
      ...[this.host, ...this.guests].map(({ token, name }) => ({ owner: token, name })),
      ...this.aiNames.slice(0, this.options.aiCount).map((name, i) => ({ owner: i, name })),
    ];
  }

  /** Whether the guest at this index in the lobby's list can be reached right now. */
  isConnected(index: number): boolean {
    return Boolean(this.guests[index - 1]?.connection);
  }

  /** Chooses who takes over if the host goes, by index in the lobby's list, or nobody. */
  setCoHost(index: number | null) {
    this.coHost = index === null ? null : (this.guests[index - 1] ?? null);
    this.announceLobby();
  }

  setOptions(options: RoomOptions) {
    this.options = this.fitOptions(options);
    this.announceLobby();
  }

  /** Handles someone connecting, whether new or returning. */
  accept(link: Connection) {
    const connection = keepAlive(link);
    if (this.closed) {
      connection.close();
      return;
    }
    const timeout = setTimeout(() => connection.close(), HELLO_TIMEOUT_MS);
    connection.onClose = () => clearTimeout(timeout);
    connection.onMessage = (data) => {
      const message = parseGuestMessage(data);
      if (message?.type !== 'hello') return;
      clearTimeout(timeout);
      if (message.version !== PROTOCOL_VERSION) reject(connection, 'version');
      else this.seat(connection, message.token, message.name);
    };
  }

  /** The host is done with the result of the last game. */
  setReady() {
    this.markReady(this.host);
  }

  /** Keeps the next game of a series from starting by itself. */
  hold() {
    if (!this.nextGame) return;
    clearTimeout(this.nextGame.timer);
    this.nextGame.endsAt = null;
    this.announceLobby();
  }

  /** Ends a series before its last game, without a winner. */
  endSeries() {
    if (this.game || !this.isSeriesOn) return;
    this.series = null;
    this.endBreak();
    this.removeAbsent();
    this.announceLobby();
  }

  /** Takes everyone back to 0, and a series back to its first game. */
  clearScore() {
    if (this.game) return;
    this.scores.clear();
    this.series = this.isSeriesOn ? { ...this.series!, played: 0 } : null;
    this.past = [];
    this.broadcast({ type: 'scoreCleared' });
    this.announceLobby();
  }

  /** Begins a game with everyone in the room, and a series if that is what the host chose. */
  start(): { state: GameState; session: GameSession } {
    if (!this.canStart) throw new Error('Not ready to start');
    this.endBreak();
    this.ready.clear();
    if (!this.isSeriesOn) {
      const { gameCount } = this.options;
      this.series = gameCount > 1 ? { length: gameCount, played: 0 } : null;
      this.past = [];
      this.scores.startSeries();
    }
    const { entrants } = this;
    const gameId = ++this.lastGameId;
    const snapshot = {
      ...this.options,
      gameId,
      first: this.scores.chooseFirst(entrants, gameId),
      seed: this.options.mode === 'party' ? Math.floor(Math.random() * SEEDS) : null,
      names: entrants.map(({ name }) => name),
      actions: [],
    };
    const game = this.beginGame(snapshot, [null, ...this.guests]);
    findAway(game);
    this.announceLobby();
    this.guests.forEach((guest) => this.sendGame(guest, game));
    return this.resume()!;
  }

  /** The running game, if any, ready to be played from where it is. */
  resume(): { state: GameState; session: GameSession } | null {
    const { game } = this;
    return game && { state: restoreGame(game.snapshot)!, session: this.createSession(game) };
  }

  private beginGame(snapshot: RunningGame['snapshot'], seats: RunningGame['seats']): RunningGame {
    const game: RunningGame = {
      snapshot,
      // Only keeps time. `waitForGuest` decides what happens when it runs out.
      clock: new TurnClock(() => {}),
      seats,
      hostSeat: seats.indexOf(null),
      away: new Set(),
      recheck: null,
      overruled: null,
      pause: null,
      isShowingPowerUp: false,
      pausesUsed: snapshot.names.map(() => 0),
      gate: new Gate(),
    };
    this.game = game;
    this.latestGame = game;
    return game;
  }

  /** Stops hosting. If there are guests, one of them takes over. */
  close(isLeaving: boolean) {
    this.closed = true;
    this.broadcast({ type: 'handOff', isLeaving });
    for (const { connection } of this.guests) {
      // Give the message a moment to go out before hanging up.
      if (connection) setTimeout(() => connection.close(), 500);
    }
    this.guests = [];
    this.endBreak();
    this.endGame();
  }

  private createSession(game: RunningGame): GameSession {
    const { snapshot, hostSeat } = game;
    const { turnSeconds, timeUp } = snapshot;
    return {
      online: true,
      you: hostSeat,
      runsAI: true,
      away: game.away,
      timeUp,
      hidesPowerUps: snapshot.hidePowerUps,
      get pause() {
        return game.pause && { by: game.pause.by, endsAt: game.pause.endsAt, canResume: true };
      },
      get pausesLeft() {
        return PAUSES_PER_PLAYER - game.pausesUsed[hostSeat];
      },
      setPaused: (paused) => this.setPaused(game, hostSeat, paused),
      startTurn: () => {
        const endsAt = turnSeconds ? Date.now() + turnSeconds * 1000 : null;
        game.clock.start(endsAt);
        return endsAt;
      },
      setShowingPowerUp: (isShowing) => {
        game.isShowingPowerUp = isShowing;
        updateClock(game);
      },
      isLocalTurn: (state) => state.moverId === hostSeat,
      nextAction: async (state, signal) => {
        if (!getMover(state).isAI) return this.waitForGuest(game, state, signal);
        const action = await thinkAndChoose(state, snapshot.difficulty);
        await game.gate.pass();
        return action;
      },
      canUndo: () => false,
      actionPlayed: (action, _before, after) => this.recordAction(game, action, after),
      gameEnded: () => this.startBreak(),
      sendEmote: (playerId, emote) => this.passOnEmote(game, playerId, emote),
    };
  }

  private waitForGuest(game: RunningGame, state: GameState, signal: AbortSignal): Promise<Action> {
    const guest = game.seats[state.moverId]!;
    const { timeUp } = game.snapshot;
    return new Promise((resolve) => {
      let takeover: ReturnType<typeof setTimeout> | undefined;
      const finish = (action: Action) => {
        clearTimeout(takeover);
        game.recheck = null;
        resolve(action);
      };
      game.recheck = () => {
        clearTimeout(takeover);
        const index = state.actions.length;
        const sent = guest.sent.get(index);
        if (sent !== undefined) {
          const action = fromWire(sent, state.board.size);
          if (isAllowed(state, action, timeUp)) {
            guest.sent.delete(index);
            finish(action);
            return;
          }
        }
        // What they did does not fit the game, so their board is out of step.
        if (guest.sent.size > 0) this.sendGame(guest, game);

        // Nobody is late during a pause. This is called again when it ends.
        if (game.pause) return;

        const { msLeft } = game.clock;
        const lateIn = msLeft === null ? Infinity : msLeft + LATE_MOVE_MS;
        const goneIn = guest.connection
          ? Infinity
          : Math.max(AI_THINK_MS, guest.aiTakesOverAt - Date.now());
        if (lateIn < goneIn) {
          takeover = setTimeout(() => {
            if (guest.connection) game.overruled = guest;
            finish(chooseTimeUpAction(state, timeUp));
          }, lateIn);
        } else if (goneIn < Infinity) {
          takeover = setTimeout(() => finish(chooseMove(state)!), goneIn);
        }
      };
      signal.addEventListener('abort', () => clearTimeout(takeover), { once: true });
      game.recheck();
    });
  }

  private recordAction(game: RunningGame, played: Action, after: GameState) {
    if (this.game !== game) return;
    const { gameId, boardSize, actions } = game.snapshot;
    const action = toWire(played, boardSize);
    const index = actions.length;
    actions.push(action);
    if (!isTurnGoingOn(played, after)) game.clock.stop();
    for (const guest of getGuests(game)) {
      // Their device still shows it as their turn, so it needs the whole game again.
      if (guest === game.overruled) this.sendGame(guest, game);
      else guest.connection?.send({ type: 'action', gameId, index, action });
    }
    game.overruled = null;
    if (after.phase === 'gameover') this.finishGame(game);
  }

  /** Adds up the score and reopens the room. */
  private finishGame({ snapshot, seats }: RunningGame) {
    const { names, boardSize, actions } = snapshot;
    const entrants = names.map((name, seat): Entrant => {
      const isPerson = seat < seats.length;
      return { name, owner: isPerson ? (seats[seat] ?? this.host).token : seat - seats.length };
    });
    const played = actions.map((action) => fromWire(action, boardSize));
    const start = openGame(snapshot);
    this.scores.addGame(entrants, scoreGame(start, played), findFeats(start, played));
    if (this.series) {
      this.series = { ...this.series, played: this.series.played + 1 };
      if (!this.isSeriesOn) this.scores.awardTrophies(this.options.scoring);
    }
    this.endGame();
    this.removeAbsent();
    if (this.series) this.surprise(snapshot);
    this.announceLobby();
  }

  /** Changes what is played next, if that is what the host chose. They can still change it. */
  private surprise({ mode, boardSize, boardShape }: Setup) {
    this.past = [...this.past, { mode, boardSize, boardShape }];
    const { surprise } = this.options;
    if (surprise === 'none') return;
    const setup = pickSurprise(this.past, surprise, this.entrants.length);
    this.options = { ...this.options, ...setup };
  }

  /** Anyone who never came back loses their place, but not until the end of a series. */
  private removeAbsent(absent = this.guests.filter((guest) => !guest.connection)) {
    const isKept = (guest: Guest) => this.isSeriesOn && !this.game && !guest.hasLeft;
    this.guests = this.guests.filter((guest) => !absent.includes(guest) || isKept(guest));
    if (this.game) return;
    if (this.isSeriesOn && this.entrants.length < MIN_PLAYERS) this.endSeries();
  }

  /** Starts counting down to the next game, if there is one. */
  private startBreak() {
    if (this.closed || this.game || !this.isSeriesOn || this.nextGame) return;
    this.nextGame = {
      endsAt: Date.now() + BREAK_MS,
      timer: setTimeout(() => this.goOn(), BREAK_MS),
    };
    this.announceLobby();
  }

  private endBreak() {
    clearTimeout(this.nextGame?.timer);
    this.nextGame = null;
  }

  private goOn() {
    if (this.canStart) this.events.onNextGame();
    else this.endSeries();
  }

  private markReady({ token }: Member) {
    if (this.game || !this.isSeriesOn) return;
    this.ready.add(token);
    if (!this.goOnIfReady()) this.announceLobby();
  }

  /** Cuts the break short if nobody needs it. Returns whether it did. */
  private goOnIfReady(): boolean {
    if (!this.nextGame?.endsAt || !this.ready.has(this.host.token)) return false;
    const isGone = (guest: Guest) => !guest.connection && guest.aiTakesOverAt <= Date.now();
    if (!this.guests.every((guest) => this.ready.has(guest.token) || isGone(guest))) return false;
    this.goOn();
    return true;
  }

  private handleEmote(guest: Guest, gameId: number, emote: Emote) {
    const game = this.latestGame;
    if (gameId !== game?.snapshot.gameId) return;
    if (Date.now() - guest.lastEmoteAt < MIN_EMOTE_GAP_MS) return;
    guest.lastEmoteAt = Date.now();
    const seat = game.seats.indexOf(guest);
    if (seat === -1) return;
    this.passOnEmote(game, seat, emote);
    this.events.onEmote(seat, emote);
  }

  /** Tells everyone else what the player in `seat` said. */
  private passOnEmote(game: RunningGame, seat: number, emote: Emote) {
    const { gameId } = game.snapshot;
    game.seats.forEach((guest, i) => {
      if (i === seat) return;
      guest?.connection?.send({ type: 'emote', gameId, player: seat, emote } satisfies HostMessage);
    });
  }

  private endGame() {
    if (this.game?.pause) clearTimeout(this.game.pause.timer);
    this.game = null;
  }

  /** Anyone may pause. Only they or the host may resume, until the time limit. */
  private setPaused(game: RunningGame, seat: number, paused: boolean) {
    if (this.game !== game || paused === (game.pause !== null)) return;
    if (paused) {
      if (game.pausesUsed[seat] >= PAUSES_PER_PLAYER) return;
      game.pausesUsed[seat]++;
      this.pause(game, seat, MAX_PAUSE_MS);
      this.updateHeir();
    } else {
      if (seat !== game.hostSeat && seat !== game.pause!.by) return;
      clearTimeout(game.pause!.timer);
      game.pause = null;
      updateClock(game);
      game.gate.setClosed(false);
    }
    const { gameId } = game.snapshot;
    for (const guest of getGuests(game)) {
      const status = pauseStatusFor(game, game.seats.indexOf(guest));
      guest.connection?.send({ type: 'pause', gameId, ...status } satisfies HostMessage);
    }
    this.events.onStatus();
    game.recheck?.();
  }

  private pause(game: RunningGame, by: number, ms: number) {
    const timer = setTimeout(() => this.setPaused(game, game.hostSeat, false), ms);
    game.pause = { by, endsAt: Date.now() + ms, timer };
    updateClock(game);
    game.gate.setClosed(true);
  }

  private seat(connection: Connection, token: string, name: string) {
    let guest = this.guests.find((known) => known.token === token);
    if (guest) {
      if (guest.connection) reject(guest.connection, 'replaced');
      guest.connection = connection;
      guest.hasLeft = false;
    } else if (1 + this.guests.length >= MAX_PLAYERS) {
      reject(connection, 'full');
      return;
    } else {
      guest = {
        token,
        name: this.uniqueName(cleanName(name, 'Guest')),
        connection,
        hasLeft: false,
        aiTakesOverAt: 0,
        sent: new Map(),
        sync: 0,
        lastEmoteAt: 0,
      };
      this.guests.push(guest);
      this.options = this.fitOptions(this.options);
      this.nameAIs();
      // There is no result for them to look at.
      this.ready.add(token);
    }

    const member = guest;
    connection.onMessage = (data) => this.handleMessage(member, data);
    connection.onClose = () => this.handleDisconnect(member, RETURN_GRACE_MS);
    this.announceLobby();
    // Anyone who joined since it started waits for the next one.
    if (this.game?.seats.includes(member)) {
      this.updateAway(this.game);
      this.sendGame(member, this.game);
    }
  }

  private handleMessage(guest: Guest, data: unknown) {
    const message = parseGuestMessage(data);
    const isPlaying = this.game !== null && this.game.seats.includes(guest);
    if (message?.type === 'ready') {
      this.markReady(guest);
    } else if (message?.type === 'leave') {
      guest.connection?.close();
      this.handleDisconnect(guest, 0);
      // Nobody should have to wait for someone who has gone for good.
      const { game } = this;
      if (game?.pause && game.seats[game.pause.by] === guest) {
        this.setPaused(game, game.hostSeat, false);
      }
    } else if (message?.type === 'emote') {
      this.handleEmote(guest, message.gameId, message.emote);
    } else if (!isPlaying) {
      // Nothing else makes sense from someone without a seat.
    } else if (message?.type === 'pause' && message.gameId === this.game?.snapshot.gameId) {
      this.setPaused(this.game, this.game.seats.indexOf(guest), message.paused);
    } else if (message?.type === 'action' && message.gameId === this.game?.snapshot.gameId) {
      // Done on a board that has been replaced since, or far more than is possible.
      if (message.sync !== guest.sync || guest.sent.size >= MAX_SENT) return;
      // Too late: this has been settled, and the guest has been sent the result.
      if (message.index < this.game.snapshot.actions.length) return;
      guest.sent.set(message.index, message.action);
      // If the game is not waiting for this guest yet, this keeps until it is.
      this.game.recheck?.();
    }
  }

  private handleDisconnect(guest: Guest, graceMs: number) {
    guest.connection = null;
    guest.sent.clear();
    guest.aiTakesOverAt = Date.now() + graceMs;
    guest.hasLeft = graceMs === 0;
    if (this.game?.seats.includes(guest)) {
      this.updateAway(this.game);
      return;
    }
    this.removeAbsent([guest]);
    if (!this.goOnIfReady()) this.announceLobby();
  }

  private updateAway(game: RunningGame) {
    findAway(game);
    this.broadcast({ type: 'away', players: [...game.away] });
    this.updateHeir();
    this.events.onStatus();
    game.recheck?.();
  }

  private announceLobby() {
    if (this.closed) return;
    this.scores.setPresent(this.entrants);
    this.guests.forEach((guest, i) => {
      guest.connection?.send({ type: 'lobby', lobby: this.lobbyFor(i + 1) } satisfies HostMessage);
    });
    this.updateHeir();
    this.events.onLobby(this.lobby);
  }

  /** Keeps whoever is next in line ready, because the host can drop out at any moment. */
  private updateHeir() {
    const { game } = this;
    const connected = [this.coHost, ...this.guests].filter((guest) => guest?.connection);
    // Someone who is not in the game could not carry it on.
    const heir = connected.find((guest) => game?.seats.includes(guest)) ?? connected[0];
    if (this.heir && this.heir !== heir) tellHeir(this.heir, null);
    this.heir = heir ?? null;
    if (!heir) return;

    const members = [{ ...this.host, hasLeft: false }, ...this.guests].map(
      ({ name, token, hasLeft }) => ({ name, token, hasLeft }),
    );
    const indexOf = (guest: Guest | null) => (guest ? this.guests.indexOf(guest) + 1 : 0);
    tellHeir(heir, {
      members,
      seats: game?.seats.includes(heir) ? game.seats.map(indexOf) : null,
      pausesUsed: game?.pausesUsed ?? [],
      lastGameId: this.lastGameId,
      scores: [...this.scores.all],
      series: this.series,
      past: this.past,
    });
  }

  private forgetAbsent() {
    if (this.closed || this.game) return;
    this.removeAbsent();
    this.announceLobby();
  }

  /** Leaves room for everyone who is here. */
  private fitOptions(options: RoomOptions): RoomOptions {
    const freeSeats = MAX_PLAYERS - 1 - this.guests.length;
    return { ...options, aiCount: Math.min(options.aiCount, freeSeats) };
  }

  private lobbyFor(you: number): Lobby {
    const { entrants, series, nextGame } = this;
    const people = [this.host, ...this.guests];
    const endsAt = nextGame?.endsAt ?? null;
    const coHost = this.coHost ? this.guests.indexOf(this.coHost) + 1 : 0;
    return {
      ...this.options,
      players: people.map(({ name }) => name),
      you,
      inGame: this.game !== null,
      coHost: coHost || null,
      aiNames: this.aiNames.slice(0, this.options.aiCount),
      // Without the owners, which are secrets.
      scores: this.scores.all.map(({ owner, lastStart: _lastStart, ...score }) => {
        const seat = entrants.findIndex((entrant) => entrant.owner === owner);
        return { ...score, seat: seat === -1 ? null : seat };
      }),
      series,
      break: nextGame && {
        msLeft: endsAt && Math.max(0, endsAt - Date.now()),
        ready: people.flatMap(({ token }, i) => (this.ready.has(token) ? [i] : [])),
      },
    };
  }

  /** Names every AI player, including anew if someone in the room has the same name. */
  private nameAIs() {
    const people = [this.host, ...this.guests].map(({ name }) => name.toLowerCase());
    const isFree = (name: string) => !people.includes(name.toLowerCase());
    const spare = generateNames(3 * MAX_PLAYERS).filter(
      (name) => isFree(name) && !this.aiNames.includes(name),
    );
    this.aiNames = Array.from({ length: MAX_PLAYERS }, (_, i) => {
      const current = this.aiNames[i];
      return current !== undefined && isFree(current) ? current : spare.pop()!;
    });
  }

  /** Has a guest start again from here. Whatever they did that is still on its way is void. */
  private sendGame(guest: Guest, game: RunningGame) {
    guest.sent.clear();
    const you = game.seats.indexOf(guest);
    const turnMs = game.snapshot.turnSeconds * 1000;
    const snapshot: GameSnapshot = {
      ...game.snapshot,
      ...pauseStatusFor(game, you),
      sync: ++guest.sync,
      you,
      away: [...game.away],
      turnMsLeft: Math.max(0, game.clock.msLeft ?? turnMs),
    };
    guest.connection?.send({ type: 'game', game: snapshot } satisfies HostMessage);
  }

  private broadcast(message: HostMessage) {
    this.guests.forEach((guest) => guest.connection?.send(message));
  }

  /** Two people called Joe become "Joe" and "Joe 2". */
  private uniqueName(name: string): string {
    const taken = this.lobby.players;
    let candidate = name;
    for (let n = 2; taken.includes(candidate); n++) {
      const suffix = ` ${n}`;
      candidate = name.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
    }
    return candidate;
  }
}

/** The time for a turn stands still during a pause, and while a power-up is shown. */
function updateClock({ clock, pause, isShowingPowerUp }: RunningGame) {
  clock.setPaused(pause !== null || isShowingPowerUp);
}

/** Brings up to date who is disconnected. */
function findAway({ seats, away }: RunningGame) {
  away.clear();
  seats.forEach((guest, seat) => {
    if (guest && !guest.connection) away.add(seat);
  });
}

/** The people in a game, besides the host. */
function getGuests({ seats }: RunningGame): Guest[] {
  return seats.filter((guest) => guest !== null);
}

function tellHeir(guest: Guest, succession: Succession | null) {
  guest.connection?.send({ type: 'succession', succession } satisfies HostMessage);
}

function pauseStatusFor({ pause, pausesUsed }: RunningGame, seat: number): PauseStatus {
  return {
    pausedBy: pause?.by ?? null,
    pauseMsLeft: pause ? Math.max(0, pause.endsAt - Date.now()) : 0,
    pausesLeft: PAUSES_PER_PLAYER - pausesUsed[seat],
  };
}

/** Guests place balls and use power-ups. Anything else is only allowed as the agreed result of running late. */
function isAllowed(state: GameState, action: Action, rule: TimeUpRule): boolean {
  const isAgreed =
    typeof action === 'object' || (action === 'skip' ? rule === 'skip' : rule === 'next');
  return isAgreed && playAction(state, action) !== null;
}

function reject(connection: Connection, reason: RejectReason) {
  connection.onMessage = null;
  connection.onClose = null;
  connection.send({ type: 'rejected', reason } satisfies HostMessage);
  setTimeout(() => connection.close(), 500);
}
