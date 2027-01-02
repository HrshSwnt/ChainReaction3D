/**
 * Everything players can say. People can only pick from these, so nobody can type abuse. What is in
 * curly brackets is a picture.
 */
export const EMOTES = {
  laugh: '{laugh}',
  cool: '{cool}',
  wow: '{wow}',
  cry: '{cry}',
  angry: '{angry}',
  clap: '{clap}',
  luck: 'Good luck!',
  nice: 'Nice move!',
  played: 'Well played!',
  thanks: 'Thanks!',
  oops: 'Oops!',
  hurry: 'Hurry up!',
} as const;

export type Emote = keyof typeof EMOTES;

export const EMOTE_IDS = Object.keys(EMOTES) as Emote[];

/** How long someone has to wait before sending another. */
export const EMOTE_COOLDOWN_MS = 3000;
