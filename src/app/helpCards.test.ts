import { describe, expect, it } from 'vitest';
import { listPiles, playDemo } from './demo';
import type { Pile } from './demo';
import { HELP_TOPICS, OPTION_CARDS } from './helpCards';
import { findLesson } from './lessons';

const CARDS = HELP_TOPICS.flatMap(({ cards }) => cards);
const DEMOS = CARDS.flatMap(({ id, picture }) => (picture.kind === 'board' ? [{ id, ...picture }] : []));

const countWords = (text: string) => text.replace(/<[^>]+>|\{\w+\}/g, '').match(/\S+/g)!.length;
/** An empty cell can have an owner in one list and none in the other. */
const clean = (piles: readonly Pile[]) => piles.map((pile) => (pile.count ? pile : null));

describe('help cards', () => {
  it.each(CARDS)('"$title" has at most 35 words', ({ text }) => {
    expect(countWords(text)).toBeLessThanOrEqual(35);
  });

  it('can be told apart', () => {
    expect(new Set(CARDS.map(({ id }) => id)).size).toBe(CARDS.length);
  });

  it('include everything that has a question mark', () => {
    for (const id of OPTION_CARDS) expect(CARDS.map((card) => card.id)).toContain(id);
  });

  it('lead to lessons that exist', () => {
    const lessons = CARDS.flatMap(({ lesson }) => lesson ?? []);
    expect(lessons).toContain('{fuse} Fuse');
    for (const lesson of lessons) expect(() => findLesson(lesson)).not.toThrow();
  });
});

describe('demonstrations', () => {
  it.each(DEMOS)('for "$id" keep to the rules, and do something', ({ demo }) => {
    const { steps } = playDemo(demo);
    expect(steps).toHaveLength(demo.actions.length);
    expect(steps.length).toBeGreaterThan(0);
  });

  it.each(DEMOS)('for "$id" show what really happens', ({ demo }) => {
    for (const { placed, flights, state } of playDemo(demo).steps) {
      for (const [i, flight] of flights.entries()) {
        expect(flight.before).toEqual(i === 0 ? placed : flights[i - 1].after);
      }
      // Zones and stolen cells change the board as well, once the balls have landed.
      if (demo.party || demo.specials) continue;
      expect(clean(flights.at(-1)?.after ?? placed)).toEqual(clean(listPiles(state)));
    }
  });

  it('have swallowed balls vanish', () => {
    const { demo } = DEMOS.find(({ id }) => id === 'block')!;
    const [flight] = playDemo(demo).steps.at(-1)!.flights;
    const count = (piles: readonly Pile[]) => piles.reduce((sum, pile) => sum + pile.count, 0);
    expect(flight.destroyed.length).toBeGreaterThan(0);
    expect(count(flight.before) - count(flight.after)).toBe(flight.destroyed.length);
  });
});
