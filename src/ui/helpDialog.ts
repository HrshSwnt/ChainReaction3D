import { createElement, query } from './dom';

interface Explanation {
  name: string;
  text: string;
  /** What each choice does, when their names do not say enough. */
  choices?: [name: string, text: string][];
  /** Only in the menu for games on one device. */
  isLocal?: boolean;
}

const OPTIONS: readonly Explanation[] = [
  { name: 'Board Size', text: 'Bigger boards make for longer games. Shapes with gaps have more corners and edges, where cells explode sooner. Fold and Corner wrap the board over a box, and balls fly around its edges.' },
  { name: 'Total Players', text: 'How many take part, including AI players.', isLocal: true },
  { name: 'AI Players', text: 'How many of the players the computer controls.' },
  { name: 'Names', text: 'Tap a name to change it.', isLocal: true },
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
    name: 'View',
    text: 'During a game, drag the board to turn it. Pinch or scroll to zoom in, then move around with two fingers or the right mouse button. Tap 🧭 to go back.',
  },
  {
    name: 'Theme',
    text: 'Colours for the board and menus. To switch during a game, tap 🎨. AMOLED is pure black, which saves power on OLED screens.',
  },
  {
    name: '2D Grid',
    text: 'Shows a plain grid from straight above instead of cubes. Dragging it only moves it, once zoomed in. To switch during a game, tap 🎨. Fold and Corner always stay in 3D.',
  },
  {
    name: 'Tap to Confirm',
    text: 'Tap a cell once to pick it and again to place the ball, so a slip does not cost a turn.',
    isLocal: true,
  },
  { name: 'Sound Effects', text: 'Sounds for moves, explosions and wins.', isLocal: true },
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
        <button type="button" class="secondary-btn learn-btn">Learn to Play</button>
        <dl></dl>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly learnButton = query(this.element, '.learn-btn');

  constructor(onLearn: () => void) {
    query(this.element, 'dl').append(...OPTIONS.map(createExplanation));
    query(this.element, '.close-btn').addEventListener('click', () => this.close());
    this.learnButton.addEventListener('click', onLearn);
    // The dialog's content fills it, so only the backdrop leads to a click on itself.
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.close();
    });
  }

  /** In an online room, this covers only the options that the room has. */
  open({ inRoom }: { inRoom: boolean }) {
    this.learnButton.hidden = inRoom;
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
  return createElement(`
    <div class="${isLocal ? 'local-option' : ''}">
      <dt>${name}</dt>
      <dd>${text}${list ? `<ul>${list}</ul>` : ''}</dd>
    </div>
  `);
}
