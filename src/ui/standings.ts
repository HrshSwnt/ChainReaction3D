import type { Emote } from '../game/emotes';
import { compareTallies, getLeaders } from '../game/score';
import type { Tally } from '../game/score';
import type { Player } from '../game/types';
import { findHintSeats } from '../match/contest';
import type { Match, SeatScore } from '../match/contest';
import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { EmoteSpot } from './emoteSpot';
import { icon } from './icons/icons';
import { countTo } from './motion';
import { setPlayerLabel } from './playerList';

/** Whether anyone has got anything yet. */
export function hasScores({ scores }: Match): boolean {
  return scores.some(({ room, trophies }) => room.points > 0 || trophies > 0);
}

/** Such as "Rosa wins the series!", or an empty text if nobody got a point. */
export function describeSeriesWinner({ scores, scoring }: Match): string {
  const winners = getLeaders(scores, 'series', scoring);
  if (winners.length === 0) return '';
  return `${listNames(winners)} ${winners.length > 1 ? 'share' : 'wins'} the series!`;
}

/** Such as "Ana, Joe and Rosa". */
export function listNames(people: readonly { name: string }[]): string {
  const names = people.map(({ name }) => name);
  const last = names.pop() ?? '';
  return names.length > 0 ? `${names.join(', ')} and ${last}` : last;
}

function createTrophies(count: number): HTMLElement {
  const element = createElement('<span class="player-badge trophies" role="img"></span>');
  element.innerHTML = `${icon('trophy')}${count > 1 ? count : ''}`;
  element.title = element.ariaLabel = `Series won: ${count}`;
  return element;
}

function createHintBadge(): HTMLElement {
  const element = createElement(`<span class="player-badge" role="img">${icon('hint')}</span>`);
  element.title = element.ariaLabel = 'Gets hints for being behind';
  return element;
}

/**
 * Shows the total and trophies in someone's row of a menu, once there are any. The row needs a
 * place for both.
 */
export function showScore(row: HTMLElement, match: Match, score: SeatScore | undefined) {
  const points = query(row, '.player-score');
  points.hidden = !score || !hasScores(match);
  row.querySelector('.trophies')?.remove();
  if (!score || points.hidden) return;
  points.textContent = String(score.room[match.scoring]);
  points.title = match.scoring === 'wins' ? 'Games won' : 'Points';
  if (score.trophies > 0) query(row, '.player-badges').append(createTrophies(score.trophies));
}

export function findScore({ scores }: Match, seat: number): SeatScore | undefined {
  return scores.find((score) => score.seat === seat);
}

/** Everyone's points, best first: for the last game, the series if there is one, and in total. */
export class Standings {
  readonly element = createElement(`
    <table class="standings">
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col" class="of-game">Game</th>
          <th scope="col" class="of-series">Series</th>
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody></tbody>
    </table>
  `);
  /** What is shown, to tell whether it changes. */
  private shown = '';
  private rows: { score: SeatScore; element: HTMLElement }[] = [];
  /** What the players of the last game say. Kept apart, because updates replace the rows. */
  private readonly emotes = new Map<number, { player: Player; spot: EmoteSpot }>();

  /** Shows what someone says beside their name. */
  showEmote(player: Player, emote: Emote) {
    const spot = this.emotes.get(player.id)?.spot ?? new EmoteSpot();
    this.emotes.set(player.id, { player, spot });
    spot.showEmote(emote);
    this.placeEmotes();
  }

  update(match: Match) {
    const { scores, scoring, series, you, hintLimit } = match;
    // Only worth pointing out if not everyone gets them.
    const hinted = hintLimit === 0 ? null : findHintSeats(match);
    const main = series ? 'series' : 'room';
    const rows = scores
      // Someone who left before the last game is only listed in the menu.
      .filter(({ seat, game }) => seat !== null || game !== null)
      .sort((a, b) => compareTallies(a[main], b[main], scoring));
    // The same rows again would have bubbles pop up again.
    const shown = JSON.stringify([rows, scoring, main, you, hinted]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.element.classList.toggle('without-series', !series);
    const before = this.rows.map(({ score }) => score);
    this.rows = rows.map((score) => {
      const isYou = you !== null && score.seat === you;
      const old = before.find(({ name, seat }) => name === score.name && seat === score.seat);
      const element = createRow(score, old, isYou, (tally) => tally[scoring]);
      const getsHints = !score.isAI && score.seat !== null && hinted?.includes(score.seat);
      if (getsHints) query(element, 'th > div').append(createHintBadge());
      return { score, element };
    });
    query(this.element, 'tbody').replaceChildren(...this.rows.map(({ element }) => element));
    this.placeEmotes();
  }

  private placeEmotes() {
    this.emotes.forEach(({ player, spot }) => {
      // Seats move up when someone leaves after the game, but names stay. On one device, several
      // players can have the same name, and there the seats stay.
      const named = this.rows.filter(({ score }) => score.name === player.name);
      const row = named.find(({ score }) => score.seat === player.id) ?? named[0];
      if (row) query(row.element, 'th > div').append(spot.element);
      else spot.element.remove();
    });
  }
}

/** The points count up from those in `old`, if there are any. */
function createRow(
  score: SeatScore,
  old: SeatScore | undefined,
  isYou: boolean,
  count: (tally: Tally) => number,
) {
  // Names come from other people, so they are only ever inserted as text.
  const row = document.createElement('tr');
  row.classList.toggle('is-you', isYou);
  row.classList.toggle('absent', score.seat === null);
  const name = document.createElement('th');
  name.scope = 'row';
  const line = createElement(
    '<div><span class="player-dot"></span><span class="player-label"></span></div>',
  );
  line.style.setProperty(
    '--player-color',
    score.seat === null ? 'var(--text-secondary)' : playerColor(score.seat),
  );
  setPlayerLabel(query(line, '.player-label'), score.name, isYou ? ' (You)' : score.isAI ? ' (AI)' : '');
  if (score.trophies > 0) line.append(createTrophies(score.trophies));
  name.append(line);
  row.append(
    name,
    createCell('of-game', score.game ? `+${count(score.game)}` : '–'),
    createCountingCell('of-series', count((old ?? score).series), count(score.series)),
    createCountingCell('of-room', count((old ?? score).room), count(score.room)),
  );
  return row;
}

function createCell(kind: string, text: string): HTMLElement {
  const cell = document.createElement('td');
  cell.className = kind;
  cell.textContent = text;
  return cell;
}

function createCountingCell(kind: string, from: number, to: number): HTMLElement {
  const cell = createCell(kind, '');
  countTo(cell, from, to);
  return cell;
}
