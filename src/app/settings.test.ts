import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINE, ENGINE_IDS } from '../engines/engine';
import { TIME_UP_RULES } from '../game/timeUp';
import { DEFAULT_SETTINGS } from './settings';

describe('default settings', () => {
  it('come first in their lists', () => {
    expect(TIME_UP_RULES).toEqual([DEFAULT_SETTINGS.timeUp, 'skip', 'ai']);
    expect(ENGINE_IDS[0]).toBe(DEFAULT_ENGINE);
    expect(DEFAULT_ENGINE).toBe('cpp');
  });
});
