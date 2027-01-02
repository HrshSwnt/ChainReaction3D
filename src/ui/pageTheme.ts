import { getHintColor } from '../theme';
import type { Theme } from '../theme';

/** Gives the page a theme's colours, which the style sheet refers to. */
export function applyPageTheme(theme: Theme) {
  const { style } = document.documentElement;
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
  // The style sheets have the font, the icons and the shapes of each style.
  document.documentElement.dataset.style = theme.style;
  theme.players.forEach((color, id) => (colors[`--player-${id}`] = color));
  for (const [name, color] of Object.entries(colors)) style.setProperty(name, color);
  // For what the browser draws itself, such as lists and scrollbars.
  style.colorScheme = theme.isLight ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.background);
}
