import type { Emote } from '../game/emotes';
import { isSeriesOn } from '../match/contest';
import { RoomError } from '../net/connection';
import type { RoomErrorReason, Transport } from '../net/connection';
import { GuestRoom } from '../net/guestRoom';
import type { Inheritance } from '../net/guestRoom';
import { HostRoom } from '../net/hostRoom';
import { cleanName } from '../net/protocol';
import type { Lobby } from '../net/protocol';
import { createRoomCode } from '../net/roomCode';
import type { GameController } from './controller';
import type { GameOptions } from './settings';

const CODE_ATTEMPTS = 3;

export interface RoomView {
  code: string;
  lobby: Lobby;
  isHost: boolean;
  canStart: boolean;
  /** When the next game of a series starts, or null if nothing is counting down to that. */
  nextGameAt: number | null;
  /** When the vote is over, or its winner starts. Null without one. */
  voteEndsAt: number | null;
}

/** The online menus. */
export interface OnlineUI {
  /** Asks for a name and a room. `error` explains why the last room ended or failed. */
  showEntry(options: { connecting: boolean; error: RoomErrorReason | null }): void;
  showRoom(room: RoomView): void;
  /** Something in the room changed during a game, or while its result is on screen. */
  updateRoom(room: RoomView): void;
  /** Mentions something in passing. */
  showNotice(text: string): void;
  /** Blocks the board while the connection is being restored. */
  setReconnecting(reconnecting: boolean): void;
}

type Room =
  | { kind: 'host'; code: string; room: HostRoom }
  | { kind: 'guest'; code: string; room: GuestRoom; lobby: Lobby; receivedAt: number };

/** Runs online play: getting into a room, starting games in it, and leaving. */
export class OnlinePlay {
  private room: Room | null = null;
  /** Whether a game, or its result, is on screen rather than the room. */
  private inGame = false;
  /** Changes whenever a room is entered or left, so late answers can be ignored. */
  private attempt = 0;
  /** Leaves whatever room is open or being entered. */
  private leaveRoom: (isLeaving: boolean) => void = () => {};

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

  get roomCode(): string | null {
    return this.room?.code ?? null;
  }

  async create(name: string, options: GameOptions) {
    const attempt = this.beginAttempt();
    const host = { name: cleanName(name, 'Host'), token: this.getToken() };
    const room = new HostRoom(host, options, this.hostEvents);
    try {
      const { code, listener } = await this.openRoom(room);
      if (attempt !== this.attempt) {
        listener.close();
        return;
      }
      this.becomeHost(code, room, listener);
      this.refreshRoom();
    } catch (error) {
      if (attempt === this.attempt) this.fail(error);
    }
  }

  /** `isFollowing` is for an old host, who keeps trying until the new one is ready. */
  async join(code: string, name: string, isFollowing = false) {
    const attempt = this.beginAttempt(isFollowing);
    const ifCurrent =
      <Args extends unknown[]>(handle: (...args: Args) => void) =>
      (...args: Args) => {
        if (attempt === this.attempt) handle(...args);
      };

    let hostName = isFollowing ? name : null;
    const room = new GuestRoom(this.transport, code, name, this.getToken(), {
      onLobby: ifCurrent((lobby) => {
        const [host] = lobby.players;
        if (hostName !== null && hostName !== host) this.ui.showNotice(`${host} is the host now.`);
        hostName = host;
        const before = this.room?.kind === 'guest' ? this.room.lobby : null;
        // Nobody should find out in the middle of the next game.
        if (before && isSeriesOn(lobby) && haveHintsChanged(before, lobby)) {
          this.ui.showNotice(describeNewHints(host, lobby));
        }
        if (before?.vote && !lobby.vote && !lobby.inGame && before.players[0] === host) {
          this.ui.showNotice(`${host} called off the vote.`);
        }
        this.room = { kind: 'guest', code, room, lobby, receivedAt: Date.now() };
        this.refreshRoom();
      }),
      onGame: ifCurrent((state, session) => {
        this.inGame = true;
        this.ui.setReconnecting(false);
        this.controller.play(state, session);
      }),
      onStatus: ifCurrent(() => this.controller.sessionChanged()),
      onEmote: ifCurrent((playerId, emote) => this.controller.receiveEmote(playerId, emote)),
      onScoreCleared: ifCurrent(() => this.ui.showNotice(`${hostName} cleared the score.`)),
      takeOver: async (inheritance) => attempt === this.attempt && this.takeOver(code, inheritance),
      onReconnecting: ifCurrent(() => this.ui.setReconnecting(true)),
      onReconnected: ifCurrent((gameOver) => {
        this.ui.setReconnecting(false);
        // Someone looking at the result can take their time.
        if (gameOver && !this.controller.isGameOver) this.returnToRoom();
      }),
      onEnded: ifCurrent((reason) => {
        this.reset();
        this.ui.showEntry({ connecting: false, error: reason });
      }),
    });
    this.leaveRoom = () => room.leave();
    if (isFollowing) {
      void room.reconnect(true);
      return;
    }
    try {
      await room.connect();
    } catch (error) {
      if (attempt === this.attempt) this.fail(error);
    }
  }

  setOptions(options: GameOptions) {
    if (this.room?.kind === 'host') this.room.room.setOptions(options);
  }

  setOrder(seats: readonly number[]) {
    if (this.room?.kind === 'host') this.room.room.setOrder(seats);
  }

  setCoHost(index: number | null) {
    if (this.room?.kind === 'host') this.room.room.setCoHost(index);
  }

  /** Makes a guest the host, and stays in the room as a guest. */
  handOver(index: number) {
    if (this.room?.kind !== 'host' || !this.room.room.isConnected(index)) return;
    this.room.room.setCoHost(index);
    this.followNewHost();
  }

  /** Starts a game, or the vote that comes before it. */
  start() {
    if (this.room?.kind !== 'host') return;
    if (this.room.room.needsVote) this.room.room.openVote();
    else this.startGame();
  }

  /** Votes for one of the choices for the next game. */
  castVote(choice: number) {
    const { room } = this;
    const vote = room?.kind === 'host' ? room.room.lobby.vote : room?.lobby.vote;
    if (vote) room!.room.castVote(vote.id, choice);
  }

  openVote() {
    if (this.room?.kind === 'host') this.room.room.openVote();
  }

  approveVote() {
    if (this.room?.kind === 'host') this.room.room.approveVote();
  }

  /** Goes back to the room to choose the next game without a vote. */
  cancelVote() {
    if (this.room?.kind !== 'host') return;
    this.room.room.cancelVote();
    this.returnToRoom();
  }

  private startGame() {
    if (this.room?.kind !== 'host' || !this.room.room.canStart) return;
    const { state, session } = this.room.room.start();
    this.inGame = true;
    this.controller.play(state, session);
  }

  /** Skips the rest of the break once everyone has done this. */
  setReady() {
    this.room?.room.setReady();
  }

  /** Goes back to the room to change something before a series goes on. */
  hold() {
    if (this.room?.kind !== 'host') return;
    this.room.room.hold();
    this.returnToRoom();
  }

  endSeries() {
    if (this.room?.kind === 'host') this.room.room.endSeries();
  }

  clearScore() {
    if (this.room?.kind === 'host') this.room.room.clearScore();
  }

  /** Goes from a finished game back to the room, ready for another. */
  returnToRoom() {
    if (this.room?.kind === 'guest') this.setReady();
    this.controller.stop();
    this.inGame = false;
    this.refreshRoom();
  }

  /** Leaves the room, or stops trying to enter one. */
  leave() {
    this.leaveRoom(true);
    this.reset();
  }

  private readonly hostEvents = {
    onLobby: () => this.refreshRoom(),
    onStatus: () => this.controller.sessionChanged(),
    onEmote: (playerId: number, emote: Emote) => this.controller.receiveEmote(playerId, emote),
    onNextGame: () => this.startGame(),
  };

  private becomeHost(code: string, room: HostRoom, listener: { close(): void }) {
    this.leaveRoom = (isLeaving) => {
      room.close(isLeaving);
      // Leave time for the goodbye to be delivered.
      setTimeout(() => listener.close(), 1000);
    };
    this.room = { kind: 'host', code, room };
  }

  /** Carries on as the host of a room that this device was a guest in. */
  private async takeOver(code: string, inheritance: Inheritance): Promise<boolean> {
    const { attempt } = this;
    // Filled in once the code is ours. Nobody can connect before that.
    let room: HostRoom | null = null;
    let listener;
    try {
      listener = await this.transport.host(
        code,
        (connection) => room?.accept(connection),
        () => this.handleCodeLost(room),
      );
    } catch {
      // The old host is back, or the server has not noticed yet that they are gone.
      return false;
    }
    if (attempt !== this.attempt) {
      listener.close();
      return false;
    }

    room = HostRoom.takeOver(inheritance, this.hostEvents);
    this.becomeHost(code, room, listener);
    this.ui.setReconnecting(false);
    this.ui.showNotice('You are the host now.');
    const game = room.resume();
    if (game) {
      this.inGame = true;
      this.controller.play(game.state, game.session);
    }
    this.refreshRoom();
    return true;
  }

  /** Someone took over while this device was out of reach, so join them instead. */
  private handleCodeLost(room: HostRoom | null) {
    if (this.room?.kind === 'host' && this.room.room === room) this.followNewHost();
  }

  private followNewHost() {
    if (this.room?.kind !== 'host') return;
    const { code, room } = this.room;
    void this.join(code, room.lobby.players[0], true);
  }

  private async openRoom(room: HostRoom) {
    for (let tries = 1; ; tries++) {
      const code = createRoomCode();
      try {
        const listener = await this.transport.host(
          code,
          (connection) => room.accept(connection),
          () => this.handleCodeLost(room),
        );
        return { code, listener };
      } catch (error) {
        const isTaken = error instanceof RoomError && error.reason === 'code-taken';
        if (!isTaken || tries >= CODE_ATTEMPTS) throw error;
      }
    }
  }

  private beginAttempt(isFollowing = false): number {
    this.leaveRoom(!isFollowing);
    this.reset();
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
    if (!this.room) return;
    const { room: current } = this;
    const isHost = current.kind === 'host';
    const lobby = isHost ? current.room.lobby : current.lobby;
    const receivedAt = isHost ? Date.now() : current.receivedAt;
    const findEnd = (timed: { msLeft: number | null } | null) =>
      timed?.msLeft == null ? null : timed.msLeft + receivedAt;
    const view = {
      code: current.code,
      lobby,
      isHost,
      canStart: isHost && current.room.canStart,
      nextGameAt: findEnd(lobby.break),
      voteEndsAt: findEnd(lobby.vote),
    };
    if (this.inGame) this.ui.updateRoom(view);
    else this.ui.showRoom(view);
  }
}

function haveHintsChanged(before: GameOptions, now: GameOptions): boolean {
  if (before.hintLimit !== now.hintLimit) return true;
  return now.hintLimit !== 0 && before.hintsFor !== now.hintsFor;
}

function describeNewHints(host: string, { hintLimit, hintsFor }: GameOptions): string {
  if (hintLimit === 0) return `${host} turned hints off.`;
  const condition = hintsFor === 'behind' ? ', only for players who are behind' : '';
  return `${host} changed hints to ${hintLimit} per game${condition}.`;
}
