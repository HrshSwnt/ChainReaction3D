import type { PowerUp } from '../game/types';
import type { IconName } from './icons/icons';

interface PowerUpText {
  icon: IconName;
  name: string;
  /** What it does, in as few words as possible. */
  effect: string;
  /** What to do next once it is chosen. */
  prompt: string;
  /** The full explanation, for the help. */
  help: string;
}

export const POWER_UP_TEXTS: Record<PowerUp, PowerUpText> = {
  double: {
    icon: 'double',
    name: 'Double',
    effect: 'Place an extra ball',
    prompt: 'Tap a cell for your extra ball',
    help: 'Place an extra ball, which can set off a cell that needed two more.',
  },
  fuse: {
    icon: 'fuse',
    name: 'Fuse',
    effect: 'Blow up your cell',
    prompt: 'Tap one of your cells to blow it up',
    help: 'Blow up one of your cells, however few balls it has.',
  },
  steal: {
    icon: 'steal',
    name: 'Steal',
    effect: 'Take a cell beside yours',
    prompt: 'Tap an opponent’s cell next to yours',
    help: 'Take an opponent’s cell next to one of yours, with all its balls.',
  },
  shield: {
    icon: 'shield',
    name: 'Shield',
    effect: 'Guard a cell for a round',
    prompt: 'Tap one of your cells to guard it',
    help: 'Until your next turn, balls from opponents blow up when they reach one of your cells.',
  },
  grounded: {
    icon: 'grounded',
    name: 'Grounded',
    effect: 'Hold someone back',
    prompt: 'Tap an opponent to keep them from setting anything off',
    help: 'On their next turn, an opponent can only add to their own cells, and cannot set anything off.',
  },
  scatter: {
    icon: 'scatter',
    name: 'Scatter',
    effect: 'Drop 3 balls',
    prompt: 'Three balls land on random empty cells',
    help: 'Three of your balls land on random empty cells.',
  },
  skip: {
    icon: 'skip',
    name: 'Skip',
    effect: 'Cancel a turn',
    prompt: 'Tap an opponent to make them miss their next turn',
    help: 'An opponent misses their next turn. Nobody can be made to skip twice in a row.',
  },
};
