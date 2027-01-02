import { describe, expect, it } from 'vitest';
import { HELP_TOPICS } from '../../app/helpCards';
import { COURSES } from '../../app/lessons';
import { EMOTES } from '../../game/emotes';
import { POWER_UP_TEXTS } from '../powerUpTexts';
import { icon, withIcons } from './icons';
import type { IconName } from './icons';

const TEXTS = JSON.stringify([COURSES, EMOTES, HELP_TOPICS, POWER_UP_TEXTS]);

describe('icons', () => {
  it('exist for every name in a text', () => {
    const names = [...TEXTS.matchAll(/\{(\w+)\}/g)].map(([, name]) => name as IconName);
    expect(names).toContain('hint');
    for (const name of names) expect(icon(name), name).toBeDefined();
    for (const { icon: name } of Object.values(POWER_UP_TEXTS)) expect(icon(name), name).toBeDefined();
  });

  it('have taken the place of every emoji', () => {
    expect(TEXTS).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('have a drawing for each pack', () => {
    const markup = withIcons('Tap {hint} now');
    expect(markup).toMatch(/^Tap <span class="icon.*<\/span> now$/s);
    for (const kind of ['vector', 'pixels']) {
      expect(markup).toMatch(new RegExp(`<svg class="${kind}"[^>]*><(path|g)`));
    }
  });
});
