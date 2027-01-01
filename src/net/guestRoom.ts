import type { GameSession, Pause } from '../app/session';
import { playAction } from '../game/engine';
import type { Emote } from '../game/emotes';
import type { Action, GameState } from '../game/types';
import { RoomError, keepAlive } from './connection';
import type { Connection, RoomErrorReason, Transport } from './connection';
import { PROTOCOL_VERSION, fromWire, parseHostMessage, restoreGame, toWire } from './protocol';
import type { GameSnapshot, GuestMessage, Lobby, PauseStatus, WireAction } from './protocol';

const WELCOME_TIMEOUT_MS = 10_000;
const RETRY_MS = 2000;
/** How long to keep trying to get back to the host. */
export const RECONNECT_FOR_MS = 60_000;

interface GuestRoomEvents {
  onLobby(lobby: Lobby): void;
  /** A game started, or this device needs to catch up with one. */
  onGame(state: GameState, session: GameSession): void;
  /** Who is away, or whether the game is paused, has changed. */
  onStatus(): void;
  onEmote(playerId: number, emote: Emote): void;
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
  /** Whether the host last said a game was under way. */
  private inGame = false;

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

  leave() {
    this.left = true;
    const { connection } = this;
    this.disconnect();
    if (connection) hangUp(connection);
  }

  private async reconnect() {
    this.connection = null;
    this.events.onReconnecting();
    const deadline = Date.now() + RECONNECT_FOR_MS;
    while (!this.left && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      if (this.left) return;
      try {
        await this.connect();
        if (!this.left) this.events.onReconnected(!this.inGame);
        return;
      } catch (error) {
        // The host may only be out of reach for now; anything else is an answer.
        const reason = error instanceof RoomError ? error.reason : 'unreachable';
        if (reason !== 'not-found' && reason !== 'unreachable') {
          this.end(reason);
          return;
        }
      }
    }
    if (!this.left) this.end('lost');
  }

  private handleMessage(data: unknown) {
    const message = parseHostMessage(data);
    switch (message?.type) {
      case 'lobby':
        this.inGame = message.lobby.inGame;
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
      case 'rejected':
        this.end(message.reason);
        break;
      case 'closed':
        this.end('closed');
        break;
    }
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
    const { you, gameId, boardSize, actions, turnSeconds, timeUp, turnMsLeft } = game.snapshot;
    return {
      online: true,
      you,
      runsAI: false,
      away: game.away,
      timeUp,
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
      isLocalTurn: (state) => state.moverId === you && this.connection !== null,
      nextAction: (state) => this.waitForAction(game, state),
      canUndo: () => false,
      actionPlayed: (played, before) => {
        if (before.moverId !== you) return;
        const index = before.actions.length;
        const action = toWire(played, boardSize);
        // Shown here at once; the host sends the game again if it disagrees.
        game.actions.set(index, action);
        this.connection?.send({ type: 'action', gameId, index, action } satisfies GuestMessage);
      },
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

  /** This board no longer matches the host's, so reconnect to be sent the real one. */
  private resync() {
    this.connection?.close();
    void this.reconnect();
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
