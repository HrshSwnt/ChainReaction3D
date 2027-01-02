import { SERIES_LENGTHS } from '../app/settings';
import type { GameOptions } from '../app/settings';
import { SCORINGS } from '../game/score';
import type { Scoring } from '../game/score';
import { SURPRISES } from '../match/surprise';
import type { Surprise } from '../match/surprise';
import { createElement } from './dom';

type SeriesOptions = Pick<GameOptions, 'gameCount' | 'surprise' | 'hasVotes' | 'scoring'>;

const SCORING_LABELS: Record<Scoring, string> = {
  points: 'Score: points',
  wins: 'Score: wins',
};

const SURPRISE_LABELS: Record<Surprise, string> = {
  none: 'Same board',
  board: 'Any board',
  all: 'Anything',
};

/**
 * How many games to play back to back, whether the board changes between them, and what counts.
 * These go in different places.
 */
export class SeriesSetting {
  readonly gameCount = createElement(
    '<select class="game-count" aria-label="Games to play"></select>',
  ) as HTMLSelectElement;
  readonly surprise = createElement(
    '<select class="surprise" aria-label="Board for the next games"></select>',
  ) as HTMLSelectElement;
  readonly scoring = createElement('<select aria-label="What counts for the score"></select>') as HTMLSelectElement;

  constructor(onChange: (options: Partial<SeriesOptions>) => void) {
    this.gameCount.append(
      ...SERIES_LENGTHS.map((count) => new Option(formatCount(count), String(count))),
    );
    this.surprise.append(...SURPRISES.map((id) => new Option(SURPRISE_LABELS[id], id)));
    this.scoring.append(...SCORINGS.map((id) => new Option(SCORING_LABELS[id], id)));
    this.gameCount.addEventListener('change', () =>
      onChange({ gameCount: Number(this.gameCount.value) }),
    );
    this.surprise.addEventListener('change', () =>
      onChange({ surprise: this.surprise.value as Surprise }),
    );
    this.scoring.addEventListener('change', () =>
      onChange({ scoring: this.scoring.value as Scoring }),
    );
  }

  update({ gameCount, surprise, scoring }: Omit<SeriesOptions, 'hasVotes'>) {
    this.gameCount.value = String(gameCount);
    this.surprise.value = surprise;
    this.scoring.value = scoring;
  }
}

/** With a comma in front, or an empty text for a single game with points. */
export function describeSeries({ gameCount, surprise, hasVotes, scoring }: SeriesOptions): string {
  const series = gameCount > 1 ? `, ${formatCount(gameCount)}` : '';
  const change = { none: '', board: ' on changing boards', all: ' with changing boards and modes' };
  const surprises = gameCount > 1 && !hasVotes ? change[surprise] : '';
  return series + surprises + (scoring === 'wins' ? ', only wins count' : '');
}

function formatCount(count: number): string {
  return count === 1 ? '1 game' : `${count} games`;
}
