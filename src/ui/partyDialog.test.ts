import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../app/settings';
import { describeParty, describePowerUpRules, summarizeParty } from './partyDialog';

describe('the summary of Party options', () => {
  const plain = { ...DEFAULT_SETTINGS, hasCrates: false, zones: 'none', hasSpecialCells: false } as const;

  it('has what is on the board', () => {
    expect(summarizeParty(DEFAULT_SETTINGS)).toBe('Crates, mixed zones, special cells');
    expect(summarizeParty(plain)).toBe('Only power-ups');
  });

  it('starts with what is unusual about power-ups', () => {
    const unusual = { stackSize: 3, usesPerTurn: 2, hasCatchUp: true, hidePowerUps: true } as const;
    const rules = 'rubber-banding, save 3, use 2 a turn, secret power-ups';
    expect(describePowerUpRules({ ...plain, ...unusual })).toBe(rules);
    expect(summarizeParty({ ...plain, ...unusual, hasCrates: true })).toBe(
      'Rubber-banding, save 3, use 2 a turn, secret power-ups, crates',
    );
    expect(describePowerUpRules({ ...plain, stackSize: 0 })).toBe('use or lose');
    expect(describePowerUpRules(DEFAULT_SETTINGS)).toBe('');
  });

  it('leaves out the rules for power-ups where only the board matters', () => {
    expect(describeParty({ ...plain, hasCrates: true, zones: 'freeze' })).toBe('Crates, freeze zones');
  });
});
