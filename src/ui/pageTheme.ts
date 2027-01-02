import { getHintColor } from '../theme';
import type { Theme } from '../theme';

/** Gives an element and what is in it a theme's colours and shapes, which the style sheets refer to. */
export function applyTheme(element: HTMLElement, theme: Theme) {
  const colors: Record<string, string> = {
    '--bg-primary': theme.background,
    '--bg-secondary': theme.surface,
    '--bg-tertiary': theme.raised,
    '--border': theme.border,
    '--text-primary': theme.text,
    '--text-secondary': theme.mutedText,
    '--accent': theme.accent,
    '--accent-2': theme.secondAccent,
    '--on-accent': theme.onAccent,
    '--danger': theme.danger,
    '--hint': getHintColor(theme),
  };
  theme.players.forEach((color, id) => (colors[`--player-${id}`] = color));
  for (const [name, color] of Object.entries(colors)) element.style.setProperty(name, color);
  // The style sheets have the font, the icons and the shapes of each style.
  element.dataset.style = theme.style;
}

/** Gives the whole page a theme. */
export function applyPageTheme(theme: Theme) {
  applyTheme(document.documentElement, theme);
  const { style } = document.documentElement;
  // For what the browser draws itself, such as lists and scrollbars.
  style.colorScheme = theme.isLight ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.background);
}
