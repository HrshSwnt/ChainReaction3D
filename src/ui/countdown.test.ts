import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Countdown } from './countdown';
import { MOVE_MS } from './motion';

const setReducedMotion = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));

beforeEach(() => {
  vi.useFakeTimers();
  setReducedMotion(false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(sweeps: boolean) {
  const shown: number[] = [];
  return { countdown: new Countdown((ms) => shown.push(ms), sweeps), shown };
}

describe('Countdown', () => {
  it('counts down to zero and stops there', () => {
    const { countdown, shown } = setup(false);
    countdown.set(Date.now() + 1000);
    expect(shown).toEqual([1000]);
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual([1000, 800, 600, 400, 200, 0]);
  });

  it('runs quickly to a new time, and is then exactly right', () => {
    const { countdown, shown } = setup(true);
    countdown.set(Date.now() + 5000);
    expect(shown).toEqual([5000]);
    countdown.set(null);
    shown.length = 0;
    const endsAt = Date.now() + 30_000;
    countdown.set(endsAt);
    vi.advanceTimersByTime(MOVE_MS + 30);
    expect(shown[0]).toBe(5000);
    expect(shown.length).toBeGreaterThan(4);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    vi.advanceTimersByTime(1000);
    expect(endsAt - Date.now() - shown.at(-1)!).toBeLessThanOrEqual(0);
    expect(shown.at(-1)! - (endsAt - Date.now())).toBeLessThan(200);
  });

  it.each([
    ['without sweeping', false, false],
    ['with less movement', true, true],
  ])('jumps to a new time %s', (_, sweeps, isReduced) => {
    setReducedMotion(isReduced);
    const { countdown, shown } = setup(sweeps);
    countdown.set(Date.now() + 5000);
    countdown.set(Date.now() + 30_000);
    expect(shown).toEqual([5000, 30_000]);
  });
});
