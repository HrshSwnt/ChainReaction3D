import type { Picture, Row } from '../app/helpCards';
import { BOARD_SHAPES } from '../game/shapes';
import { THEMES, playerColor } from '../theme';
import type { ThemeId } from '../theme';
import { createBoardPicture, drawBoard, nameBoard } from './boardSetting';
import { createElement, query } from './dom';
import { withIcons } from './icons/icons';
import { MiniBoard, wait } from './miniBoard';
import { pop } from './motion';
import { applyTheme } from './pageTheme';

const ROWS_MS = 1500;
const SHAPE_MS = 1300;
const THEME_MS = 2200;
/** One of each style, dark and light. */
const SHOWN_THEMES: readonly ThemeId[] = ['neon', 'arcade', 'comic', 'paper'];

interface Shown {
  element: HTMLElement;
  play(signal: AbortSignal): void;
}

/** Builds what is above the text of a help card. It moves from `play` until the signal is aborted. */
export function createPicture(picture: Picture): Shown {
  if (picture.kind === 'rows') return createRows(picture.frames);
  if (picture.kind === 'shapes') return createShapes();
  const { demo, look } = picture;
  const board = new MiniBoard(demo, look === 'twoTaps');
  if (look) board.element.classList.add(look);
  return {
    element: board.element,
    play(signal) {
      void board.play(signal);
      if (look === 'themes') void repeat(SHOWN_THEMES, THEME_MS, signal, (id) => applyTheme(board.element, THEMES[id]));
    },
  };
}

function createRows(frames: Extract<Picture, { kind: 'rows' }>['frames']): Shown {
  const element = createElement('<div class="help-rows" aria-hidden="true"></div>');
  const show = ({ heading, rows }: (typeof frames)[number]) =>
    element.replaceChildren(
      ...(heading ? [createElement(`<p>${heading}</p>`)] : []),
      ...rows.map(createRow),
    );
  show(frames[0]);
  return { element, play: (signal) => void repeat(frames, ROWS_MS, signal, show) };
}

function createRow({ player, text, note, isMarked, isOut }: Row): HTMLElement {
  const color = player === undefined ? '' : `style="--player-color: ${playerColor(player)}"`;
  const dot = player === undefined ? '' : '<span class="player-dot"></span>';
  return createElement(`
    <div class="help-row${isMarked ? ' marked' : ''}${isOut ? ' out' : ''}" ${color}>
      ${dot}<span>${withIcons(text)}</span><b>${withIcons(note ?? '')}</b>
    </div>
  `);
}

function createShapes(): Shown {
  const element = createElement('<div class="help-shapes" aria-hidden="true"><p></p></div>');
  const picture = createBoardPicture();
  element.prepend(picture);
  const show = (boardShape: (typeof BOARD_SHAPES)[number]) => {
    const board = { boardSize: 7, boardShape };
    drawBoard(picture, board);
    query(element, 'p').textContent = nameBoard(board);
    pop(picture);
  };
  show(BOARD_SHAPES[0]);
  return { element, play: (signal) => void repeat(BOARD_SHAPES, SHAPE_MS, signal, show) };
}

/** Shows one item after another, over and over. */
async function repeat<T>(items: readonly T[], ms: number, signal: AbortSignal, show: (item: T) => void) {
  for (let i = 0; !signal.aborted; i = (i + 1) % items.length) {
    show(items[i]);
    if (items.length === 1) return;
    await wait(ms, signal);
  }
}
