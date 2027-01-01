/** Everything players can say. People can only pick from these, so nobody can type abuse. */
export const EMOTES = {
  laugh: '😂',
  cool: '😎',
  wow: '😮',
  cry: '😢',
  angry: '😡',
  clap: '👏',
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
