import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import { createGame } from '../game/engine';
import { parseBoard } from '../game/notation';
import { seededRandom } from '../game/testing';
import type { GameState, PartyState, PowerUp } from '../game/types';
import { AI_EMOTE_DELAY_MS, AI_EMOTE_GAP_MS, GameController } from './controller';
import type { BoardView, GameAudio, GameUI, HudStatus } from './controller';
import { createLocalGame } from './local';
import { AI_THINK_MS, createLocalSession } from './session';
import { DEFAULT_SETTINGS } from './settings';
import type { GameSettings, HintLimit } from './settings';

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
    animatePowerUp: vi.fn<BoardView['animatePowerUp']>(async ({ waves }, _after, onWave) => {
      waves.forEach(onWave);
      await new Promise((resolve) => setTimeout(resolve, ANIMATION_MS));
    }),
    updateParty: vi.fn<BoardView['updateParty']>(),
    setTargets: vi.fn<BoardView['setTargets']>(),
    setHint: vi.fn<BoardView['setHint']>(),
    continueReaction: vi.fn<BoardView['continueReaction']>(),
    setHoverCell: vi.fn<BoardView['setHoverCell']>(),
    setSelectedCell: vi.fn<BoardView['setSelectedCell']>(),
  };
  const ui = {
    showGame: vi.fn<GameUI['showGame']>(),
    showGameOver: vi.fn<GameUI['showGameOver']>(),
    updateHud: vi.fn<GameUI['updateHud']>(),
    showEmote: vi.fn<GameUI['showEmote']>(),
    showPowerUp: vi.fn<GameUI['showPowerUp']>(),
  };
  const audio = {
    setEnabled: vi.fn<GameAudio['setEnabled']>(),
    setMusicEnabled: vi.fn<GameAudio['setMusicEnabled']>(),
    setPaused: vi.fn<GameAudio['setPaused']>(),
    playPlace: vi.fn<GameAudio['playPlace']>(),
    playCapture: vi.fn<GameAudio['playCapture']>(),
    playExplosion: vi.fn<GameAudio['playExplosion']>(),
    playWin: vi.fn<GameAudio['playWin']>(),
    playEmote: vi.fn<GameAudio['playEmote']>(),
    playPowerUp: vi.fn<GameAudio['playPowerUp']>(),
    playShield: vi.fn<GameAudio['playShield']>(),
    playCollect: vi.fn<GameAudio['playCollect']>(),
  };
  const controller = new GameController(view, ui, audio, DEFAULT_SETTINGS, random);
  const start = (changes: Partial<GameSettings>) => {
    const settings = { ...DEFAULT_SETTINGS, boardSize: 5, turnSeconds: 0, timeUp: 'ai' as const, ...changes };
    controller.applySettings(settings);
    controller.play(createLocalGame(settings, 0, random), createLocalSession(settings));
  };
  const hud = (): [GameState, HudStatus] => ui.updateHud.mock.lastCall!;
  return { controller, view, ui, audio, start, hud };
}

const oneAITurn = () => vi.advanceTimersByTimeAsync(AI_THINK_MS + ANIMATION_MS);
const settle = () => vi.advanceTimersByTimeAsync(ANIMATION_MS);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('starting a game', () => {
  it('makes room for the power-ups before fitting the board', () => {
    const { ui, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 0, mode: 'party' });
    expect(ui.showGame).toHaveBeenCalledExactlyOnceWith(hud()[0]);
    expect(ui.showGame).toHaveBeenCalledBefore(view.showBoard);
  });
});

describe('preferences', () => {
  it('can turn sounds and music off separately, during a game', () => {
    const { controller, audio, start } = setup();
    start({ playerCount: 2 });
    controller.applySettings({ ...DEFAULT_SETTINGS, musicEnabled: false });
    expect(audio.setMusicEnabled).toHaveBeenLastCalledWith(false);
    expect(audio.setEnabled).toHaveBeenLastCalledWith(true);
    controller.applySettings({ ...DEFAULT_SETTINGS, soundEnabled: false });
    expect(audio.setMusicEnabled).toHaveBeenLastCalledWith(true);
    expect(audio.setEnabled).toHaveBeenLastCalledWith(false);
  });
});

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

    controller.stop();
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

  it('quietens the music', () => {
    const { controller, audio, start } = setup();
    start({ playerCount: 2 });
    expect(audio.setPaused).toHaveBeenLastCalledWith(false);
    controller.setPaused(true);
    expect(audio.setPaused).toHaveBeenLastCalledWith(true);
    controller.setPaused(false);
    expect(audio.setPaused).toHaveBeenLastCalledWith(false);
  });

  it('does not carry over into the next game', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 2, turnSeconds: 30 });
    controller.setPaused(true);
    controller.stop();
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
    controller.play(state, createLocalSession({ ...DEFAULT_SETTINGS, turnSeconds: 0 }));
    await vi.advanceTimersByTimeAsync(AI_EMOTE_DELAY_MS);
    expect(ui.showEmote).toHaveBeenCalledOnce();
    controller.tapCell({ x: 0, y: 0 });
    await vi.advanceTimersByTimeAsync(ANIMATION_MS + AI_EMOTE_DELAY_MS);
    expect(ui.showGameOver).toHaveBeenCalledOnce();
    expect(ui.showEmote).toHaveBeenLastCalledWith(1, 'cry');
  });

  it.each([
    ['veryEasy', { x: 2, y: 2 }],
    ['medium', { x: 0, y: 0 }],
  ] as const)('has AI players play as well as the %s setting says', async (difficulty, move) => {
    // Nothing is noticed, so a very easy player ends up with the last cell.
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const { start, hud } = setup();
    start({ playerCount: 2, aiCount: 2, boardSize: 3, difficulty });
    await oneAITurn();
    vi.restoreAllMocks();
    expect(hud()[0].moves).toEqual([{ ...move, playerId: 0 }]);
  });

  it('drops an answer if the game is left first', async () => {
    const { controller, ui, start } = setup(() => 0);
    start({ playerCount: 2, aiCount: 1 });
    controller.stop();
    start({ playerCount: 2 });
    await vi.advanceTimersByTimeAsync(AI_EMOTE_GAP_MS);
    expect(ui.showEmote).not.toHaveBeenCalled();
  });
});

describe('hints', () => {
  it('are off unless chosen', () => {
    const { controller, hud, start } = setup();
    start({ playerCount: 2 });
    expect(hud()[1]).toMatchObject({ hasHints: false, canHint: false });
    controller.askForHint();
    expect(hud()[0].actions).toEqual([]);
  });

  it('mark what the best AI player would do until the ball is placed', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, hintLimit: 2 });
    for (const [x, y] of [[0, 0], [1, 0]]) {
      controller.tapCell({ x, y });
      await settle();
    }
    expect(hud()[1]).toMatchObject({ hasHints: true, canHint: true, hintsLeft: 2, hint: null });
    controller.askForHint();
    await settle();
    // Wins at once.
    expect(hud()[1]).toMatchObject({ canHint: false, hintsLeft: 1, hint: { x: 0, y: 0 } });
    expect(view.setHint).toHaveBeenLastCalledWith([{ x: 0, y: 0 }]);

    controller.setPaused(true);
    expect(hud()[1].hint).toBeNull();
    expect(view.setHint).toHaveBeenLastCalledWith([]);
    controller.setPaused(false);
    expect(view.setHint).toHaveBeenLastCalledWith([{ x: 0, y: 0 }]);

    controller.tapCell({ x: 3, y: 3 });
    await settle();
    expect(view.setHint).toHaveBeenLastCalledWith([]);
    // The other player has their own.
    expect(hud()[1]).toMatchObject({ canHint: true, hintsLeft: 2, hint: null });
  });

  it('run out, and come back with the next game', async () => {
    const { controller, start, hud } = setup();
    start({ playerCount: 2, aiCount: 1, hintLimit: 2 });
    for (const left of [1, 0, 0]) {
      controller.askForHint();
      await settle();
      expect(hud()[1].hintsLeft).toBe(left);
      controller.tapCell({ x: 0, y: 2 + hud()[0].moves.length / 2 });
      // Not while the AI player is thinking.
      await settle();
      expect(hud()[1]).toMatchObject({ canHint: false, hintsLeft: left });
      await oneAITurn();
    }
    expect(hud()[0].actions.filter(({ action }) => action === 'hint')).toHaveLength(2);
    start({ playerCount: 2, aiCount: 1, hintLimit: 2 });
    expect(hud()[1]).toMatchObject({ canHint: true, hintsLeft: 2 });
  });

  it('can be only for some of the people', async () => {
    const { controller, hud } = setup();
    const settings = { ...DEFAULT_SETTINGS, turnSeconds: 0, hintLimit: 2 as const };
    const play = (hintSeats: number[], aiCount = 0) =>
      controller.play(createGame(2, aiCount, 5), createLocalSession(settings, () => {}, hintSeats));
    play([1]);
    expect(hud()[1]).toMatchObject({ hasHints: true, canHint: false, hintsLeft: 0 });
    controller.askForHint();
    expect(hud()[0].actions).toEqual([]);
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    expect(hud()[1]).toMatchObject({ canHint: true, hintsLeft: 2 });

    play([]);
    expect(hud()[1]).toMatchObject({ hasHints: false, canHint: false });
    play([1], 1); // Only the AI player, who needs none.
    expect(hud()[1].hasHints).toBe(false);
  });

  it('can be unlimited, and take no time off the clock', async () => {
    const { controller, start, hud } = setup();
    start({ playerCount: 2, turnSeconds: 30, hintLimit: 'unlimited' });
    const { turnEndsAt } = hud()[1];
    await vi.advanceTimersByTimeAsync(5000);
    controller.askForHint();
    await settle();
    expect(hud()[1]).toMatchObject({ hintsLeft: Infinity, turnEndsAt });
  });

  it('stay spent after an undo, which shows them for the earlier turn', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, aiCount: 1, hintLimit: 3 });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    await oneAITurn();
    controller.askForHint();
    await settle();
    controller.undo();
    const { hint } = hud()[1];
    expect(hint).not.toBeNull();
    expect(hud()[1]).toMatchObject({ canHint: false, hintsLeft: 2, canUndo: false });
    expect(view.setHint).toHaveBeenLastCalledWith([hint]);
  });
});

describe('Party mode', () => {
  /** Player 0 is up, with some power-ups saved. */
  function playParty(saved: PowerUp[], changes: Partial<PartyState> = {}, turnSeconds = 0, hintLimit: HintLimit = 0) {
    const game = setup();
    const state = createGame(2, 0, 3, [], 'square', { seed: 1 });
    game.controller.play(
      {
        ...state,
        board: parseBoard('a1 a1 ..', '.. b1 ..', '.. .. b1'),
        moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
        party: { ...state.party!, saved: [saved, []], ...changes },
      },
      createLocalSession({ ...DEFAULT_SETTINGS, timeUp: 'ai', turnSeconds, hintLimit }),
    );
    return game;
  }

  it('hints at a power-up, and at where to aim it once that is chosen', async () => {
    const { controller, view, hud } = setup();
    const state = createGame(2, 0, 3, [], 'square', { seed: 1 });
    controller.play(
      {
        ...state,
        // Taking the cell in the middle wins, which no ball can do yet.
        board: parseBoard('.. a1 ..', '.. b1 ..', '.. .. ..'),
        moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
        party: { ...state.party!, saved: [['shield', 'steal'], []] },
      },
      createLocalSession({ ...DEFAULT_SETTINGS, turnSeconds: 0, hintLimit: 2 }),
    );
    controller.askForHint();
    await settle();
    expect(hud()[1].hint).toEqual({ use: 'steal', at: { x: 1, y: 1 } });
    expect(view.setHint).toHaveBeenLastCalledWith([]);
    controller.aimPowerUp('shield');
    expect(view.setHint).toHaveBeenLastCalledWith([]);
    controller.aimPowerUp('steal');
    expect(view.setHint).toHaveBeenLastCalledWith([{ x: 1, y: 1 }]);
    controller.tapCell({ x: 1, y: 1 });
    await settle();
    expect(hud()[0].winnerId).toBe(0);
  });

  it('hints at everything there is to do in a turn for one hint', async () => {
    const { controller, hud, view } = playParty([], { offers: [['fuse', 'steal'], null] }, 0, 2);
    controller.askForHint();
    await settle();
    const { hint } = hud()[1];
    expect(hint).toEqual({ pick: expect.any(String) });
    controller.pickPowerUp((hint as { pick: PowerUp }).pick);
    await settle();
    const next = hud()[1];
    expect(next).toMatchObject({ canHint: false, hintsLeft: 1, hint: { x: expect.any(Number) } });
    expect(view.setHint).toHaveBeenLastCalledWith([next.hint]);
  });

  it('is off unless chosen', () => {
    const { start, hud, view } = setup();
    start({ playerCount: 2 });
    expect(hud()[0].party).toBeNull();
    expect(hud()[1].canUsePowerUps).toBe(false);
    start({ playerCount: 2, mode: 'party' });
    expect(hud()[0].party).not.toBeNull();
    expect(view.showBoard).toHaveBeenLastCalledWith(hud()[0].board, hud()[0].party);
  });

  it('aims a power-up with a tap, after which the turn goes on', async () => {
    const { controller, view, ui, audio, hud } = playParty(['steal']);
    controller.aimPowerUp('steal');
    expect(hud()[1]).toMatchObject({ aiming: 'steal', canUsePowerUps: true });
    expect(view.setTargets).toHaveBeenLastCalledWith([{ x: 1, y: 1 }]);

    controller.tapCell({ x: 2, y: 0 }); // Empty, so a ball could go there, but not this.
    expect(view.animateMove).not.toHaveBeenCalled();
    controller.tapCell({ x: 1, y: 1 });
    expect(hud()[1]).toMatchObject({ aiming: null, canUsePowerUps: false });
    expect(view.setTargets).toHaveBeenLastCalledWith([]);
    await settle();

    expect(ui.showPowerUp).toHaveBeenCalledExactlyOnceWith(0, 'steal');
    expect(audio.playPowerUp).toHaveBeenCalledOnce();
    expect(audio.playCollect).not.toHaveBeenCalled();
    expect(view.updateParty).toHaveBeenLastCalledWith(hud()[0]);
    expect(hud()[0].currentPlayerId).toBe(0);
    controller.tapCell({ x: 2, y: 0 });
    await settle();
    expect(hud()[0].currentPlayerId).toBe(1);
  });

  it('goes back to placing a ball when aiming is cancelled', async () => {
    const { controller, view, hud } = playParty(['fuse']);
    controller.aimPowerUp('fuse');
    controller.cancelPowerUp();
    expect(hud()[1].aiming).toBeNull();
    controller.tapCell({ x: 0, y: 2 });
    await settle();
    expect(view.animatePowerUp).not.toHaveBeenCalled();
    expect(hud()[0].moves).toHaveLength(3);
  });

  it('asks before using a power-up that needs no aim', async () => {
    const { controller, view, hud } = playParty(['scatter']);
    controller.confirmPowerUp();
    expect(view.animatePowerUp).not.toHaveBeenCalled();
    controller.aimPowerUp('scatter');
    controller.tapCell({ x: 2, y: 0 });
    expect(view.animateMove).not.toHaveBeenCalled();
    controller.confirmPowerUp();
    await settle();
    expect(view.animatePowerUp.mock.lastCall![0].landed).toHaveLength(3);
    expect(hud()[0].party!.saved[0]).toEqual([]);
  });

  it('can win the game with a power-up', async () => {
    const { controller, view, ui } = setup();
    const state = createGame(2, 0, 3, [], 'square', { seed: 1 });
    controller.play(
      {
        ...state,
        board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. ..'),
        moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
        party: { ...state.party!, saved: [['fuse'], []] },
      },
      createLocalSession({ ...DEFAULT_SETTINGS, turnSeconds: 0 }),
    );
    controller.aimPowerUp('fuse');
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    expect(ui.showGameOver).toHaveBeenCalledOnce();
    expect(view.continueReaction).toHaveBeenCalledOnce();
  });

  it('ignores power-ups nobody has, and a second one in the same turn', async () => {
    const { controller, view, hud } = playParty(['scatter', 'shield']);
    controller.aimPowerUp('fuse');
    expect(hud()[1].aiming).toBeNull();
    controller.aimPowerUp('shield');
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    controller.aimPowerUp('scatter');
    expect(hud()[1].aiming).toBeNull();
    expect(view.animatePowerUp).toHaveBeenCalledOnce();
  });

  it('lets a full bar be exchanged for one of the two on offer', async () => {
    const { controller, audio, hud } = playParty([], { offers: [['fuse', 'steal'], null] });
    controller.pickPowerUp('double');
    expect(hud()[0].party!.saved[0]).toEqual([]);
    controller.pickPowerUp('steal');
    await settle();
    expect(hud()[0].party).toMatchObject({ saved: [['steal'], []], offers: [null, null] });
    expect(hud()[1].canUsePowerUps).toBe(true);
    expect(audio.playCollect).toHaveBeenCalledOnce();
  });

  it('neither restarts the clock for a power-up nor takes time off for showing it', async () => {
    const { controller, view, hud } = playParty(['shield'], { offers: [['fuse', 'steal'], null] }, 30);
    await vi.advanceTimersByTimeAsync(TURN_MS - 50);
    controller.pickPowerUp('fuse');
    await vi.advanceTimersByTimeAsync(0);
    expect(hud()[1].turnEndsAt).toBe(Date.now() + 50);
    controller.aimPowerUp('shield');
    controller.tapCell({ x: 0, y: 0 });
    expect(hud()[1].turnEndsAt).toBeNull();
    await settle();
    expect(hud()[1].turnEndsAt).toBe(Date.now() + 50);

    await vi.advanceTimersByTimeAsync(50 + ANIMATION_MS);
    expect(view.animateMove).toHaveBeenCalledOnce();
    expect(hud()[0].currentPlayerId).toBe(1);
  });

  it('only places a ball when time runs out, even while aiming', async () => {
    const { controller, view, hud } = playParty(['fuse'], {}, 30);
    controller.aimPowerUp('fuse');
    await vi.advanceTimersByTimeAsync(TURN_MS + ANIMATION_MS);
    expect(view.animatePowerUp).not.toHaveBeenCalled();
    expect(hud()[0].party!.saved[0]).toEqual(['fuse']);
    expect(hud()[1].aiming).toBeNull();
  });

  it('stops aiming during a pause, and carries on after it', () => {
    const { controller, view, hud } = playParty(['fuse']);
    controller.aimPowerUp('fuse');
    controller.setPaused(true);
    expect(hud()[1].canUsePowerUps).toBe(false);
    expect(view.setTargets).toHaveBeenLastCalledWith([]);
    controller.tapCell({ x: 0, y: 0 });
    expect(view.animatePowerUp).not.toHaveBeenCalled();
    controller.setPaused(false);
    expect(view.setTargets.mock.lastCall![0]).toHaveLength(2);
  });

  it('marks the cells left to someone who is grounded', () => {
    const { view } = playParty([], { grounded: [0] });
    // The corner would explode.
    expect(view.setTargets).toHaveBeenLastCalledWith([{ x: 1, y: 0 }]);
  });

  it('ignores taps in a closed zone', () => {
    const zone = { kind: 'closed' as const, x: 0, y: 0, width: 2, height: 2, closesAt: 0, opensAt: 3 };
    const { controller, view, hud } = playParty([], { zone });
    controller.tapCell({ x: 0, y: 0 });
    controller.hoverCell({ x: 0, y: 1 });
    expect(hud()[0].moves).toHaveLength(2);
    expect(view.animateMove).not.toHaveBeenCalled();
    expect(view.setHoverCell).toHaveBeenLastCalledWith(null);
    expect(view.setTargets).toHaveBeenLastCalledWith([]);
  });

  it('has the zones that were chosen', () => {
    const { start, hud } = setup();
    start({ playerCount: 2, mode: 'party' });
    expect(hud()[0].party!.zones).toBe('mixed');
    start({ playerCount: 2, mode: 'party', zones: 'none' });
    expect(hud()[0].party!.zones).toBe('none');
  });

  it('takes power-ups back one at a time', async () => {
    const { controller, view, start, hud } = setup();
    start({ playerCount: 2, mode: 'party' });
    controller.tapCell({ x: 0, y: 0 });
    await settle();
    controller.undo();
    expect(hud()[0].moves).toHaveLength(0);
    expect(view.showBoard).toHaveBeenLastCalledWith(hud()[0].board, hud()[0].party);
  });

  it('plays a whole game between AI players, power-ups included', async () => {
    const { view, ui, start } = setup(seededRandom(2));
    // Now and then, a short game has no power-ups at all.
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(2));
    start({ playerCount: 3, aiCount: 3, mode: 'party' });
    await vi.runAllTimersAsync();
    vi.restoreAllMocks();
    expect(ui.showGameOver).toHaveBeenCalledOnce();
    expect(view.animatePowerUp).toHaveBeenCalled();
    expect(ui.showPowerUp).toHaveBeenCalledTimes(view.animatePowerUp.mock.calls.length);
  });
});

describe('leaving a game mid-turn', () => {
  it('drops the pending AI move when returning to the menu', async () => {
    const { controller, view, start } = setup();
    start({ playerCount: 2, aiCount: 2 });
    controller.stop();
    await vi.runAllTimersAsync();
    expect(view.animateMove).not.toHaveBeenCalled();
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
    expect(view.showBoard).toHaveBeenLastCalledWith(hud()[0].board, null);
  });
});
