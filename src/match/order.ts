import type { Entrant, Owner } from './scoreKeeper';

/**
 * Puts everyone in the order in which they take turns. Whoever is not in `order`, because they
 * joined later, comes after the others.
 */
export function arrange(entrants: readonly Entrant[], order: readonly Owner[]): Entrant[] {
  const placeOf = ({ owner }: Entrant) => {
    const place = order.indexOf(owner);
    return place === -1 ? order.length : place;
  };
  return [...entrants].sort((a, b) => placeOf(a) - placeOf(b));
}

/** Whether `order` has each of `count` seats exactly once. */
export function isOrder(order: readonly number[], count: number): boolean {
  return order.length === count && Array.from({ length: count }, (_, i) => i).every((i) => order.includes(i));
}
