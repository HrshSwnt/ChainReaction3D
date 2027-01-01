import { SERIES_LENGTHS } from '../app/settings';
import { SCORINGS } from '../game/score';
import type { Scoring } from '../game/score';
import type { RoomOptions } from '../net/protocol';
import { createElement } from './dom';

type SeriesOptions = Pick<RoomOptions, 'gameCount' | 'scoring'>;

const SCORING_LABELS: Record<Scoring, string> = {
  points: 'Score: points',
  wins: 'Score: wins',
};

/** How many games to play back to back, and what counts. These go in different places. */
export class SeriesSetting {
  readonly gameCount = createElement(
    '<select class="game-count" aria-label="Games to play"></select>',
  ) as HTMLSelectElement;
  readonly scoring = createElement('<select aria-label="What counts for the score"></select>') as HTMLSelectElement;

  constructor(onChange: (options: Partial<SeriesOptions>) => void) {
    this.gameCount.append(
      ...SERIES_LENGTHS.map((count) => new Option(formatCount(count), String(count))),
    );
    this.scoring.append(...SCORINGS.map((id) => new Option(SCORING_LABELS[id], id)));
    this.gameCount.addEventListener('change', () =>
      onChange({ gameCount: Number(this.gameCount.value) }),
    );
    this.scoring.addEventListener('change', () =>
      onChange({ scoring: this.scoring.value as Scoring }),
    );
  }

  update({ gameCount, scoring }: SeriesOptions) {
    this.gameCount.value = String(gameCount);
    this.scoring.value = scoring;
  }
}

/** With a comma in front, or an empty text for a single game with points. */
export function describeSeries({ gameCount, scoring }: SeriesOptions): string {
  const series = gameCount > 1 ? `, ${formatCount(gameCount)}` : '';
  return series + (scoring === 'wins' ? ', only wins count' : '');
}

function formatCount(count: number): string {
  return count === 1 ? '1 game' : `${count} games`;
}
