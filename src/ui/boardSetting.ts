import { BOARD_SIZES } from '../app/settings';
import { BOARD_SHAPES, hasCell } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import { ChoiceGroup } from './choiceGroup';
import { createElement, query } from './dom';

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
};

const formatSize = (size: number) => `${size}×${size}`;

/** The board's size, with its shape on the same line as the label to save height. */
export class BoardSetting {
  readonly element: HTMLElement;
  private readonly size: ChoiceGroup;
  private readonly shapeRow = createElement(`
    <span class="board-shape">
      <svg aria-hidden="true"><path /></svg>
      <select aria-label="Board Shape"></select>
    </span>
  `);
  private readonly shape = query<HTMLSelectElement>(this.shapeRow, 'select');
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
    );
    this.element = this.size.element;
    query(this.element, '.setting-label').append(this.shapeRow);
    this.shape.append(...BOARD_SHAPES.map((shape) => new Option(SHAPE_LABELS[shape], shape)));
    this.shape.addEventListener('change', () =>
      change({ boardShape: this.shape.value as BoardShape }),
    );
  }

  update({ boardSize, boardShape }: BoardOptions) {
    this.options = { boardSize, boardShape };
    this.size.update(boardSize);
    this.shape.value = boardShape;
    query(this.shapeRow, 'svg').setAttribute('viewBox', `0 0 ${boardSize} ${boardSize}`);
    query(this.shapeRow, 'path').setAttribute('d', drawCells(boardSize, boardShape));
  }
}

export function describeBoard({ boardSize, boardShape }: BoardOptions): string {
  const size = formatSize(boardSize);
  return boardShape === 'square' ? `${size} board` : `${size} ${SHAPE_LABELS[boardShape]} board`;
}

/** An outline of every cell, as an SVG path with cells one unit apart. */
function drawCells(size: number, shape: BoardShape): string {
  const cells = Array.from({ length: size * size }, (_, i) => ({
    x: i % size,
    y: Math.floor(i / size),
  }));
  return cells
    .filter((position) => hasCell(shape, size, position))
    .map(({ x, y }) => `M${x + 0.1} ${y + 0.1}h.8v.8h-.8z`)
    .join('');
}
