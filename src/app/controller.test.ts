import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import { createGame } from '../game/engine';
import { parseBoard } from '../game/notation';
import type { GameState } from '../game/types';
import { AI_EMOTE_DELAY_MS, AI_EMOTE_GAP_MS, GameController } from './controller';
import type { BoardView, GameAudio, GameUI, HudStatus } from './controller';
import { AI_THINK_MS, createLocalSession } from './session';
import { DEFAULT_SETTINGS } from './settings';
import type { GameSettings } from './settings';

const ANIMATION_MS = 100;
const TURN_MS = 30_000;

/** By default AI players keep quiet, so that tests only see what they ask for. */
function setup(random = () => 0.999) {
  const view = {
    showBoard: vi.fn<BoardView['showBoard']>(),
    animateMove: vi.fn<BoardView['animateMove']>(async (result, onWave) => {
      result.waves.forEach(onWave);
      await new Promise((resolve) => setTimeout(resolve, ANIMATION_MS));
    }),
    continueReaction: vi.fn<BoardView['continueReaction']>(),
    setHoverCell: vi.fn<BoardView['setHoverCell']>(),
    setSelectedCell: vi.fn<BoardView['setSelectedCell']>(),
  };
  const ui = {
    showSetup: vi.fn<GameUI['showSetup']>(),
    showGame: vi.fn<GameUI['showGame']>(),
    showGameOver: vi.fn<GameUI['showGameOver']>(),
    updateHud: vi.fn<GameUI['updateHud']>(),
    showEmote: vi.fn<GameUI['showEmote']>(),
  };
  const audio = {
    setEnabled: vi.fn<GameAudio['setEnabled']>(),
    playPlace: vi.fn<GameAudio['playPlace']>(),
    playCapture: vi.fn<GameAudio['playCapture']>(),
    playExplosion: vi.fn<GameAudio['playExplosion']>(),
    playWin: vi.fn<GameAudio['playWin']>(),
    playEmote: vi.fn<GameAudio['playEmote']>(),
  };
  const controller = new GameController(view, ui, audio, DEFAULT_SETTINGS, random);
  const start = (settings: Partial<GameSettings>) =>
    controller.startGame({ ...DEFAULT_SETTINGS, boardSize: 5, turnSeconds: 0, ...settings });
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
    const { view, ui, audio, start, hud } = setup();
    start({ playerCount: 3, aiCount: 3, playerNames: ['Joe', 'Ada', 'Kai'] });
    await vi.runAllTimersAsync();
    expect(ui.showGameOver).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^(Joe|Ada|Kai) \(AI\)$/),
      false,
    );
    expect(audio.playWin).toHaveBeenCalledOnce();
    const [{ board, winnerId }] = hud();
    expect(view.continueReaction).toHaveBeenCalledExactlyOnceWith(board, winnerId);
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

describe('turn timer', () => {
  it('has the AI move when time runs out, then times the next player', async () => {
    const { view, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 30 });
    expect(hud()[1].turnEndsAt).toBe(Date.now() + TURN_MS);
    await vi.advanceTimersByTimeAsync(TURN_MS - 1);
    expect(view.animateMove).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(view.animateMove.mock.lastCall![0].move.playerId).toBe(0);
    expect(hud()[1].turnEndsAt).toBeNull();
    await settle();
    expect(hud()[0].currentPlayerId).toBe(1);
    expect(hud()[1].turnEndsAt).toBe(Date.now() + TURN_MS);
  });

  it('gives a full turn to each person, and does not time AI players', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 1, turnSeconds: 30 });
    await vi.advanceTimersByTimeAsync(TURN_MS - 1);
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    expect(hud()[1]).toMatchObject({ waiting: true, turnEndsAt: null });
    await oneAITurn();
    await vi.advanceTimersByTimeAsync(TURN_MS - 1);
    expect(view.animateMove).toHaveBeenCalledTimes(2);
  });

  it('plays a whole game if nobody does anything', async () => {
    const { ui, start } = setup();
    start({ playerCount: 3, turnSeconds: 30 });
    await vi.runAllTimersAsync();
    expect(ui.showGameOver).toHaveBeenCalledOnce();
  });

  it('waits forever when turned off', async () => {
    const { view, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 0 });
    expect(hud()[1].turnEndsAt).toBeNull();
    await vi.advanceTimersByTimeAsync(TURN_MS * 10);
    expect(view.animateMove).not.toHaveBeenCalled();
  });

  it('starts again after an undo, and stops when leaving the game', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 30 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    await vi.advanceTimersByTimeAsync(TURN_MS / 2);
    controller.undo();
    expect(hud()[1].turnEndsAt).toBe(Date.now() + TURN_MS);

    controller.openSetup();
    await vi.advanceTimersByTimeAsync(TURN_MS * 2);
    expect(view.animateMove).toHaveBeenCalledTimes(1);
  });

  it('pauses while the page is out of sight', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 30 });
    await vi.advanceTimersByTimeAsync(TURN_MS - 5000);
    controller.setHidden(true);
    await vi.advanceTimersByTimeAsync(TURN_MS * 10);
    expect(view.animateMove).not.toHaveBeenCalled();

    controller.setHidden(false);
    expect(hud()[1].turnEndsAt).toBe(Date.now() + 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(view.animateMove).toHaveBeenCalledOnce();
  });
});

describe('when time runs out', () => {
  const firstRound = async ({ controller }: ReturnType<typeof setup>) => {
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    controller.tapCell({ x: 4, y: 4 });
    await settle();
  };

  it.each([15, 60, 90])('allows the chosen %i seconds', async (turnSeconds) => {
    const { view, start } = setup();
    start({ playerCount: 2, turnSeconds });
    await vi.advanceTimersByTimeAsync(turnSeconds * 1000 - 1);
    expect(view.animateMove).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(view.animateMove).toHaveBeenCalledOnce();
  });

  it('can skip the turn, but places a first ball for everyone', async () => {
    const game = setup();
    const { view, start, hud } = game;
    start({ playerCount: 2, turnSeconds: 30, timeUp: 'skip' });
    await vi.advanceTimersByTimeAsync(TURN_MS + ANIMATION_MS);
    expect(hud()[0].moves).toHaveLength(1);

    start({ playerCount: 2, turnSeconds: 30, timeUp: 'skip' });
    await firstRound(game);
    view.animateMove.mockClear();
    await vi.advanceTimersByTimeAsync(TURN_MS);
    expect(view.animateMove).not.toHaveBeenCalled();
    expect(hud()[0]).toMatchObject({ currentPlayerId: 1, moverId: 1 });
    expect(hud()[1].turnEndsAt).toBe(Date.now() + TURN_MS);
  });

  it('can have the next person move, with time of their own', async () => {
    const game = setup();
    const { controller, view, start, hud } = game;
    start({ playerCount: 2, turnSeconds: 30, timeUp: 'next' });
    await firstRound(game);
    await vi.advanceTimersByTimeAsync(TURN_MS);
    expect(hud()[0]).toMatchObject({ currentPlayerId: 0, moverId: 1 });
    expect(hud()[1]).toMatchObject({ waiting: false, turnEndsAt: Date.now() + TURN_MS });

    controller.tapCell({ x: 4, y: 4 }); // Their own cell, but not their own turn
    expect(view.animateMove).toHaveBeenCalledTimes(2);
    controller.tapCell({ x: 2, y: 2 });
    await settle();
    expect(view.animateMove.mock.lastCall![0].move).toEqual({ x: 2, y: 2, playerId: 0 });
    expect(hud()[0]).toMatchObject({ currentPlayerId: 1, moverId: 1 });
  });

  it('has the AI move if the next person runs out of time too', async () => {
    const game = setup();
    const { view, start, hud } = game;
    start({ playerCount: 2, turnSeconds: 30, timeUp: 'next' });
    await firstRound(game);
    await vi.advanceTimersByTimeAsync(TURN_MS * 2 + ANIMATION_MS);
    expect(view.animateMove.mock.lastCall![0].move.playerId).toBe(0);
    expect(hud()[0]).toMatchObject({ currentPlayerId: 1, moverId: 1 });
  });

  it('has a next player who is an AI move by itself', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 1, turnSeconds: 30, timeUp: 'next' });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    await oneAITurn();
    await vi.advanceTimersByTimeAsync(TURN_MS);
    expect(hud()[1]).toMatchObject({ waiting: true, turnEndsAt: null });
    await oneAITurn();
    await oneAITurn();
    expect(view.animateMove.mock.calls.map(([r]) => r.move.playerId)).toEqual([0, 1, 0, 1]);
    expect(hud()[0].moverId).toBe(0);
  });
});

describe('pausing', () => {
  it('stops taps, undo and the clock, and keeps the time that was left', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 30 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    await vi.advanceTimersByTimeAsync(TURN_MS - 5000);
    controller.setPaused(true);
    expect(hud()[1]).toMatchObject({ canUndo: false, canPause: false, turnEndsAt: null });
    expect(hud()[1].pause).toEqual({ by: null, endsAt: null, canResume: true });

    controller.tapCell({ x: 1, y: 1 });
    controller.undo();
    await vi.advanceTimersByTimeAsync(TURN_MS * 100);
    expect(view.animateMove).toHaveBeenCalledTimes(1);
    expect(hud()[0].moves).toHaveLength(1);

    controller.setPaused(false);
    expect(hud()[1]).toMatchObject({ pause: null, canPause: true, canUndo: true });
    expect(hud()[1].turnEndsAt).toBe(Date.now() + 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(view.animateMove).toHaveBeenCalledTimes(2);
  });

  it('holds back AI players, including one already thinking', async () => {
    const { controller, view, start } = setup();
    start({ playerCount: 2, aiCount: 2 });
    await vi.advanceTimersByTimeAsync(AI_THINK_MS / 2);
    controller.setPaused(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(view.animateMove).not.toHaveBeenCalled();
    controller.setPaused(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(view.animateMove).toHaveBeenCalledTimes(1);
  });

  it('stays paused when the page is hidden and shown again', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 30 });
    controller.setPaused(true);
    controller.setHidden(true);
    controller.setHidden(false);
    await vi.advanceTimersByTimeAsync(TURN_MS * 2);
    expect(hud()[1].pause).not.toBeNull();
    expect(view.animateMove).not.toHaveBeenCalled();
  });

  it('does not carry over into the next game', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 2, turnSeconds: 30 });
    controller.setPaused(true);
    controller.openSetup();
    start({ playerCount: 2, turnSeconds: 30 });
    expect(hud()[1]).toMatchObject({ pause: null, turnEndsAt: Date.now() + TURN_MS });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    expect(view.animateMove).toHaveBeenCalledTimes(1);
  });

  it('is not possible once the game is over', async () => {
    const { controller, ui, start, hud } = setup();
    start({ playerCount: 2, aiCount: 2 });
    await vi.runAllTimersAsync();
    expect(ui.showGameOver).toHaveBeenCalledOnce();
    controller.setPaused(true);
    expect(hud()[1]).toMatchObject({ pause: null, canPause: false });
  });
});

describe('emotes', () => {
  it('shows one at a time, with a wait in between', async () => {
    const { controller, ui, audio, start, hud } = setup();
    start({ playerCount: 2 });
    expect(hud()[1]).toMatchObject({ hasEmotes: true, canEmote: true });
    controller.sendEmote('laugh');
    controller.sendEmote('cry');
    expect(ui.showEmote).toHaveBeenCalledExactlyOnceWith(0, 'laugh');
    expect(audio.playEmote).toHaveBeenCalledOnce();
    expect(hud()[1].canEmote).toBe(false);

    await vi.advanceTimersByTimeAsync(EMOTE_COOLDOWN_MS);
    expect(hud()[1].canEmote).toBe(true);
    controller.sendEmote('cry');
    expect(ui.showEmote).toHaveBeenCalledTimes(2);
  });

  it('speaks for whoever is up on a shared device, and never for an AI', async () => {
    const { controller, ui, start, hud } = setup();
    start({ playerCount: 3, aiCount: 1 });
    for (const position of [{ x: 0, y: 0 }, { x: 4, y: 4 }]) {
      controller.tapCell(position);
      await settle();
    }
    expect(hud()[0].currentPlayerId).toBe(2);
    controller.sendEmote('nice');
    expect(ui.showEmote).toHaveBeenLastCalledWith(1, 'nice');

    start({ playerCount: 2, aiCount: 2 });
    expect(hud()[1].hasEmotes).toBe(false);
    await vi.advanceTimersByTimeAsync(EMOTE_COOLDOWN_MS);
    controller.sendEmote('nice');
    expect(ui.showEmote).toHaveBeenCalledOnce();
  });

  it('has AI players answer after a moment, without going on and on', async () => {
    const { controller, ui, start } = setup(() => 0);
    await vi.advanceTimersByTimeAsync(AI_EMOTE_GAP_MS);
    start({ playerCount: 2, aiCount: 1 });
    // The greeting.
    await vi.advanceTimersByTimeAsync(AI_EMOTE_DELAY_MS);
    expect(ui.showEmote).toHaveBeenCalledExactlyOnceWith(1, 'luck');
    controller.sendEmote('laugh');
    await vi.advanceTimersByTimeAsync(AI_EMOTE_GAP_MS);
    expect(ui.showEmote.mock.calls.map(([id]) => id)).toEqual([1, 0]);

    controller.sendEmote('laugh');
    await vi.advanceTimersByTimeAsync(AI_EMOTE_DELAY_MS - 1);
    expect(ui.showEmote).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(ui.showEmote).toHaveBeenLastCalledWith(1, 'angry');
  });

  it('hides everyone else when muted', async () => {
    const { controller, ui, audio, start } = setup(() => 0);
    controller.setOthersMuted(true);
    start({ playerCount: 2, aiCount: 1 });
    await vi.advanceTimersByTimeAsync(AI_EMOTE_GAP_MS);
    controller.sendEmote('laugh');
    controller.receiveEmote(1, 'cry');
    await vi.advanceTimersByTimeAsync(AI_EMOTE_GAP_MS);
    expect(ui.showEmote.mock.calls).toEqual([[0, 'laugh']]);
    expect(audio.playEmote).toHaveBeenCalledOnce();
  });

  it('always lets an AI player have the last word', async () => {
    const { controller, ui } = setup(() => 0);
    const state: GameState = {
      ...createGame(2, 1, 3),
      board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. ..'),
      moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
    };
    controller.play(state, createLocalSession(0, 'ai'));
    await vi.advanceTimersByTimeAsync(AI_EMOTE_DELAY_MS);
    expect(ui.showEmote).toHaveBeenCalledOnce();
    controller.tapCell({ x: 0, y: 0 });
    await vi.advanceTimersByTimeAsync(ANIMATION_MS + AI_EMOTE_DELAY_MS);
    expect(ui.showGameOver).toHaveBeenCalledOnce();
    expect(ui.showEmote).toHaveBeenLastCalledWith(1, 'cry');
  });

  it('drops an answer if the game is left first', async () => {
    const { controller, ui, start } = setup(() => 0);
    start({ playerCount: 2, aiCount: 1 });
    controller.openSetup();
    start({ playerCount: 2 });
    await vi.advanceTimersByTimeAsync(AI_EMOTE_GAP_MS);
    expect(ui.showEmote).not.toHaveBeenCalled();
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
