import { BAR_SIZE, CATCH_UP_ROUND, CRATE_ROUNDS } from '../game/party';
import { SPECIAL_COUNT } from '../game/specialCells';
import type { Action, PowerUp } from '../game/types';
import { CLOSED_ROUNDS } from '../game/zones';
import { CONFIRM_MS, VOTE_MS } from '../match/vote';
import type { Demo } from './demo';
import type { IconName } from '../ui/icons/icons';
import { COURSES } from './lessons';

/** The cards that question marks beside options open. */
export const OPTION_CARDS = [
  'players', 'order', 'board', 'ai', 'timer', 'hints', 'votes',
  'mode', 'stack', 'secret', 'catchUp', 'crates', 'zones', 'specials',
  'flat', 'confirm', 'engine',
] as const;
export type OptionCard = (typeof OPTION_CARDS)[number];

/** Someone or something in a list, drawn like the names in the menu. */
export interface Row {
  /** Whose colour it has. */
  player?: number;
  text: string;
  /** At the end of the line. */
  note?: string;
  isMarked?: boolean;
  isOut?: boolean;
}

/** What is above the text of a card. In all texts, what is in curly brackets is an icon. */
export type Picture =
  /** A small board where something happens. `turning` shows it from all sides. */
  | { kind: 'board'; demo: Demo; look?: 'flat' | 'turning' | 'themes' | 'twoTaps' }
  /** Lists that take turns, each with an optional heading. */
  | { kind: 'rows'; frames: { heading?: string; rows: Row[] }[] }
  /** One board shape after another. */
  | { kind: 'shapes' };

export interface HelpCard {
  id: string;
  title: string;
  /** At most 35 words, about one thing. */
  text: string;
  picture: Picture;
  /** The title of the lesson that teaches it. */
  lesson?: string;
  /** Only for games on one device. */
  isLocal?: boolean;
}

export interface HelpTopic {
  title: string;
  icon: IconName;
  cards: readonly HelpCard[];
}

/** What a lesson does, for a card about the same thing. */
function showLesson(title: string): Demo {
  const { board, party, specials, steps } = [...COURSES.basics, ...COURSES.party].find(
    (lesson) => lesson.title === title,
  )!;
  return { board, party, specials, actions: steps.map(({ action }) => action as Action) };
}

const play = (demo: Demo): Picture => ({ kind: 'board', demo });
const at = (x: number, y: number) => ({ x, y });

/** A card about a power-up, which has a lesson of its own. */
function describePowerUp(id: PowerUp, name: string, text: string): HelpCard {
  const lesson = `{${id}} ${name}`;
  return { id, title: lesson, text, picture: play(showLesson(lesson)), lesson };
}

const CHAIN = showLesson('Start a chain reaction');

const GAME: HelpTopic = {
  title: 'The Game',
  icon: 'chain',
  cards: [
    {
      id: 'turn',
      title: 'Your Turn',
      text: 'On your turn, you place one ball: in an empty cell, or in one you already own. You cannot add to someone else’s.',
      picture: play({
        board: ['.. .. .. ..', '.. a1 .. ..', '.. .. b1 ..', '.. .. .. ..'],
        actions: [at(1, 1), at(2, 2), at(3, 1), at(0, 3)],
      }),
      lesson: 'Place a ball',
    },
    {
      id: 'explosion',
      title: 'Explosions',
      text: 'A cell explodes when it has as many balls as neighbours: 2 in a corner, 3 at an edge, and 4 anywhere else. One ball flies to each neighbour.',
      picture: play({
        board: ['a1 .. .. .. ..', '.. .. .. a3 ..', '.. .. .. .. ..', '.. .. .. .. ..', 'b1 .. a2 .. ..'],
        actions: [at(0, 0), at(0, 3), at(2, 4), at(0, 3), at(3, 1)],
      }),
      lesson: 'Set off an explosion',
    },
    {
      id: 'chain',
      title: 'Chain Reactions',
      text: 'Cells that are hit become yours, with every ball in them. If that fills them up, they explode as well, and so on.',
      picture: play(CHAIN),
      lesson: 'Start a chain reaction',
    },
    {
      id: 'win',
      title: 'Winning',
      text: 'Once your last ball is gone, you are out. Whoever is left at the end wins.',
      picture: play({
        board: ['a1 b2 .. ..', 'b1 .. .. ..', '.. .. .. ..', '.. .. .. a1'],
        actions: [at(0, 0)],
      }),
      lesson: 'Win the game',
    },
    {
      id: 'mode',
      title: 'Classic and Party',
      text: '<b>Classic</b> is pure strategy, with no luck involved. <b>Party</b> has the same rules, plus power-ups, crates, zones that change part of the board, and special cells.',
      picture: play({
        board: ['.. .. .. b1 ..', '.. a2 .. .. ..', '.. .. .. .. ..', '.. .. .. .. b1', 'a1 .. .. .. ..'],
        party: {
          crates: [{ x: 1, y: 3, isLocked: false }],
          zone: { kind: 'closed', x: 3, y: 1, width: 2, height: 3, closesAt: 0, opensAt: 3 },
        },
        specials: [
          { x: 2, y: 0, kind: 'block', left: 3 },
          { x: 1, y: 1, kind: 'unstable', left: 2 },
        ],
        actions: [at(1, 3), at(3, 0), at(1, 1)],
      }),
    },
    {
      id: 'board',
      title: 'Boards',
      text: 'Bigger boards make for longer games. Shapes with gaps have more corners and edges, where cells explode sooner. Fold and Corner wrap the board over a box.',
      picture: { kind: 'shapes' },
    },
    {
      id: 'view',
      title: 'Turning the View',
      text: 'During a game, drag the board to turn it. Pinch or scroll to zoom in, and move around with two fingers or the right mouse button. Tap {view} to go back.',
      picture: { kind: 'board', demo: CHAIN, look: 'turning' },
    },
  ],
};

const PLAYERS: HelpTopic = {
  title: 'Players and Turns',
  icon: 'players',
  cards: [
    {
      id: 'players',
      title: 'Players',
      text: 'Two to six can play, and any of them can be AI players. Tap a name to change it.',
      picture: {
        kind: 'rows',
        frames: [
          { rows: [{ player: 0, text: 'Ada' }, { player: 1, text: 'Joe' }] },
          { rows: [{ player: 0, text: 'Ada' }, { player: 1, text: 'Joe' }, { player: 2, text: 'Zoe', note: 'AI' }] },
          {
            rows: [
              { player: 0, text: 'Ada' },
              { player: 1, text: 'Joe' },
              { player: 2, text: 'Zoe', note: 'AI' },
              { player: 3, text: 'Leo', note: 'AI' },
            ],
          },
        ],
      },
      isLocal: true,
    },
    {
      id: 'order',
      title: 'Turn Order',
      text: 'Tap {order} to move players up or down, or to shuffle them. Whoever is on top then starts the next game. In a room, only the host can do this.',
      picture: {
        kind: 'rows',
        frames: [
          { rows: [{ text: 'Ada', note: 'starts' }, { text: 'Joe' }, { text: 'Zoe', note: '{up}', isMarked: true }] },
          { rows: [{ text: 'Ada', note: 'starts' }, { text: 'Zoe', note: '{up}', isMarked: true }, { text: 'Joe' }] },
          { rows: [{ text: 'Zoe', note: 'starts', isMarked: true }, { text: 'Ada' }, { text: 'Joe' }] },
        ],
      },
    },
    {
      id: 'ai',
      title: 'AI Players',
      text: '<b>Easy</b> levels overlook many good moves. <b>Medium</b> finds the best move for now. <b>Hard</b> and <b>very hard</b> look ahead. A <b>grandmaster</b> plays on in its head thousands of times, but needs WASM.',
      picture: play({
        board: ['.. a2 b2 ..', '.. .. a3 ..', '.. .. b1 ..', 'a1 .. .. ..'],
        actions: [at(0, 3), at(2, 0)],
      }),
    },
    {
      id: 'timer',
      title: 'Turn Timer',
      text: 'When someone runs out of time, the <b>next player</b> places their ball, they <b>skip</b> the turn, or the <b>AI moves</b> for them. Nobody skips their first ball, so the AI places it.',
      picture: {
        kind: 'rows',
        frames: [
          ...['3', '2', '1', '0'].map((note) => ({
            rows: [{ player: 0, text: 'Ada', note, isMarked: true }, { player: 1, text: 'Joe' }],
          })),
          { rows: [{ player: 0, text: 'Ada', note: 'AI moves', isMarked: true }, { player: 1, text: 'Joe' }] },
          { rows: [{ player: 0, text: 'Ada' }, { player: 1, text: 'Joe', note: '30', isMarked: true }] },
        ],
      },
    },
    {
      id: 'hints',
      title: 'Hints',
      text: 'Tap {hint} to see what a very hard AI player would do. You choose how many each player gets per game. Everyone sees who used one, and undo gives none back.',
      picture: play({
        board: ['.. .. b2 a1', '.. .. .. b1', '.. .. .. ..', 'a1 b1 .. ..'],
        actions: ['hint', at(3, 0)],
      }),
    },
    {
      id: 'hintsFor',
      title: 'Hints for Those Behind',
      text: 'Hints can be only for players who trail the leader when a game starts, marked with {hint}. In a series, only its own score counts. Nobody trails in the first game.',
      picture: {
        kind: 'rows',
        frames: [
          { heading: 'Game 1', rows: [{ player: 0, text: 'Ada', note: '0' }, { player: 1, text: 'Joe', note: '0' }] },
          { heading: 'Game 2', rows: [{ player: 0, text: 'Ada', note: '1' }, { player: 1, text: 'Joe', note: '{hint} 0', isMarked: true }] },
        ],
      },
    },
  ],
};

const POWER_UPS: HelpTopic = {
  title: 'Power-ups',
  icon: 'party',
  cards: [
    {
      id: 'bar',
      title: 'Power Bar',
      text: `In Party games, reactions on your turn fill your bar. They earn 3 of the ${BAR_SIZE} points while less than half of the board is taken, and 1 after that.`,
      picture: play({
        board: ['a1 .. .. ..', '.. .. .. ..', '.. .. .. b1', '.. .. .. a1'],
        party: {},
        actions: [at(0, 0), at(2, 2), at(3, 3)],
      }),
      lesson: 'Fill your power bar',
    },
    {
      id: 'drain',
      title: 'Losing Points',
      text: 'From your third turn in a row without a reaction, your bar drains faster and faster. Once it is full, it stays full.',
      picture: play({
        board: ['a1 .. .. ..', '.. .. .. ..', '.. .. .. b1', '.. .. .. ..'],
        party: { points: [5, 0], quietTurns: [2, 0] },
        actions: [at(1, 1), at(2, 2), at(1, 1), at(2, 3), at(2, 1)],
      }),
    },
    {
      id: 'offer',
      title: 'A Full Bar',
      text: 'A full bar offers two power-ups. Choose one on your turn, before you place your ball.',
      picture: play({
        board: ['.. .. .. ..', '.. a1 b2 ..', '.. .. .. ..', '.. .. .. b1'],
        party: { points: [6, 0], offers: [['steal', 'shield'], null] },
        actions: [{ pick: 'steal' }, { use: 'steal', at: at(2, 1) }, at(2, 1)],
      }),
      lesson: 'Fill your power bar',
    },
    {
      id: 'crates',
      title: 'Crates',
      text: `Crates land on empty cells every ${CRATE_ROUNDS} rounds, and open a round later. Whoever owns the cell by then, or is first to take it, gets a random power-up.`,
      picture: play({
        board: ['.. .. .. ..', 'a1 .. .. ..', '.. .. .. b1', '.. .. .. ..'],
        party: { crates: [{ x: 1, y: 2, isLocked: true }] },
        actions: [at(0, 1), at(3, 2), at(1, 2)],
      }),
      lesson: 'Open a crate',
    },
    describePowerUp('double', 'Double', 'Place an extra ball, which can set off a cell that needed two more.'),
    describePowerUp('fuse', 'Fuse', 'Blow up one of your cells, however few balls it has.'),
    describePowerUp('steal', 'Steal', 'Take an opponent’s cell next to one of yours, with all its balls.'),
    describePowerUp('shield', 'Shield', 'Until your next turn, balls from opponents blow up when they reach one of your cells.'),
    describePowerUp('grounded', 'Grounded', 'On their next turn, an opponent can only add to their own cells, and cannot set anything off.'),
    describePowerUp('scatter', 'Scatter', 'Three of your balls land on random empty cells.'),
    describePowerUp('skip', 'Skip', 'An opponent misses their next turn. Nobody can be made to skip twice in a row.'),
    {
      id: 'stack',
      title: 'Saving and Using',
      text: 'The Party options set how many power-ups you can save, and use per turn. If you can save 0, what you get is for your next turn only.',
      picture: play({
        board: ['.. .. b1 ..', '.. a1 b3 ..', '.. .. .. ..', 'b1 .. .. ..'],
        party: { stackSize: 3, usesPerTurn: 2, saved: [['steal', 'fuse'], []] },
        actions: [{ use: 'steal', at: at(2, 1) }, { use: 'fuse', at: at(2, 1) }, at(1, 3)],
      }),
    },
    {
      id: 'secret',
      title: 'Secret Power-ups',
      text: 'With Keep secret, others only see how many power-ups you have, but not which ones.',
      picture: {
        kind: 'rows',
        frames: [
          { heading: 'What you see', rows: [{ player: 0, text: 'You', note: '{shield} {fuse}' }, { player: 1, text: 'Joe', note: '{secret}' }] },
          { heading: 'What Joe sees', rows: [{ player: 0, text: 'You', note: '{secret} {secret}' }, { player: 1, text: 'Joe', note: '{steal}' }] },
        ],
      },
    },
    {
      id: 'catchUp',
      title: 'Rubber-Banding',
      text: `From round ${CATCH_UP_ROUND} on, {comeback} marks anyone with at most half of the leader’s balls. Their bar fills faster and never drains, and only offers Fuse, Double or Steal.`,
      picture: play({
        board: ['a1 .. .. ..', '.. .. .. b1', '.. .. b2 b2', '.. .. b1 b1'],
        party: { hasCatchUp: true, round: CATCH_UP_ROUND },
        actions: [at(1, 1), at(3, 1), at(0, 0)],
      }),
    },
    {
      id: 'trailing',
      title: 'Helping in a Series',
      text: 'Once someone is last in the score of a series, rubber-banding only helps them: their reactions count twice, all game long.',
      picture: {
        kind: 'rows',
        frames: [
          { heading: 'Game 1 of 3', rows: [{ player: 0, text: 'Ada', note: '0' }, { player: 1, text: 'Joe', note: '0' }] },
          { heading: 'Game 2 of 3', rows: [{ player: 0, text: 'Ada', note: '1' }, { player: 1, text: 'Joe', note: '{comeback} 0', isMarked: true }] },
        ],
      },
    },
  ],
};

const SPECIAL_CELLS: HelpTopic = {
  title: 'Zones and Special Cells',
  icon: 'closed',
  cards: [
    {
      id: 'zones',
      title: 'Zones',
      text: `In Party games, part of the board closes for ${CLOSED_ROUNDS} rounds. Its border pulses for a round before. Nobody can place a ball inside, and anyone without a move misses their turn.`,
      picture: play({
        board: ['.. .. .. ..', '.. a1 .. ..', '.. .. .. b1', '.. .. .. ..'],
        party: { zone: { kind: 'closed', x: 2, y: 0, width: 2, height: 2, closesAt: 1, opensAt: 4 } },
        actions: [at(1, 1), at(3, 2), at(0, 2), at(2, 3), at(0, 0), at(3, 3), at(1, 3), at(2, 2)],
      }),
    },
    {
      id: 'closed',
      title: '{closed} Closed Zones',
      text: 'Reactions still go through a closed zone, and so does every power-up except Double.',
      picture: play(showLesson('Reach into a closed zone')),
      lesson: 'Reach into a closed zone',
    },
    {
      id: 'clear',
      title: '{clear} Clear Zones',
      text: 'Everything inside vanishes, and anyone with no ball outside is out. The zone then swallows balls that fly into it. This happens at most twice per game.',
      picture: play(showLesson('Get out before a zone clears')),
      lesson: 'Get out before a zone clears',
    },
    {
      id: 'freeze',
      title: '{freeze} Freeze Zones',
      text: 'Balls inside lose their colour, and nothing can touch them. Take someone’s last ball outside, and their frozen ones are yours.',
      picture: play(showLesson('Win frozen balls')),
      lesson: 'Win frozen balls',
    },
    {
      id: 'specials',
      title: 'Special Cells',
      text: `In Party games, some random cells change every ${CRATE_ROUNDS} rounds. The number on each starts at ${SPECIAL_COUNT} and drops with every explosion. At zero, the cell is normal again.`,
      picture: play({
        board: ['.. .. .. ..', '.. a2 .. ..', '.. .. .. ..', 'b1 .. .. ..'],
        party: {},
        specials: [
          { x: 1, y: 1, kind: 'unstable', left: 1 },
          { x: 3, y: 0, kind: 'sturdy', left: 3 },
          { x: 3, y: 2, kind: 'block', left: 2 },
        ],
        actions: [at(1, 1)],
      }),
    },
    {
      id: 'unstable',
      title: '{unstable} Unstable Cells',
      text: 'These explode one ball early, but still send one to every neighbour. A cell that is suddenly full enough waits for one more ball.',
      picture: play({
        board: ['.. .. .. ..', '.. a2 .. ..', '.. .. b1 ..', '.. .. .. ..'],
        party: {},
        specials: [{ x: 1, y: 1, kind: 'unstable', left: 3 }],
        actions: [at(1, 1)],
      }),
      lesson: 'Use special cells',
    },
    {
      id: 'sturdy',
      title: '{sturdy} Sturdy Cells',
      text: 'These need one more ball to explode, and keep it afterwards.',
      picture: play({
        board: ['.. .. .. ..', '.. a3 .. ..', '.. .. b1 ..', '.. .. .. ..'],
        party: {},
        specials: [{ x: 1, y: 1, kind: 'sturdy', left: 3 }],
        actions: [at(1, 1), at(2, 2), at(1, 1)],
      }),
      lesson: 'Use special cells',
    },
    {
      id: 'block',
      title: '{block} Blocks',
      text: `Nobody can place a ball on a block. It swallows ${SPECIAL_COUNT} balls before it breaks, and stays until then.`,
      picture: play(showLesson('Break a block')),
      lesson: 'Break a block',
    },
  ],
};

const SCORES: HelpTopic = {
  title: 'Scores, Series and Votes',
  icon: 'trophy',
  cards: [
    {
      id: 'score',
      title: 'Points',
      text: 'You get a point for each player who is out before you, so a win earns the most. With <b>Score: wins</b>, only games won count. Everyone takes turns to go first.',
      picture: {
        kind: 'rows',
        frames: [
          { rows: [{ player: 0, text: 'Ada' }, { player: 1, text: 'Joe' }, { player: 2, text: 'Zoe' }] },
          { rows: [{ player: 0, text: 'Ada' }, { player: 1, text: 'Joe', note: '+0', isOut: true }, { player: 2, text: 'Zoe' }] },
          {
            rows: [
              { player: 0, text: 'Ada', note: '+2', isMarked: true },
              { player: 1, text: 'Joe', note: '+0', isOut: true },
              { player: 2, text: 'Zoe', note: '+1', isOut: true },
            ],
          },
        ],
      },
    },
    {
      id: 'series',
      title: 'Series',
      text: 'Play several games back to back. Whoever gets the most points wins a {trophy}. Tap <b>Hold</b> during a break to stop the countdown and change something.',
      picture: {
        kind: 'rows',
        frames: [
          { heading: 'After game 1 of 3', rows: [{ player: 0, text: 'Ada', note: '1' }, { player: 1, text: 'Joe', note: '0' }] },
          { heading: 'After game 2 of 3', rows: [{ player: 0, text: 'Ada', note: '1' }, { player: 1, text: 'Joe', note: '1' }] },
          { heading: 'After game 3 of 3', rows: [{ player: 0, text: 'Ada', note: '1' }, { player: 1, text: 'Joe', note: '{trophy} 2', isMarked: true }] },
        ],
      },
    },
    {
      id: 'awards',
      title: 'Awards',
      text: 'After a series, there are awards for the longest chain reaction, the most captures and the best comeback.',
      picture: {
        kind: 'rows',
        frames: [
          {
            rows: [
              { text: '{chain} Longest chain', note: 'Ada' },
              { text: '{captures} Most captures', note: 'Ada' },
              { text: '{comeback} Best comeback', note: 'Joe' },
            ],
          },
        ],
      },
    },
    {
      id: 'surprise',
      title: 'Surprise Boards',
      text: 'Later games of a series can be on another board. <b>Any board</b> changes the shape and size, and <b>Anything</b> sometimes the mode as well.',
      picture: { kind: 'shapes' },
    },
    {
      id: 'votes',
      title: 'Voting',
      text: `In a room, three random games come up, and everyone has ${VOTE_MS / 1000} seconds to vote. Luck decides a tie. The host then has ${CONFIRM_MS / 1000} seconds to turn it down.`,
      picture: {
        kind: 'rows',
        frames: [
          { heading: 'Vote now', rows: [{ text: '7×7 Ring' }, { text: '9×9 Square' }, { text: '5×5 Fold' }] },
          { heading: 'Vote now', rows: [{ text: '7×7 Ring', note: '1' }, { text: '9×9 Square' }, { text: '5×5 Fold', note: '1' }] },
          { heading: 'The votes are in', rows: [{ text: '7×7 Ring', note: '{vote} 2', isMarked: true }, { text: '9×9 Square' }, { text: '5×5 Fold', note: '1' }] },
        ],
      },
    },
  ],
};

const LOOKS: HelpTopic = {
  title: 'Look and Sound',
  icon: 'settings',
  cards: [
    {
      id: 'theme',
      title: 'Themes',
      text: 'Choose colours in the settings. The full themes also change the font, the icons and how everything is drawn. AMOLED is pure black, which saves power on OLED screens.',
      picture: { kind: 'board', demo: CHAIN, look: 'themes' },
    },
    {
      id: 'flat',
      title: '2D Grid',
      text: 'This shows a plain grid from straight above instead of cubes. Dragging then only moves it, once zoomed in. Fold and Corner always stay in 3D.',
      picture: { kind: 'board', demo: CHAIN, look: 'flat' },
    },
    {
      id: 'confirm',
      title: 'Tap to Confirm',
      text: 'Tap a cell once to pick it, and again to place the ball. So a slip does not cost a turn.',
      picture: {
        kind: 'board',
        demo: { board: ['.. .. .. ..', '.. a1 .. ..', '.. .. b1 ..', '.. .. .. ..'], actions: [at(1, 1)] },
        look: 'twoTaps',
      },
    },
    {
      id: 'sound',
      title: 'Sound and Music',
      text: 'Sound effects are for moves, explosions and wins. The music is calm in menus, and gets livelier the longer a chain reaction goes on.',
      picture: play(CHAIN),
    },
    {
      id: 'engine',
      title: 'Engine',
      text: 'The rules and AI players can run in TypeScript, or as WebAssembly from C++ or Rust. All three play alike, but AI players decide faster in the last two.',
      picture: {
        kind: 'rows',
        frames: ['TypeScript', 'C++', 'Rust'].map((name) => ({
          rows: ['TypeScript', 'C++', 'Rust'].map((text) => ({ text, isMarked: text === name })),
        })),
      },
    },
  ],
};

export const HELP_TOPICS: readonly HelpTopic[] = [GAME, PLAYERS, POWER_UPS, SPECIAL_CELLS, SCORES, LOOKS];
