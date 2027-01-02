export const STEPS_PER_BAR = 16;
/** One step is a sixteenth note. */
export const STEP_SECONDS = 60 / 88 / 4;

export type Voice = 'pad' | 'bass' | 'pluck' | 'kick' | 'hat';

export interface Note {
  voice: Voice;
  /** As a MIDI number, where 69 is the A of 440 Hz. Drums have none. */
  pitch: number;
  steps: number;
  /** From 0 to 1. */
  volume: number;
}

interface Chord {
  bass: number;
  pad: readonly number[];
}

const A_MINOR: Chord = { bass: 45, pad: [57, 60, 64, 67] };
const F_MAJOR: Chord = { bass: 41, pad: [53, 57, 60, 64] };
const C_MAJOR: Chord = { bass: 48, pad: [55, 60, 64, 67] };
const G_MAJOR: Chord = { bass: 43, pad: [55, 59, 62, 67] };
const E_MINOR: Chord = { bass: 40, pad: [55, 59, 62, 64] };
const G_OPEN: Chord = { bass: 43, pad: [55, 60, 62, 67] };

/** One per bar. */
export const CHORDS: readonly Chord[] = [
  A_MINOR,
  F_MAJOR,
  C_MAJOR,
  G_MAJOR,
  A_MINOR,
  E_MINOR,
  F_MAJOR,
  G_OPEN,
];

/** A, C, D, E and G, like the sound effects, so that none of them ever clashes with the melody. */
export const MELODY_SCALE: readonly number[] = [69, 72, 74, 76, 79, 81, 84, 86, 88];

/** How long a tune repeats, over changing chords, before there is another. */
export const BARS_PER_TUNE = 4;
/** How far apart two notes of a tune can be, in steps of the scale. */
const MAX_LEAP = 2;
/** Voices fade in over this much energy, instead of starting at once. */
const FADE = 0.15;

interface TuneNote {
  /** The note is left out while the music has less energy. */
  minEnergy: number;
  degree: number;
}

/** Writes endless music, one step at a time. More energy adds notes and then drums. */
export class Composer {
  private tune: TuneNote[] = [];
  private degree = 3;

  constructor(private readonly random: () => number = Math.random) {}

  /** `step` counts up from 0. */
  compose(step: number, energy: number): Note[] {
    const inBar = step % STEPS_PER_BAR;
    const bar = Math.floor(step / STEPS_PER_BAR);
    const chord = CHORDS[bar % CHORDS.length];
    if (inBar === 0 && bar % BARS_PER_TUNE === 0) this.tune = this.writeTune();

    const notes: Note[] = [];
    const add = (voice: Voice, pitch: number, steps: number, volume: number) => {
      if (volume > 0) notes.push({ voice, pitch, steps, volume });
    };

    if (inBar === 0) chord.pad.forEach((pitch) => add('pad', pitch, STEPS_PER_BAR, 0.5));

    const { minEnergy, degree } = this.tune[inBar];
    if (energy >= minEnergy) {
      const isOnBeat = inBar % 4 === 0;
      const pitch = isOnBeat ? findNearest(chord, MELODY_SCALE[degree]) : MELODY_SCALE[degree];
      add('pluck', pitch, 3, isOnBeat ? 0.6 : 0.4);
    }

    const isBusy = energy >= 0.5;
    if (isBusy ? inBar % 2 === 0 : inBar === 0 || inBar === 10) {
      add('bass', chord.bass, isBusy ? 2 : 6, 0.7 * fadeIn(energy, 0.1));
    }
    if (inBar % (energy >= 0.7 ? 4 : 8) === 0) add('kick', 0, 1, fadeIn(energy, 0.4));
    const isOffbeat = inBar % 4 === 2;
    if (isOffbeat || energy >= 0.75) {
      add('hat', 0, 1, (isOffbeat ? 0.6 : 0.3) * fadeIn(energy, 0.35));
    }
    return notes;
  }

  /** A walk up and down the scale. Notes on the beat are the first to be heard. */
  private writeTune(): TuneNote[] {
    return Array.from({ length: STEPS_PER_BAR }, (_, step) => {
      const leap = Math.floor(this.random() * (2 * MAX_LEAP + 1)) - MAX_LEAP;
      const last = MELODY_SCALE.length - 1;
      this.degree = Math.min(last, Math.max(0, this.degree + leap));
      return { minEnergy: this.pickMinEnergy(step), degree: this.degree };
    });
  }

  private pickMinEnergy(step: number): number {
    // There is always something to hear at the start of a bar.
    if (step === 0) return 0;
    if (step % 4 === 0) return this.random() * 0.3 - 0.1;
    if (step % 2 === 0) return 0.1 + this.random() * 0.5;
    return 0.5 + this.random() * 0.5;
  }
}

/** From 0 to 1, as the energy goes past `from`. */
function fadeIn(energy: number, from: number): number {
  return Math.min(1, Math.max(0, (energy - from) / FADE));
}

/** The note of the chord that is closest to a pitch, in any octave of the scale. */
function findNearest({ pad }: Chord, pitch: number): number {
  const isInChord = (note: number) => pad.some((tone) => (note - tone) % 12 === 0);
  return MELODY_SCALE.filter(isInChord).reduce((best, note) =>
    Math.abs(note - pitch) < Math.abs(best - pitch) ? note : best,
  );
}
