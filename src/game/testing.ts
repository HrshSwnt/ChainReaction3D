import { nextRandom } from './random';

/** A repeatable stand-in for Math.random, so simulated games are too. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
}
