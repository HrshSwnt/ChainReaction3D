import { BOARD_SIZES } from '../app/settings';
import { BOARD_SHAPES, getCube, getSides, hasCell } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import type { Position } from '../game/types';
import { ChoiceGroup } from './choiceGroup';
import { createElement, query } from './dom';
import { pop } from './motion';

export interface BoardOptions {
  boardSize: number;
  boardShape: BoardShape;
}

const SHAPE_LABELS: Record<BoardShape, string> = {
  square: 'Square',
  l: 'L-Shape',
  ring: 'Ring',
  cross: 'Cross',
  diamond: 'Diamond',
  bridge: 'Bridge',
  fold: 'Fold',
  corner: 'Corner',
};

const formatSize = (size: number) => `${size}×${size}`;

/** The board's size, with its shape on the same line as the label to save height. */
export class BoardSetting {
  readonly element: HTMLElement;
  private readonly size: ChoiceGroup;
  private readonly shapeRow = createElement(`
    <span class="label-choice">
      <select aria-label="Board Shape"></select>
    </span>
  `);
  private readonly shape = query<HTMLSelectElement>(this.shapeRow, 'select');
  private readonly picture = createBoardPicture();
  private options: BoardOptions = { boardSize: BOARD_SIZES[0], boardShape: 'square' };

  constructor(onChange: (options: BoardOptions) => void) {
    const change = (options: Partial<BoardOptions>) => {
      this.update({ ...this.options, ...options });
      onChange(this.options);
    };
    this.size = new ChoiceGroup(
      'Board Size',
      BOARD_SIZES,
      (boardSize) => change({ boardSize }),
      formatSize,
      'board',
    );
    this.element = this.size.element;
    query(this.element, '.setting-label').append(this.shapeRow);
    this.shapeRow.prepend(this.picture);
    this.shape.append(...BOARD_SHAPES.map((shape) => new Option(SHAPE_LABELS[shape], shape)));
    this.shape.addEventListener('change', () =>
      change({ boardShape: this.shape.value as BoardShape }),
    );
  }

  update({ boardSize, boardShape }: BoardOptions) {
    const { options } = this;
    if (boardSize !== options.boardSize || boardShape !== options.boardShape) pop(this.picture, 0.5);
    this.options = { boardSize, boardShape };
    this.size.update(boardSize);
    this.shape.value = boardShape;
    drawBoard(this.picture, this.options);
  }
}

export function createBoardPicture(): HTMLElement {
  return createElement('<span class="board-picture"><svg aria-hidden="true"><path /></svg></span>');
}

/** Draws a board on a picture from `createBoardPicture`. */
export function drawBoard(picture: HTMLElement, { boardSize, boardShape }: BoardOptions) {
  const isBent = getSides(boardShape).length > 1;
  const { path, viewBox } = (isBent ? drawCubes : drawCells)(boardSize, boardShape);
  query(picture, 'svg').setAttribute('viewBox', viewBox);
  query(picture, 'path').setAttribute('d', path);
}

/** Such as "7×7 Ring". */
export function nameBoard({ boardSize, boardShape }: BoardOptions): string {
  return `${formatSize(boardSize)} ${SHAPE_LABELS[boardShape]}`;
}

export function describeBoard({ boardSize, boardShape }: BoardOptions): string {
  const size = formatSize(boardSize);
  return boardShape === 'square' ? `${size} board` : `${size} ${SHAPE_LABELS[boardShape]} board`;
}

interface Drawing {
  path: string;
  viewBox: string;
}

/** Draws every cell from above, one unit apart. */
function drawCells(size: number, shape: BoardShape): Drawing {
  const path = listCells(size, shape)
    .map(({ x, y }) => `M${x + 0.1} ${y + 0.1}h.8v.8h-.8z`)
    .join('');
  return { path, viewBox: `0 0 ${size} ${size}` };
}

/** Draws the outside of a bent board, seen from above the corner nearest to us. */
function drawCubes(size: number, shape: BoardShape): Drawing {
  const cubes = listCells(size, shape).map((position) => getCube(shape, size, position));
  const taken = new Set(cubes.map(({ x, y, z }) => `${x},${y},${z}`));
  const points: { x: number; y: number }[] = [];
  const project = (x: number, y: number, z: number) => {
    const point = { x: (x - z) * Math.cos(Math.PI / 6), y: (x + z) / 2 - y };
    points.push(point);
    return `${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  };

  // A little smaller than the cubes, to leave lines between them.
  const [low, high] = [0.1, 0.9];
  const square = [
    [low, low],
    [high, low],
    [high, high],
    [low, high],
  ];
  let path = '';
  for (const { x, y, z } of cubes) {
    const faces = [
      { next: `${x},${y + 1},${z}`, toPoint: (u: number, v: number) => project(x + u, y + 1, z + v) },
      { next: `${x + 1},${y},${z}`, toPoint: (u: number, v: number) => project(x + 1, y + u, z + v) },
      { next: `${x},${y},${z + 1}`, toPoint: (u: number, v: number) => project(x + u, y + v, z + 1) },
    ];
    for (const { next, toPoint } of faces) {
      if (!taken.has(next)) path += `M${square.map(([u, v]) => toPoint(u, v)).join('L')}z`;
    }
  }

  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const width = Math.max(...points.map((point) => point.x)) - left;
  const height = Math.max(...points.map((point) => point.y)) - top;
  return { path, viewBox: [left, top, width, height].map((n) => n.toFixed(2)).join(' ') };
}

function listCells(size: number, shape: BoardShape): Position[] {
  return Array.from({ length: size * size }, (_, i) => ({
    x: i % size,
    y: Math.floor(i / size),
  })).filter((position) => hasCell(shape, size, position));
}
