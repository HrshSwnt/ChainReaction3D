import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { getLegalMoves, isPartyAction } from '../game/engine';
import { formatBoard } from '../game/notation';
import { getTargets, isUseful } from '../game/powerUps';
import { BOARD_SHAPES } from '../game/shapes';
import { seededRandom } from '../game/testing';
import { POWER_UPS } from '../game/types';
import type { GameState, Position } from '../game/types';
import { MAX_MISSED, PING_MS } from '../net/connection';
import type { RoomErrorReason } from '../net/connection';
import { RECONNECT_FOR_MS } from '../net/guestRoom';
import { LATE_MOVE_MS, RETURN_GRACE_MS } from '../net/hostRoom';
import { MAX_PAUSE_MS, PAUSES_PER_PLAYER, PROTOCOL_VERSION } from '../net/protocol';
import type { RoomOptions } from '../net/protocol';
import { MemoryTransport } from '../net/testing';
import { AI_EMOTE_DELAY_MS, GameController } from './controller';
import type { HudStatus } from './controller';
import { OnlinePlay } from './online';
import type { RoomView } from './online';
import { AI_THINK_MS } from './session';
import { DEFAULT_SETTINGS } from './settings';

const TURN_MS = 30_000;
const UNTIMED: RoomOptions = {
  ...{ mode: 'classic', hidePowerUps: false, zones: 'none', hasSpecialCells: false },
  ...{ boardSize: 5, boardShape: 'square' },
  ...{ aiCount: 0, difficulty: 'medium', turnSeconds: 0, timeUp: 'ai' },
};
const TIMED: RoomOptions = { ...UNTIMED, turnSeconds: 30 };
const LONG_ENOUGH_TO_NOTICE = PING_MS * (MAX_MISSED + 2);

let transport: MemoryTransport;
let nextToken = 0;

/** One person's device, with real game and network code but no screen. */
class Device {
  state: GameState | null = null;
  status: HudStatus | null = null;
  room: RoomView | null = null;
  error: RoomErrorReason | null = null;
  winner: string | null = null;
  reconnecting = false;
  readonly notices: string[] = [];
  readonly emotes: [playerId: number, emote: Emote][] = [];
  screen: 'entry' | 'room' | 'game' | 'setup' = 'setup';
  readonly controller: GameController;
  readonly online: OnlinePlay;

  constructor(
    readonly name: string,
    public animationMs = 50,
    readonly token = `token-${nextToken++}`,
    random = () => 0.999,
  ) {
    const noop = () => {};
    this.controller = new GameController(
      {
        showBoard: noop,
        animateMove: () => new Promise((resolve) => setTimeout(resolve, this.animationMs)),
        continueReaction: noop,
        setHoverCell: noop,
        setSelectedCell: noop,
        animatePowerUp: () => new Promise((resolve) => setTimeout(resolve, this.animationMs)),
        updateParty: async () => {},
        setTargets: noop,
      },
      {
        showSetup: () => (this.screen = 'setup'),
        showGame: () => {
          this.screen = 'game';
          this.winner = null;
        },
        showGameOver: (winner) => (this.winner = winner),
        updateHud: (state, status) => {
          this.state = state;
          this.status = { ...status, away: new Set(status.away) };
        },
        showEmote: (playerId, emote) => void this.emotes.push([playerId, emote]),
        showPowerUp: noop,
      },
      {
        setEnabled: noop,
        playPlace: noop,
        playCapture: noop,
        playExplosion: noop,
        playWin: noop,
        playEmote: noop,
        playPowerUp: noop,
        playShield: noop,
        playCollect: noop,
      },
      DEFAULT_SETTINGS,
      random,
    );
    this.online = new OnlinePlay(
      transport,
      this.controller,
      {
        showEntry: ({ error }) => {
          this.screen = 'entry';
          this.error = error;
        },
        showRoom: (room) => {
          this.screen = 'room';
          this.room = room;
        },
        showNotice: (text) => void this.notices.push(text),
        setReconnecting: (reconnecting) => (this.reconnecting = reconnecting),
      },
      () => this.token,
    );
  }

  get board() {
    return formatBoard(this.state!.board);
  }

  get canMove() {
    const { state, status } = this;
    return (
      this.screen === 'game' &&
      state?.phase === 'playing' &&
      state.moverId === status?.you &&
      !status.waiting
    );
  }

  tap(position: Position) {
    this.controller.tapCell(position);
  }
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function openRoom(guestNames: string[], options = UNTIMED) {
  const host = new Device('Hana');
  void host.online.create(host.name, options);
  await wait(100);
  const guests = guestNames.map((name) => new Device(name));
  for (const guest of guests) {
    void guest.online.join(host.room!.code, guest.name);
    await wait(200);
  }
  return { host, guests, code: host.room!.code, devices: [host, ...guests] };
}

/**
 * Sends messages as if from a guest who was sent the game once so far. Returns how often
 * the host noticed that something was wrong, and sent the game again.
 */
async function forge(link: MemoryTransport['links'][number], messages: unknown[]) {
  let sync = 1;
  const receive = link.onMessage!;
  link.onMessage = (message) => {
    const { type, game } = message as { type: string; game: { sync: number } };
    if (type === 'game') sync = game.sync;
    receive(message);
  };
  for (const message of messages) {
    const isObject = typeof message === 'object' && message !== null && !Array.isArray(message);
    link.send(isObject ? { sync, ...message } : message);
    await wait(100);
  }
  return sync - 1;
}

/** Takes or uses a power-up if there is one. Returns whether it did. */
function playPowerUp({ state, status, controller }: Device, random: () => number): boolean {
  if (!state?.party || !status!.canUsePowerUps) return false;
  const { offers, saved, hasUsedPowerUp } = state.party;
  const id = state.currentPlayerId;
  const mine = saved[id];
  if (offers[id] && mine.length < 2) {
    controller.pickPowerUp(offers[id][Math.floor(random() * 2)]);
    return true;
  }
  const powerUp = mine.find((saved) => isUseful(state, saved));
  if (!powerUp || hasUsedPowerUp) return false;
  controller.aimPowerUp(powerUp);
  const targets = getTargets(state, powerUp);
  if (powerUp === 'scatter') controller.confirmPowerUp();
  else controller.tapCell(targets[Math.floor(random() * targets.length)]);
  return true;
}

/** Everyone taps at random when it is their turn, until the game ends or `until` is true. */
async function playOn(devices: Device[], random: () => number, until = () => false) {
  for (let step = 0; step < 5000; step++) {
    if (until() || devices.every((device) => device.winner !== null)) return;
    for (const device of devices) {
      if (!device.canMove || playPowerUp(device, random)) continue;
      const moves = getLegalMoves(device.state!);
      device.tap(moves[Math.floor(random() * moves.length)]);
    }
    await wait(50);
  }
  throw new Error('The game never finished');
}

const moveCount = (device: Device) => device.state!.moves.length;

beforeEach(() => {
  vi.useFakeTimers();
  transport = new MemoryTransport();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('entering a room', () => {
  it('shows everyone the same room, with themselves in it', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe'], { ...UNTIMED, boardSize: 7, aiCount: 1 });
    for (const [you, device] of [host, ...guests].entries()) {
      expect(device.room).toMatchObject({
        isHost: you === 0,
        lobby: { players: ['Hana', 'Ada', 'Joe'], you, boardSize: 7, aiCount: 1, inGame: false },
      });
    }
  });

  it('tells people with the same name apart', async () => {
    const { host } = await openRoom(['Hana', 'Hana', '   ']);
    expect(host.room!.lobby.players).toEqual(['Hana', 'Hana 2', 'Hana 3', 'Guest']);
  });

  it('names AI players before the game starts, and keeps those names', async () => {
    const options = { ...UNTIMED, boardSize: 7, aiCount: 2 };
    const { host, guests } = await openRoom(['Ada'], options);
    const { aiNames } = host.room!.lobby;
    expect(new Set(['hana', 'ada', ...aiNames.map((name) => name.toLowerCase())]).size).toBe(4);
    expect(guests[0].room!.lobby.aiNames).toEqual(aiNames);

    host.online.setOptions({ ...options, aiCount: 0 });
    expect(host.room!.lobby.aiNames).toEqual([]);
    host.online.setOptions(options);
    expect(host.room!.lobby.aiNames).toEqual(aiNames);

    host.online.start();
    await wait(100);
    for (const device of [host, guests[0]]) {
      expect(device.state!.players.map(({ name }) => name)).toEqual(['Hana', 'Ada', ...aiNames]);
    }
  });

  it('gives an AI player another name if a person with the same one joins', async () => {
    const { host, guests, code } = await openRoom(['Ada'], { ...UNTIMED, aiCount: 3 });
    const before = host.room!.lobby.aiNames;
    const namesake = new Device(before[1].toUpperCase());
    void namesake.online.join(code, namesake.name);
    await wait(200);

    const { players, aiNames } = guests[0].room!.lobby;
    expect(players).toEqual(['Hana', 'Ada', namesake.name]);
    expect([aiNames[0], aiNames[2]]).toEqual([before[0], before[2]]);
    expect(new Set([...players, ...aiNames].map((name) => name.toLowerCase())).size).toBe(6);
  });

  it('passes on changes to the options, leaving room for everyone', async () => {
    const { host, guests } = await openRoom(['Ada']);
    host.online.setOptions({ ...UNTIMED, boardSize: 9, aiCount: 6 });
    await wait(50);
    expect(guests[0].room!.lobby).toMatchObject({ boardSize: 9, aiCount: 4 });
  });

  it.each([
    ['veryEasy', { x: 4, y: 4 }],
    ['medium', { x: 0, y: 0 }],
  ] as const)('has AI players play at %s, also with a new host', async (difficulty, move) => {
    for (const isHandedOver of [false, true]) {
      const { host, guests } = await openRoom(['Ada'], { ...UNTIMED, aiCount: 1, difficulty });
      expect(guests[0].room!.lobby.difficulty).toBe(difficulty);
      host.online.start();
      await wait(100);
      host.tap({ x: 1, y: 1 });
      await wait(200);
      if (isHandedOver) {
        host.online.leave();
        await wait(6000);
      }
      // Nothing is noticed, so a very easy player ends up with the last cell.
      vi.spyOn(Math, 'random').mockReturnValue(0.999);
      guests[0].tap({ x: 2, y: 2 });
      await wait(AI_THINK_MS + 200);
      vi.restoreAllMocks();
      expect(guests[0].state!.moves[2]).toEqual({ ...move, playerId: 2 });
    }
  });

  it('needs at least two players to start', async () => {
    const { host } = await openRoom([]);
    expect(host.room!.canStart).toBe(false);
    host.online.start();
    expect(host.screen).toBe('room');
    host.online.setOptions({ ...UNTIMED, boardSize: 5, aiCount: 1 });
    expect(host.room!.canStart).toBe(true);
  });

  it('explains when there is no such room, it is full, or the game has started', async () => {
    const nobody = new Device('Zoe');
    void nobody.online.join('AAAAA', 'Zoe');
    await wait(100);
    expect(nobody).toMatchObject({ screen: 'entry', error: 'not-found' });

    const full = await openRoom(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(full.guests[5]).toMatchObject({ screen: 'entry', error: 'full' });

    full.host.online.start();
    void nobody.online.join(full.code, 'Zoe');
    await wait(100);
    expect(nobody).toMatchObject({ screen: 'entry', error: 'started' });
  });

  it('turns away a page running a different version', async () => {
    const { code } = await openRoom([]);
    const link = await transport.join(code);
    const received: unknown[] = [];
    link.onMessage = (message) => received.push(message);
    link.send({ type: 'hello', version: PROTOCOL_VERSION + 1, name: 'Old', token: 't' });
    await wait(100);
    expect(received).toContainEqual({ type: 'rejected', reason: 'version' });
  });

  it('removes guests who leave', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe']);
    guests[0].online.leave();
    await wait(100);
    expect(host.room!.lobby.players).toEqual(['Hana', 'Joe']);
    expect(guests[1].room!.lobby).toMatchObject({ players: ['Hana', 'Joe'], you: 1 });
  });
});

describe('playing online', () => {
  it.each([1, 2, 3, 4, 5, 6, 7])('keeps every board the same for whole games (seed %i)', async (seed) => {
    const { host, devices } = await openRoom(['Ada', 'Joe'], {
      ...UNTIMED,
      boardShape: BOARD_SHAPES[seed],
      aiCount: seed % 2,
    });
    host.online.start();
    await playOn(devices, seededRandom(seed));
    for (const device of devices) {
      expect(device.board).toEqual(host.board);
      expect(device.winner).toBe(host.winner);
    }
  });

  it('waits for slow devices without losing moves', async () => {
    const host = new Device('Hana', 10);
    void host.online.create('Hana', { ...UNTIMED, boardSize: 5, aiCount: 1 });
    await wait(100);
    const slow = new Device('Ada', 1500);
    void slow.online.join(host.room!.code, 'Ada');
    await wait(100);
    host.online.start();
    await playOn([host, slow], seededRandom(5));
    expect(slow.board).toEqual(host.board);
  });

  it('only accepts taps from the player whose turn it is', async () => {
    const { host, guests } = await openRoom(['Ada']);
    host.online.start();
    await wait(100);
    guests[0].tap({ x: 0, y: 0 });
    await wait(200);
    expect(moveCount(host)).toBe(0);
    host.tap({ x: 0, y: 0 });
    await wait(200);
    host.tap({ x: 1, y: 0 });
    await wait(200);
    expect(moveCount(host)).toBe(1);
    expect(guests[0].canMove).toBe(true);
  });

  it('refuses illegal, mistimed and malformed messages from a guest', async () => {
    const { host, guests } = await openRoom(['Ada']);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    const [link] = transport.links;
    const forgery = { type: 'action', gameId: 1, index: 1 };
    const forged = [
      { ...forgery, action: 0 }, // The host's own cell
      { ...forgery, action: 999 },
      { ...forgery, index: 7, action: 3 },
      { ...forgery, gameId: 9, action: 3 },
      { ...forgery, sync: undefined, action: 3 },
      { ...forgery, action: '3' },
      { ...forgery, action: 'scatter' }, // Only in Party games
      { type: 'action' },
      { ...forgery, action: 'skip' },
      { ...forgery, action: 'handOver' },
      { ...forgery, action: 'win' },
      { type: 'constructor' },
      null,
      'hello',
      [[]],
    ];
    expect(await forge(link, forged)).toBeGreaterThan(4);
    expect(moveCount(host)).toBe(1);

    guests[0].tap({ x: 4, y: 4 });
    await wait(200);
    expect(moveCount(host)).toBe(2);
    expect(guests[0].board).toEqual(host.board);
  });

  it('plays another game in the same room', async () => {
    const { host, guests, devices } = await openRoom(['Ada']);
    host.online.start();
    await playOn(devices, seededRandom(8));
    host.online.returnToRoom();
    expect(host).toMatchObject({ screen: 'room' });
    expect(host.room!.canStart).toBe(true);

    // The guest is still looking at the result when the next game begins.
    host.online.start();
    await wait(100);
    expect(guests[0]).toMatchObject({ screen: 'game', winner: null });
    await playOn(devices, seededRandom(9));
    expect(guests[0].board).toEqual(host.board);
  });
});

describe('turn timer online', () => {
  it('tells everyone whether turns are timed', async () => {
    const { host, guests } = await openRoom(['Ada'], TIMED);
    expect(guests[0].room!.lobby.turnSeconds).toBe(30);
    host.online.setOptions(UNTIMED);
    await wait(50);
    expect(guests[0].room!.lobby.turnSeconds).toBe(0);

    host.online.start();
    await wait(TURN_MS * 3);
    expect(moveCount(host)).toBe(0);
    expect(guests[0].status!.turnEndsAt).toBeNull();
  });

  it('moves for anyone who takes too long, on every device', async () => {
    const { host, guests } = await openRoom(['Ada'], TIMED);
    host.online.start();
    await wait(TURN_MS - 100);
    expect(moveCount(host)).toBe(0);
    await wait(300);
    expect(moveCount(host)).toBe(1);
    expect(guests[0].board).toEqual(host.board);

    // The guest's own device moves for them, so there is no extra wait.
    await wait(TURN_MS + 200);
    expect(moveCount(host)).toBe(2);
    expect(guests[0].board).toEqual(host.board);
  });

  it('finishes a whole game with nobody playing', async () => {
    const { host, devices } = await openRoom(['Ada', 'Joe'], TIMED);
    host.online.start();
    for (let i = 0; i < 300 && !devices.every((d) => d.winner); i++) await wait(TURN_MS);
    for (const device of devices) {
      expect(device.winner).not.toBeNull();
      expect(device.board).toEqual(host.board);
    }
  });

  it('moves for a guest whose device falls behind, then lets them carry on', async () => {
    const host = new Device('Hana');
    void host.online.create('Hana', TIMED);
    await wait(100);
    // The host's move takes this device so long to show that it is late for its own turn.
    const slow = new Device('Ada', LATE_MOVE_MS * 2);
    void slow.online.join(host.room!.code, 'Ada');
    await wait(100);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(TURN_MS + LATE_MOVE_MS - 200);
    expect(moveCount(host)).toBe(1);
    expect(slow.canMove).toBe(true);

    await wait(300);
    expect(moveCount(host)).toBe(2);
    expect(slow.board).toEqual(host.board);
    expect(slow.reconnecting).toBe(false);

    slow.animationMs = 50;
    await playOn([host, slow], seededRandom(6));
    expect(slow.board).toEqual(host.board);
  });

  it('settles on one move when a guest taps just as the AI moves for them', async () => {
    const host = new Device('Hana');
    void host.online.create('Hana', TIMED);
    await wait(100);
    const slow = new Device('Ada', LATE_MOVE_MS * 2);
    void slow.online.join(host.room!.code, 'Ada');
    await wait(100);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    // Tap once the host has decided, but before its message arrives.
    await wait(host.animationMs + TURN_MS + LATE_MOVE_MS + 5);
    expect(slow.canMove).toBe(true);
    slow.tap({ x: 2, y: 2 });
    await wait(100);
    expect(moveCount(host)).toBe(2);
    expect(slow.board).toEqual(host.board);

    // The late tap does not disturb the guest's next turn.
    slow.animationMs = 50;
    const play = vi.spyOn(slow.controller, 'play');
    host.tap(getLegalMoves(host.state!)[0]);
    await wait(500);
    expect(slow.canMove).toBe(true);
    expect(play).not.toHaveBeenCalled();
    await playOn([host, slow], seededRandom(7));
    expect(slow.board).toEqual(host.board);
  });

  it('does not give a guest more time for reconnecting', async () => {
    const { host, guests } = await openRoom(['Ada'], TIMED);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(5000);
    // Ends the guest's connection straight away, rather than waiting for missed pings.
    transport.links[0].peer.close();
    transport.links[0].onClose!();
    await wait(4000);
    expect(guests[0]).toMatchObject({ reconnecting: false, canMove: true });
    const difference = guests[0].status!.turnEndsAt! - host.status!.turnEndsAt!;
    expect(Math.abs(difference)).toBeLessThan(200);
    expect(guests[0].status!.turnEndsAt! - Date.now()).toBeLessThan(TURN_MS - 8000);
  });
});

describe('what happens when time runs out online', () => {
  /** Everyone places a first ball, ending back on the host's turn. */
  async function playFirstRound(devices: Device[]) {
    for (const [i, device] of devices.entries()) {
      device.tap({ x: i, y: i });
      await wait(300);
    }
  }

  it('skips the turn of whoever is late', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...TIMED, timeUp: 'skip' });
    host.online.start();
    await wait(100);
    await playFirstRound(devices);
    await wait(TURN_MS);
    for (const device of devices) expect(device.state!.moverId).toBe(1);
    await wait(TURN_MS + 100);
    for (const device of devices) expect(device.state!.moverId).toBe(0);
    expect(moveCount(host)).toBe(2);
    expect(guests[0].board).toEqual(host.board);
  });

  it('lets the next player move for whoever is late, on either side', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...TIMED, timeUp: 'next' });
    host.online.start();
    await wait(100);
    await playFirstRound(devices);

    await wait(TURN_MS);
    expect(host.canMove).toBe(false);
    expect(guests[0].canMove).toBe(true);
    guests[0].tap({ x: 3, y: 0 });
    await wait(300);
    for (const { state } of devices) {
      expect(state!.board.cells[0][3]).toEqual({ owner: 0, count: 1 });
      expect(state).toMatchObject({ currentPlayerId: 1, moverId: 1 });
    }

    await wait(TURN_MS + 100);
    expect(guests[0].canMove).toBe(false);
    host.tap({ x: 4, y: 0 });
    await wait(300);
    for (const { state } of devices) {
      expect(state!.board.cells[0][4]).toEqual({ owner: 1, count: 1 });
      expect(state).toMatchObject({ currentPlayerId: 0, moverId: 0 });
    }
  });

  it.each(['skip', 'next'] as const)('applies "%s" to a device that falls behind', async (timeUp) => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...TIMED, timeUp });
    host.online.start();
    await wait(100);
    await playFirstRound(devices);
    guests[0].animationMs = LATE_MOVE_MS * 2;
    host.tap({ x: 0, y: 1 });
    await wait(TURN_MS + LATE_MOVE_MS + 500);
    expect(host.state!.actions.at(-1)!.action).toBe(timeUp === 'skip' ? 'skip' : 'handOver');
    expect(guests[0].state!.actions).toEqual(host.state!.actions);
    expect(host.canMove).toBe(true);
    expect(guests[0]).toMatchObject({ canMove: false, reconnecting: false });
  });

  it('returns a guest to a handed over turn', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...TIMED, timeUp: 'next' });
    host.online.start();
    await wait(100);
    await playFirstRound(devices);
    await wait(TURN_MS);
    transport.links[0].peer.close();
    transport.links[0].onClose!();
    await wait(4000);
    expect(guests[0]).toMatchObject({ canMove: true, state: { currentPlayerId: 0, moverId: 1 } });
    guests[0].tap({ x: 3, y: 0 });
    await wait(300);
    expect(guests[0].board).toEqual(host.board);
    expect(moveCount(host)).toBe(3);
  });

  it.each(['skip', 'next'] as const)('keeps boards the same for a whole "%s" game', async (timeUp) => {
    const { host, devices } = await openRoom(['Ada', 'Joe'], {
      ...TIMED,
      turnSeconds: 15,
      aiCount: 1,
      timeUp,
    });
    const random = seededRandom(12);
    host.online.start();
    let late = 0;
    while (devices.some((device) => device.winner === null)) {
      // Every few moves, everyone stops for long enough to miss a turn.
      const target = moveCount(host) + 4;
      await playOn(devices, random, () => moveCount(host) >= target);
      await wait(16_000);
      late++;
    }
    const kinds = host.state!.actions.map(({ action }) => action);
    expect(kinds).toContain(timeUp === 'skip' ? 'skip' : 'handOver');
    expect(late).toBeGreaterThan(2);
    for (const device of devices) {
      expect(device.state!.actions).toEqual(host.state!.actions);
      expect(device.winner).toBe(host.winner);
    }
  });
});

describe('emotes online', () => {
  it('shows what each person says to everyone, once', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await wait(100);
    guests[0].controller.sendEmote('laugh');
    await wait(100);
    host.controller.sendEmote('nice');
    await wait(100);
    for (const device of devices) expect(device.emotes).toEqual([[1, 'laugh'], [0, 'nice']]);
  });

  it('does not pass on a flood of them', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await wait(100);
    const gameId = 1;
    for (let i = 0; i < 20; i++) {
      transport.links[0].send({ type: 'emote', gameId, emote: 'laugh' });
      await wait(50);
    }
    expect(host.emotes).toHaveLength(1);
    expect(guests[1].emotes).toHaveLength(1);
    await wait(EMOTE_COOLDOWN_MS);
    guests[0].controller.sendEmote('cry');
    await wait(100);
    expect(guests[1].emotes.at(-1)).toEqual([1, 'cry']);
  });

  it('works over the result, and not for those back in the room', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await wait(100);
    await playOn(devices, seededRandom(3));
    guests[1].online.returnToRoom();
    guests[0].controller.sendEmote('played');
    await wait(100);
    expect(host.emotes).toEqual([[1, 'played']]);
    expect(guests[0].emotes).toEqual([[1, 'played']]);
    expect(guests[1].emotes).toEqual([]);

    // One that was still on its way when the next game began.
    host.online.returnToRoom();
    host.online.start();
    await wait(100);
    transport.links[1].peer.send({ type: 'emote', gameId: 1, player: 0, emote: 'cry' });
    await wait(100);
    expect(guests[1].emotes).toEqual([]);
  });

  it('has AI players speak through the host, so that everyone sees the same', async () => {
    const host = new Device('Hana', 50, 'host', () => 0);
    void host.online.create('Hana', { ...UNTIMED, aiCount: 1 });
    await wait(100);
    const guest = new Device('Ada', 50, 'guest', () => 0);
    void guest.online.join(host.room!.code, 'Ada');
    await wait(200);
    host.controller.setOthersMuted(true);
    host.online.start();
    await wait(AI_EMOTE_DELAY_MS + 100);
    // Muting only affects the device that does it.
    expect(host.emotes).toEqual([]);
    expect(guest.emotes).toEqual([[2, 'luck']]);

    await wait(10_000);
    guest.controller.sendEmote('luck');
    await wait(AI_EMOTE_DELAY_MS + 200);
    expect(guest.emotes.slice(1)).toEqual([[1, 'luck'], [2, 'luck']]);
  });
});

describe('pausing online', () => {
  const isPaused = (device: Device) => device.status!.pause !== null;

  it('pauses for everyone, and keeps the time that was left', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], TIMED);
    host.online.start();
    await wait(10_000);
    guests[0].controller.setPaused(true);
    await wait(100);
    for (const device of devices) {
      expect(device.status!.pause).toMatchObject({ by: 1, canResume: device !== guests[1] });
      expect(device.status!.turnEndsAt).toBeNull();
    }
    host.tap({ x: 0, y: 0 });
    await wait(60_000);
    expect(moveCount(host)).toBe(0);

    guests[0].controller.setPaused(false);
    await wait(100);
    for (const device of devices) {
      expect(isPaused(device)).toBe(false);
      const msLeft = device.status!.turnEndsAt! - Date.now();
      expect(Math.abs(msLeft - 20_000)).toBeLessThan(300);
    }
  });

  it('can be ended by the host, but not by the other guests', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], TIMED);
    host.online.start();
    await wait(100);
    guests[0].controller.setPaused(true);
    await wait(100);
    guests[1].controller.setPaused(false);
    await wait(100);
    expect(devices.every(isPaused)).toBe(true);
    host.controller.setPaused(false);
    await wait(100);
    expect(devices.some(isPaused)).toBe(false);
  });

  it('ends by itself, and can only be used a few times each', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], UNTIMED);
    host.online.start();
    await wait(100);
    for (let used = 1; used <= PAUSES_PER_PLAYER; used++) {
      guests[0].controller.setPaused(true);
      await wait(MAX_PAUSE_MS - 1000);
      expect(devices.every(isPaused)).toBe(true);
      expect(guests[0].status!.pausesLeft).toBe(PAUSES_PER_PLAYER - used);
      await wait(1500);
      expect(devices.some(isPaused)).toBe(false);
    }
    expect(guests[0].status!.canPause).toBe(false);
    expect(host.status!.canPause).toBe(true);
    guests[0].controller.setPaused(true);
    await wait(100);
    expect(devices.some(isPaused)).toBe(false);
  });

  it('gives every pause its full time, even soon after another', async () => {
    const { host, devices } = await openRoom(['Ada'], UNTIMED);
    host.online.start();
    await wait(100);
    host.controller.setPaused(true);
    await wait(MAX_PAUSE_MS - 5000);
    host.controller.setPaused(false);
    await wait(1000);
    host.controller.setPaused(true);
    await wait(MAX_PAUSE_MS - 1000);
    expect(devices.every(isPaused)).toBe(true);
  });

  it('gives a slow guest the time that was left once it ends', async () => {
    const { host, guests } = await openRoom(['Ada'], TIMED);
    // Still busy showing the first move when their own time is up.
    guests[0].animationMs = TURN_MS * 10;
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(1000);
    host.controller.setPaused(true);
    await wait(60_000);
    host.controller.setPaused(false);
    await wait(TURN_MS);
    expect(moveCount(host)).toBe(1);
    await wait(LATE_MOVE_MS);
    expect(moveCount(host)).toBe(2);
  });

  it('does not move for a guest who is slow or away until it ends', async () => {
    const { host, guests } = await openRoom(['Ada'], TIMED);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    host.controller.setPaused(true);
    vi.spyOn(transport, 'join').mockRejectedValue(new Error('offline'));
    transport.cut(transport.links[0]);
    await wait(MAX_PAUSE_MS - 1000);
    expect(guests[0].state!.moves).toHaveLength(1);
    expect([...host.status!.away]).toEqual([1]);
    expect(moveCount(host)).toBe(1);
    host.controller.setPaused(false);
    await wait(AI_THINK_MS + 200);
    expect(moveCount(host)).toBe(2);
  });

  it('holds back AI players on the host', async () => {
    const { host, guests } = await openRoom(['Ada'], { ...UNTIMED, aiCount: 1 });
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    guests[0].tap({ x: 4, y: 4 });
    await wait(200);
    guests[0].controller.setPaused(true);
    await wait(20_000);
    expect(moveCount(host)).toBe(2);
    guests[0].controller.setPaused(false);
    await wait(300);
    expect(moveCount(host)).toBe(3);
    expect(guests[0].board).toEqual(host.board);
  });

  it('is still paused, with the same time left, for a guest who reconnects', async () => {
    const { host, guests } = await openRoom(['Ada'], TIMED);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(10_000);
    host.controller.setPaused(true);
    await wait(1000);
    transport.links[0].peer.close();
    transport.links[0].onClose!();
    await wait(4000);
    expect(guests[0]).toMatchObject({ reconnecting: false });
    const { pause } = guests[0].status!;
    expect(pause).toMatchObject({ by: 0, canResume: false });
    expect(Math.abs(pause!.endsAt! - host.status!.pause!.endsAt!)).toBeLessThan(200);

    host.controller.setPaused(false);
    await wait(100);
    const difference = guests[0].status!.turnEndsAt! - host.status!.turnEndsAt!;
    expect(Math.abs(difference)).toBeLessThan(200);
    expect(guests[0].canMove).toBe(true);
  });

  it('ends when whoever paused leaves for good', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe'], UNTIMED);
    host.online.start();
    await wait(100);
    guests[0].controller.setPaused(true);
    await wait(100);
    guests[0].online.leave();
    await wait(100);
    expect([host, guests[1]].some(isPaused)).toBe(false);
  });

  it('copes with a guest moving just as someone pauses', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], TIMED);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    host.controller.setPaused(true);
    guests[0].tap({ x: 4, y: 4 });
    await wait(500);
    expect(devices.every(isPaused)).toBe(true);
    expect(guests[0].board).toEqual(host.board);
    host.tap({ x: 2, y: 2 });
    await wait(200);
    expect(moveCount(host)).toBe(2);

    host.controller.setPaused(false);
    await wait(100);
    for (const device of devices) {
      expect(Math.abs(device.status!.turnEndsAt! - Date.now() - TURN_MS)).toBeLessThan(300);
    }
    await playOn(devices, seededRandom(13));
    expect(guests[0].board).toEqual(host.board);
  });
});

describe('losing the connection', () => {
  it('lets a guest back into their seat, with the board up to date', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    const random = seededRandom(3);
    host.online.start();
    await playOn(devices, random, () => moveCount(host) >= 6);

    transport.cut(transport.links[0]);
    await wait(LONG_ENOUGH_TO_NOTICE);
    expect(transport.links.length).toBeGreaterThan(2);
    await wait(3000);
    expect(guests[0].reconnecting).toBe(false);
    expect(host.status!.away.size).toBe(0);
    await wait(500);
    expect(guests[0].board).toEqual(host.board);

    await playOn(devices, random);
    expect(guests[0].board).toEqual(host.board);
  });

  it('survives repeated drops for everyone during a game', async () => {
    const { host, devices } = await openRoom(['Ada', 'Joe'], { ...UNTIMED, boardSize: 5, aiCount: 1 });
    const random = seededRandom(11);
    host.online.start();
    for (let drop = 1; drop <= 4; drop++) {
      await playOn(devices, random, () => moveCount(host) >= drop * 5);
      transport.cut(transport.links.at(-1 - (drop % 2))!);
    }
    await playOn(devices, random);
    for (const device of devices) expect(device.board).toEqual(host.board);
  });

  it('has the AI play for someone who does not return', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await wait(100);
    guests[0].online.leave();
    await wait(100);
    expect([...host.status!.away]).toEqual([1]);
    expect([...guests[1].status!.away]).toEqual([1]);

    await playOn([host, guests[1]], seededRandom(2));
    expect(guests[1].winner).toBe(host.winner);
    // With nobody left to hold a place for, the room forgets them.
    host.online.returnToRoom();
    expect(host.room!.lobby.players).toEqual(['Hana', 'Joe']);
  });

  it('waits a while before the AI takes over from a dropped player', async () => {
    const { host, guests } = await openRoom(['Ada']);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    // Joining again never works for this guest.
    vi.spyOn(transport, 'join').mockRejectedValue(new Error('offline'));
    transport.cut(transport.links[0]);
    await wait(LONG_ENOUGH_TO_NOTICE);
    expect(guests[0].reconnecting).toBe(true);
    expect(moveCount(host)).toBe(1);
    await wait(RETURN_GRACE_MS + AI_THINK_MS);
    expect(moveCount(host)).toBe(2);
  });

  it('gives up when the host is gone for good', async () => {
    const { host, guests, code } = await openRoom(['Ada']);
    host.online.start();
    await wait(100);
    vi.spyOn(transport, 'join').mockRejectedValue(new Error(`${code} is gone`));
    transport.cut(transport.links[0]);
    await wait(LONG_ENOUGH_TO_NOTICE + RECONNECT_FOR_MS + 5000);
    expect(guests[0]).toMatchObject({ screen: 'entry', error: 'lost', reconnecting: false });
  });

  it('moves a seat to the newest tab that claims it', async () => {
    const { host, guests, code } = await openRoom(['Ada']);
    host.online.start();
    await wait(100);
    const secondTab = new Device('Ada', 50, guests[0].token);
    void secondTab.online.join(code, 'Ada');
    await wait(1000);
    expect(guests[0]).toMatchObject({ screen: 'entry', error: 'replaced' });
    expect(secondTab).toMatchObject({ screen: 'game', status: { you: 1 } });
    expect(host.status!.away.size).toBe(0);
  });

  it('returns a guest to the room if the game ended without them', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe']);
    const random = seededRandom(4);
    host.online.start();
    await playOn([host, ...guests], random, () => moveCount(host) >= 3);
    const join = vi.spyOn(transport, 'join').mockRejectedValue(new Error('offline'));
    transport.cut(transport.links[0]);
    await playOn([host, guests[1]], random);
    join.mockRestore();
    await wait(5000);
    expect(guests[0]).toMatchObject({ screen: 'room', error: null, reconnecting: false });
  });
});

describe('changing hosts', () => {
  const FOLLOW = 6000;

  it('passes the room to whoever joined first when the host leaves', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe'], {
      ...TIMED,
      boardSize: 7,
      boardShape: 'l',
      aiCount: 2,
    });
    const { aiNames } = host.room!.lobby;
    host.online.leave();
    await wait(FOLLOW);
    expect(host.online.isInRoom).toBe(false);
    expect(guests[0].room).toMatchObject({
      isHost: true,
      canStart: true,
      lobby: { players: ['Ada', 'Joe'], you: 0, boardSize: 7, boardShape: 'l', turnSeconds: 30 },
    });
    expect(guests[1].room).toMatchObject({ isHost: false, lobby: { players: ['Ada', 'Joe'], you: 1 } });
    expect(guests[0].notices).toEqual(['You are the host now.']);
    expect(guests[1].notices).toEqual(['Ada is the host now.']);
    expect(guests[0].room!.lobby.aiNames).toEqual(aiNames);
    expect(guests[1].reconnecting).toBe(false);
  });

  it('prefers the co-host, until they leave', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe', 'Kai']);
    host.online.setCoHost(3);
    await wait(50);
    expect(guests[0].room!.lobby.coHost).toBe(3);
    guests[2].online.leave();
    await wait(50);
    expect(guests[0].room!.lobby.coHost).toBe(null);

    host.online.setCoHost(2);
    await wait(50);
    host.online.leave();
    await wait(FOLLOW);
    expect(guests[1].room).toMatchObject({ isHost: true, lobby: { players: ['Joe', 'Ada'] } });
    expect(guests[0].room).toMatchObject({ isHost: false, lobby: { you: 1, coHost: null } });
  });

  it('lets someone stop being the co-host', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe']);
    host.online.setCoHost(2);
    await wait(50);
    host.online.setCoHost(null);
    await wait(50);
    host.online.leave();
    await wait(FOLLOW);
    expect(guests[0].room!.isHost).toBe(true);
  });

  it('can hand over the room and stay in it, and get it back', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    host.online.handOver(2);
    await wait(FOLLOW);
    expect(guests[1].room).toMatchObject({
      isHost: true,
      canStart: true,
      lobby: { players: ['Joe', 'Ada', 'Hana'] },
    });
    expect(host).toMatchObject({ screen: 'room', notices: ['Joe is the host now.'] });
    expect(host.room).toMatchObject({ isHost: false, lobby: { you: 2 } });

    guests[1].online.handOver(2);
    await wait(FOLLOW);
    expect(host.room!.isHost).toBe(true);
    host.online.start();
    await playOn(devices, seededRandom(1));
    for (const device of devices) expect(device.board).toEqual(host.board);
  });

  it('waits for people to follow before starting, but not forever', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe']);
    host.online.leave();
    await wait(100);
    // Joe's device dies before it can follow.
    guests[1].online.leave();
    await wait(FOLLOW);
    expect(guests[0].room).toMatchObject({ isHost: true, canStart: false });
    expect(guests[0].room!.lobby.players).toEqual(['Ada', 'Joe']);
    guests[0].online.setOptions({ ...UNTIMED, aiCount: 1 });
    expect(guests[0].room!.canStart).toBe(false);
    guests[0].online.handOver(1);
    expect(guests[0].room!.isHost).toBe(true);
    await wait(15_000);
    expect(guests[0].room).toMatchObject({ canStart: true, lobby: { players: ['Ada'] } });
  });

  it.each([1, 2, 3])('carries on a game when the host leaves (seed %i)', async (seed) => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], {
      ...TIMED,
      boardSize: 5,
      aiCount: seed % 2,
    });
    const random = seededRandom(seed);
    host.online.start();
    await playOn(devices, random, () => moveCount(host) >= 7);
    const before = [...host.state!.moves];
    host.online.leave();
    await wait(FOLLOW);

    // Nobody has to change seats or colours.
    expect(guests.map((guest) => guest.status!.you)).toEqual([1, 2]);
    for (const guest of guests) {
      expect(guest.state!.moves.slice(0, before.length)).toEqual(before);
      expect([...guest.status!.away]).toEqual([0]);
    }
    await playOn(guests, random);
    expect(guests[1].board).toEqual(guests[0].board);
    expect(guests[1].winner).toBe(guests[0].winner);
    guests[0].online.returnToRoom();
    expect(guests[0].room).toMatchObject({ isHost: true, lobby: { players: ['Ada', 'Joe'] } });
  });

  it('survives every host in turn leaving', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe', 'Kai'], { ...UNTIMED, boardSize: 7 });
    const random = seededRandom(8);
    host.online.start();
    await playOn(devices, random, () => moveCount(host) >= 6);
    host.online.leave();
    await wait(FOLLOW);
    await playOn(guests, random, () => moveCount(guests[0]) >= 14);
    guests[0].online.leave();
    await wait(FOLLOW);
    await playOn(guests.slice(1), random, () => moveCount(guests[1]) >= 22);
    expect([...guests[1].status!.away]).toEqual([0, 1]);
    expect(guests[2].board).toEqual(guests[1].board);
    await playOn(guests.slice(1), random);
    expect(guests[2].winner).toBe(guests[1].winner);
  });

  it('takes over from a host who vanishes, and lets them back in as a guest', async () => {
    const { host, guests, code, devices } = await openRoom(['Ada', 'Joe']);
    const random = seededRandom(5);
    host.online.start();
    await playOn(devices, random, () => moveCount(host) >= 6);
    const comeBack = transport.dropHost(code);
    await wait(LONG_ENOUGH_TO_NOTICE + FOLLOW);
    expect(guests[0].notices).toEqual(['You are the host now.']);

    comeBack();
    await wait(FOLLOW);
    expect(host.notices).toEqual(['Ada is the host now.']);
    expect(host).toMatchObject({ screen: 'game', reconnecting: false, status: { you: 0 } });
    expect(guests[0].status!.away.size).toBe(0);
    await playOn(devices, random);
    for (const device of devices) expect(device.board).toEqual(guests[0].board);
  });

  it('leaves the room alone if the host comes back in time', async () => {
    const { host, guests, code, devices } = await openRoom(['Ada']);
    host.online.start();
    await wait(100);
    const comeBack = transport.dropHost(code);
    await wait(PING_MS);
    comeBack();
    await wait(LONG_ENOUGH_TO_NOTICE + FOLLOW);
    expect(guests[0].notices).toEqual([]);
    expect(host.status!.away.size).toBe(0);
    await playOn(devices, seededRandom(1));
  });

  it('keeps a pause going, unless it was made by a host who left', async () => {
    for (const pauser of [2, 0]) {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
      host.online.start();
      await wait(100);
      devices[pauser].controller.setPaused(true);
      await wait(10_000);
      host.online.leave();
      await wait(FOLLOW);
      const pauses = guests.map((guest) => guest.status!.pause);
      if (pauser === 0) {
        expect(pauses).toEqual([null, null]);
        continue;
      }
      expect(pauses).toMatchObject([{ by: 2, canResume: true }, { by: 2, canResume: true }]);
      expect(pauses[0]!.endsAt! - Date.now()).toBeLessThan(MAX_PAUSE_MS - 10_000);
      expect(guests[1].status!.pausesLeft).toBe(PAUSES_PER_PLAYER - 1);
      await wait(MAX_PAUSE_MS);
      expect(guests.map((guest) => guest.status!.pause)).toEqual([null, null]);
    }
  });

  it('lets people keep looking at the result when the host leaves', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await playOn(devices, seededRandom(6));
    await wait(1000);
    host.online.leave();
    await wait(FOLLOW);
    for (const guest of guests) {
      expect(guest).toMatchObject({ screen: 'game', reconnecting: false });
      guest.online.returnToRoom();
    }
    expect(guests[0].room).toMatchObject({ isHost: true, canStart: true });
    guests[0].online.start();
    await playOn(guests, seededRandom(7));
    expect(guests[1].board).toEqual(guests[0].board);
  });

  it('does not wait for people who had already left', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe', 'Kai'], { ...UNTIMED, boardSize: 7 });
    host.online.start();
    await wait(100);
    guests[2].online.leave();
    await wait(100);
    host.online.leave();
    await wait(FOLLOW);
    // The AI has played for Hana, and plays for Kai as soon as it is their turn.
    expect(moveCount(guests[0])).toBe(1);
    guests[0].tap({ x: 1, y: 1 });
    await wait(200);
    guests[1].tap({ x: 2, y: 2 });
    await wait(5 * AI_THINK_MS);
    expect(moveCount(guests[0])).toBe(5);
  });

  it('ignores being told to take over a room without having a place in it', async () => {
    const { guests, code } = await openRoom(['Ada']);
    const members = [{ name: 'Hana', token: 'other' }];
    const succession = { members, seats: null, pausesUsed: [], lastGameId: 0 };
    transport.links[0].peer.send({ type: 'succession', succession });
    await wait(100);
    transport.dropHost(code);
    await wait(LONG_ENOUGH_TO_NOTICE + RECONNECT_FOR_MS + 5000);
    expect(guests[0]).toMatchObject({ screen: 'entry', error: 'lost' });
  });

  it('does not have AI players greet everyone again', async () => {
    const host = new Device('Hana', 50, undefined, () => 0);
    void host.online.create('Hana', { ...UNTIMED, boardSize: 7, aiCount: 1 });
    await wait(100);
    const guests = ['Ada', 'Joe'].map((name) => new Device(name, 50, undefined, () => 0));
    for (const guest of guests) {
      void guest.online.join(host.room!.code, guest.name);
      await wait(200);
    }
    host.online.start();
    await wait(100);
    host.tap({ x: 0, y: 0 });
    await wait(AI_EMOTE_DELAY_MS + 200);
    expect(guests[1].emotes).toHaveLength(1);
    host.online.leave();
    await wait(FOLLOW);
    expect(guests[1].emotes).toHaveLength(1);
  });
});

describe('Party mode online', () => {
  const PARTY: RoomOptions = { ...UNTIMED, mode: 'party', hasSpecialCells: true };
  const isParty = ({ action }: GameState['actions'][number]) => isPartyAction(action);

  /** Plays until a guest in seat 1 has the turn and a saved power-up that is of use. */
  async function playToPowerUp(options: RoomOptions, seed = 1) {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(seed));
    const { host, guests, devices } = await openRoom(['Ada'], options);
    const [guest] = guests;
    const random = seededRandom(seed);
    const isReady = () => {
      const { state } = guest;
      return (
        guest.canMove &&
        host.state!.actions.length === state!.actions.length &&
        !state!.party!.hasUsedPowerUp &&
        state!.party!.saved[1].some((powerUp) => isUseful(state!, powerUp))
      );
    };
    host.online.start();
    await playOn(devices, random, isReady);
    expect(isReady()).toBe(true);
    return { host, guest, devices, random };
  }

  it('shows the mode to everyone in the room', async () => {
    const { host, guests } = await openRoom(['Ada']);
    expect(guests[0].room!.lobby.mode).toBe('classic');
    const options = { ...PARTY, hidePowerUps: true, zones: 'freeze' as const };
    host.online.setOptions(options);
    await wait(50);
    expect(guests[0].room!.lobby).toMatchObject(options);
    host.online.start();
    await wait(100);
    for (const device of [host, guests[0]]) {
      expect(device.state!.party).not.toBeNull();
      expect(device.status!.hidesPowerUps).toBe(true);
      expect(device.state!.party!.zones).toBe('freeze');
    }
  });

  it.each([1, 2, 3, 4, 5, 6])('keeps luck, power-ups and zones the same everywhere (seed %i)', async (seed) => {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(seed));
    const { host, devices } = await openRoom(['Ada', 'Joe'], {
      ...PARTY,
      boardSize: 7,
      boardShape: BOARD_SHAPES[seed],
      aiCount: seed % 2,
      zones: 'mixed',
    });
    host.online.start();
    await playOn(devices, seededRandom(seed), () => host.state?.party?.zone != null);
    expect(host.state!.party!.zone).not.toBeNull();
    await playOn(devices, seededRandom(seed));
    expect(host.state!.actions.some(isParty)).toBe(true);
    for (const device of devices) {
      expect(device.state).toEqual(host.state);
      expect(device.winner).toBe(host.winner);
    }
  });

  it('gives every game its own luck', async () => {
    const { host, devices } = await openRoom(['Ada'], PARTY);
    const seeds = new Set<number>();
    for (let i = 0; i < 3; i++) {
      host.online.start();
      await wait(100);
      for (const device of devices) seeds.add(device.state!.party!.seed);
      await playOn(devices, seededRandom(i));
      for (const device of devices) device.online.returnToRoom();
    }
    expect(seeds.size).toBe(3);
  });

  it('keeps a power-up game going through drops and a change of host', async () => {
    const { host, guest, devices, random } = await playToPowerUp({ ...PARTY, hidePowerUps: true });
    expect(playPowerUp(guest, random)).toBe(true);
    await wait(500);
    // Ada has used a power-up, but not placed a ball yet.
    const link = transport.links.at(-1)!;
    link.peer.close();
    link.onClose!();
    await wait(4000);
    expect(guest).toMatchObject({ canMove: true, reconnecting: false });
    expect(guest.state).toEqual(host.state);
    expect(guest.state!.party!.hasUsedPowerUp).toBe(true);

    host.online.handOver(1);
    await wait(15_000);
    expect(guest.notices).toEqual(['You are the host now.']);
    for (const device of devices) {
      expect(device.state).toEqual(guest.state);
      expect(device.status!.hidesPowerUps).toBe(true);
    }
    await playOn(devices, random);
    expect(host.state).toEqual(guest.state);
  });

  it('accepts a power-up and a ball in quick succession while the host is busy', async () => {
    const { host, guest, random } = await playToPowerUp(PARTY);
    guest.animationMs = 1;
    guest.tap(getLegalMoves(guest.state!)[0]);
    await wait(500);
    host.animationMs = 3000;
    host.tap(getLegalMoves(host.state!)[0]);
    await wait(100);
    const before = guest.state!.actions.length;
    expect(playPowerUp(guest, random)).toBe(true);
    await wait(50);
    guest.tap(getLegalMoves(guest.state!)[0]);
    await wait(50);
    expect(guest.state!.actions).toHaveLength(before + 2);

    const play = vi.spyOn(guest.controller, 'play');
    await wait(15_000);
    expect(host.state).toEqual(guest.state);
    // Nothing went wrong that took sending the whole game again.
    expect(play).not.toHaveBeenCalled();
  });

  it('gives back the time that a power-up takes to show', async () => {
    const { host, guest, random } = await playToPowerUp({ ...PARTY, turnSeconds: 30 });
    const balls = moveCount(host);
    for (const device of [host, guest]) device.animationMs = 10_000;
    await wait(25_000);
    playPowerUp(guest, random);
    await wait(13_000);
    expect(moveCount(host)).toBe(balls);
    const [move] = getLegalMoves(guest.state!);
    guest.tap(move);
    await wait(11_000);
    expect(host.state!.actions.at(-1)).toEqual({ action: move, moverId: 1 });
  });

  it('ignores what was done on a board that has been replaced', async () => {
    const { host, guest } = await playToPowerUp(PARTY);
    const { actions } = host.state!;
    const [move] = getLegalMoves(guest.state!);
    const message = { type: 'action', gameId: 1, index: actions.length };
    const action = move.y * 5 + move.x;
    transport.links[0].send({ ...message, sync: 0, action });
    await wait(200);
    expect(host.state!.actions).toEqual(actions);
    transport.links[0].send({ ...message, sync: 1, action });
    await wait(200);
    expect(host.state!.actions).toHaveLength(actions.length + 1);
  });

  it('neither ends the turn nor gives more time when a guest uses a power-up', async () => {
    const { host, guest, random } = await playToPowerUp({ ...PARTY, turnSeconds: 30 });
    const balls = moveCount(host);
    const endsAt = guest.status!.turnEndsAt!;
    await wait(20_000);
    playPowerUp(guest, random);
    await wait(500);
    expect(host.state!.actions.filter(isParty).at(-1)!.moverId).toBe(1);
    expect(moveCount(host)).toBe(balls);
    expect(guest.canMove).toBe(true);
    // Only the time it took to show is given back.
    for (const device of [host, guest]) {
      expect(device.status!.turnEndsAt! - endsAt).toBeLessThan(200);
    }

    await wait(endsAt - Date.now() + 1000);
    expect(moveCount(host)).toBe(balls + 1);
    expect(guest.state).toEqual(host.state);
  });

  it('moves for a guest who uses a power-up and then stops responding', async () => {
    const { host, guest, random } = await playToPowerUp({ ...PARTY, turnSeconds: 30 });
    const balls = moveCount(host);
    playPowerUp(guest, random);
    await wait(10);
    guest.controller.stop();
    await wait(TURN_MS + LATE_MOVE_MS + 1000);
    expect(moveCount(host)).toBe(balls + 1);
  });

  it('uses no power-ups for someone who runs out of time', async () => {
    const { host, guest } = await playToPowerUp({ ...PARTY, turnSeconds: 15 });
    const used = host.state!.actions.filter(isParty).length;
    const saved = host.state!.party!.saved[1];
    await wait(15_500);
    expect(host.state!.actions.filter(isParty)).toHaveLength(used);
    expect(host.state!.party!.saved[1].slice(0, saved.length)).toEqual(saved);
    expect(guest.state).toEqual(host.state);
  });

  it('refuses power-ups that a guest does not have or cannot aim like that', async () => {
    const { host, guest, devices, random } = await playToPowerUp(PARTY);
    const { actions, party } = host.state!;
    const missing = POWER_UPS.filter((powerUp) => !party!.saved[1].includes(powerUp));
    const notOffered = POWER_UPS.filter((powerUp) => !party!.offers[1]?.includes(powerUp));
    const forged = [
      ...missing.map((powerUp) => (powerUp === 'scatter' ? powerUp : `${powerUp}:0`)),
      ...notOffered.map((powerUp) => `pick:${powerUp}`),
      ...party!.saved[1].map((powerUp) => `${powerUp}:999`),
      'grounded:1',
      'pick:everything',
      'pick:constructor',
      'fuse:-1',
      { use: 'scatter' },
    ];
    const base = { type: 'action', gameId: 1, index: actions.length };
    const messages = forged.map((action) => ({ ...base, action }));
    const malformed = 4;
    expect(await forge(transport.links[0], messages)).toBe(forged.length - malformed);
    expect(host.state!.actions).toEqual(actions);
    await playOn(devices, random);
    expect(guest.state).toEqual(host.state);
  });
});
