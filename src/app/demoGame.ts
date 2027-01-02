import { chooseMove, playAction } from '../engines/current';
import { getCell, getCriticalMass, getValidMoves } from '../game/board';
import { createGame } from '../game/engine';
import { BOARD_SHAPES } from '../game/shapes';
import type { GameState } from '../game/types';
import type { BoardView } from './controller';
import { Gate } from './gate';

/** A big board makes the balls small, as if seen from a distance. */
const BOARD_SIZE = 11;
const PLAYER_COUNT = 6;
/** Played in advance, because an almost empty board is dull. */
const OPENING_MOVES = 60;
export const DEMO_TURN_MS = 450;
export const DEMO_RESULT_MS = 2500;

/** AI players playing each other behind the menus, one game after another. */
export class DemoGame {
  /** Aborted when the menus close. Null while nothing is playing. */
  private run: AbortController | null = null;
  private readonly gate = new Gate();

  constructor(
    private readonly view: Pick<BoardView, 'showBoard' | 'animateMove' | 'continueReaction'>,
    private readonly random: () => number = Math.random,
  ) {}

  start() {
    this.stop();
    this.run = new AbortController();
    void this.playGames(this.run.signal);
  }

  /** Leaves the board as it is, for whoever shows something else on it. */
  stop() {
    this.run?.abort();
    this.run = null;
  }

  /** Nobody is watching while the page is out of sight. */
  setHidden(hidden: boolean) {
    this.gate.setClosed(hidden);
  }

  private async playGames(signal: AbortSignal) {
    const pause = async (ms: number) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await this.gate.pass();
    };
    while (!signal.aborted) {
      let state = this.createOpening();
      this.view.showBoard(state.board);
      while (state.phase === 'playing') {
        await pause(DEMO_TURN_MS);
        if (signal.aborted) return;
        const { move } = playAction(state, chooseMove(state, this.random)!)!;
        await this.view.animateMove(move!, () => {});
        if (signal.aborted) return;
        state = move!.state;
      }
      this.view.continueReaction(state.board, state.winnerId!);
      await pause(DEMO_RESULT_MS);
    }
  }

  /** Places balls at random, which takes far less time than having the AI choose. */
  private createOpening(): GameState {
    const shape = BOARD_SHAPES[Math.floor(this.random() * BOARD_SHAPES.length)];
    let state = createGame(PLAYER_COUNT, PLAYER_COUNT, BOARD_SIZE, [], shape);
    for (let i = 0; i < OPENING_MOVES; i++) {
      const { board, currentPlayerId } = state;
      // Without explosions, nobody can be knocked out yet.
      const quiet = getValidMoves(board, currentPlayerId).filter(
        (position) => getCell(board, position)!.count + 1 < getCriticalMass(board, position),
      );
      state = playAction(state, quiet[Math.floor(this.random() * quiet.length)])!.state;
    }
    return state;
  }
}
