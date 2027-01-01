import { describe, expect, it } from 'vitest';
import { MAX_NAME_LENGTH, displayName, generateNames } from './names';
import { seededRandom } from './testing';

describe('generateNames', () => {
  it('gives every seat a different name that fits the limit', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const names = generateNames(6, seededRandom(seed));
      expect(new Set(names).size).toBe(6);
      for (const name of names) {
        expect(name.length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      }
    }
  });

  it('varies between games', () => {
    expect(generateNames(6, seededRandom(1))).not.toEqual(generateNames(6, seededRandom(2)));
  });
});

describe('displayName', () => {
  it('marks AI players only', () => {
    expect(displayName({ id: 0, name: 'Joe', isAI: true })).toBe('Joe (AI)');
    expect(displayName({ id: 0, name: 'Joe', isAI: false })).toBe('Joe');
  });
});
