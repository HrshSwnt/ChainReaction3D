import { RoomError } from '../net/connection';
import type { RoomErrorReason, Transport } from '../net/connection';
import { GuestRoom } from '../net/guestRoom';
import { HostRoom } from '../net/hostRoom';
import { cleanName } from '../net/protocol';
import type { Lobby, RoomOptions } from '../net/protocol';
import { createRoomCode } from '../net/roomCode';
import type { GameController } from './controller';

const CODE_ATTEMPTS = 3;

export interface RoomView {
  code: string;
  lobby: Lobby;
  isHost: boolean;
  canStart: boolean;
}

/** The online menus. */
export interface OnlineUI {
  /** Asks for a name and a room. `error` explains why the last room ended or failed. */
  showEntry(options: { connecting: boolean; error: RoomErrorReason | null }): void;
  showRoom(room: RoomView): void;
  /** Blocks the board while the connection is being restored. */
  setReconnecting(reconnecting: boolean): void;
}

type Room =
  | { kind: 'host'; code: string; room: HostRoom }
  | { kind: 'guest'; code: string; lobby: Lobby };

/** Runs online play: getting into a room, starting games in it, and leaving. */
export class OnlinePlay {
  private room: Room | null = null;
  /** Whether a game, or its result, is on screen rather than the room. */
  private inGame = false;
  /** Changes whenever a room is entered or left, so late answers can be ignored. */
  private attempt = 0;
  /** Leaves whatever room is open or being entered. */
  private leaveRoom: () => void = () => {};

  constructor(
    private readonly transport: Transport,
    private readonly controller: GameController,
    private readonly ui: OnlineUI,
    /** Gives this browser tab a lasting secret, so it can return to its seat. */
    private readonly getToken: () => string,
  ) {}

  get isInRoom(): boolean {
    return this.room !== null;
  }

  /** Whether leaving now would end the room for other people. */
  get isHostingOthers(): boolean {
    return this.room?.kind === 'host' && this.room.room.lobby.players.length > 1;
  }

  async create(name: string, options: RoomOptions) {
    const attempt = this.beginAttempt();
    const room = new HostRoom(cleanName(name, 'Host'), options, {
      onLobby: () => this.refreshRoom(),
      onStatus: () => this.controller.sessionChanged(),
      onEmote: (playerId, emote) => this.controller.receiveEmote(playerId, emote),
    });
    try {
      const { code, listener } = await this.openRoom(room);
      if (attempt !== this.attempt) {
        listener.close();
        return;
      }
      this.leaveRoom = () => {
        room.close();
        // Leave time for the goodbye to be delivered.
        setTimeout(() => listener.close(), 1000);
      };
      this.room = { kind: 'host', code, room };
      this.refreshRoom();
    } catch (error) {
      if (attempt === this.attempt) this.fail(error);
    }
  }

  async join(code: string, name: string) {
    const attempt = this.beginAttempt();
    const ifCurrent =
      <Args extends unknown[]>(handle: (...args: Args) => void) =>
      (...args: Args) => {
        if (attempt === this.attempt) handle(...args);
      };

    const room = new GuestRoom(this.transport, code, name, this.getToken(), {
      onLobby: ifCurrent((lobby) => {
        this.room = { kind: 'guest', code, lobby };
        this.refreshRoom();
      }),
      onGame: ifCurrent((state, session) => {
        this.inGame = true;
        this.ui.setReconnecting(false);
        this.controller.play(state, session);
      }),
      onStatus: ifCurrent(() => this.controller.sessionChanged()),
      onEmote: ifCurrent((playerId, emote) => this.controller.receiveEmote(playerId, emote)),
      onReconnecting: ifCurrent(() => this.ui.setReconnecting(true)),
      onReconnected: ifCurrent((gameOver) => {
        this.ui.setReconnecting(false);
        if (gameOver) this.returnToRoom();
      }),
      onEnded: ifCurrent((reason) => {
        this.reset();
        this.ui.showEntry({ connecting: false, error: reason });
      }),
    });
    this.leaveRoom = () => room.leave();
    try {
      await room.connect();
    } catch (error) {
      if (attempt === this.attempt) this.fail(error);
    }
  }

  setOptions(options: RoomOptions) {
    if (this.room?.kind === 'host') this.room.room.setOptions(options);
  }

  start() {
    if (this.room?.kind !== 'host' || !this.room.room.canStart) return;
    const { state, session } = this.room.room.start();
    this.inGame = true;
    this.controller.play(state, session);
  }

  /** Goes from a finished game back to the room, ready for another. */
  returnToRoom() {
    this.controller.stop();
    this.inGame = false;
    this.refreshRoom();
  }

  /** Leaves the room, or stops trying to enter one. */
  leave() {
    this.leaveRoom();
    this.reset();
  }

  private async openRoom(room: HostRoom) {
    for (let tries = 1; ; tries++) {
      const code = createRoomCode();
      try {
        const listener = await this.transport.host(code, (connection) =>
          room.accept(connection),
        );
        return { code, listener };
      } catch (error) {
        const isTaken = error instanceof RoomError && error.reason === 'code-taken';
        if (!isTaken || tries >= CODE_ATTEMPTS) throw error;
      }
    }
  }

  private beginAttempt(): number {
    this.leave();
    this.ui.showEntry({ connecting: true, error: null });
    return this.attempt;
  }

  private fail(error: unknown) {
    this.reset();
    const reason = error instanceof RoomError ? error.reason : 'unreachable';
    this.ui.showEntry({ connecting: false, error: reason });
  }

  private reset() {
    this.attempt++;
    this.room = null;
    this.leaveRoom = () => {};
    if (this.inGame) this.controller.stop();
    this.inGame = false;
    this.ui.setReconnecting(false);
  }

  private refreshRoom() {
    if (this.inGame || !this.room) return;
    const { room: current } = this;
    const lobby = current.kind === 'host' ? current.room.lobby : current.lobby;
    this.ui.showRoom({
      code: current.code,
      lobby,
      isHost: current.kind === 'host',
      canStart: current.kind === 'host' && current.room.canStart,
    });
  }
}
