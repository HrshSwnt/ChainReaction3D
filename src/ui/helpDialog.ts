import type { Course } from '../app/lessons';
import { BAR_SIZE, CRATE_ROUNDS, MAX_SAVED } from '../game/party';
import { POWER_UPS } from '../game/types';
import { SPECIAL_COUNT } from '../game/specialCells';
import { CLOSED_ROUNDS } from '../game/zones';
import { createElement, query } from './dom';
import { withIcons } from './icons/icons';
import { POWER_UP_TEXTS } from './powerUpTexts';

interface Explanation {
  name: string;
  /** What is in curly brackets is an icon. */
  text: string;
  /** What each choice does, when their names do not say enough. */
  choices?: [name: string, text: string][];
  /** Only in the menu for games on one device. */
  isLocal?: boolean;
}

export const OPTIONS: readonly Explanation[] = [
  {
    name: 'Classic and Party',
    text: 'The mode decides whether luck plays a part:',
    choices: [
      ['Classic', 'pure strategy, with no luck involved.'],
      ['Party', 'the same rules, plus power-ups from your power bar and from crates, zones that change part of the board, and special cells.'],
    ],
  },
  {
    name: 'Power Bar',
    text: `In Party games, a reaction on your turn earns 3 of the ${BAR_SIZE} points you need while less than half of the board is taken, and 1 after that. A full bar lets you choose one of two power-ups. From the third turn in a row without a reaction, the bar drains faster and faster.`,
  },
  {
    name: 'Crates',
    text: `In Party games, these land on empty cells every ${CRATE_ROUNDS} rounds and unlock a round later. They give a random power-up to whoever owns the cell, or is first to take it. Without them, power-ups only come from the power bar.`,
  },
  {
    name: 'Zones',
    text: `In Party games, nobody can place a ball in part of the board for ${CLOSED_ROUNDS} rounds between crates. Its border pulses for a round before that. Anyone without a move outside misses their turn. There are three kinds, which mixed zones choose from at random:`,
    choices: [
      ['{closed} Closed', 'reactions still go through, and so does every power-up except Double.'],
      ['{clear} Clear', 'everything inside vanishes, and anyone with no ball outside is out. The zone then swallows balls that fly into it. This happens at most twice per game.'],
      ['{freeze} Freeze', 'balls inside lose their colour and nothing can touch them. Take someone’s last ball outside, and their frozen ones are yours.'],
    ],
  },
  {
    name: 'Special Cells',
    text: `In Party games, some random cells change every ${CRATE_ROUNDS} rounds. The number above each starts at ${SPECIAL_COUNT} and drops with every explosion. At zero, the cell is normal again. Nothing explodes by itself: a cell that is suddenly full enough waits for one more ball.`,
    choices: [
      ['{unstable} Unstable', 'explodes one ball early, but still sends one to every neighbour. The missing ball appears from nowhere.'],
      ['{sturdy} Sturdy', 'needs one more ball to explode, and keeps it afterwards.'],
      ['{block} Block', `nobody can place a ball there. It swallows ${SPECIAL_COUNT} balls before it breaks, and stays until then.`],
    ],
  },
  {
    name: 'Power-ups',
    text: `Save up to ${MAX_SAVED}, and use one per turn before placing your ball. If power-ups are hidden, others only see how many you have.`,
    choices: POWER_UPS.map((powerUp) => {
      const { icon, name, help } = POWER_UP_TEXTS[powerUp];
      return [`{${icon}} ${name}`, help];
    }),
  },
  { name: 'Board Size', text: 'Bigger boards make for longer games. Shapes with gaps have more corners and edges, where cells explode sooner. Fold and Corner wrap the board over a box, and balls fly around its edges.' },
  { name: 'Players', text: 'How many take part, including AI players. Tap a name to change it.', isLocal: true },
  {
    name: 'Turn Order',
    text: 'Tap {order} above the players to move them up or down, or to shuffle them. AI players can go anywhere. After a change, whoever is on top starts the next game. In a room, only the host can do this.',
  },
  {
    name: 'AI Players',
    text: 'How many of the players the computer controls, and how well they play:',
    choices: [
      ['Very easy', 'mostly places balls at random.'],
      ['Easy', 'overlooks most of its good moves.'],
      ['Medium', 'finds the best move for right now.'],
      ['Hard', 'also thinks about what the others could do next.'],
      ['Very hard', 'looks as many turns ahead as it can.'],
    ],
  },
  {
    name: 'Turn Timer',
    text: 'How long each player has to move, and what happens if they run out of time:',
    choices: [
      ['AI moves', 'the AI makes a good move for them.'],
      ['Skip turn', 'they miss the turn. The AI still places their first ball.'],
      ['Next player moves', 'the next player places the ball for them, then has their own turn.'],
    ],
  },
  {
    name: 'Hints',
    text: 'Tap {hint} on your turn to see what a very hard AI player would do, including with power-ups. The hint stays until you have placed your ball, and everyone sees that you used one. You choose how many each player gets per game. Undo does not give any back. If hints are only for players who are behind, whoever trails the leader when a game starts gets them, marked with {hint} in the score. In a series, only its own score counts. Nobody trails in the first game, so there are no hints yet.',
  },
  {
    name: 'Score',
    text: 'You get a point for each player who is out before you, so a win earns the most. With Score: wins, only games won count. Everyone takes turns to go first.',
  },
  {
    name: 'Series',
    text: 'Plays several games back to back, with a short break to look at the score. Whoever gets the most points wins a {trophy}, and there are awards for the longest chain reaction, the most captures and the best comeback. The total carries on. Hold stops the countdown, so that you can change something.',
  },
  {
    name: 'Surprise Boards',
    text: 'In a series, the first game is on the board you choose. After that:',
    choices: [
      ['Same board', 'nothing changes.'],
      ['Any board', 'every game has another shape, and the size varies.'],
      ['Anything', 'some games are also in the other mode.'],
    ],
  },
  {
    name: 'Vote on Games',
    text: 'Before each game in a room, three random games come up, and everyone can vote for 15 seconds. Most votes wins. If that is a tie, or nobody votes, luck decides. The host then has 5 seconds to turn it down and choose something else. Nobody has to vote.',
  },
  {
    name: 'View',
    text: 'During a game, drag the board to turn it. Pinch or scroll to zoom in, then move around with two fingers or the right mouse button. Tap {view} to go back.',
  },
  {
    name: 'Theme',
    text: 'Colours for the board and menus. The full themes also change the font, the icons and how everything is drawn: as pixel art, or like a comic. To switch during a game, pause it or tap {settings}. AMOLED is pure black, which saves power on OLED screens.',
  },
  {
    name: '2D Grid',
    text: 'Shows a plain grid from straight above instead of cubes. Dragging it only moves it, once zoomed in. To switch during a game, pause it or tap {settings}. Fold and Corner always stay in 3D.',
  },
  {
    name: 'Tap to Confirm',
    text: 'Tap a cell once to pick it and again to place the ball, so a slip does not cost a turn.',
  },
  {
    name: 'Engine',
    text: 'What works out the rules and the moves of AI players on this device. All three play exactly alike, and the board is always drawn the same way. You can switch at any time, even during a game or in a room:',
    choices: [
      ['TypeScript', 'what the game was first written in.'],
      ['WASM (C++) and WASM (Rust)', 'the same in two other languages, built to WebAssembly. AI players decide faster.'],
    ],
  },
  { name: 'Sound Effects', text: 'Sounds for moves, explosions and wins.' },
  { name: 'Music', text: 'Calm in menus, and livelier the longer a chain reaction gets.' },
];

/** Explains the options, and leads to the tutorial. */
export class HelpDialog {
  readonly element = createElement(`
    <dialog class="help-dialog" aria-labelledby="help-title">
      <div class="help-content">
        <div class="menu-header">
          <h2 id="help-title">Help</h2>
          <button type="button" class="link-btn close-btn">Close</button>
        </div>
        <div class="learn-actions">
          <button type="button" class="secondary-btn" data-course="basics">Learn to Play</button>
          <button type="button" class="secondary-btn" data-course="party">Learn Party</button>
        </div>
        <dl></dl>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly learnActions = query(this.element, '.learn-actions');

  constructor(onLearn: (course: Course) => void) {
    query(this.element, 'dl').append(...OPTIONS.map(createExplanation));
    query(this.element, '.close-btn').addEventListener('click', () => this.close());
    for (const button of this.learnActions.querySelectorAll('button')) {
      button.addEventListener('click', () => onLearn(button.dataset.course as Course));
    }
    // The dialog's content fills it, so only the backdrop leads to a click on itself.
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.close();
    });
  }

  /** In an online room, this leaves out what only applies to one device. */
  open({ inRoom }: { inRoom: boolean }) {
    this.learnActions.hidden = inRoom;
    this.element
      .querySelectorAll<HTMLElement>('.local-option')
      .forEach((option) => (option.hidden = inRoom));
    this.element.showModal();
    this.element.scrollTop = 0;
  }

  close() {
    this.element.close();
  }
}

function createExplanation({ name, text, choices, isLocal }: Explanation): HTMLElement {
  const list = choices?.map(([choice, effect]) => `<li><b>${choice}:</b> ${effect}</li>`).join('');
  const details = `${text}${list ? `<ul>${list}</ul>` : ''}`;
  return createElement(`
    <div class="${isLocal ? 'local-option' : ''}">
      <dt>${name}</dt>
      <dd>${withIcons(details)}</dd>
    </div>
  `);
}
