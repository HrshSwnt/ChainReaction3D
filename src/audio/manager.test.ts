import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from './manager';

const { start } = vi.hoisted(() => ({ start: vi.fn() }));
/** Pitches of all sounds so far. */
const played: number[] = [];
vi.mock('./music', () => ({ Music: class { start = start; } }));

/** A browser that allows sound straight away, or only once something was pressed. */
function setup(allowsSound: boolean) {
  const listeners = new Map<string, () => void>();
  const contexts: { state: string; resume: () => Promise<void> }[] = [];
  /** Browsers keep these waiting until they allow sound. */
  let waiting: (() => void)[] = [];
  let isAllowed = allowsSound;
  vi.stubGlobal('document', {
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
  });
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      createOscillator() {
        const frequency = { value: 0 };
        const connect = (node: unknown) => node;
        return { frequency, connect, start: () => played.push(frequency.value), stop: () => {} };
      }
      createGain() {
        const gain = { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} };
        return { gain, connect: (node: unknown) => node };
      }
      constructor() {
        contexts.push(this);
      }
      resume() {
        return new Promise<void>((resolve) => {
          waiting.push(resolve);
          if (!isAllowed) return;
          this.state = 'running';
          waiting.forEach((done) => done());
          waiting = [];
        });
      }
    },
  );
  let isReported = false;
  const audio = new AudioManager();
  void audio.allowed.then(() => (isReported = true));
  const press = (type: string) => {
    isAllowed = true;
    listeners.get(type)!();
  };
  return { audio, contexts, press, isReported: () => isReported };
}

afterEach(() => {
  vi.unstubAllGlobals();
  start.mockClear();
  played.length = 0;
});

describe('AudioManager', () => {
  it('starts as soon as the page opens, if the browser allows that', async () => {
    const { contexts, isReported } = setup(true);
    expect(contexts[0].state).toBe('running');
    expect(start).toHaveBeenCalledExactlyOnceWith(contexts[0]);
    await vi.waitFor(() => expect(isReported()).toBe(true));
  });

  it.each(['pointerdown', 'pointerup', 'keydown'])('otherwise starts at the first %s', async (type) => {
    const { contexts, press, isReported } = setup(false);
    await new Promise((resolve) => setTimeout(resolve));
    expect(contexts[0].state).toBe('suspended');
    expect(isReported()).toBe(false);
    press(type);
    expect(contexts[0].state).toBe('running');
    await vi.waitFor(() => expect(isReported()).toBe(true));
  });

  it('makes a sound when sounds are turned on, and only then', () => {
    const { audio } = setup(true);
    // They are on from the start.
    audio.setEnabled(true);
    audio.setEnabled(false);
    audio.playPlace();
    expect(played).toEqual([]);
    audio.setEnabled(true);
    expect(played).toEqual([587, 880]);
  });

  it('clicks only while sounds are on', () => {
    const { audio } = setup(true);
    audio.playClick();
    expect(played).toEqual([1319]);
    audio.setEnabled(false);
    audio.playClick();
    expect(played).toHaveLength(1);
  });

  it('comes back after the browser took sound away', () => {
    const { contexts, press } = setup(true);
    contexts[0].state = 'interrupted';
    press('pointerup');
    expect(contexts).toHaveLength(1);
    expect(contexts[0].state).toBe('running');
    expect(start).toHaveBeenCalledOnce();
  });
});
