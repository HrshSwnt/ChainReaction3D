import { getAwards } from '../game/awards';
import type { AwardKind } from '../game/awards';
import type { Lobby } from '../net/protocol';
import { createElement, query } from './dom';
import { isSeriesOn, listNames } from './standings';

const AWARD_TEXTS: Record<
  AwardKind,
  { title: string; describe: (value: number) => string; unit: string }
> = {
  chain: { title: '💥 Longest chain', describe: String, unit: 'explosions' },
  captures: { title: '🎯 Most captures', describe: String, unit: 'cells' },
  comeback: { title: '🚀 Best comeback', describe: (value) => `from ${value}%`, unit: 'of balls' },
};

/** What stood out in a series, once all of its games have been played. */
export class AwardList {
  readonly element = createElement('<dl class="awards"></dl>');

  update(lobby: Lobby) {
    const awards = lobby.series && !isSeriesOn(lobby) ? getAwards(lobby.scores) : [];
    this.element.hidden = awards.length === 0;
    this.element.replaceChildren(
      ...awards.map(({ kind, winners, value }) => {
        const { title, describe, unit } = AWARD_TEXTS[kind];
        const row = createElement(`
          <div>
            <dt>${title}</dt>
            <dd>
              <span class="award-winner"></span>
              <span class="award-value">${describe(value)} <span class="unit">${unit}</span></span>
            </dd>
          </div>
        `);
        // Names come from other people, so they are only ever inserted as text.
        query(row, '.award-winner').textContent = listNames(winners);
        return row;
      }),
    );
  }
}
