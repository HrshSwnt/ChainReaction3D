import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOVE_MS, countTo, setUnfolded } from './motion';

let isReduced = false;

/** Runs the next frame at a time. */
let nextFrame: ((now: number) => void) | null = null;

beforeEach(() => {
  isReduced = false;
  nextFrame = null;
  vi.stubGlobal('matchMedia', () => ({ matches: isReduced }));
  vi.stubGlobal('document', { hidden: false, documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({
    marginTop: '0px',
    marginBottom: '8px',
    getPropertyValue: () => 'steps(4)',
  }));
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => void (nextFrame = run));
});
afterEach(() => void vi.unstubAllGlobals());

describe('countTo', () => {
  function runFrame(now: number) {
    const run = nextFrame!;
    nextFrame = null;
    run(now);
  }

  it('counts from the old number to the new one, and stops there in time', () => {
    const element = { textContent: '' } as HTMLElement;
    const start = performance.now();
    countTo(element, 10, 20, (value) => `+${value}`);
    expect(element.textContent).toBe('+10');
    runFrame(start + MOVE_MS / 2);
    expect(element.textContent).toMatch(/^\+1[3-6]$/);
    runFrame(start + 2 * MOVE_MS);
    expect(element.textContent).toBe('+20');
    expect(nextFrame).toBeNull();
  });

  it.each(['less movement', 'a hidden page'])('shows the new number at once with %s', (reason) => {
    if (reason === 'less movement') isReduced = true;
    else vi.stubGlobal('document', { hidden: true });
    const element = { textContent: '' } as HTMLElement;
    countTo(element, 10, 20);
    expect(element.textContent).toBe('20');
    expect(nextFrame).toBeNull();
  });
});

describe('setUnfolded', () => {
  function setup(hidden: boolean, offsetHeight = 40) {
    const animations: { cancel: () => void; onfinish: (() => void) | null; isCancelled: boolean }[] = [];
    const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => {
      const animation = {
        isCancelled: false,
        onfinish: null,
        cancel: () => void (animation.isCancelled = true),
      };
      animations.push(animation);
      return animation;
    });
    const element = { hidden, offsetHeight, animate } as unknown as HTMLElement;
    return { element, animate, animations };
  }

  it('unfolds, in the way of the style and quickly', () => {
    const { element, animate } = setup(true);
    setUnfolded(element, true);
    expect(element.hidden).toBe(false);
    const [frames, options] = animate.mock.calls[0];
    expect(frames.map(({ height }) => height)).toEqual(['0px', '40px']);
    expect(options).toEqual({ duration: MOVE_MS, easing: 'steps(4)' });
  });

  it('is gone only after folding away', () => {
    const { element, animations } = setup(false);
    setUnfolded(element, false);
    expect(element.hidden).toBe(false);
    animations[0].onfinish!();
    expect(element.hidden).toBe(true);
  });

  it('comes back if that is asked for while it folds away', () => {
    const { element, animations } = setup(false);
    setUnfolded(element, false);
    setUnfolded(element, true);
    expect(animations[0].isCancelled).toBe(true);
    expect(animations).toHaveLength(2);
    expect(element.hidden).toBe(false);
  });

  it('does nothing if nothing changes', () => {
    const { element, animate } = setup(false);
    setUnfolded(element, true);
    expect(animate).not.toHaveBeenCalled();
  });

  it.each([
    ['in a closed menu', 0, false],
    ['with less movement', 40, true],
  ])('happens at once %s', (_, height, isLess) => {
    isReduced = isLess;
    const { element, animate } = setup(true, height);
    setUnfolded(element, true);
    expect(element.hidden).toBe(false);
    setUnfolded(element, false);
    expect(element.hidden).toBe(true);
    expect(animate).not.toHaveBeenCalled();
  });
});
