import { compareTallies, getLeaders } from '../game/score';
import type { Tally } from '../game/score';
import type { Lobby, LobbyScore } from '../net/protocol';
import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { setPlayerLabel } from './playerList';

export function isSeriesOn({ series }: Pick<Lobby, 'series'>): boolean {
  return series !== null && series.played < series.length;
}

/** Whether anyone has got anything yet. */
export function hasScores({ scores }: Lobby): boolean {
  return scores.some(({ room, trophies }) => room.points > 0 || trophies > 0);
}

/** Such as "Rosa wins the series!", or an empty text if nobody got a point. */
export function describeSeriesWinner({ scores, scoring }: Lobby): string {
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

export function createTrophies(count: number): HTMLElement {
  const element = createElement('<span class="player-badge" role="img"></span>');
  element.textContent = count > 1 ? `🏆${count}` : '🏆';
  element.title = element.ariaLabel = `Series won: ${count}`;
  return element;
}

/** Everyone's points, best first: for the last game, the series if there is one, and the room. */
export class Standings {
  readonly element = createElement(`
    <table class="standings">
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col" class="of-game">Game</th>
          <th scope="col" class="of-series">Series</th>
          <th scope="col">Room</th>
        </tr>
      </thead>
      <tbody></tbody>
    </table>
  `);

  update({ scores, scoring, series, you }: Lobby) {
    const main = series ? 'series' : 'room';
    const rows = scores
      // Someone who left before the last game is only listed in the room.
      .filter(({ seat, game }) => seat !== null || game !== null)
      .sort((a, b) => compareTallies(a[main], b[main], scoring));
    this.element.classList.toggle('without-series', !series);
    query(this.element, 'tbody').replaceChildren(
      ...rows.map((score) => createRow(score, score.seat === you, (tally) => tally[scoring])),
    );
  }
}

function createRow(score: LobbyScore, isYou: boolean, count: (tally: Tally) => number) {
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
    createCell('of-series', String(count(score.series))),
    createCell('of-room', String(count(score.room))),
  );
  return row;
}

function createCell(kind: string, text: string): HTMLElement {
  const cell = document.createElement('td');
  cell.className = kind;
  cell.textContent = text;
  return cell;
}
