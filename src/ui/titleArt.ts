import { createElement } from './dom';

const NAME = 'Chain Reaction 3D';
/** From the first line to the last, in seconds. */
const WRITING_SECONDS = 1.5;
/** Every line starts before the last one is done, so that it looks like one movement. */
const OVERLAP = 2.4;
const PIXEL_SECONDS = 1.3;

/** A letter as the lines of a pen. Capitals are 100 high, and the baseline is at 100. */
interface Letter {
  width: number;
  lines: readonly string[];
  /** The dot is a ball, which drops in once everything is written. */
  hasBall?: boolean;
}

const ARCH = 'M0 62a26 26 0 0 1 52 0V100';
const LETTERS: Record<string, Letter> = {
  C: { width: 84, lines: ['M85 15A50 50 0 1 0 85 85'] },
  h: { width: 52, lines: ['M0 0V100', ARCH] },
  a: { width: 64, lines: ['M64 68A32 32 0 1 0 64 68.1', 'M64 36V100'] },
  i: { width: 0, lines: ['M0 36V100'], hasBall: true },
  n: { width: 52, lines: ['M0 36V100', ARCH] },
  R: { width: 60, lines: ['M0 100V0H31A27 27 0 0 1 31 54H0', 'M31 54L62 100'] },
  e: { width: 64, lines: ['M0 68H64A32 32 0 1 0 54.6 90.6'] },
  c: { width: 54, lines: ['M54.6 45.4A32 32 0 1 0 54.6 90.6'] },
  t: { width: 36, lines: ['M14 8V80A20 20 0 0 0 34 100', 'M-4 36H34'] },
  o: { width: 64, lines: ['M32 36A32 32 0 1 0 32.1 36'] },
  3: { width: 58, lines: ['M3 0H54L28 40A30 30 0 1 1 1 84'] },
  D: { width: 72, lines: ['M0 0V100H22A50 50 0 0 0 22 0H0'] },
};
const GAP = 23;
const SPACE = 52;
const MARGIN = 16;

/** The same for the pixel art themes, without a dot for every empty pixel on the right. */
const PIXEL_LETTERS: Record<string, string> = {
  C: '.### #...# #.... #.... #.... #...# .###',
  h: '#.... #.... #.## ##..# #...# #...# #...#',
  a: '..... ..... .### ....# .#### #...# .####',
  i: '# . # # # # #',
  n: '..... ..... #.## ##..# #...# #...# #...#',
  R: '#### #...# #...# #### #.# #..# #...#',
  e: '..... ..... .### #...# ##### #.... .###',
  c: '.... .... .### #... #... #... .###',
  t: '.#.. .#.. #### .#.. .#.. .#.. ..##',
  o: '..... ..... .### #...# #...# #...# .###',
  3: '#### ....# ....# .### ....# ....# ####',
  D: '#### #...# #...# #...# #...# #...# ####',
};
const PIXEL_SPACE = 3;

/**
 * The name of the game, which writes itself the first time it is on screen. Pixel art themes have
 * their own drawing, and the style sheet picks between the two.
 */
export class TitleArt {
  readonly element = createElement(`<h1 class="title-art writing" aria-label="${NAME}"></h1>`);

  constructor() {
    this.element.innerHTML = drawLines() + drawPixels();
    this.time();
    // Both drawings have one element that comes last.
    this.element.addEventListener('animationend', ({ target }) => {
      if ((target as Element).classList.contains('last')) this.element.classList.remove('writing');
    });
  }

  /** Has the lines follow each other at the same speed, however long they are. */
  private time() {
    for (const layer of this.element.querySelectorAll('.lines g')) {
      const lines = [...layer.querySelectorAll('path')];
      const lengths = lines.map((line) => line.getTotalLength());
      const pace = WRITING_SECONDS / lengths.reduce((sum, length) => sum + length, 0);
      let start = 0;
      lines.forEach((line, i) => {
        line.style.animationDelay = `${start}s`;
        line.style.animationDuration = `${lengths[i] * pace * OVERLAP}s`;
        start += lengths[i] * pace;
      });
    }
  }
}

function drawLines(): string {
  const lines: { x: number; markup: string }[] = [];
  const balls: string[] = [];
  let x = MARGIN;
  for (const character of NAME) {
    if (character === ' ') {
      x += SPACE - GAP;
      continue;
    }
    const letter = LETTERS[character];
    for (const line of letter.lines) {
      lines.push({ x: x + letter.width / 2, markup: `transform="translate(${x} ${MARGIN})" d="${line}"` });
    }
    if (letter.hasBall) {
      const order = balls.length;
      const delay = WRITING_SECONDS + 0.15 * order;
      balls.push(
        `<circle class="ball-${order} ${order === 1 ? 'last' : ''}" cx="${x}" cy="${MARGIN + 11}" r="11" ` +
          `style="animation-delay: ${delay}s"/>`,
      );
    }
    x += letter.width + GAP;
  }
  const width = x - GAP + MARGIN;
  // Letters go from one colour to the other. A gradient would start again in every letter.
  const paths = lines
    .map(({ x: middle, markup }) => `<path pathLength="1" style="--at: ${Math.round((100 * middle) / width)}%" ${markup}/>`)
    .join('');
  // The lines below are a glow or an outline. They all come first, so that no letter covers another.
  return `
    <svg class="lines" viewBox="0 0 ${width} ${100 + 2 * MARGIN}" aria-hidden="true">
      <g class="under">${paths}</g>
      <g class="over">${paths}</g>
      ${balls.join('')}
    </svg>`;
}

function drawPixels(): string {
  const pixels: { x: number; y: number }[] = [];
  let x = 0;
  for (const character of NAME) {
    if (character === ' ') {
      x += PIXEL_SPACE - 1;
      continue;
    }
    const rows = PIXEL_LETTERS[character].split(' ');
    const width = Math.max(...rows.map((row) => row.length));
    for (let column = 0; column < width; column++) {
      rows.forEach((row, y) => row[column] === '#' && pixels.push({ x: x + column, y }));
    }
    x += width + 1;
  }
  const squares = pixels.map(({ x, y }, i) => {
    const delay = (PIXEL_SECONDS * i) / pixels.length;
    const kind = `row-${y} ${i === pixels.length - 1 ? 'last' : ''}`;
    return `<rect class="${kind}" x="${x}" y="${y}" width="1" height="1" style="animation-delay: ${delay.toFixed(3)}s"/>`;
  });
  return `
    <svg class="squares" viewBox="0 0 ${x} 8" shape-rendering="crispEdges" aria-hidden="true">
      ${squares.join('')}
    </svg>`;
}
