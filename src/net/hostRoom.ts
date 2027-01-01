import { Gate } from '../app/gate';
import { AI_THINK_MS, thinkAndChoose } from '../app/session';
import type { GameSession } from '../app/session';
import { TurnClock } from '../app/turnClock';
import { chooseMove } from '../game/ai';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { MAX_PLAYERS, MIN_PLAYERS, getMover, playAction } from '../game/engine';
import { MAX_NAME_LENGTH, generateNames } from '../game/names';
import { chooseTimeUpAction } from '../game/timeUp';
import type { TimeUpRule } from '../game/timeUp';
import type { Action, GameState } from '../game/types';
import { keepAlive } from './connection';
import type { Connection } from './connection';
import {
  MAX_PAUSE_MS,
  PAUSES_PER_PLAYER,
  PROTOCOL_VERSION,
  cleanName,
  fromWire,
  parseGuestMessage,
  restoreGame,
  toWire,
} from './protocol';
import type {
  GameSnapshot,
  HostMessage,
  Lobby,
  PauseStatus,
  RejectReason,
  RoomOptions,
  WireAction,
} from './protocol';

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

const HOST_SEAT = 0;

interface Guest {
  token: string;
  name: string;
  /** Null while disconnected. */
  connection: Connection | null;
  /** When the AI may play for them; only meaningful while disconnected. */
  aiTakesOverAt: number;
  /** The last action they sent, held until the game gets to it. */
  sent: { index: number; action: WireAction } | null;
  lastEmoteAt: number;
}

interface RunningGame {
  snapshot: Omit<GameSnapshot, 'you' | 'away' | 'turnMsLeft' | keyof PauseStatus>;
  /** Stopped when the turn is not timed or has yet to begin. */
  clock: TurnClock;
  /** Guests by seat. Seat 0 is the host, so the first guest is at index 1. */
  seats: (Guest | null)[];
  /** Live view of who is disconnected, shared with the session. */
  away: Set<number>;
  /** Re-examines whether the awaited player can move now. */
  recheck: (() => void) | null;
  /** A connected guest who was just too late, whose device does not know that yet. */
  overruled: Guest | null;
  pause: { by: number; endsAt: number; timer: ReturnType<typeof setTimeout> } | null;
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
}

/**
 * The host's side of a room. The host decides who is in which seat, checks every
 * move, passes moves on to the other guests, and runs the AI players.
 */
export class HostRoom {
  private guests: Guest[] = [];
  private options: RoomOptions;
  private game: RunningGame | null = null;
  /** Stays after the game ends, so that people can still talk over the result. */
  private latestGame: RunningGame | null = null;
  private lastGameId = 0;
  private closed = false;

  constructor(
    private readonly hostName: string,
    options: RoomOptions,
    private readonly events: HostRoomEvents,
  ) {
    this.options = this.fitOptions(options);
  }

  get lobby(): Lobby {
    return this.lobbyFor(HOST_SEAT);
  }

  get canStart(): boolean {
    return this.game === null && 1 + this.guests.length + this.options.aiCount >= MIN_PLAYERS;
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

  /** Begins a game with everyone in the room. */
  start(): { state: GameState; session: GameSession } {
    if (!this.canStart) throw new Error('Not ready to start');
    const names = this.lobby.players;
    const ais = pickAINames(this.options.aiCount, names);
    const snapshot = {
      ...this.options,
      gameId: ++this.lastGameId,
      names: [...names, ...ais],
      actions: [],
    };
    const game: RunningGame = {
      snapshot,
      // Only keeps time. `waitForGuest` decides what happens when it runs out.
      clock: new TurnClock(() => {}),
      seats: [null, ...this.guests],
      away: new Set(),
      recheck: null,
      overruled: null,
      pause: null,
      pausesUsed: snapshot.names.map(() => 0),
      gate: new Gate(),
    };
    this.game = game;
    this.latestGame = game;
    this.guests.forEach((guest) => {
      guest.sent = null;
      this.sendGame(guest, game);
    });
    const state = restoreGame(snapshot)!;
    return { state, session: this.createSession(game) };
  }

  /** Ends the room for everyone. */
  close() {
    this.closed = true;
    this.broadcast({ type: 'closed' });
    for (const { connection } of this.guests) {
      // Give the message a moment to go out before hanging up.
      if (connection) setTimeout(() => connection.close(), 500);
    }
    this.guests = [];
    this.endGame();
  }

  private createSession(game: RunningGame): GameSession {
    const { turnSeconds, timeUp } = game.snapshot;
    return {
      online: true,
      you: HOST_SEAT,
      runsAI: true,
      away: game.away,
      timeUp,
      get pause() {
        return game.pause && { by: game.pause.by, endsAt: game.pause.endsAt, canResume: true };
      },
      get pausesLeft() {
        return PAUSES_PER_PLAYER - game.pausesUsed[HOST_SEAT];
      },
      setPaused: (paused) => this.setPaused(game, HOST_SEAT, paused),
      startTurn: () => {
        const endsAt = turnSeconds ? Date.now() + turnSeconds * 1000 : null;
        game.clock.start(endsAt);
        return endsAt;
      },
      isLocalTurn: (state) => state.moverId === HOST_SEAT,
      nextAction: async (state, signal) => {
        if (!getMover(state).isAI) return this.waitForGuest(game, state, signal);
        const move = await thinkAndChoose(state);
        await game.gate.pass();
        return move;
      },
      canUndo: () => false,
      actionPlayed: (action, _before, after) => this.recordAction(game, action, after),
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
        const { sent } = guest;
        guest.sent = null;
        if (sent?.index === state.actions.length) {
          const action = fromWire(sent.action, state.board.size);
          if (isAllowed(state, action, timeUp)) {
            finish(action);
            return;
          }
        }
        // What they did does not fit the game, so their board is out of step.
        if (sent) this.sendGame(guest, game);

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
    game.clock.stop();
    for (const guest of this.guests) {
      // Their device still shows it as their turn, so it needs the whole game again.
      if (guest === game.overruled) this.sendGame(guest, game);
      else guest.connection?.send({ type: 'action', gameId, index, action });
    }
    game.overruled = null;
    if (after.phase === 'gameover') this.finishGame();
  }

  /** Reopens the room. Anyone who never came back loses their place. */
  private finishGame() {
    this.endGame();
    this.guests = this.guests.filter((guest) => guest.connection);
    this.announceLobby();
  }

  private handleEmote(guest: Guest, gameId: number, emote: Emote) {
    const game = this.latestGame;
    if (gameId !== game?.snapshot.gameId) return;
    if (Date.now() - guest.lastEmoteAt < MIN_EMOTE_GAP_MS) return;
    guest.lastEmoteAt = Date.now();
    const seat = game.seats.indexOf(guest);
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
      const timer = setTimeout(() => this.setPaused(game, HOST_SEAT, false), MAX_PAUSE_MS);
      game.pause = { by: seat, endsAt: Date.now() + MAX_PAUSE_MS, timer };
    } else {
      if (seat !== HOST_SEAT && seat !== game.pause!.by) return;
      clearTimeout(game.pause!.timer);
      game.pause = null;
    }
    game.clock.setPaused(paused);
    game.gate.setClosed(paused);
    const { gameId } = game.snapshot;
    for (const guest of this.guests) {
      const status = pauseStatusFor(game, game.seats.indexOf(guest));
      guest.connection?.send({ type: 'pause', gameId, ...status } satisfies HostMessage);
    }
    this.events.onStatus();
    game.recheck?.();
  }

  private seat(connection: Connection, token: string, name: string) {
    let guest = this.guests.find((known) => known.token === token);
    if (guest) {
      if (guest.connection) reject(guest.connection, 'replaced');
      guest.connection = connection;
    } else if (this.game) {
      reject(connection, 'started');
      return;
    } else if (1 + this.guests.length >= MAX_PLAYERS) {
      reject(connection, 'full');
      return;
    } else {
      guest = {
        token,
        name: this.uniqueName(cleanName(name, 'Guest')),
        connection,
        aiTakesOverAt: 0,
        sent: null,
        lastEmoteAt: 0,
      };
      this.guests.push(guest);
      this.options = this.fitOptions(this.options);
    }

    const seated = guest;
    connection.onMessage = (data) => this.handleMessage(seated, data);
    connection.onClose = () => this.handleDisconnect(seated, RETURN_GRACE_MS);
    this.announceLobby();
    if (this.game) {
      this.updateAway(this.game);
      this.sendGame(seated, this.game);
    }
  }

  private handleMessage(guest: Guest, data: unknown) {
    const message = parseGuestMessage(data);
    if (message?.type === 'leave') {
      guest.connection?.close();
      this.handleDisconnect(guest, 0);
      // Nobody should have to wait for someone who has gone for good.
      const { game } = this;
      if (game?.pause && game.seats[game.pause.by] === guest) this.setPaused(game, HOST_SEAT, false);
    } else if (message?.type === 'emote') {
      this.handleEmote(guest, message.gameId, message.emote);
    } else if (message?.type === 'pause' && message.gameId === this.game?.snapshot.gameId) {
      this.setPaused(this.game, this.game.seats.indexOf(guest), message.paused);
    } else if (message?.type === 'action' && message.gameId === this.game?.snapshot.gameId) {
      // Too late: this has been settled, and the guest has been sent the result.
      if (message.index < this.game.snapshot.actions.length) return;
      guest.sent = message;
      // If the game is not waiting for this guest yet, this keeps until it is.
      this.game.recheck?.();
    }
  }

  private handleDisconnect(guest: Guest, graceMs: number) {
    guest.connection = null;
    guest.sent = null;
    guest.aiTakesOverAt = Date.now() + graceMs;
    if (this.game) {
      this.updateAway(this.game);
    } else {
      this.guests = this.guests.filter((other) => other !== guest);
      this.announceLobby();
    }
  }

  private updateAway(game: RunningGame) {
    game.away.clear();
    game.seats.forEach((guest, seat) => {
      if (guest && !guest.connection) game.away.add(seat);
    });
    this.broadcast({ type: 'away', players: [...game.away] });
    this.events.onStatus();
    game.recheck?.();
  }

  private announceLobby() {
    if (this.closed) return;
    this.guests.forEach((guest, i) => {
      guest.connection?.send({ type: 'lobby', lobby: this.lobbyFor(i + 1) } satisfies HostMessage);
    });
    this.events.onLobby(this.lobby);
  }

  /** Leaves room for everyone who is here. */
  private fitOptions(options: RoomOptions): RoomOptions {
    const freeSeats = MAX_PLAYERS - 1 - this.guests.length;
    return { ...options, aiCount: Math.min(options.aiCount, freeSeats) };
  }

  private lobbyFor(you: number): Lobby {
    const players = [this.hostName, ...this.guests.map((guest) => guest.name)];
    return { ...this.options, players, you, inGame: this.game !== null };
  }

  private sendGame(guest: Guest, game: RunningGame) {
    const you = game.seats.indexOf(guest);
    const turnMs = game.snapshot.turnSeconds * 1000;
    const snapshot: GameSnapshot = {
      ...game.snapshot,
      ...pauseStatusFor(game, you),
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

function pauseStatusFor({ pause, pausesUsed }: RunningGame, seat: number): PauseStatus {
  return {
    pausedBy: pause?.by ?? null,
    pauseMsLeft: pause ? Math.max(0, pause.endsAt - Date.now()) : 0,
    pausesLeft: PAUSES_PER_PLAYER - pausesUsed[seat],
  };
}

/** Guests place balls. Anything else is only allowed as the agreed result of running late. */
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

/** Names for AI players that nobody in the room is using. */
function pickAINames(count: number, taken: string[]): string[] {
  return generateNames(MAX_PLAYERS + count)
    .filter((name) => !taken.includes(name))
    .slice(0, count);
}
