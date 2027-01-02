import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLegalMoves } from '../game/engine';
import { seededRandom } from '../game/testing';
import type { GameState } from '../game/types';
import { BREAK_MS } from '../match/contest';
import { GameController } from './controller';
import { LocalPlay } from './local';
import type { LocalView } from './local';
import { DEFAULT_SETTINGS } from './settings';
import type { GameSettings } from './settings';

const NAMES = ['Ana', 'Ben', 'Cem', 'Dua', 'Eve', 'Fay'];

/** One device with the menu open. */
function setup(changes: Partial<GameSettings> = {}) {
  const random = seededRandom(7);
  const noop = () => {};
  const shown = {
    screen: 'menu',
    state: null as GameState | null,
    view: null as LocalView | null,
    hintsLeft: 0,
  };
  const controller = new GameController(
    {
      showBoard: noop,
      animateMove: async () => {},
      animatePowerUp: async () => {},
      updateParty: async () => {},
      continueReaction: noop,
      setHoverCell: noop,
      setSelectedCell: noop,
      setTargets: noop,
      setHint: noop,
    },
    {
      showGame: () => (shown.screen = 'game'),
      showGameOver: () => (shown.screen = 'result'),
      updateHud: (state, status) => {
        shown.state = state;
        shown.hintsLeft = status.hintsLeft;
      },
      showEmote: noop,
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
    () => 0.999,
  );
  const ui = {
    showSetup: () => (shown.screen = 'menu'),
    updateSetup: (view: LocalView) => (shown.view = view),
    updateLocalGame: vi.fn<(view: LocalView) => void>(),
  };
  const settings = { ...DEFAULT_SETTINGS, playerNames: NAMES, boardSize: 5, turnSeconds: 0 };
  const play = new LocalPlay(controller, ui, { ...settings, playerCount: 2, ...changes }, random);

  return {
    play,
    ui,
    get screen() {
      return shown.screen;
    },
    get state() {
      return shown.state!;
    },
    /** For whoever is up. */
    get hintsLeft() {
      return shown.hintsLeft;
    },
    get view() {
      return shown.view!;
    },
    get totals() {
      return shown.view!.match.scores.map(({ name, room }) => [name, room.points]);
    },
    async tapOnce() {
      const moves = getLegalMoves(shown.state!);
      controller.tapCell(moves[Math.floor(random() * moves.length)]);
      await vi.advanceTimersByTimeAsync(0);
    },
    /** Plays the game on screen to its end, with random moves for the people. */
    async finish() {
      while (shown.screen === 'game') await this.tapOnce();
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('crates', () => {
  it.each([true, false])('can be chosen for Party games (%s)', (hasCrates) => {
    const device = setup({ mode: 'party', hasCrates });
    device.play.start();
    expect(device.state.party!.hasCrates).toBe(hasCrates);
    expect(device.view.match.hasCrates).toBe(hasCrates);
  });
});

describe('help for those far behind', () => {
  it('goes to whoever is last in a series, once anyone is', async () => {
    const device = setup({ mode: 'party', hasCatchUp: true, stackSize: 1, playerCount: 3, gameCount: 3 });
    device.play.start();
    expect(device.state.party).toMatchObject({ hasCatchUp: true, stackSize: 1, trailing: [] });
    await device.finish();
    device.play.start();
    const points = device.view.match.scores.map(({ seat, series }) => ({ seat, points: series.points }));
    const fewest = Math.min(...points.map((score) => score.points));
    const last = points.filter((score) => score.points === fewest).map(({ seat }) => seat);
    expect(last.length).toBeLessThan(3);
    expect(device.state.party!.trailing).toEqual(last);
  });
});

describe('score', () => {
  it('adds up from game to game, with everyone taking turns to go first', async () => {
    const device = setup({ playerCount: 3 });
    const firsts = [];
    for (let game = 1; game <= 3; game++) {
      device.play.start();
      firsts.push(device.state.currentPlayerId);
      await device.finish();
      // With three players, one gets 2 points and one gets 1, unless two went out together.
      const wins = device.view.match.scores.reduce((sum, { room }) => sum + room.wins, 0);
      expect(wins).toBe(game);
      expect(device.view.match.scores.every(({ game: last }) => last !== null)).toBe(true);
    }
    expect(firsts).toEqual([0, 1, 2]);
  });

  it.each([1, 3])('gives hints to whoever is behind, in rounds of %i', async (gameCount) => {
    const device = setup({ hintLimit: 2, hintsFor: 'behind', gameCount });
    device.play.start();
    expect(device.hintsLeft).toBe(0);
    await device.finish();
    const { scores } = device.view.match;
    const loser = scores.find(({ room }) => room.points === 0)!.seat;
    device.play.start();
    for (let turn = 0; turn < 2; turn++) {
      expect(device.hintsLeft).toBe(device.state.currentPlayerId === loser ? 2 : 0);
      await device.tapOnce();
    }
  });

  it('shows the score of a finished game together with its result', async () => {
    const device = setup();
    device.play.start();
    expect(device.ui.updateLocalGame.mock.lastCall![0].match.inGame).toBe(true);
    await device.finish();
    expect(device.screen).toBe('result');
    const { match } = device.ui.updateLocalGame.mock.lastCall![0];
    expect(match.inGame).toBe(false);
    expect(match.scores.map(({ game }) => game!.points).sort()).toEqual([0, 1]);
  });

  it('follows a changed name, but keeps a person apart from an AI player in the same seat', async () => {
    const device = setup();
    device.play.start();
    await device.finish();
    const [[, ana], [, ben]] = device.totals;
    device.play.returnToMenu();
    device.play.change({ playerNames: ['Zoe', ...NAMES.slice(1)] });
    expect(device.totals).toEqual([['Zoe', ana], ['Ben', ben]]);

    device.play.change({ aiCount: 1 });
    const inSeat = device.view.match.scores.find(({ seat }) => seat === 1)!;
    expect(inSeat).toMatchObject({ isAI: true, room: { points: 0 } });
    device.play.change({ aiCount: 0 });
    const back = device.view.match.scores.find(({ seat }) => seat === 1)!;
    expect(back).toMatchObject({ isAI: false, room: { points: ben } });
  });

  it('does not count a game that is given up, not even as a turn to go first', async () => {
    const device = setup({ gameCount: 3 });
    device.play.start();
    device.play.returnToMenu();
    expect(device.screen).toBe('menu');
    expect(device.view.match).toMatchObject({ series: null, inGame: false });

    device.play.start();
    expect(device.state.currentPlayerId).toBe(0);
    await device.finish();
    const totals = device.totals;
    device.play.setReady();
    expect(device.state.currentPlayerId).toBe(1);
    device.play.returnToMenu();
    expect(device.view.match.series).toEqual({ length: 3, played: 1 });
    expect(device.totals).toEqual(totals);
    device.play.start();
    expect(device.state.currentPlayerId).toBe(1);
  });

  it('can be cleared between games only', async () => {
    const device = setup();
    device.play.start();
    await device.finish();
    device.play.start();
    device.play.clearScore();
    expect(device.totals.flat()).toContain(1);
    await device.finish();
    device.play.clearScore();
    expect(device.totals).toEqual([['Ana', 0], ['Ben', 0]]);
  });
});

describe('series', () => {
  it('goes on by itself after a break, and ends with a trophy', async () => {
    const device = setup({ gameCount: 3 });
    device.play.start();
    await device.finish();
    expect(device.view.nextGameAt).toBe(Date.now() + BREAK_MS);
    await vi.advanceTimersByTimeAsync(BREAK_MS - 1);
    expect(device.screen).toBe('result');
    await vi.advanceTimersByTimeAsync(1);
    expect(device.screen).toBe('game');

    await device.finish();
    device.play.setReady();
    expect(device.screen).toBe('game');
    await device.finish();
    expect(device.view).toMatchObject({ nextGameAt: null, match: { series: { played: 3 } } });
    expect(device.view.match.scores.map(({ trophies }) => trophies).sort()).toEqual([0, 1]);
    await vi.advanceTimersByTimeAsync(2 * BREAK_MS);
    expect(device.screen).toBe('result');
  });

  it('can be held to change something in the menu', async () => {
    const device = setup({ gameCount: 3 });
    device.play.start();
    await device.finish();
    device.play.hold();
    await vi.advanceTimersByTimeAsync(2 * BREAK_MS);
    expect(device.screen).toBe('menu');
    expect(device.view.match.series).toEqual({ length: 3, played: 1 });

    device.play.change({ boardSize: 7 });
    device.play.start();
    expect(device.state.board.size).toBe(7);
    await device.finish();
    expect(device.view.match.series).toEqual({ length: 3, played: 2 });
  });

  it('can be ended early, without a winner', async () => {
    const device = setup({ gameCount: 3 });
    device.play.start();
    await device.finish();
    device.play.endSeries();
    await vi.advanceTimersByTimeAsync(2 * BREAK_MS);
    expect(device.screen).toBe('result');
    expect(device.view.match).toMatchObject({ series: null, break: null });
    expect(device.view.match.scores.every(({ trophies }) => trophies === 0)).toBe(true);
    expect(device.totals.flat()).toContain(1);
  });

  it('waits while the page is out of sight', async () => {
    const device = setup({ gameCount: 3 });
    device.play.start();
    await device.finish();
    await vi.advanceTimersByTimeAsync(BREAK_MS - 1000);
    device.play.setHidden(true);
    await vi.advanceTimersByTimeAsync(5 * BREAK_MS);
    expect(device.screen).toBe('result');
    device.play.setHidden(false);
    expect(device.view.nextGameAt).toBe(Date.now() + 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(device.screen).toBe('game');
  });

  it('does not start a game after leaving for an online room', async () => {
    const device = setup({ gameCount: 3 });
    device.play.start();
    await device.finish();
    device.play.stop();
    await vi.advanceTimersByTimeAsync(2 * BREAK_MS);
    expect(device.screen).toBe('result');
  });

  it('can have a surprise board for every game, which shows in the menu as well', async () => {
    const device = setup({ gameCount: 5, surprise: 'all' });
    device.play.start();
    const shapes = [];
    for (let game = 1; game <= 5; game++) {
      shapes.push(device.view.settings.boardShape);
      expect(device.state.board.size).toBe(device.view.settings.boardSize);
      expect(device.state.party !== null).toBe(device.view.settings.mode === 'party');
      await device.finish();
      if (game < 5) device.play.setReady();
    }
    expect(new Set(shapes).size).toBe(5);
  }, 20_000);
});

describe('settings', () => {
  it('never has more AI players than players', () => {
    const device = setup({ playerCount: 5, aiCount: 4 });
    device.play.change({ playerCount: 3 });
    expect(device.view.settings.aiCount).toBe(3);
  });
});

describe('the order of turns', () => {
  const seated = ({ state }: ReturnType<typeof setup>) =>
    state.players.map(({ name, isAI }) => (isAI ? `${name} (AI)` : name));

  it('can be changed, with AI players anywhere in it', async () => {
    const device = setup({ playerCount: 4, aiCount: 2 });
    device.play.setOrder([0, 2, 1, 3]);
    device.play.start();
    expect(seated(device)).toEqual(['Ana', 'Cem (AI)', 'Ben', 'Dua (AI)']);
    expect(device.state.currentPlayerId).toBe(0);
  });

  it('has whoever is on top start the next game, and the others after them', async () => {
    const device = setup({ playerCount: 3 });
    device.play.start();
    await device.finish();
    device.play.returnToMenu();
    expect(device.view.match.first).toBe(1);
    device.play.setOrder([2, 0, 1]);
    expect(device.view.match.first).toBe(0);
    for (const first of [0, 1, 2]) {
      device.play.start();
      expect(seated(device)).toEqual(['Cem', 'Ana', 'Ben']);
      expect(device.state.currentPlayerId).toBe(first);
      await device.finish();
    }
  });

  it('keeps points with the people who got them', async () => {
    const device = setup({ playerCount: 2 });
    device.play.start();
    await device.finish();
    const before = Object.fromEntries(device.totals);
    device.play.returnToMenu();
    device.play.setOrder([1, 0]);
    expect(Object.fromEntries(device.totals)).toEqual(before);
    const { scores } = device.view.match;
    expect(scores.find(({ name }) => name === 'Ana')!.seat).toBe(1);
    expect(scores.find(({ name }) => name === 'Ben')!.seat).toBe(0);
  });

  it('ignores what is not an order, and stays when players are added', () => {
    const device = setup({ playerCount: 3 });
    for (const order of [[0, 1], [0, 1, 1], [1, 2, 3], []]) device.play.setOrder(order);
    expect(device.play.settings.order).toEqual([0, 1, 2, 3, 4, 5]);
    device.play.setOrder([2, 1, 0]);
    device.play.change({ playerCount: 4 });
    device.play.start();
    expect(seated(device)).toEqual(['Cem', 'Ben', 'Ana', 'Dua']);
    device.play.setOrder([3, 2, 1, 0]);
    expect(seated(device)).toEqual(['Cem', 'Ben', 'Ana', 'Dua']);
    expect(device.play.settings.order).toEqual([2, 1, 0, 3, 4, 5]);
  });
});
