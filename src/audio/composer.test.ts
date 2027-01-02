import { describe, expect, it } from 'vitest';
import { seededRandom } from '../game/testing';
import { BARS_PER_TUNE, CHORDS, Composer, MELODY_SCALE, STEPS_PER_BAR } from './composer';
import type { Note, Voice } from './composer';
import { CALM, PLAYING } from './energy';

/** The notes of every step, over all chords twice. */
function compose(energy: number, seed = 1): Note[][] {
  const composer = new Composer(seededRandom(seed));
  const steps = 2 * CHORDS.length * STEPS_PER_BAR;
  return Array.from({ length: steps }, (_, step) => composer.compose(step, energy));
}

const ofVoice = (steps: Note[][], voice: Voice) =>
  steps.map((notes) => notes.filter((note) => note.voice === voice));
const count = (steps: Note[][], voice: Voice) => ofVoice(steps, voice).flat().length;

describe('Composer', () => {
  it('only plays chords and a sparse tune while it is calm', () => {
    const calm = compose(CALM);
    const bars = calm.length / STEPS_PER_BAR;
    expect(new Set(calm.flat().map(({ voice }) => voice))).toEqual(new Set(['pad', 'pluck']));
    expect(count(calm, 'pad')).toBe(4 * bars);
    expect(count(calm, 'pluck')).toBeLessThan(3 * bars);
    for (let bar = 0; bar < bars; bar++) {
      expect(calm[bar * STEPS_PER_BAR].some(({ voice }) => voice === 'pluck')).toBe(true);
    }
  });

  it('adds more the livelier it gets', () => {
    const levels = [CALM, PLAYING, 0.45, 0.6, 0.8, 1].map((energy) => compose(energy));
    levels.slice(1).forEach((livelier, i) => {
      expect(livelier.flat().length).toBeGreaterThan(levels[i].flat().length);
      // The same tune goes on, with notes in between.
      ofVoice(levels[i], 'pluck').forEach((notes, step) =>
        expect(ofVoice(livelier, 'pluck')[step]).toEqual(expect.arrayContaining(notes)),
      );
    });
    expect(count(levels[1], 'bass')).toBeGreaterThan(0);
    expect(count(levels[1], 'kick')).toBe(0);
    expect(count(levels[5], 'kick')).toBeGreaterThan(0);
  });

  it('stays in key, with a tune from the same scale as the sound effects', () => {
    const inKey = [0, 2, 4, 5, 7, 9, 11];
    for (const seed of [1, 2, 3]) {
      for (const { voice, pitch, volume } of compose(1, seed).flat()) {
        expect(volume).toBeGreaterThan(0);
        expect(volume).toBeLessThanOrEqual(1);
        if (voice === 'pluck') expect(MELODY_SCALE).toContain(pitch);
        if (voice === 'pad' || voice === 'bass') expect(inKey).toContain(pitch % 12);
      }
    }
  });

  it('repeats the rhythm of a tune, and then moves on', () => {
    const plucks = ofVoice(compose(0.6), 'pluck').map((notes) => notes.length);
    const bar = (i: number) => plucks.slice(i * STEPS_PER_BAR, (i + 1) * STEPS_PER_BAR);
    expect(bar(BARS_PER_TUNE - 1)).toEqual(bar(0));
    expect(bar(BARS_PER_TUNE)).not.toEqual(bar(0));
  });
});
