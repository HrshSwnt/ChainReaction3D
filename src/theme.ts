export interface PlayerColor {
  name: string;
  hex: string;
}

/** Indexed by player id. */
export const PLAYER_COLORS: readonly PlayerColor[] = [
  { name: 'Cyan', hex: '#00e5ff' },
  { name: 'Magenta', hex: '#ff00ff' },
  { name: 'Yellow', hex: '#ffea00' },
  { name: 'Green', hex: '#00ff85' },
  { name: 'Orange', hex: '#ff9100' },
  { name: 'Blue', hex: '#2979ff' },
];
