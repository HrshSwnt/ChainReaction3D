import { playDemo, listPiles } from '../app/demo';
import type { Demo, DemoStep, Flight, Pile } from '../app/demo';
import { getLegalMoves } from '../game/engine';
import { BAR_SIZE, getsHelp } from '../game/party';
import type { GameState, Position } from '../game/types';
import { isClosedIn } from '../game/zones';
import { prefersReducedMotion } from '../reducedMotion';
import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { icon } from './icons/icons';
import { POWER_UP_TEXTS } from './powerUpTexts';

/** How wide a cell is drawn. */
const CELL = 20;
/** Half as wide as a ball. */
const BALL = 3.4;
/** Where the balls of a cell are, by how many there are. */
const PLACES: readonly (readonly [number, number])[][] = [
  [],
  [[0, 0]],
  [[-4, 0], [4, 0]],
  [[0, -4], [-4, 3.2], [4, 3.2]],
  [[-4, -4], [4, -4], [-4, 4], [4, 4]],
];

const START_MS = 900;
const TAP_MS = 550;
const FLY_MS = 380;
const WAVE_PAUSE_MS = 180;
const READ_MS = 800;
const END_MS = 1800;
/** The learner in lessons, and whoever the cards call "you". */
const YOU = 0;

/** A small board seen from above, where a demonstration plays over and over. */
export class MiniBoard {
  readonly element = createElement(`
    <div class="mini-board">
      <svg aria-hidden="true">
        <g class="cells"></g><g class="balls"></g><g class="flying"></g><g class="marks"></g>
      </svg>
      <div class="mini-bar" hidden></div>
    </div>
  `);
  private readonly cells = query(this.element, '.cells');
  private readonly balls = query(this.element, '.balls');
  private readonly flying = query(this.element, '.flying');
  private readonly marks = query(this.element, '.marks');
  private readonly bar = query(this.element, '.mini-bar');
  private readonly start: GameState;
  private readonly steps: readonly DemoStep[];

  constructor(
    demo: Demo,
    private readonly hasTwoTaps = false,
  ) {
    ({ start: this.start, steps: this.steps } = playDemo(demo));
    const size = this.start.board.size * CELL;
    query(this.element, 'svg').setAttribute('viewBox', `-1 -1 ${size + 2} ${size + 2}`);
    this.show(this.start);
  }

  /** Plays until `signal` is aborted. */
  async play(signal: AbortSignal) {
    while (!signal.aborted) {
      this.show(this.start);
      await wait(START_MS, signal);
      let state = this.start;
      for (const step of this.steps) {
        if (signal.aborted) return;
        await this.playStep(state, step, signal);
        ({ state } = step);
      }
      await wait(END_MS, signal);
    }
  }

  private async playStep(before: GameState, step: DemoStep, signal: AbortSignal) {
    if (step.at) {
      this.mark([step.at], 'tapped', before.currentPlayerId);
      await wait(this.hasTwoTaps ? 2 * TAP_MS : TAP_MS, signal);
      if (this.hasTwoTaps) {
        this.mark([step.at], 'tapped again', before.currentPlayerId);
        await wait(TAP_MS / 2, signal);
      }
    }
    this.marks.replaceChildren();
    this.drawBalls(step.placed, before);
    if (step.flights.length > 0) await wait(WAVE_PAUSE_MS, signal);
    for (const flight of step.flights) {
      if (signal.aborted) return;
      await this.fly(flight, before, signal);
    }
    if (signal.aborted) return;
    this.show(step.state);
    await wait(READ_MS, signal);
  }

  private async fly({ before, after, owner, balls, destroyed }: Flight, state: GameState, signal: AbortSignal) {
    // Without what is in the air. Whatever stays behind, such as in a sturdy cell, can be seen already.
    const sources = new Set(balls.map(({ from }) => from.y * state.board.size + from.x));
    const landed = new Map<number, number>();
    for (const { to } of balls) {
      const index = to.y * state.board.size + to.x;
      landed.set(index, (landed.get(index) ?? 0) + 1);
    }
    this.drawBalls(
      before.map((pile, i) => (sources.has(i) ? { ...pile, count: Math.max(0, after[i].count - (landed.get(i) ?? 0)) } : pile)),
      state,
    );
    if (!prefersReducedMotion()) {
      this.flying.innerHTML = balls.map(({ from }) => drawBall(toCenter(from), playerColor(owner))).join('');
      const easing = 'ease-in-out';
      balls.forEach(({ from, to }, i) => {
        const [dx, dy] = [(to.x - from.x) * CELL, (to.y - from.y) * CELL];
        const frames = [{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px)` }];
        this.flying.children[i].animate(frames, { duration: FLY_MS, easing, fill: 'forwards' });
      });
    }
    await wait(FLY_MS, signal);
    this.flying.replaceChildren();
    if (signal.aborted) return;
    this.drawBalls(after, state);
    if (destroyed.length > 0) this.mark(destroyed, 'swallowed', owner);
    await wait(WAVE_PAUSE_MS, signal);
    this.marks.replaceChildren();
  }

  private show(state: GameState) {
    this.drawCells(state);
    this.drawBalls(listPiles(state), state);
    this.marks.replaceChildren();
    const { party, currentPlayerId } = state;
    // Otherwise it would look as if they could go anywhere.
    if (party?.grounded.includes(currentPlayerId)) this.mark(getLegalMoves(state), 'allowed', currentPlayerId);
    this.showBar(state);
  }

  private drawCells({ board, party }: GameState) {
    const shapes = board.grid.positions.map(({ x, y }) => {
      const { special } = board.cells[y][x]!;
      const cell = `<rect class="cell ${special?.kind ?? ''}" x="${x * CELL + 1}" y="${y * CELL + 1}" width="${CELL - 2}" height="${CELL - 2}"/>`;
      if (!special) return cell;
      return `${cell}<text x="${(x + 1) * CELL - 3}" y="${y * CELL + 6}">${special.left}</text>`;
    });
    for (const { x, y, isLocked } of party?.crates ?? []) {
      shapes.push(`<g class="crate${isLocked ? ' locked' : ''}" transform="translate(${x * CELL + 4} ${y * CELL + 4})">
        <rect width="12" height="12" rx="1"/><path d="M0 4h12M6 4v8"/></g>`);
    }
    const zone = party?.zone;
    if (zone) {
      const isClosed = isClosedIn(zone, party.round);
      const [width, height] = [zone.width * CELL, zone.height * CELL];
      shapes.push(`<rect class="zone ${zone.kind}${isClosed ? '' : ' soon'}" x="${zone.x * CELL}" y="${zone.y * CELL}" width="${width}" height="${height}" rx="3"/>`);
    }
    for (const { playerId, ...position } of party?.shields ?? []) {
      const { x, y } = toCenter(position);
      shapes.push(`<circle class="shield" cx="${x}" cy="${y}" r="8.5" style="stroke: ${playerColor(playerId)}"/>`);
    }
    this.cells.innerHTML = shapes.join('');
  }

  private drawBalls(piles: readonly Pile[], { board, party }: GameState) {
    const { positions } = board.grid;
    const zone = party?.zone ?? null;
    const isFrozen = zone?.kind === 'freeze' && isClosedIn(zone, party!.round);
    this.balls.innerHTML = piles
      .map(({ owner, count }, i) => {
        if (owner === null) return '';
        const { x, y } = positions[i];
        const isInside = isFrozen && x >= zone.x && x < zone.x + zone.width && y >= zone.y && y < zone.y + zone.height;
        const center = toCenter({ x, y });
        const color = isInside ? 'var(--text-secondary)' : playerColor(owner);
        const places = PLACES[Math.min(count, PLACES.length - 1)];
        return places.map(([dx, dy]) => drawBall({ x: center.x + dx, y: center.y + dy }, color)).join('');
      })
      .join('');
  }

  private mark(positions: readonly Position[], kind: string, playerId: number) {
    this.marks.innerHTML = positions
      .map(
        ({ x, y }) =>
          `<rect class="${kind}" x="${x * CELL + 0.5}" y="${y * CELL + 0.5}" width="${CELL - 1}" height="${CELL - 1}" rx="3" style="stroke: ${playerColor(playerId)}"/>`,
      )
      .join('');
  }

  /** The learner's power bar, and what it offers or what they have saved. */
  private showBar({ board, party }: GameState) {
    this.bar.hidden = !party;
    if (!party) return;
    const points = Math.min(BAR_SIZE, party.points[YOU]);
    const pips = Array.from({ length: BAR_SIZE }, (_, i) => `<span class="${i < points ? 'filled' : ''}"></span>`);
    const offer = party.offers[YOU];
    const powerUps = (offer ?? party.saved[YOU]).map((powerUp) => icon(POWER_UP_TEXTS[powerUp].icon));
    const choice = offer ? powerUps.join('<small>or</small>') : powerUps.join('');
    const sign = getsHelp(party, board, YOU) ? `<span class="catching-up">${icon('comeback')}</span>` : '';
    this.bar.innerHTML = `${sign}<span class="power-pips">${pips.join('')}</span><span class="mini-saved">${choice}</span>`;
  }
}

const toCenter = ({ x, y }: Position): Position => ({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL });

const drawBall = ({ x, y }: Position, color: string) =>
  `<rect class="ball" x="${x - BALL}" y="${y - BALL}" width="${2 * BALL}" height="${2 * BALL}" style="fill: ${color}"/>`;

/** Ends early if `signal` is aborted. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });
}
