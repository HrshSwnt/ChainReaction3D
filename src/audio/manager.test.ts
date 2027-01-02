import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from './manager';

const { start } = vi.hoisted(() => ({ start: vi.fn() }));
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
  void new AudioManager().allowed.then(() => (isReported = true));
  const press = (type: string) => {
    isAllowed = true;
    listeners.get(type)!();
  };
  return { contexts, press, isReported: () => isReported };
}

afterEach(() => {
  vi.unstubAllGlobals();
  start.mockClear();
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

  it('comes back after the browser took sound away', () => {
    const { contexts, press } = setup(true);
    contexts[0].state = 'interrupted';
    press('pointerup');
    expect(contexts).toHaveLength(1);
    expect(contexts[0].state).toBe('running');
    expect(start).toHaveBeenCalledOnce();
  });
});
