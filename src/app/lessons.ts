import { createGame } from '../game/engine';
import { parseBoard } from '../game/notation';
import type { GameState, Position } from '../game/types';

export interface Lesson {
  title: string;
  /** What to know and what to do. */
  text: string;
  /** Shown once it has been done. */
  done: string;
  /** Player `a` is the learner, `b` the opponent. */
  board: string[];
  /** The only cell that may be tapped, or null if any legal move may be tried. */
  target: Position | null;
  /** For lessons that take a winning move: shown after any other move. */
  retry?: string;
}

export const LESSONS: readonly Lesson[] = [
  {
    title: 'Place a ball',
    text: 'You are cyan. On your turn you place one ball. Tap any cell.',
    done: 'That is a whole turn. Then the next player places one.',
    board: ['.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..'],
    target: null,
  },
  {
    title: 'Build up a cell',
    text: 'You can add to empty cells and your own, but not to another player’s. Tap your marked cell.',
    done: 'The balls glow and pulse, because one more will make this cell explode.',
    board: ['.. .. .. .. ..', '.. .. .. b1 ..', '.. a2 .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..'],
    target: { x: 1, y: 2 },
  },
  {
    title: 'Set off an explosion',
    text: 'A cell explodes when it has as many balls as neighbours. A corner has 2 neighbours, so add a second ball.',
    done: 'One ball went to each neighbour. Edges explode at 3 balls, and all other cells at 4.',
    board: ['a1 .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. b1 ..', '.. .. .. .. ..'],
    target: { x: 0, y: 0 },
  },
  {
    title: 'Capture cells',
    text: 'Exploding balls take over the cells they land in. Magenta is next to your marked cell, so set it off.',
    done: 'Every ball in those cells is yours now.',
    board: ['.. b1 a2 b1 ..', '.. .. b2 .. ..', '.. .. .. .. ..', 'b1 .. .. .. ..', '.. .. .. .. ..'],
    target: { x: 2, y: 0 },
  },
  {
    title: 'Start a chain reaction',
    text: 'If a captured cell fills up, it explodes too. Here, one ball is enough to set off the whole row.',
    done: 'One move can turn the whole game around, so watch for cells that are about to explode.',
    board: ['a1 b2 b2 .. ..', '.. .. b3 .. ..', '.. .. .. .. ..', '.. .. .. .. b1', '.. .. .. .. ..'],
    target: { x: 0, y: 0 },
  },
  {
    title: 'Win the game',
    text: 'A player with no balls left is out, and the last one standing wins. One move here captures everything. Can you find it?',
    done: 'You won! Now you are ready for a real game.',
    retry: 'Magenta still has balls left. Only one of your glowing cells wins.',
    board: ['b1 b1 a1 .. ..', 'b2 b1 a3 .. ..', 'b2 .. .. .. ..', 'a2 .. .. a3 ..', '.. .. .. .. ..'],
    target: null,
  },
];

/** The learner's turn in a game that looks like the lesson's board. */
export function createLessonState({ board }: Lesson): GameState {
  return {
    ...createGame(2, 1, board.length),
    board: parseBoard(...board),
    // Nobody can be out before their first move, so say that both have had one.
    moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
  };
}
