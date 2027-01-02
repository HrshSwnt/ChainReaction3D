import { describe, expect, it } from 'vitest';
import { CALM, Energy, PLAYING } from './energy';

describe('Energy', () => {
  it('moves gradually from the menus to a game', () => {
    const energy = new Energy();
    expect(energy.at(10)).toBe(CALM);
    energy.setLevel(PLAYING, 10);
    expect(energy.at(10)).toBe(CALM);
    expect(energy.at(15)).toBeCloseTo(PLAYING / 2);
    expect(energy.at(60)).toBeCloseTo(PLAYING, 2);
  });

  it('grows with every wave, without going past the top, and calms down again', () => {
    const energy = new Energy();
    energy.setLevel(PLAYING, 0);
    let last = energy.at(100);
    for (let wave = 0; wave < 50; wave++) {
      energy.excite(100);
      expect(energy.at(100)).toBeGreaterThan(last);
      last = energy.at(100);
      if (wave === 1) expect(last).toBeLessThan(0.5);
      if (wave === 11) expect(last).toBeGreaterThan(0.75);
    }
    expect(last).toBeLessThanOrEqual(1);
    expect(energy.at(105)).toBeLessThan(last);
    expect(energy.at(160)).toBeCloseTo(PLAYING, 2);
  });
});
