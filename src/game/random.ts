/**
 * One step of a small deterministic generator (mulberry32). Returns a number from 0 up to
 * but not including 1, and the state to pass in next time.
 */
export function nextRandom(state: number): { value: number; state: number } {
  const next = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, state: next };
}

/** Where a game's luck comes from, and how far along it is. */
interface Luck {
  random: number;
}

/** A whole number from `low` to `high`, moving the luck along. */
export function drawNumber(luck: Luck, low: number, high: number): number {
  const { value, state } = nextRandom(luck.random);
  luck.random = state;
  return low + Math.floor(value * (high - low + 1));
}

/** Picks one of `options`, moving the luck along. */
export function draw<T>(luck: Luck, options: readonly T[]): T {
  return options[drawNumber(luck, 0, options.length - 1)];
}
