export interface Theme {
  name: string;
  isLight: boolean;
  /** Behind the board and menus. */
  background: string;
  /** Panels, and the controls on them. */
  surface: string;
  raised: string;
  border: string;
  text: string;
  mutedText: string;
  accent: string;
  /** Headings fade from the accent to this. */
  secondAccent: string;
  /** Text on top of the accent. */
  onAccent: string;
  danger: string;
  grid: string;
  /**
   * By player id. Every theme gives a player roughly the same hue, because people
   * in an online game may be looking at different themes.
   */
  players: readonly string[];
}

const NEON: Theme = {
  name: 'Neon',
  isLight: false,
  background: '#0a0a0f',
  surface: '#12121a',
  raised: '#1a1a25',
  border: '#2a2a3a',
  text: '#e0e0e8',
  mutedText: '#8888aa',
  accent: '#00e5ff',
  secondAccent: '#ff00ff',
  onAccent: '#0a0a0f',
  danger: '#ff4757',
  grid: '#4a4a66',
  players: ['#00e5ff', '#ff00ff', '#ffea00', '#00ff85', '#ff9100', '#2979ff'],
};

/** In the order they are offered. */
export const THEMES = {
  neon: NEON,
  black: {
    ...NEON,
    name: 'AMOLED',
    background: '#000000',
    surface: '#0a0a0a',
    raised: '#111111',
    border: '#222222',
    onAccent: '#000000',
    grid: '#55555f',
  },
  nebula: {
    name: 'Nebula',
    isLight: false,
    background: '#140c26',
    surface: '#1d1336',
    raised: '#281b48',
    border: '#3d2c66',
    text: '#ece6fb',
    mutedText: '#a99bcf',
    accent: '#b48cff',
    secondAccent: '#ff7ac6',
    onAccent: '#140c26',
    danger: '#ff6b81',
    grid: '#57428a',
    players: ['#4fe3ff', '#ff5fd2', '#ffe066', '#5dffa8', '#ff9e57', '#6f8bff'],
  },
  ember: {
    name: 'Ember',
    isLight: false,
    background: '#170d0a',
    surface: '#21140f',
    raised: '#2e1c15',
    border: '#4a2e22',
    text: '#f6e9e0',
    mutedText: '#bd9c8b',
    accent: '#ff8a3d',
    secondAccent: '#ffd166',
    onAccent: '#170d0a',
    danger: '#ff5a5a',
    grid: '#6b4433',
    players: ['#3fd8e8', '#ff4fa3', '#ffd84a', '#5fe08a', '#ff8a2b', '#5a94ff'],
  },
  daylight: {
    name: 'Daylight',
    isLight: true,
    background: '#f3f6fb',
    surface: '#ffffff',
    raised: '#e9eef6',
    border: '#cdd6e4',
    text: '#1b2333',
    mutedText: '#566178',
    accent: '#1d5fd1',
    secondAccent: '#a12fc4',
    onAccent: '#ffffff',
    danger: '#c62834',
    grid: '#8d9db8',
    players: ['#0891b2', '#c026d3', '#ad7f00', '#15924b', '#e0570b', '#2f55e0'],
  },
  paper: {
    name: 'Paper',
    isLight: true,
    background: '#f6efe0',
    surface: '#fffaf0',
    raised: '#efe5d0',
    border: '#d9caa8',
    text: '#33291c',
    mutedText: '#6d5d45',
    accent: '#a8431f',
    secondAccent: '#7a5b00',
    onAccent: '#ffffff',
    danger: '#b3261e',
    grid: '#ab9566',
    players: ['#0e7f99', '#b02a83', '#a27400', '#3b7d2c', '#d2541b', '#34539f'],
  },
  blossom: {
    name: 'Blossom',
    isLight: true,
    background: '#fdf0f4',
    surface: '#ffffff',
    raised: '#fbe3ea',
    border: '#f0c4d2',
    text: '#3d1f2b',
    mutedText: '#85596a',
    accent: '#c02a63',
    secondAccent: '#8b3fc7',
    onAccent: '#ffffff',
    danger: '#b3261e',
    grid: '#cf8aa2',
    players: ['#078aa8', '#c41fb4', '#a87a00', '#178a4a', '#e0570b', '#3d55d8'],
  },
  mint: {
    name: 'Mint',
    isLight: true,
    background: '#ecf7f1',
    surface: '#fbfffd',
    raised: '#ddf0e6',
    border: '#b9dccb',
    text: '#16302a',
    mutedText: '#4b6b60',
    accent: '#0b7a5e',
    secondAccent: '#1c64c8',
    onAccent: '#ffffff',
    danger: '#c62834',
    grid: '#7bb399',
    players: ['#0a84a5', '#b8299f', '#a37500', '#1f8a35', '#d9540d', '#3354cf'],
  },
} satisfies Record<string, Theme>;

export type ThemeId = keyof typeof THEMES;
export const THEME_IDS = Object.keys(THEMES) as ThemeId[];
export const DEFAULT_THEME: ThemeId = 'neon';

export const isThemeId = (value: unknown): value is ThemeId => THEME_IDS.includes(value as ThemeId);

/** A player's colour, for use in CSS. It follows the theme. */
export const playerColor = (playerId: number) => `var(--player-${playerId})`;

/** What points out a hint: like a light bulb, and darker where that would not stand out. */
export function getHintColor({ isLight }: Theme): string {
  return isLight ? '#b86a00' : '#ffcf40';
}
