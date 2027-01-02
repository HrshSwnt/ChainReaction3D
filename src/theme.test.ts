import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from './game/engine';
import { THEMES, THEME_GROUPS, THEME_IDS, getHintColor } from './theme';

/** Contrast as defined by WCAG, from 1 to 21. */
function contrast(a: string, b: string): number {
  const [light, dark] = [a, b]
    .map((hex) => {
      const { r, g, b: blue } = new Color(hex);
      return 0.2126 * r + 0.7152 * g + 0.0722 * blue + 0.05;
    })
    .sort((x, y) => y - x);
  return light / dark;
}

/** Distance in the Oklab colour space, where equal steps look about equally big. */
function difference(a: string, b: string): number {
  const [p, q] = [a, b].map((hex) => {
    const { r, g, b: blue } = new Color(hex);
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * blue);
    const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * blue);
    const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * blue);
    return [
      0.2105 * l + 0.7936 * m - 0.0041 * s,
      1.978 * l - 2.4286 * m + 0.4506 * s,
      0.0259 * l + 0.7828 * m - 0.8087 * s,
    ];
  });
  return Math.hypot(...p.map((value, i) => value - q[i]));
}

describe('the groups of themes', () => {
  it('offer every theme once', () => {
    expect(THEME_GROUPS.flatMap(({ ids }) => ids).sort()).toEqual([...THEME_IDS].sort());
  });

  it('have a dark and a light one of every full style', () => {
    const full = THEME_GROUPS.at(-1)!.ids.map((id) => THEMES[id]);
    for (const style of ['pixel', 'cel']) {
      const found = full.filter((theme) => theme.style === style).map(({ isLight }) => isLight);
      expect(found.sort()).toEqual([false, true]);
    }
  });
});

describe.each(THEME_IDS.map((id) => THEMES[id]))('the $name theme', (theme) => {
  const { background, surface, raised, text, mutedText, accent, onAccent, danger, players } = theme;

  it('has readable text', () => {
    for (const behind of [background, surface, raised]) {
      expect(contrast(text, behind)).toBeGreaterThan(7);
      expect(contrast(mutedText, behind)).toBeGreaterThan(4.5);
    }
    expect(contrast(accent, surface)).toBeGreaterThan(4.5);
    expect(contrast(onAccent, accent)).toBeGreaterThan(4.5);
    expect(contrast(danger, surface)).toBeGreaterThan(4.5);
  });

  it('has player colours that stand out from the board and from each other', () => {
    expect(players).toHaveLength(MAX_PLAYERS);
    players.forEach((color, i) => {
      expect(contrast(color, background)).toBeGreaterThan(3);
      expect(contrast(color, surface)).toBeGreaterThan(3);
      for (const other of players.slice(0, i)) {
        expect(difference(color, other), `${color} and ${other}`).toBeGreaterThan(0.1);
      }
    });
  });

  it('has hints that stand out from the board', () => {
    expect(contrast(getHintColor(theme), background)).toBeGreaterThan(3);
    expect(contrast(getHintColor(theme), surface)).toBeGreaterThan(3);
  });

  it('is as light or dark as it says', () => {
    expect(contrast(background, '#000000') > 10).toBe(theme.isLight);
  });
});
