import { AI_THINK_MS, TURN_MS, thinkAndChoose } from '../app/session';
import type { GameSession } from '../app/session';
import { chooseMove } from '../game/ai';
import { MAX_PLAYERS, MIN_PLAYERS, getCurrentPlayer, isLegalMove } from '../game/engine';
import { MAX_NAME_LENGTH, generateNames } from '../game/names';
import type { GameState, MoveResult, Position } from '../game/types';
import { keepAlive } from './connection';
import type { Connection } from './connection';
import {
  PROTOCOL_VERSION,
  cleanName,
  fromCellNumber,
  parseGuestMessage,
  restoreGame,
  toCellNumber,
} from './protocol';
import type { GameSnapshot, HostMessage, Lobby, RejectReason, RoomOptions } from './protocol';

/** How long a disconnected player has to return before the AI plays for them. */
export const RETURN_GRACE_MS = 20_000;
/**
 * A guest's own device moves for them when their time is up. This is how much longer
 * to wait for that move, in case their device is behind or has stopped responding.
 */
export const LATE_MOVE_MS = 5000;
/** How long a new connection has to introduce itself. */
const HELLO_TIMEOUT_MS = 10_000;

const HOST_SEAT = 0;

interface Guest {
  token: string;
  name: string;
  /** Null while disconnected. */
  connection: Connection | null;
  /** When the AI may play for them; only meaningful while disconnected. */
  aiTakesOverAt: number;
  /** The last move they sent, held until the game gets to it. */
  move: { index: number; cell: number } | null;
}

interface RunningGame {
  snapshot: Omit<GameSnapshot, 'you' | 'away' | 'turnMsLeft'>;
  turnTimer: boolean;
  /** When the current turn ends, or null if it is not timed or has yet to begin. */
  turnEndsAt: number | null;
  /** Guests by seat. Seat 0 is the host, so the first guest is at index 1. */
  seats: (Guest | null)[];
  /** Live view of who is disconnected, shared with the session. */
  away: Set<number>;
  /** Re-examines whether the awaited player can move now. */
  recheck: (() => void) | null;
  /** A connected guest the AI just moved for, whose device does not know that yet. */
  overruled: Guest | null;
}

interface HostRoomEvents {
  onLobby(lobby: Lobby): void;
  onPresence(): void;
}

/**
 * The host's side of a room. The host decides who is in which seat, checks every
 * move, passes moves on to the other guests, and runs the AI players.
 */
export class HostRoom {
  private guests: Guest[] = [];
  private options: RoomOptions;
  private game: RunningGame | null = null;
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
    const { boardSize, aiCount, turnTimer } = this.options;
    const ais = pickAINames(aiCount, names);
    const snapshot = {
      gameId: ++this.lastGameId,
      boardSize,
      aiCount,
      names: [...names, ...ais],
      moves: [],
    };
    const game: RunningGame = {
      snapshot,
      turnTimer,
      turnEndsAt: null,
      seats: [null, ...this.guests],
      away: new Set(),
      recheck: null,
      overruled: null,
    };
    this.game = game;
    this.guests.forEach((guest) => {
      guest.move = null;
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
    this.game = null;
  }

  private createSession(game: RunningGame): GameSession {
    return {
      online: true,
      you: HOST_SEAT,
      away: game.away,
      startTurn: () => (game.turnEndsAt = game.turnTimer ? Date.now() + TURN_MS : null),
      isLocalTurn: (state) => state.currentPlayerId === HOST_SEAT,
      nextMove: (state, signal) =>
        getCurrentPlayer(state).isAI
          ? thinkAndChoose(state)
          : this.waitForGuest(game, state, signal),
      canUndo: () => false,
      movePlayed: (result) => this.recordMove(game, result),
    };
  }

  private waitForGuest(game: RunningGame, state: GameState, signal: AbortSignal): Promise<Position> {
    const guest = game.seats[state.currentPlayerId]!;
    return new Promise((resolve) => {
      let takeover: ReturnType<typeof setTimeout> | undefined;
      const finish = (move: Position) => {
        clearTimeout(takeover);
        game.recheck = null;
        resolve(move);
      };
      game.recheck = () => {
        clearTimeout(takeover);
        const { move } = guest;
        guest.move = null;
        if (move?.index === state.moves.length) {
          const position = fromCellNumber(move.cell, state.board.size);
          if (isLegalMove(state, position)) {
            finish(position);
            return;
          }
        }
        // They made a move that does not fit the game, so their board is out of step.
        if (move) this.sendGame(guest, game);
        const waits: number[] = [];
        if (game.turnEndsAt !== null) waits.push(game.turnEndsAt + LATE_MOVE_MS - Date.now());
        if (!guest.connection) {
          waits.push(Math.max(AI_THINK_MS, guest.aiTakesOverAt - Date.now()));
        }
        if (!waits.length) return;
        takeover = setTimeout(() => {
          if (guest.connection) game.overruled = guest;
          finish(chooseMove(state)!);
        }, Math.min(...waits));
      };
      signal.addEventListener('abort', () => clearTimeout(takeover), { once: true });
      game.recheck();
    });
  }

  private recordMove(game: RunningGame, { move, state }: MoveResult) {
    if (this.game !== game) return;
    const { snapshot } = game;
    const cell = toCellNumber(move, snapshot.boardSize);
    const index = snapshot.moves.length;
    snapshot.moves.push(cell);
    game.turnEndsAt = null;
    for (const guest of this.guests) {
      // Their device still shows it as their turn, so it needs the whole game again.
      if (guest === game.overruled) this.sendGame(guest, game);
      else guest.connection?.send({ type: 'move', gameId: snapshot.gameId, index, cell });
    }
    game.overruled = null;
    if (state.phase === 'gameover') this.finishGame();
  }

  /** Reopens the room. Anyone who never came back loses their place. */
  private finishGame() {
    this.game = null;
    this.guests = this.guests.filter((guest) => guest.connection);
    this.announceLobby();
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
        move: null,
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
    } else if (message?.type === 'move' && message.gameId === this.game?.snapshot.gameId) {
      // Too late: the AI has made this move, and the guest has been sent the result.
      if (message.index < this.game.snapshot.moves.length) return;
      guest.move = message;
      // If the game is not waiting for this guest yet, their move keeps until it is.
      this.game.recheck?.();
    }
  }

  private handleDisconnect(guest: Guest, graceMs: number) {
    guest.connection = null;
    guest.move = null;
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
    this.events.onPresence();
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
    const { boardSize, aiCount, turnTimer } = options;
    const freeSeats = MAX_PLAYERS - 1 - this.guests.length;
    return { boardSize, aiCount: Math.min(aiCount, freeSeats), turnTimer };
  }

  private lobbyFor(you: number): Lobby {
    const players = [this.hostName, ...this.guests.map((guest) => guest.name)];
    return { ...this.options, players, you, inGame: this.game !== null };
  }

  private sendGame(guest: Guest, game: RunningGame) {
    const { turnTimer, turnEndsAt } = game;
    const msLeft = turnEndsAt === null ? TURN_MS : Math.max(0, turnEndsAt - Date.now());
    const snapshot = {
      ...game.snapshot,
      you: game.seats.indexOf(guest),
      away: [...game.away],
      turnMsLeft: turnTimer ? msLeft : null,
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
