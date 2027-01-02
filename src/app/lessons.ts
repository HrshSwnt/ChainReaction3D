import { createGame } from '../game/engine';
import { getCell } from '../game/board';
import { parseBoard } from '../game/notation';
import type { Action, GameState, PartyState, Position, Special } from '../game/types';

export type Course = 'basics' | 'party';

/** In all of these texts, what is in curly brackets is an icon. */
export interface LessonStep {
  /** What to know and what to do. */
  text: string;
  /**
   * The only thing that can be done, or 'pick' for either power-up on offer. Null lets the
   * learner do anything until they place a ball. On the opponent's turn, it happens by itself.
   */
  action: Action | 'pick' | null;
}

/** A game that is already under way, for lessons and for demonstrations in the help. */
export interface LessonPosition {
  /** Player `a` is the learner, `b` the opponent. */
  board: readonly string[];
  /** Only for Party mode: what differs from the start of a game. */
  party?: Partial<PartyState>;
  specials?: (Position & Special)[];
}

export interface Lesson extends LessonPosition {
  title: string;
  steps: LessonStep[];
  /** Shown once it has been done. */
  done: string;
  /** For lessons that have to be won: shown after any other move. */
  retry?: string;
}

const BASICS: readonly Lesson[] = [
  {
    title: 'Place a ball',
    steps: [
      { text: 'You are cyan. On your turn you place one ball. Tap any cell.', action: null },
    ],
    done: 'That is a whole turn. Then the next player places one.',
    board: ['.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..'],
  },
  {
    title: 'Build up a cell',
    steps: [
      {
        text: 'You can add to empty cells and your own, but not to another player’s. Tap your marked cell.',
        action: { x: 1, y: 2 },
      },
    ],
    done: 'The balls glow and pulse, because one more will make this cell explode.',
    board: ['.. .. .. .. ..', '.. .. .. b1 ..', '.. a2 .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..'],
  },
  {
    title: 'Set off an explosion',
    steps: [
      {
        text: 'A cell explodes when it has as many balls as neighbours. A corner has 2 neighbours, so add a second ball.',
        action: { x: 0, y: 0 },
      },
    ],
    done: 'One ball went to each neighbour. Edges explode at 3 balls, and all other cells at 4.',
    board: ['a1 .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. b1 ..', '.. .. .. .. ..'],
  },
  {
    title: 'Capture cells',
    steps: [
      {
        text: 'Exploding balls take over the cells they land in. Magenta is next to your marked cell, so set it off.',
        action: { x: 2, y: 0 },
      },
    ],
    done: 'Every ball in those cells is yours now.',
    board: ['.. b1 a2 b1 ..', '.. .. b2 .. ..', '.. .. .. .. ..', 'b1 .. .. .. ..', '.. .. .. .. ..'],
  },
  {
    title: 'Start a chain reaction',
    steps: [
      {
        text: 'If a captured cell fills up, it explodes too. Here, one ball is enough to set off the whole row.',
        action: { x: 0, y: 0 },
      },
    ],
    done: 'One move can turn the whole game around, so watch for cells that are about to explode.',
    board: ['a1 b2 b2 .. ..', '.. .. b3 .. ..', '.. .. .. .. ..', '.. .. .. .. b1', '.. .. .. .. ..'],
  },
  {
    title: 'Win the game',
    steps: [
      {
        text: 'A player with no balls left is out, and the last one standing wins. One move here captures everything. Can you find it?',
        action: null,
      },
    ],
    done: 'You won! Now you are ready for a real game.',
    retry: 'Magenta still has balls left. Only one of your glowing cells wins.',
    board: ['b1 b1 a1 .. ..', 'b2 b1 a3 .. ..', 'b2 .. .. .. ..', 'a2 .. .. a3 ..', '.. .. .. .. ..'],
  },
];

/** For people who know the basics. The power-ups come in the order of the help. */
const PARTY: readonly Lesson[] = [
  {
    title: 'Fill your power bar',
    steps: [
      {
        text: 'Reactions on your turn fill your power bar, fastest on an empty board. Yours is half full, so set off your marked cell.',
        action: { x: 0, y: 0 },
      },
      { text: 'Your bar is full! Magenta goes first, then you can choose.', action: { x: 3, y: 3 } },
      {
        text: 'A full bar lets you choose one of two power-ups. Tap the one you like.',
        action: 'pick',
      },
    ],
    done: 'It is saved for later. The bar drains from your third turn in a row without a reaction.',
    board: ['a1 .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. b1 ..', '.. .. .. .. ..'],
    party: { points: [3, 0] },
  },
  {
    title: 'Open a crate',
    steps: [
      {
        text: 'Crates land every 5 rounds, and open a round later. This one is open, so place your ball there.',
        action: { x: 2, y: 2 },
      },
    ],
    done: 'You got a random power-up. You can save two, and a crate is wasted if you have no room.',
    board: ['.. .. .. .. ..', '.. .. .. .. b1', 'a1 .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. ..'],
    party: { crates: [{ x: 2, y: 2, isLocked: false }] },
  },
  {
    title: 'Reach into a closed zone',
    steps: [
      {
        text: 'The striped zone is closed, so nobody can place a ball in it. Reactions still get in, though. Set off your marked cell.',
        action: { x: 2, y: 2 },
      },
    ],
    done: 'You captured a closed cell! Zones close for 3 rounds at a time. If you have no move outside, you miss your turn.',
    board: ['b1 .. .. .. ..', '.. .. .. .. b2', '.. .. a3 b1 ..', '.. .. .. .. ..', '.. .. .. .. ..'],
    party: { zone: { kind: 'closed', x: 3, y: 1, width: 2, height: 3, closesAt: 0, opensAt: 3 } },
  },
  {
    title: 'Get out before a zone clears',
    steps: [
      {
        text: 'The pulsing border is a warning: next round, everything inside vanishes. That is all you have, so get a ball out.',
        action: { x: 3, y: 1 },
      },
      { text: 'Once Magenta has moved, the zone clears…', action: { x: 3, y: 3 } },
    ],
    done: 'With no ball outside, you would be out. For 3 rounds the zone is now a wall, which swallows balls that fly into it.',
    board: ['.. a1 .. .. ..', 'a2 a1 .. .. ..', '.. .. .. .. ..', '.. .. .. b1 ..', '.. .. .. .. ..'],
    party: { zone: { kind: 'clear', x: 0, y: 0, width: 2, height: 3, closesAt: 1, opensAt: 4 } },
  },
  {
    title: 'Win frozen balls',
    steps: [
      {
        text: 'Nobody can touch frozen balls. But Magenta has only one ball outside the zone. Set off your marked cell to take it.',
        action: { x: 4, y: 3 },
      },
    ],
    done: 'That knocked Magenta out, so the frozen balls became yours as well.',
    board: ['.. .. .. .. ..', '.. b3 .. .. ..', 'b2 .. .. .. ..', '.. .. .. b1 a2', '.. .. .. .. ..'],
    party: { zone: { kind: 'freeze', x: 0, y: 0, width: 2, height: 3, closesAt: 0, opensAt: 3 } },
  },
  {
    title: 'Use special cells',
    steps: [
      {
        text: 'Some cells change for a while. The flickering one is unstable, so it explodes at 3 balls instead of 4. Set it off!',
        action: { x: 2, y: 2 },
      },
    ],
    done: 'It still sent out 4 balls, and its number went down. At zero it is normal again. Framed cells are sturdy: they need one ball more, and keep it.',
    board: ['.. .. .. .. ..', '.. .. b2 .. ..', '.. .. a2 b1 ..', '.. .. .. .. ..', 'b1 .. .. .. ..'],
    party: {},
    specials: [
      { x: 2, y: 2, kind: 'unstable', left: 3 },
      { x: 0, y: 1, kind: 'sturdy', left: 3 },
    ],
  },
  {
    title: 'Break a block',
    steps: [
      {
        text: 'Nobody can place a ball on a block, and it swallows the ones that fly into it. This one is about to break. Set off your marked cell.',
        action: { x: 2, y: 2 },
      },
    ],
    done: 'The block broke, so that cell is free again. Until then, blocks are good cover.',
    board: ['.. .. .. .. ..', '.. .. .. .. b2', '.. .. a3 .. ..', '.. b1 .. .. ..', '.. .. .. .. ..'],
    party: {},
    specials: [
      { x: 3, y: 2, kind: 'block', left: 1 },
      { x: 1, y: 1, kind: 'block', left: 3 },
    ],
  },
  {
    title: '{double} Double',
    steps: [
      {
        text: 'You can use one power-up per turn, before your ball. Double is an extra ball. Tap Double, then the marked cell.',
        action: { use: 'double', at: { x: 2, y: 0 } },
      },
      {
        text: 'It is still your turn. Now place your normal ball in the same cell.',
        action: { x: 2, y: 0 },
      },
    ],
    done: 'Two balls in one turn set off a cell before Magenta could do anything about it.',
    board: ['.. b1 a1 b1 ..', '.. .. b2 .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. b1'],
    party: { saved: [['double'], []] },
  },
  {
    title: '{fuse} Fuse',
    steps: [
      {
        text: 'Fuse blows up one of your cells, however few balls it has. Tap Fuse, then the marked cell.',
        action: { use: 'fuse', at: { x: 2, y: 2 } },
      },
    ],
    done: 'One ball became a whole explosion. Reactions from power-ups do not fill your bar, though.',
    board: ['.. .. .. .. ..', '.. .. b2 .. ..', '.. b1 a1 b1 ..', '.. .. .. .. ..', 'b1 .. .. .. ..'],
    party: { saved: [['fuse'], []] },
  },
  {
    title: '{steal} Steal',
    steps: [
      {
        text: 'Steal takes an opponent’s cell next to one of yours, balls and all. Tap Steal, then the marked cell.',
        action: { use: 'steal', at: { x: 2, y: 2 } },
      },
      { text: 'Those 3 balls are yours, and about to explode. Set them off!', action: { x: 2, y: 2 } },
    ],
    done: 'Magenta built that cell up, and you got the explosion.',
    board: ['.. .. .. .. ..', '.. .. b1 .. ..', '.. a1 b3 b2 ..', '.. .. .. .. ..', '.. .. .. .. b1'],
    party: { saved: [['steal'], []] },
  },
  {
    title: '{shield} Shield',
    steps: [
      {
        text: 'Magenta’s corner is about to explode into your cell. Tap Shield, then the marked cell.',
        action: { use: 'shield', at: { x: 1, y: 0 } },
      },
      { text: 'Now place your ball in the marked cell.', action: { x: 3, y: 3 } },
      { text: 'Watch what happens when Magenta attacks…', action: { x: 0, y: 0 } },
    ],
    done: 'The ball blew up on the shield, and your cell is safe. A shield lasts until your next turn.',
    board: ['b1 a2 .. .. ..', '.. .. .. .. b1', '.. .. .. .. ..', '.. .. .. a1 ..', '.. .. .. .. ..'],
    party: { saved: [['shield'], []] },
  },
  {
    title: '{grounded} Grounded',
    steps: [
      {
        text: 'Magenta is about to take your cell. Tap Grounded, then any of Magenta’s cells, to hold them back for a turn.',
        action: { use: 'grounded', playerId: 1 },
      },
      { text: 'Now place your ball in the marked cell.', action: { x: 1, y: 2 } },
      {
        text: 'Magenta can only choose from the marked cells: no empty ones, and none that would explode…',
        action: { x: 3, y: 1 },
      },
      { text: 'Your turn again. Now you are the one to blow up!', action: { x: 1, y: 2 } },
    ],
    done: 'Use it when someone is about to strike, or to keep them off a crate. A {heldBack} beside a name shows who is held back.',
    board: ['.. .. .. .. ..', '.. b3 .. b1 ..', '.. a2 .. .. ..', '.. .. .. .. b1', '.. .. .. .. ..'],
    party: { saved: [['grounded'], []] },
  },
  {
    title: '{scatter} Scatter',
    steps: [
      {
        text: 'Scatter drops three of your balls on random empty cells. Tap Scatter, then Drop.',
        action: { use: 'scatter' },
      },
    ],
    done: 'You cannot aim it, but it spreads you out, and can even land on a crate.',
    board: ['.. .. .. .. ..', '.. b2 .. .. ..', '.. .. a1 .. ..', '.. .. .. b1 ..', '.. .. .. .. ..'],
    party: { saved: [['scatter'], []] },
  },
  {
    title: '{skip} Skip',
    steps: [
      {
        text: 'Skip makes an opponent miss their next turn. Tap Skip, then any of Magenta’s cells.',
        action: { use: 'skip', playerId: 1 },
      },
      { text: 'Place your ball in the marked cell. It needs one more after that.', action: { x: 2, y: 0 } },
      { text: 'Magenta had to skip, so it is your turn again. Blow it up!', action: { x: 2, y: 0 } },
    ],
    done: 'You had two turns in a row, and Magenta could do nothing about it. Nobody can be made to skip twice in a row.',
    board: ['.. b1 a1 .. ..', '.. .. b2 .. ..', '.. .. .. .. ..', '.. .. .. .. ..', '.. .. .. .. b1'],
    party: { saved: [['skip'], []] },
  },
  {
    title: 'Win with a power-up',
    steps: [
      {
        text: 'Here, the right power-up and then one ball capture everything. Can you find out how?',
        action: null,
      },
    ],
    done: 'You won! Now you are ready for a real Party game.',
    retry: 'Magenta still has balls left. Which cell would capture them all, if only it were yours?',
    board: ['.. .. .. .. ..', '.. .. b1 .. ..', '.. a1 b3 b1 a1', '.. .. b1 .. ..', '.. .. .. .. ..'],
    party: { saved: [['shield', 'steal'], []] },
  },
];

export const COURSES: Record<Course, readonly Lesson[]> = { basics: BASICS, party: PARTY };

/** Where a lesson is, by its title. */
export function findLesson(title: string): { course: Course; index: number } {
  for (const course of ['basics', 'party'] as const) {
    const index = COURSES[course].findIndex((lesson) => lesson.title === title);
    if (index >= 0) return { course, index };
  }
  throw new Error(`No such lesson: ${title}`);
}

/** Lessons should go the same way every time. */
const LESSON_SEED = 1;

/** The learner's turn in a game that looks like the lesson's board. */
export function createLessonState({ board: rows, party, specials = [] }: LessonPosition): GameState {
  const state = createGame(2, 1, rows.length, [], 'square', party ? { seed: LESSON_SEED } : null);
  const board = parseBoard(...rows);
  for (const { x, y, kind, left } of specials) getCell(board, { x, y })!.special = { kind, left };
  return {
    ...state,
    board,
    party: state.party && { ...state.party, ...party },
    // Nobody can be out before their first move, so say that both have had one.
    moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
  };
}
