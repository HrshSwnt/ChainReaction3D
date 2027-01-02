import type { Player } from './types';

export const MAX_NAME_LENGTH = 12;

export const NAMES = [
  'Ada', 'Arlo', 'Bea', 'Beau', 'Cleo', 'Cruz', 'Dara', 'Dex', 'Eli', 'Esme',
  'Finn', 'Gus', 'Hana', 'Hugo', 'Iris', 'Ivan', 'Jade', 'Joe', 'Kai', 'Kira',
  'Leo', 'Luna', 'Maya', 'Milo', 'Nia', 'Nico', 'Omar', 'Opal', 'Otis', 'Pia',
  'Quinn', 'Remy', 'Rosa', 'Ravi', 'Sage', 'Suki', 'Theo', 'Uma', 'Vera', 'Wren',
  'Yara', 'Zane', 'Zoe',
];

/** Picks `count` different names at random. */
export function generateNames(count: number, random: () => number = Math.random): string[] {
  const pool = [...NAMES];
  return Array.from({ length: count }, () => {
    const [name] = pool.splice(Math.floor(random() * pool.length), 1);
    return name;
  });
}

/** What follows a player's name on screen, e.g. the " (AI)" in "Joe (AI)". */
export function nameSuffix(player: Player): string {
  return player.isAI ? ' (AI)' : '';
}

export function displayName(player: Player): string {
  return player.name + nameSuffix(player);
}
