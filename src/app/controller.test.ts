import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../game/types';
import { GameController } from './controller';
import type { BoardView, GameAudio, GameUI, HudStatus } from './controller';
import { AI_THINK_MS } from './session';
import { DEFAULT_SETTINGS } from './settings';
import type { GameSettings } from './settings';

const ANIMATION_MS = 100;

function setup() {
  const view = {
    showBoard: vi.fn<BoardView['showBoard']>(),
    animateMove: vi.fn<BoardView['animateMove']>(async (result, onWave) => {
      result.waves.forEach(onWave);
      await new Promise((resolve) => setTimeout(resolve, ANIMATION_MS));
    }),
    setHoverCell: vi.fn<BoardView['setHoverCell']>(),
    setSelectedCell: vi.fn<BoardView['setSelectedCell']>(),
    setAmoledMode: vi.fn<BoardView['setAmoledMode']>(),
  };
  const ui = {
    showSetup: vi.fn<GameUI['showSetup']>(),
    showGame: vi.fn<GameUI['showGame']>(),
    showGameOver: vi.fn<GameUI['showGameOver']>(),
    updateHud: vi.fn<GameUI['updateHud']>(),
  };
  const audio = {
    setEnabled: vi.fn<GameAudio['setEnabled']>(),
    playPlace: vi.fn<GameAudio['playPlace']>(),
    playCapture: vi.fn<GameAudio['playCapture']>(),
    playExplosion: vi.fn<GameAudio['playExplosion']>(),
    playWin: vi.fn<GameAudio['playWin']>(),
  };
  const controller = new GameController(view, ui, audio, DEFAULT_SETTINGS);
  const start = (settings: Partial<GameSettings>) =>
    controller.startGame({ ...DEFAULT_SETTINGS, boardSize: 5, ...settings });
  const hud = (): [GameState, HudStatus] => ui.updateHud.mock.lastCall!;
  return { controller, view, ui, audio, start, hud };
}

const oneAITurn = () => vi.advanceTimersByTimeAsync(AI_THINK_MS + ANIMATION_MS);
const settle = () => vi.advanceTimersByTimeAsync(ANIMATION_MS);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('AI turns', () => {
  it('replies to a human move and hands the turn back', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 1 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    expect(hud()[1]).toMatchObject({ waiting: true, canUndo: false });

    await oneAITurn();
    expect(view.animateMove.mock.calls.map(([result]) => result.move.playerId)).toEqual([0, 1]);
    expect(hud()[0].currentPlayerId).toBe(0);
    expect(hud()[1]).toMatchObject({ waiting: false, canUndo: true });
  });

  it('plays several AI players in a row', async () => {
    const { controller, view, start } = setup();
    start({ playerCount: 4, aiCount: 3 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    for (let i = 0; i < 3; i++) await oneAITurn();
    expect(view.animateMove.mock.calls.map(([r]) => r.move.playerId)).toEqual([0, 1, 2, 3]);
  });

  it('plays an all-AI game through to a winner', async () => {
    const { ui, audio, start } = setup();
    start({ playerCount: 3, aiCount: 3, playerNames: ['Joe', 'Ada', 'Kai'] });
    await vi.runAllTimersAsync();
    expect(ui.showGameOver).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^(Joe|Ada|Kai) \(AI\)$/),
      false,
    );
    expect(audio.playWin).toHaveBeenCalledOnce();
  });

  it('ignores taps while the AI is thinking or a move is animating', async () => {
    const { controller, view, start } = setup();
    start({ playerCount: 2, aiCount: 1 });
    controller.tapCell({ x: 0, y: 0 });
    controller.tapCell({ x: 1, y: 1 });
    await settle();
    controller.tapCell({ x: 1, y: 1 });
    expect(view.animateMove).toHaveBeenCalledTimes(1);
  });
});

describe('leaving a game mid-turn', () => {
  it('drops the pending AI move when returning to the menu', async () => {
    const { controller, view, ui, start } = setup();
    start({ playerCount: 2, aiCount: 2 });
    controller.openSetup();
    await vi.runAllTimersAsync();
    expect(view.animateMove).not.toHaveBeenCalled();
    expect(ui.showSetup).toHaveBeenCalledOnce();
  });

  it('does not leak a move from the old game into a new one', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 0 });
    controller.tapCell({ x: 0, y: 0 });
    start({ playerCount: 2, aiCount: 0 });
    await vi.runAllTimersAsync();
    expect(hud()[0].moves).toEqual([]);

    controller.tapCell({ x: 2, y: 2 });
    await settle();
    expect(view.animateMove).toHaveBeenCalledTimes(2);
    expect(hud()[0].moves).toHaveLength(1);
  });
});

describe('human input', () => {
  it('ignores opponent cells', async () => {
    const { controller, view, start } = setup();
    start({ playerCount: 2, aiCount: 0 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    controller.hoverCell({ x: 0, y: 0 });
    expect(view.setHoverCell).toHaveBeenLastCalledWith(null);
    controller.tapCell({ x: 0, y: 0 });
    expect(view.animateMove).toHaveBeenCalledTimes(1);
  });

  it('needs a second tap on the same cell in tap-to-confirm mode', () => {
    const { controller, view, start } = setup();
    start({ playerCount: 2, aiCount: 0, tapToConfirm: true });
    controller.tapCell({ x: 0, y: 0 });
    controller.tapCell({ x: 1, y: 0 });
    expect(view.setSelectedCell).toHaveBeenLastCalledWith({ x: 1, y: 0 });
    expect(view.animateMove).not.toHaveBeenCalled();

    controller.tapCell({ x: 1, y: 0 });
    expect(view.animateMove.mock.lastCall![0].move).toMatchObject({ x: 1, y: 0 });
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(null);
  });

  it('undoes the human move together with the AI reply', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 1 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    await oneAITurn();
    controller.undo();
    expect(hud()[0]).toMatchObject({ currentPlayerId: 0, moves: [] });
    expect(hud()[1].canUndo).toBe(false);
    expect(view.showBoard).toHaveBeenLastCalledWith(hud()[0].board);
  });
});
