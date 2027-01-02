import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAwards } from '../game/awards';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { countHints, getLegalMoves, isPartyAction } from '../game/engine';
import { formatBoard } from '../game/notation';
import { CRATE_ROUNDS } from '../game/party';
import { getTargets, isUseful } from '../game/powerUps';
import { BOARD_SHAPES } from '../game/shapes';
import { seededRandom } from '../game/testing';
import { POWER_UPS } from '../game/types';
import type { GameState, Position } from '../game/types';
import { MAX_MISSED, PING_MS } from '../net/connection';
import type { RoomErrorReason } from '../net/connection';
import { RECONNECT_FOR_MS } from '../net/guestRoom';
import { LATE_MOVE_MS, RETURN_GRACE_MS } from '../net/hostRoom';
import {
  MAX_PAUSE_MS,
  PAUSES_PER_PLAYER,
  PROTOCOL_VERSION,
} from '../net/protocol';
import { BREAK_MS } from '../match/contest';
import { CONFIRM_MS, VOTE_MS } from '../match/vote';
import { pickOptions } from './settings';
import type { GameOptions } from './settings';
import { MemoryTransport } from '../net/testing';
import { AI_EMOTE_DELAY_MS, GameController } from './controller';
import type { HudStatus } from './controller';
import { OnlinePlay } from './online';
import type { RoomView } from './online';
import { AI_THINK_MS } from './session';
import { DEFAULT_SETTINGS } from './settings';

const TURN_MS = 30_000;
const UNTIMED: GameOptions = {
  ...{ mode: 'classic', hidePowerUps: false, hasCrates: true },
  ...{ zones: 'none', hasSpecialCells: false },
  ...{ stackSize: 2, usesPerTurn: 1, hasCatchUp: false },
  ...{ boardSize: 5, boardShape: 'square' },
  ...{ aiCount: 0, difficulty: 'medium', turnSeconds: 0, timeUp: 'ai', hintLimit: 0, hintsFor: 'all' },
  ...{ gameCount: 1, surprise: 'none', hasVotes: false, scoring: 'points' },
};
const TIMED: GameOptions = { ...UNTIMED, turnSeconds: 30 };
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
        setHint: noop,
      },
      {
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
        setMusicEnabled: noop,
        setPaused: noop,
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
        updateRoom: (room) => (this.room = room),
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
  const { offers, saved, used } = state.party;
  const id = state.currentPlayerId;
  const mine = saved[id];
  if (offers[id] && mine.length < 2) {
    controller.pickPowerUp(offers[id][Math.floor(random() * 2)]);
    return true;
  }
  const powerUp = mine.find((saved) => isUseful(state, saved));
  if (!powerUp || used > 0) return false;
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

  it('explains when there is no such room, or it is full', async () => {
    const nobody = new Device('Zoe');
    void nobody.online.join('AAAAA', 'Zoe');
    await wait(100);
    expect(nobody).toMatchObject({ screen: 'entry', error: 'not-found' });

    const full = await openRoom(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(full.guests[5]).toMatchObject({ screen: 'entry', error: 'full' });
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

describe('hints online', () => {
  const HINTS: GameOptions = { ...UNTIMED, hintLimit: 2 };

  it('are counted the same everywhere, but shown only to whoever asked', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], HINTS);
    const [ada, joe] = guests;
    host.online.start();
    await wait(100);
    ada.controller.askForHint(); // Not their turn.
    host.controller.askForHint();
    await wait(200);
    expect(host.status).toMatchObject({ hintsLeft: 1, canHint: false });
    expect(host.status!.hint).not.toBeNull();
    for (const guest of guests) {
      expect(guest.status).toMatchObject({ hintsLeft: 2, hint: null });
      expect(countHints(guest.state!, 0)).toBe(1);
    }

    host.tap(host.status!.hint as Position);
    await wait(200);
    ada.controller.askForHint();
    await wait(200);
    expect(ada.status!.hint).not.toBeNull();
    expect([host, joe].map(({ status }) => status!.hint)).toEqual([null, null]);
    ada.tap(ada.status!.hint as Position);
    await wait(200);
    for (const device of devices) {
      expect(device.state!.currentPlayerId).toBe(2);
      expect(device.state!.actions).toEqual(host.state!.actions);
    }
  });

  it('are still there, and still spent, for a guest who reconnects', async () => {
    const { host, guests } = await openRoom(['Ada'], HINTS);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    guests[0].controller.askForHint();
    await wait(200);
    transport.cut(transport.links[0]);
    await wait(LONG_ENOUGH_TO_NOTICE + 5000);
    expect(guests[0].status).toMatchObject({ hintsLeft: 1, canHint: false, waiting: false });
    expect(guests[0].status!.hint).not.toBeNull();
  });

  it('cannot be had more often than the host allows', async () => {
    const { host, guests } = await openRoom(['Ada'], UNTIMED);
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    expect(guests[0].status!.hasHints).toBe(false);
    const forged = { type: 'action', gameId: 1, index: 1, action: 'hint' };
    expect(await forge(transport.links[0], [forged])).toBe(1);
    expect(countHints(host.state!, 1)).toBe(0);
  });

  it('do not stop the clock of a guest who then does nothing', async () => {
    const { host, guests } = await openRoom(['Ada'], { ...TIMED, hintLimit: 2 });
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(TURN_MS / 2);
    guests[0].controller.askForHint();
    await wait(TURN_MS / 2 + 500);
    expect(moveCount(host)).toBe(2);
    expect(guests[0].board).toEqual(host.board);
  });

  it('can be changed by the host between the games of a series, and everyone hears of it', async () => {
    const options: GameOptions = { ...HINTS, gameCount: 3 };
    const { host, guests, devices } = await openRoom(['Ada'], options);
    host.online.setOptions({ ...options, hintLimit: 5 });
    await wait(100);
    expect(guests[0].notices).toEqual([]); // They can see it in the room.
    host.online.start();
    await playOn(devices, seededRandom(1));
    await wait(500);
    host.online.hold();
    host.online.setOptions({ ...pickOptions(host.room!.lobby), hintLimit: 3 });
    await wait(100);
    expect(guests[0].notices).toEqual(['Hana changed hints to 3 per game.']);
    expect(host.notices).toEqual([]);
    host.online.start();
    await wait(200);
    for (const { status } of devices) expect(status!.hintsLeft).toBe(3);
  });
});

describe('hints online for whoever is behind', () => {
  const CATCH_UP: GameOptions = { ...UNTIMED, hintLimit: 2, hintsFor: 'behind', gameCount: 3 };

  /** Plays one game of a series, then starts the next. Returns the devices by who won it. */
  async function playFirst(names: string[]) {
    const room = await openRoom(names, CATCH_UP);
    const { host, devices } = room;
    host.online.start();
    await wait(200);
    for (const { status } of devices) expect(status!.hasHints).toBe(false);
    await playOn(devices, seededRandom(1));
    await wait(500);
    const { scores } = host.room!.lobby;
    const best = Math.max(...scores.map(({ series }) => series.points));
    const isBehind = (device: Device) =>
      scores.find(({ name }) => name === device.name)!.series.points < best;
    host.online.start();
    await wait(200);
    return { ...room, isBehind };
  }

  it('gives them to the same people on every device, from the second game on', async () => {
    const { devices, isBehind } = await playFirst(['Ada', 'Joe']);
    for (const device of devices) {
      expect(device.status).toMatchObject({
        hasHints: isBehind(device),
        hintsLeft: isBehind(device) ? 2 : 0,
      });
    }
    expect(devices.filter(isBehind)).toHaveLength(2);
  });

  it('refuses them to whoever is ahead, and still does after the host has changed', async () => {
    const { host, guests, isBehind } = await playFirst(['Ada', 'Joe']);
    host.online.leave();
    await wait(6000);
    for (const guest of guests) expect(guest.status!.hasHints).toBe(isBehind(guest));
    for (const guest of guests) {
      for (let step = 0; step < 200 && !guest.canMove; step++) {
        guests.forEach((other) => other.canMove && other.tap(getLegalMoves(other.state!)[0]));
        await wait(50);
      }
      const { id } = guest.state!.players.find(({ name }) => name === guest.name)!;
      guest.controller.askForHint();
      await wait(200);
      for (const { state } of guests) expect(countHints(state!, id)).toBe(isBehind(guest) ? 1 : 0);
      guest.tap(getLegalMoves(guest.state!)[0]);
      await wait(200);
    }
  });

  it('cannot be forged by a guest who is not behind', async () => {
    const { host, guests } = await openRoom(['Ada'], { ...CATCH_UP, gameCount: 1 });
    host.online.start();
    host.tap({ x: 0, y: 0 });
    await wait(200);
    const forged = { type: 'action', gameId: 1, index: 1, action: 'hint' };
    expect(await forge(transport.links[0], [forged])).toBe(1);
    expect(countHints(host.state!, 1)).toBe(0);
    expect(guests[0].status!.hintsLeft).toBe(0);
  });

  it('tells everyone when this changes in a series, but not while hints are off', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...CATCH_UP, hintsFor: 'all' });
    host.online.start();
    await playOn(devices, seededRandom(1));
    await wait(500);
    host.online.hold();
    const change = async (changes: Partial<GameOptions>) => {
      host.online.setOptions({ ...pickOptions(host.room!.lobby), ...changes });
      await wait(100);
      return guests[0].notices.at(-1);
    };
    const text = 'Hana changed hints to 2 per game, only for players who are behind.';
    expect(await change({ hintsFor: 'behind' })).toBe(text);
    expect(await change({ hintLimit: 0 })).toBe('Hana turned hints off.');
    await change({ hintsFor: 'all' });
    expect(guests[0].notices).toHaveLength(2);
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
    const members = [{ name: 'Hana', token: 'other', hasLeft: false }];
    const score = { scores: [], series: null, past: [] };
    const succession = { members, order: [], seats: null, pausesUsed: [], lastGameId: 0, ...score };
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
  const PARTY: GameOptions = { ...UNTIMED, mode: 'party', hasSpecialCells: true };
  const isParty = ({ action }: GameState['actions'][number]) => isPartyAction(action);

  /** Plays until a guest in seat 1 has the turn and a saved power-up that is of use. */
  async function playToPowerUp(options: GameOptions, seed = 1) {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(seed));
    const { host, guests, devices } = await openRoom(['Ada'], options);
    const [guest] = guests;
    const random = seededRandom(seed);
    const isReady = () => {
      const { state } = guest;
      return (
        guest.canMove &&
        host.state!.actions.length === state!.actions.length &&
        state!.party!.used === 0 &&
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

  it('has the same options for power-ups on every device, and helps whoever is last in a series', async () => {
    const rules = { stackSize: 3, usesPerTurn: 3, hasCatchUp: true } as const;
    const { host, guests, devices } = await openRoom(['Ada'], { ...PARTY, ...rules, gameCount: 3 });
    expect(guests[0].room!.lobby).toMatchObject(rules);
    host.online.start();
    await playOn(devices, seededRandom(4));
    expect(host.state!.party).toMatchObject({ ...rules, trailing: [] });
    const loser = 1 - host.state!.winnerId!;
    expect(guests[0].state).toEqual(host.state);
    await wait(BREAK_MS + 100);
    for (const { state } of devices) {
      expect(state!.phase).toBe('playing');
      expect(state!.party).toMatchObject({ ...rules, trailing: [loser] });
    }
  });

  it('has no crates on any device if the host turns them off', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...PARTY, hasCrates: false });
    expect(guests[0].room!.lobby.hasCrates).toBe(false);
    host.online.start();
    await playOn(devices, seededRandom(2), () => {
      for (const { state } of devices) expect(state?.party?.crates ?? []).toEqual([]);
      return false;
    });
    expect(host.state!.party!.round).toBeGreaterThan(CRATE_ROUNDS);
    expect(guests[0].state).toEqual(host.state);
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
    expect(guest.state!.party!.used).toBe(1);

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

describe('the score of a room', () => {
  const FOLLOW = 6000;
  const SERIES: GameOptions = { ...UNTIMED, gameCount: 3 };
  const lobbyOf = (device: Device) => device.room!.lobby;
  const pointsOf = (device: Device, period: 'room' | 'series' = 'room') =>
    Object.fromEntries(lobbyOf(device).scores.map((score) => [score.name, score[period].points]));
  const total = (device: Device) =>
    Object.values(pointsOf(device)).reduce((sum, points) => sum + points, 0);

  /** Plays one game to its end on every device. */
  async function playGame(devices: Device[], seed: number) {
    await wait(100);
    expect(devices.map((device) => [device.screen, device.winner])).toEqual(
      devices.map(() => ['game', null]),
    );
    await playOn(devices, seededRandom(seed));
    await wait(500);
  }

  it('adds up over several games, the same for everyone', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], { ...UNTIMED, aiCount: 1 });
    const wins: Record<string, number> = {};
    for (const seed of [1, 2, 3]) {
      host.online.start();
      await playGame(devices, seed);
      const winner = host.winner!.replace(' (AI)', '');
      wins[winner] = (wins[winner] ?? 0) + 1;
      for (const device of devices) {
        expect(lobbyOf(device).scores).toEqual(lobbyOf(host).scores);
        const won = lobbyOf(device).scores.find(({ name }) => name === winner)!;
        expect(won.game).toEqual({ points: 3, wins: 1 });
      }
    }
    for (const { name, room } of lobbyOf(guests[0]).scores) expect(room.wins).toBe(wins[name] ?? 0);
    expect(total(host)).toBeGreaterThanOrEqual(9);
    expect(lobbyOf(host).series).toBeNull();
  });

  it('never tells guests the secrets that scores belong to', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    const received: string[] = [];
    // Joe is not next in line to be the host.
    const link = transport.links[1].peer;
    const send = link.send.bind(link);
    link.send = (message) => {
      received.push(JSON.stringify(message));
      send(message);
    };
    host.online.start();
    await playGame(devices, 2);
    expect(received.join()).toContain('"scores"');
    for (const { token } of [host, guests[0]]) expect(received.join()).not.toContain(token);
  });

  it('has someone else go first each time', async () => {
    const { host, devices } = await openRoom(['Ada'], { ...UNTIMED, aiCount: 1 });
    for (const first of [0, 1, 2, 0]) {
      host.online.start();
      await playGame(devices, 4 + first);
      for (const device of devices) expect(device.state!.moves[0].playerId).toBe(first);
    }
  });

  it('can be cleared by the host, but not during a game', async () => {
    const { host, guests, devices } = await openRoom(['Ada']);
    host.online.start();
    await playGame(devices, 1);
    expect(total(guests[0])).toBe(1);

    guests[0].online.clearScore();
    await wait(100);
    expect(total(host)).toBe(1);

    host.online.start();
    await wait(100);
    host.online.clearScore();
    await wait(100);
    expect(total(guests[0])).toBe(1);
    await playGame(devices, 2);

    host.online.clearScore();
    await wait(100);
    for (const device of devices) expect(pointsOf(device)).toEqual({ Hana: 0, Ada: 0 });
    expect(guests[0].notices).toEqual(['Hana cleared the score.']);
  });

  it('is kept for someone who leaves, and theirs again when they return', async () => {
    const { host, guests, code, devices } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await playGame(devices, 3);
    const before = pointsOf(host);
    // Whoever has points, so that there is something to keep.
    const leaver = guests.find(({ name }) => before[name] > 0)!;
    leaver.online.leave();
    await wait(100);
    expect(pointsOf(host)).toEqual(before);
    const gone = lobbyOf(host).scores.find(({ name }) => name === leaver.name)!;
    expect(gone.seat).toBeNull();

    void leaver.online.join(code, 'Renamed');
    await wait(200);
    expect(pointsOf(leaver)).toMatchObject({ Renamed: before[leaver.name] });
    expect(lobbyOf(leaver).scores).toHaveLength(3);
  });

  it('comes back with an AI player who is removed and added again', async () => {
    const options = { ...UNTIMED, aiCount: 2 };
    const { host, devices } = await openRoom(['Ada'], options);
    host.online.start();
    await playGame(devices, 5);
    const before = lobbyOf(host).scores;
    host.online.setOptions({ ...options, aiCount: 0 });
    expect(lobbyOf(host).scores.filter(({ seat }) => seat === null).every(({ isAI }) => isAI)).toBe(true);
    host.online.setOptions(options);
    expect(lobbyOf(host).scores).toEqual(before);
  });

  it('passes to the next host, along with an unfinished game', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe']);
    host.online.start();
    await playGame(devices, 3);
    const before = pointsOf(host);
    const random = seededRandom(4);
    host.online.start();
    await playOn(devices, random, () => moveCount(host) >= 6);
    host.online.leave();
    await wait(FOLLOW);
    await playOn(guests, random);
    await wait(500);
    const after = pointsOf(guests[0]);
    expect(pointsOf(guests[1])).toEqual(after);
    // The winner gets 2 points, whoever that is. The AI finished the game for Hana.
    const sum = (points: Record<string, number>) => points.Hana + points.Ada + points.Joe;
    expect(sum(after)).toBeGreaterThanOrEqual(sum(before) + 2);
    for (const name of ['Hana', 'Ada', 'Joe']) {
      expect(after[name]).toBeGreaterThanOrEqual(before[name]);
    }
    const hana = lobbyOf(guests[0]).scores.find(({ name }) => name === 'Hana')!;
    expect(hana.seat).toBeNull();
  });

  describe('in a series', () => {
    it('goes on by itself after a break, and ends with a trophy', async () => {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], SERIES);
      host.online.start();
      for (const played of [1, 2]) {
        await playGame(devices, played);
        expect(lobbyOf(guests[0])).toMatchObject({ series: { length: 3, played }, inGame: false });
        const { nextGameAt } = guests[0].room!;
        expect(nextGameAt! - Date.now()).toBeLessThanOrEqual(BREAK_MS);
        await wait(BREAK_MS);
      }
      await playGame(devices, 3);
      await wait(2 * BREAK_MS);
      for (const device of devices) {
        expect(device.winner).not.toBeNull();
        const { series, scores, break: nextBreak } = lobbyOf(device);
        expect([series, nextBreak]).toEqual([{ length: 3, played: 3 }, null]);
        const best = Math.max(...scores.map((score) => score.series.points));
        const champions = scores.filter(({ trophies }) => trophies === 1);
        expect(champions.length).toBeGreaterThan(0);
        for (const { series: tally } of champions) expect(tally.points).toBe(best);
        expect(getAwards(scores).map(({ kind }) => kind)).toContain('chain');
        expect(scores.map(({ feats }) => feats)).toEqual(
          lobbyOf(host).scores.map(({ feats }) => feats),
        );
      }

      // The next one starts from nothing, but the room keeps counting.
      const before = pointsOf(host);
      host.online.start();
      await wait(100);
      expect(pointsOf(guests[0])).toEqual(before);
      expect(Object.values(pointsOf(guests[0], 'series'))).toEqual([0, 0, 0]);
      expect(lobbyOf(guests[0]).series).toEqual({ length: 3, played: 0 });
      expect(getAwards(lobbyOf(guests[0]).scores)).toEqual([]);
    });

    it('goes on at once when everyone is ready', async () => {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], SERIES);
      host.online.start();
      await playGame(devices, 1);
      host.online.setReady();
      guests[0].online.setReady();
      await wait(100);
      expect(lobbyOf(guests[1]).break!.ready).toEqual([0, 1]);
      // Going back to the room also means being done with the result.
      guests[1].online.returnToRoom();
      await playGame(devices, 2);
      expect(lobbyOf(host).series!.played).toBe(2);
      expect(lobbyOf(host).break!.ready).toEqual([]);
    });

    it('waits for as long as the host is holding it, with other options if they like', async () => {
      const { host, guests, devices } = await openRoom(['Ada'], SERIES);
      host.online.start();
      await playGame(devices, 1);
      host.online.hold();
      await wait(100);
      expect(host.screen).toBe('room');
      guests[0].online.setReady();
      await wait(5 * BREAK_MS);
      expect(guests[0]).toMatchObject({ screen: 'game', room: { nextGameAt: null } });
      expect(lobbyOf(guests[0]).break).toEqual({ msLeft: null, ready: [1] });

      host.online.setOptions({ ...SERIES, boardSize: 7 });
      host.online.start();
      await playGame(devices, 2);
      expect(guests[0].state!.board.size).toBe(7);
      expect(lobbyOf(guests[0]).series).toEqual({ length: 3, played: 2 });
    });

    it('can be ended early, which keeps the points but has no winner', async () => {
      const { host, guests, devices } = await openRoom(['Ada'], SERIES);
      host.online.start();
      await playGame(devices, 1);
      host.online.endSeries();
      await wait(2 * BREAK_MS);
      expect(lobbyOf(guests[0])).toMatchObject({ series: null, break: null, inGame: false });
      expect(total(guests[0])).toBe(1);
      expect(lobbyOf(host).scores.every(({ trophies }) => trophies === 0)).toBe(true);
    });

    it('starts again from the first game if the score is cleared', async () => {
      const { host, guests, devices } = await openRoom(['Ada'], SERIES);
      host.online.start();
      await playGame(devices, 1);
      expect(getAwards(lobbyOf(guests[0]).scores)).not.toEqual([]);
      host.online.clearScore();
      await wait(100);
      expect(lobbyOf(guests[0]).series).toEqual({ length: 3, played: 0 });
      expect(getAwards(lobbyOf(guests[0]).scores)).toEqual([]);
      await wait(BREAK_MS);
      await playGame(devices, 2);
      expect(lobbyOf(guests[0]).series).toEqual({ length: 3, played: 1 });
      expect(total(host)).toBe(1);
    });

    it('keeps the seat of someone who drops out, and the AI plays for them', async () => {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], SERIES);
      host.online.start();
      const random = seededRandom(1);
      await playOn(devices, random, () => moveCount(host) >= 3);
      const join = vi.spyOn(transport, 'join').mockRejectedValue(new Error('offline'));
      transport.cut(transport.links[0]);
      await playOn([host, guests[1]], random);
      // Nobody waits for them in the break either, once they have been gone for a while.
      await wait(RETURN_GRACE_MS);
      await playOn([host, guests[1]], random, () => moveCount(host) >= 4 && host.winner === null);
      expect([...host.status!.away]).toEqual([1]);
      expect(host.state!.players.map(({ name }) => name)).toEqual(['Hana', 'Ada', 'Joe']);

      join.mockRestore();
      await wait(5000);
      expect(host.status!.away.size).toBe(0);
      expect(guests[0]).toMatchObject({ screen: 'game', status: { you: 1 } });
      await playOn(devices, random);
      expect(guests[0].board).toEqual(host.board);
    });

    it('goes on without someone who leaves, unless nobody else is left', async () => {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], SERIES);
      host.online.start();
      await wait(100);
      guests[0].online.leave();
      await playOn([host, guests[1]], seededRandom(1));
      await wait(500);
      expect(lobbyOf(host).players).toEqual(['Hana', 'Joe']);
      await wait(BREAK_MS);
      await playGame([host, guests[1]], 2);
      expect(host.state!.players).toHaveLength(2);

      guests[1].online.leave();
      await wait(2 * BREAK_MS);
      expect(lobbyOf(host)).toMatchObject({ series: null, break: null, players: ['Hana'] });
      expect(devices[0].winner).not.toBeNull();
    });

    it('lets people who come during a game play in the next one', async () => {
      const { host, guests, code, devices } = await openRoom(['Ada'], { ...SERIES, aiCount: 1 });
      host.online.start();
      const random = seededRandom(1);
      await playOn(devices, random, () => moveCount(host) >= 4);
      const late = new Device('Zoe');
      void late.online.join(code, 'Zoe');
      await wait(200);
      expect(late).toMatchObject({ screen: 'room', room: { lobby: { inGame: true, you: 2 } } });
      // None of this may affect the game they are not in.
      const [, link] = transport.links;
      link.send({ type: 'pause', gameId: 1, paused: true });
      link.send({ type: 'emote', gameId: 1, emote: 'laugh' });
      link.send({ type: 'action', gameId: 1, sync: 0, index: moveCount(host), action: 24 });
      await wait(100);
      expect(host.status!.pause).toBeNull();
      expect(host.emotes).toEqual([]);

      await playOn(devices, random);
      await wait(500);
      expect(pointsOf(host).Zoe).toBe(0);
      // Nobody has to wait for someone who has no result to look at.
      host.online.setReady();
      guests[0].online.setReady();
      await playGame([...devices, late], 2);
      expect(host.state!.players.map(({ name }) => name).slice(0, 3)).toEqual(['Hana', 'Ada', 'Zoe']);
      expect(late.board).toEqual(host.board);
    });

    it('forgets someone who was waiting and left again', async () => {
      const { host, code, devices } = await openRoom(['Ada'], SERIES);
      host.online.start();
      await wait(100);
      const late = new Device('Zoe');
      void late.online.join(code, 'Zoe');
      await wait(200);
      late.online.leave();
      await wait(100);
      expect(lobbyOf(host)).toMatchObject({ players: ['Hana', 'Ada'], inGame: true });
      await playGame(devices, 1);
      expect(Object.keys(pointsOf(host))).toEqual(['Hana', 'Ada']);
    });

    it('opens the room again if only someone who was waiting is left', async () => {
      const host = new Device('Hana');
      void host.online.create('Hana', { ...UNTIMED, aiCount: 1 });
      await wait(100);
      host.online.start();
      const late = new Device('Zoe');
      void late.online.join(host.room!.code, 'Zoe');
      await wait(200);
      host.online.leave();
      await wait(FOLLOW);
      expect(late).toMatchObject({ screen: 'room', room: { isHost: true, canStart: true } });
      expect(lobbyOf(late)).toMatchObject({ players: ['Zoe'], inGame: false });
    });

    it.each(['during a game', 'between games'])('survives a change of host %s', async (when) => {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe', 'Kai'], SERIES);
      host.online.start();
      const random = seededRandom(2);
      await playOn(devices, random, () => when === 'during a game' && moveCount(host) >= 5);
      if (when === 'between games') await wait(500);
      host.online.leave();
      await wait(FOLLOW);
      await playOn(guests, random);
      await wait(500);
      for (const guest of guests) {
        expect(lobbyOf(guest)).toMatchObject({ series: { length: 3, played: 1 } });
        expect(lobbyOf(guest).players).toEqual(['Ada', 'Joe', 'Kai']);
      }
      expect(guests[0].room!.isHost).toBe(true);
      await wait(BREAK_MS);
      await playGame(guests, 3);
      await wait(BREAK_MS);
      await playGame(guests, 4);
      for (const guest of guests) {
        expect(lobbyOf(guest).series).toEqual({ length: 3, played: 3 });
        expect(lobbyOf(guest).scores).toEqual(lobbyOf(guests[0]).scores);
      }
      expect(lobbyOf(guests[0]).scores.some(({ trophies }) => trophies > 0)).toBe(true);
    });

    it('can surprise everyone with another board or mode for every game', async () => {
      const options: GameOptions = { ...SERIES, gameCount: 5, surprise: 'all' };
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], options);
      host.online.start();
      const played: string[] = [];
      for (let game = 1; game <= 5; game++) {
        const { mode, boardSize, boardShape } = lobbyOf(guests[0]);
        await playGame(devices, game);
        for (const { state } of devices) {
          expect(state!.board).toMatchObject({ size: boardSize, shape: boardShape });
          expect(state!.party !== null).toBe(mode === 'party');
        }
        played.push(boardShape);
        // What comes next is known during the break.
        expect(lobbyOf(guests[1])).toMatchObject(pickOptions(lobbyOf(host)));
        expect(lobbyOf(host).boardShape).not.toBe(boardShape);
        await wait(BREAK_MS);
      }
      expect(played[0]).toBe(SERIES.boardShape);
      expect(new Set(played).size).toBe(5);
      expect(lobbyOf(host).series).toEqual({ length: 5, played: 5 });
    });

    it('lets the host change a surprise, and does not surprise anyone with a single game', async () => {
      const { host, guests, devices } = await openRoom(['Ada'], { ...SERIES, surprise: 'board' });
      host.online.start();
      await playGame(devices, 1);
      host.online.hold();
      host.online.setOptions({ ...pickOptions(lobbyOf(host)), boardSize: 5, boardShape: 'l', surprise: 'none' });
      host.online.start();
      await playGame(devices, 2);
      expect(guests[0].state!.board).toMatchObject({ size: 5, shape: 'l' });
      expect(lobbyOf(host)).toMatchObject({ boardSize: 5, boardShape: 'l' });

      host.online.endSeries();
      await wait(100);
      host.online.returnToRoom();
      host.online.setOptions({ ...SERIES, gameCount: 1, surprise: 'all' });
      host.online.start();
      await playGame(devices, 3);
      expect(lobbyOf(host)).toMatchObject({ mode: 'classic', boardSize: 5, boardShape: 'square' });
    });

    it('does not bring back a board after the host has changed', async () => {
      const options: GameOptions = { ...SERIES, gameCount: 7, surprise: 'board' };
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], options);
      host.online.start();
      const shapes: string[] = [];
      for (let game = 1; game <= 3; game++) {
        shapes.push(lobbyOf(host).boardShape);
        await playGame(devices, game);
        if (game < 3) await wait(BREAK_MS);
      }
      const { boardShape } = lobbyOf(host);
      host.online.leave();
      await wait(FOLLOW);
      expect(lobbyOf(guests[0])).toMatchObject({ boardShape, surprise: 'board' });
      for (let game = 4; game <= 7; game++) {
        shapes.push(lobbyOf(guests[0]).boardShape);
        if (lobbyOf(guests[0]).break) await wait(BREAK_MS);
        await playGame(guests, game);
      }
      expect(new Set(shapes).size).toBe(7);
    });

    it('can be handed over while it is on hold', async () => {
      const { host, guests, devices } = await openRoom(['Ada', 'Joe'], SERIES);
      host.online.start();
      await playGame(devices, 1);
      host.online.hold();
      await wait(100);
      const featsOf = (device: Device) =>
        Object.fromEntries(lobbyOf(device).scores.map(({ name, feats }) => [name, feats]));
      const before = featsOf(host);
      host.online.handOver(2);
      await wait(FOLLOW);
      expect(featsOf(guests[1])).toEqual(before);
      expect(guests[1].room).toMatchObject({ isHost: true, lobby: { players: ['Joe', 'Ada', 'Hana'] } });
      await wait(BREAK_MS);
      await playGame(devices, 2);
      expect(lobbyOf(host).series).toEqual({ length: 3, played: 2 });
    });
  });
});

/** Who has each seat in the next game, by name. */
const seatsOf = ({ room }: Device) => {
  const { order, players, aiNames } = room!.lobby;
  return order.map((index) => [...players, ...aiNames][index]);
};
const namesOf = (device: Device) => device.state!.players.map(({ name }) => name);

describe('the order of turns online', () => {
  it('is up to the host, and the same for everyone', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], { ...UNTIMED, aiCount: 1 });
    const [ai] = host.room!.lobby.aiNames;
    guests[0].online.setOrder([3, 2, 1, 0]);
    host.online.setOrder([1, 1, 0, 2]);
    await wait(100);
    expect(seatsOf(guests[1])).toEqual(['Hana', 'Ada', 'Joe', ai]);

    host.online.setOrder([2, 3, 0, 1]);
    await wait(100);
    for (const device of devices) expect(seatsOf(device)).toEqual(['Joe', ai, 'Hana', 'Ada']);
    expect(devices.map(({ room }) => room!.lobby.you)).toEqual([2, 3, 0]);
    expect(host.room!.lobby.players).toEqual(['Hana', 'Ada', 'Joe']);

    host.online.start();
    await wait(100);
    for (const device of devices) {
      expect(namesOf(device)).toEqual(['Joe', ai, 'Hana', 'Ada']);
      expect(device.state!.players.map(({ isAI }) => isAI)).toEqual([false, true, false, false]);
      expect(device.state!.currentPlayerId).toBe(0);
    }
    expect(devices.map(({ status }) => status!.you)).toEqual([2, 3, 0]);
    const random = seededRandom(3);
    await playOn(devices, random);
    await wait(500);
    for (const device of devices) expect(device.board).toEqual(host.board);
    // The points go to the right people, wherever they sit.
    const winner = host.winner!.replace(' (AI)', '');
    const { scores } = guests[0].room!.lobby;
    expect(scores.filter(({ room }) => room.wins === 1).map(({ name }) => name)).toEqual([winner]);

    // The first turn goes down the list from there.
    expect(guests[0].room!.lobby.first).toBe(1);
    host.online.setOrder([3, 0, 1, 2]);
    expect(host.room!.lobby.first).toBe(0);
  });

  it('has whoever joins later come last, and stays with a new host', async () => {
    const { host, guests, code } = await openRoom(['Ada'], { ...UNTIMED, aiCount: 1 });
    host.online.setOrder([2, 1, 0]);
    const [ai] = host.room!.lobby.aiNames;
    const late = new Device('Zoe');
    void late.online.join(code, 'Zoe');
    await wait(200);
    expect(seatsOf(late)).toEqual([ai, 'Ada', 'Hana', 'Zoe']);

    host.online.start();
    await playOn([host, guests[0], late], seededRandom(1), () => moveCount(host) >= 6);
    await wait(300);
    host.online.leave();
    await wait(6000);
    const others = [guests[0], late];
    expect(guests[0].room!.isHost).toBe(true);
    for (const device of others) expect(namesOf(device)).toEqual([ai, 'Ada', 'Hana', 'Zoe']);
    expect(others.map(({ status }) => status!.you)).toEqual([1, 3]);
    await playOn(others, seededRandom(2));
    await wait(500);
    expect(late.board).toEqual(guests[0].board);
    expect(seatsOf(late)).toEqual([ai, 'Ada', 'Zoe']);
  });
});

describe('voting on the next game', () => {
  const VOTES: GameOptions = { ...UNTIMED, hasVotes: true };
  const voteOf = ({ room }: Device) => room!.lobby.vote;
  /** What a game was played on, as far as it was voted on. */
  const setupOf = ({ state }: Device) => {
    const { board, party } = state!;
    return { mode: party ? 'party' : 'classic', boardSize: board.size, boardShape: board.shape };
  };

  async function playToEnd(devices: Device[], seed: number) {
    await playOn(devices, seededRandom(seed));
    await wait(500);
  }

  it('comes before the first game, and starts what most people want', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], VOTES);
    expect(host.room!.lobby.startsVote).toBe(true);
    host.online.start();
    await wait(100);
    for (const device of devices) {
      expect(device.screen).toBe('room');
      expect(voteOf(device)).toMatchObject({ votes: [[], [], []], winner: null });
      expect(voteOf(device)!.choices).toEqual(voteOf(host)!.choices);
    }
    guests[0].online.castVote(0);
    guests[1].online.castVote(2);
    await wait(50);
    guests[0].online.castVote(2); // Changed their mind
    await wait(50);
    expect(voteOf(host)!.votes).toEqual([[], [], [1, 2]]);
    host.online.castVote(1);
    await wait(50);
    // Everyone is done, so there is nothing to wait for.
    expect(voteOf(guests[0])).toMatchObject({ votes: [[], [0], [1, 2]], winner: 2 });
    const { mode, boardSize, boardShape } = voteOf(host)!.choices[2];
    guests[0].online.castVote(0); // Too late
    guests[0].online.approveVote(); // Not theirs to decide
    await wait(50);
    expect(voteOf(host)).toMatchObject({ votes: [[], [0], [1, 2]], winner: 2 });

    await wait(CONFIRM_MS);
    for (const device of devices) {
      expect(device.screen).toBe('game');
      expect(voteOf(device)).toBeNull();
      expect(setupOf(device)).toEqual({ mode, boardSize, boardShape });
    }
  });

  it('is settled by luck if nobody votes, and can be approved sooner', async () => {
    const { host, guests } = await openRoom(['Ada'], VOTES);
    host.online.start();
    host.online.approveVote(); // There is nothing to approve yet
    await wait(VOTE_MS - 100);
    expect(voteOf(host)!.winner).toBeNull();
    await wait(200);
    const { winner, choices } = voteOf(guests[0])!;
    expect(winner).not.toBeNull();
    host.online.approveVote();
    await wait(100);
    expect(setupOf(guests[0])).toMatchObject({ boardShape: choices[winner!].boardShape });
  });

  it('can be called off or turned down by the host, who then chooses', async () => {
    const { host, guests } = await openRoom(['Ada'], VOTES);
    for (const isDecided of [false, true]) {
      if (isDecided) host.online.openVote();
      else host.online.start();
      await wait(isDecided ? VOTE_MS + 100 : 100);
      expect(voteOf(guests[0])!.winner !== null).toBe(isDecided);
      guests[0].online.cancelVote();
      host.online.cancelVote();
      await wait(VOTE_MS + CONFIRM_MS);
      expect([voteOf(host), voteOf(guests[0])]).toEqual([null, null]);
      expect(host).toMatchObject({ screen: 'room', room: { canStart: true } });
      expect(guests[0].notices.at(-1)).toBe('Hana called off the vote.');
      expect(guests[0].room!.lobby.startsVote).toBe(false);
    }
    host.online.start();
    await playToEnd([host, guests[0]], 1);
    expect(setupOf(guests[0])).toEqual({ mode: 'classic', boardSize: 5, boardShape: 'square' });
    // That was only for one game.
    expect(host.room!.lobby.startsVote).toBe(true);
  });

  it('takes the place of the break in a series, until the host holds it', async () => {
    const { host, guests, devices } = await openRoom(['Ada'], { ...VOTES, gameCount: 3 });
    host.online.start();
    await wait(VOTE_MS + CONFIRM_MS + 200);
    await playToEnd(devices, 1);
    expect(guests[0]).toMatchObject({ screen: 'game', room: { nextGameAt: null } });
    expect(guests[0].winner).not.toBeNull();
    const last = setupOf(host).boardShape;
    expect(voteOf(guests[0])!.choices.map(({ boardShape }) => boardShape)).not.toContain(last);
    await wait(VOTE_MS + CONFIRM_MS + 200);
    await playToEnd(devices, 2);

    expect(voteOf(host)).not.toBeNull();
    host.online.cancelVote();
    await wait(5 * VOTE_MS);
    expect(host.screen).toBe('room');
    expect(guests[0].room!.lobby).toMatchObject({ inGame: false, break: { msLeft: null } });
    host.online.start();
    await wait(100);
    await playToEnd(devices, 3);
    expect(guests[0].room!.lobby).toMatchObject({ series: { length: 3, played: 3 }, vote: null });
  });

  it('does not wait for someone who leaves, nor count their vote', async () => {
    const { host, guests } = await openRoom(['Ada', 'Joe'], VOTES);
    host.online.start();
    await wait(100);
    guests[0].online.castVote(0);
    await wait(50);
    host.online.castVote(1);
    guests[0].online.leave();
    await wait(100);
    expect(voteOf(host)).toMatchObject({ votes: [[], [0], []], winner: null });
    guests[1].online.leave();
    await wait(100);
    // Nobody is left to play with.
    expect(voteOf(host)).toBeNull();
    await wait(VOTE_MS + CONFIRM_MS);
    expect(host).toMatchObject({ screen: 'room', room: { canStart: false } });
  });

  it('ignores votes for an earlier vote, and from AI players or nobody', async () => {
    const { host, guests } = await openRoom(['Ada'], { ...VOTES, aiCount: 1 });
    const [link] = transport.links;
    await forge(link, [{ type: 'vote', voteId: 0, choice: 0 }]);
    host.online.start();
    await wait(100);
    const { id } = voteOf(host)!;
    await forge(link, [{ type: 'vote', voteId: id - 1, choice: 0 }, { type: 'vote', voteId: id, choice: 3 }]);
    expect(voteOf(host)!.votes).toEqual([[], [], []]);
    guests[0].online.castVote(1);
    await wait(50);
    host.online.castVote(1);
    // The AI player has no say.
    expect(voteOf(host)!.winner).toBe(1);
  });

  it('starts again with a new host in a series', async () => {
    const { host, guests, devices } = await openRoom(['Ada', 'Joe'], { ...VOTES, gameCount: 3 });
    host.online.start();
    await wait(VOTE_MS + CONFIRM_MS + 200);
    await playToEnd(devices, 1);
    expect(voteOf(guests[0])).not.toBeNull();
    host.online.leave();
    await wait(6000);
    expect(guests[0].room!.isHost).toBe(true);
    expect(voteOf(guests[1])).toMatchObject({ winner: null });
    await wait(VOTE_MS + CONFIRM_MS + 200);
    await playToEnd(guests, 2);
    expect(guests[1].room!.lobby.series).toEqual({ length: 3, played: 2 });
  });

  it('lets someone who comes late vote as well', async () => {
    const { host, guests, code } = await openRoom(['Ada'], VOTES);
    host.online.start();
    await wait(100);
    guests[0].online.castVote(0);
    const late = new Device('Zoe');
    void late.online.join(code, 'Zoe');
    await wait(200);
    host.online.castVote(0);
    expect(voteOf(host)!.winner).toBeNull();
    late.online.castVote(0);
    await wait(50);
    expect(voteOf(late)).toMatchObject({ votes: [[0, 1, 2], [], []], winner: 0 });
    await wait(CONFIRM_MS);
    expect(namesOf(late)).toEqual(['Hana', 'Ada', 'Zoe']);
  });
});
