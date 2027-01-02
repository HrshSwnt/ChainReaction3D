import type { GameSession, Pause } from '../app/session';
import { pickOptions } from '../app/settings';
import type { GameOptions } from '../app/settings';
import { playAction } from '../engines/current';
import type { Emote } from '../game/emotes';
import type { Action, GameState } from '../game/types';
import { RoomError, keepAlive } from './connection';
import type { Connection, RoomErrorReason, Transport } from './connection';
import {
  PROTOCOL_VERSION,
  fromWire,
  parseHostMessage,
  restoreGame,
  toWire,
} from './protocol';
import type {
  GameSnapshot,
  GuestMessage,
  Lobby,
  PauseStatus,
  Succession,
  WireAction,
} from './protocol';

const WELCOME_TIMEOUT_MS = 10_000;
const RETRY_MS = 2000;
/** Gives the next host time to get ready, because finding nobody there takes longer. */
const FOLLOW_DELAY_MS = 3500;

/**
 * How long to keep trying to get back. When a host drops off the network, it can take
 * the server over a minute to notice and give up their room code.
 */
export const RECONNECT_FOR_MS = 120_000;

/** Everything needed to carry on a room as its new host. */
export interface Inheritance {
  /** Of the person taking over. */
  token: string;
  options: GameOptions;
  aiNames: string[];
  succession: Succession;
  /** Whether the old host left on purpose, rather than stepping down or dropping out. */
  hasHostLeft: boolean;
  /** Null if no game is running. */
  game: { snapshot: GameSnapshot; pause: Pause | null } | null;
}

interface GuestRoomEvents {
  onLobby(lobby: Lobby): void;
  /** A game started, or this device needs to catch up with one. */
  onGame(state: GameState, session: GameSession): void;
  /** Who is away, or whether the game is paused, has changed. */
  onStatus(): void;
  onEmote(playerId: number, emote: Emote): void;
  onScoreCleared(): void;
  /**
   * This guest is next in line and the host is gone. Resolves with whether they are
   * the host now, in which case this room is finished.
   */
  takeOver(inheritance: Inheritance): Promise<boolean>;
  onReconnecting(): void;
  /** Back in the room. `gameOver` means the game finished in the meantime. */
  onReconnected(gameOver: boolean): void;
  /** The guest is out of the room for good. */
  onEnded(reason: RoomErrorReason): void;
}

interface RunningGame {
  snapshot: GameSnapshot;
  away: Set<number>;
  pause: Pause | null;
  pausesLeft: number;
  /** By position in the game, held until the game gets to them. */
  actions: Map<number, WireAction>;
  /** Delivers an action to the game if it is the one being waited for. */
  recheck: (() => void) | null;
}

/** A guest's side of a room. The host's version of the game is always right. */
export class GuestRoom {
  private connection: Connection | null = null;
  private game: RunningGame | null = null;
  private left = false;
  private lobby: Lobby | null = null;
  /** Only while this guest is next in line to be the host. */
  private succession: Succession | null = null;
  private hasHostLeft = false;

  constructor(
    private readonly transport: Transport,
    private readonly code: string,
    private readonly name: string,
    private readonly token: string,
    private readonly events: GuestRoomEvents,
  ) {}

  /** Enters the room, or rejects with a RoomError. */
  async connect(): Promise<void> {
    const connection = keepAlive(await this.transport.join(this.code));
    if (this.left) {
      connection.close();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const fail = (reason: RoomErrorReason) => {
        clearTimeout(timeout);
        connection.close();
        reject(new RoomError(reason));
      };
      const timeout = setTimeout(() => fail('unreachable'), WELCOME_TIMEOUT_MS);
      connection.onClose = () => fail('unreachable');
      connection.onMessage = (data) => {
        const message = parseHostMessage(data);
        if (message?.type === 'rejected') fail(message.reason);
        if (message?.type !== 'lobby') return;
        clearTimeout(timeout);
        if (this.left) {
          hangUp(connection);
          resolve();
          return;
        }
        this.connection = connection;
        // Whoever this is will say if we are next in line.
        this.succession = null;
        this.hasHostLeft = false;
        connection.onMessage = (next) => this.handleMessage(next);
        connection.onClose = () => void this.reconnect();
        resolve();
        this.handleMessage(data);
      };
      connection.send({
        type: 'hello',
        version: PROTOCOL_VERSION,
        name: this.name,
        token: this.token,
      } satisfies GuestMessage);
    });
  }

  /** Tells the host that this person is done with the result of the last game. */
  setReady() {
    this.connection?.send({ type: 'ready' } satisfies GuestMessage);
  }

  castVote(voteId: number, choice: number) {
    this.connection?.send({ type: 'vote', voteId, choice } satisfies GuestMessage);
  }

  leave() {
    this.left = true;
    const { connection } = this;
    this.disconnect();
    if (connection) hangUp(connection);
  }

  /** Like `connect`, but keeps trying. `isHandOff` means that the room is changing hosts. */
  async reconnect(isHandOff = false) {
    this.connection = null;
    this.events.onReconnecting();
    const deadline = Date.now() + RECONNECT_FOR_MS;
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    if (isHandOff && this.succession) {
      // No need to check that the host is gone, only to let them go.
      await pause(RETRY_MS);
      if (this.left || (await this.takeOver(this.succession))) return;
    } else if (isHandOff) {
      await pause(FOLLOW_DELAY_MS - RETRY_MS);
    }
    while (!this.left && Date.now() < deadline) {
      await pause(RETRY_MS);
      if (this.left) return;
      try {
        await this.connect();
        if (!this.left) this.events.onReconnected(!this.lobby!.inGame);
        return;
      } catch (error) {
        // The host may only be out of reach for now; anything else is an answer.
        const reason = error instanceof RoomError ? error.reason : 'unreachable';
        if (reason !== 'not-found' && reason !== 'unreachable') {
          this.end(reason);
          return;
        }
        // Being out of reach may be our own problem, but this means the host is gone.
        if (reason === 'not-found' && this.succession) {
          if (await this.takeOver(this.succession)) return;
        }
      }
    }
    if (!this.left) this.end('lost');
  }

  private handleMessage(data: unknown) {
    const message = parseHostMessage(data);
    switch (message?.type) {
      case 'lobby':
        this.lobby = message.lobby;
        this.events.onLobby(message.lobby);
        break;
      case 'game':
        this.startGame(message.game);
        break;
      case 'action':
        if (message.gameId !== this.game?.snapshot.gameId) break;
        if ((this.game.actions.get(message.index) ?? message.action) !== message.action) {
          this.resync();
          break;
        }
        this.game.actions.set(message.index, message.action);
        this.game.recheck?.();
        break;
      case 'away':
        if (!this.game) break;
        this.game.away.clear();
        message.players.forEach((seat) => this.game!.away.add(seat));
        this.events.onStatus();
        break;
      case 'pause':
        if (message.gameId !== this.game?.snapshot.gameId) break;
        if ((message.pausedBy ?? 0) >= this.game.snapshot.names.length) break;
        Object.assign(this.game, readPause(message, this.game.snapshot.you));
        this.events.onStatus();
        break;
      case 'emote':
        if (message.gameId !== this.game?.snapshot.gameId) break;
        this.events.onEmote(message.player, message.emote);
        break;
      case 'scoreCleared':
        this.events.onScoreCleared();
        break;
      case 'rejected':
        this.end(message.reason);
        break;
      case 'succession':
        this.succession = this.isForMe(message.succession) ? message.succession : null;
        break;
      case 'handOff':
        this.hasHostLeft = message.isLeaving;
        this.resync(true);
        break;
    }
  }

  /** Resolves with whether this guest is the host now, which finishes this room. */
  private async takeOver(succession: Succession): Promise<boolean> {
    const isHost = await this.events.takeOver(this.describeInheritance(succession));
    if (isHost) this.left = true;
    return isHost;
  }

  private isForMe(succession: Succession | null): boolean {
    if (!succession) return false;
    const { members, seats } = succession;
    const isMember = members.some(({ token }) => token === this.token);
    return isMember && (seats === null || seats.includes(this.token));
  }

  private describeInheritance(succession: Succession): Inheritance {
    const { token, hasHostLeft, game } = this;
    const { aiNames } = this.lobby!;
    const options = pickOptions(this.lobby!);
    const inheritance = { token, options, aiNames, succession, hasHostLeft, game: null };
    if (!game || !succession.seats || game.snapshot.gameId !== succession.lastGameId) {
      return inheritance;
    }

    const actions = [...game.snapshot.actions];
    for (let next; (next = game.actions.get(actions.length)) !== undefined; ) actions.push(next);
    const snapshot = { ...game.snapshot, actions, away: [...game.away] };
    const isRunning = restoreGame(snapshot)?.phase === 'playing';
    return isRunning ? { ...inheritance, game: { snapshot, pause: game.pause } } : inheritance;
  }

  private startGame(snapshot: GameSnapshot) {
    const state = restoreGame(snapshot);
    if (!state) {
      this.end('version');
      return;
    }
    const game: RunningGame = {
      snapshot,
      away: new Set(snapshot.away),
      ...readPause(snapshot, snapshot.you),
      actions: new Map(),
      recheck: null,
    };
    this.game = game;
    this.events.onGame(state, this.createSession(game));
  }

  private createSession(game: RunningGame): GameSession {
    const { you, gameId, sync, boardSize, actions, turnSeconds, timeUp, turnMsLeft } = game.snapshot;
    return {
      online: true,
      you,
      runsAI: false,
      away: game.away,
      timeUp,
      hidesPowerUps: game.snapshot.hidePowerUps,
      hintLimit: game.snapshot.hintLimit,
      hintSeats: game.snapshot.hintSeats,
      get pause() {
        return game.pause;
      },
      get pausesLeft() {
        return game.pausesLeft;
      },
      setPaused: (paused) => {
        this.connection?.send({ type: 'pause', gameId, paused } satisfies GuestMessage);
      },
      startTurn: (state) => {
        if (!turnSeconds) return null;
        // Part of the first turn may have passed before this device joined in.
        const isFirst = state.actions.length === actions.length;
        return Date.now() + (isFirst ? turnMsLeft : turnSeconds * 1000);
      },
      // The host keeps the time that counts.
      setShowingPowerUp: () => {},
      isLocalTurn: (state) => state.moverId === you && this.connection !== null,
      nextAction: (state) => this.waitForAction(game, state),
      canUndo: () => false,
      actionPlayed: (played, before) => {
        if (before.moverId !== you) return;
        const index = before.actions.length;
        const action = toWire(played, boardSize);
        // Shown here at once; the host sends the game again if it disagrees.
        game.actions.set(index, action);
        const message: GuestMessage = { type: 'action', gameId, sync, index, action };
        this.connection?.send(message);
      },
      gameEnded: () => {},
      sendEmote: (_playerId, emote) => {
        this.connection?.send({ type: 'emote', gameId, emote } satisfies GuestMessage);
      },
    };
  }

  private waitForAction(game: RunningGame, state: GameState): Promise<Action> {
    return new Promise((resolve) => {
      game.recheck = () => {
        const received = game.actions.get(state.actions.length);
        if (received === undefined) return;
        game.recheck = null;
        const action = fromWire(received, state.board.size);
        if (playAction(state, action)) resolve(action);
        else this.resync();
      };
      game.recheck();
    });
  }

  /** Connects afresh, which has the host send everything again. */
  private resync(isHandOff = false) {
    this.connection?.close();
    void this.reconnect(isHandOff);
  }

  private end(reason: RoomErrorReason) {
    this.left = true;
    this.connection?.close();
    this.disconnect();
    this.events.onEnded(reason);
  }

  private disconnect() {
    this.connection = null;
    this.game = null;
  }
}

function readPause({ pausedBy, pauseMsLeft, pausesLeft }: PauseStatus, you: number) {
  const pause: Pause | null =
    pausedBy === null
      ? null
      : { by: pausedBy, endsAt: Date.now() + pauseMsLeft, canResume: pausedBy === you };
  return { pause, pausesLeft };
}

function hangUp(connection: Connection) {
  connection.onMessage = null;
  connection.onClose = null;
  connection.send({ type: 'leave' } satisfies GuestMessage);
  setTimeout(() => connection.close(), 500);
}
