import { prefersReducedMotion } from '../reducedMotion';

/** Short enough that nobody ever waits for it. `--move-time` in styles.css is the same. */
export const MOVE_MS = 200;

/** Elements that are still on screen while they fold away. */
const folding = new WeakMap<HTMLElement, Animation>();

/**
 * Shows or hides an element like `hidden`, but by unfolding it, so that what is below makes room
 * rather than jumping.
 */
export function setUnfolded(element: HTMLElement, isShown: boolean) {
  const leaving = folding.get(element);
  if (isShown === (!element.hidden && !leaving)) return;
  leaving?.cancel();
  folding.delete(element);
  element.hidden = false;
  // It can be out of sight in a closed menu, or left out on small screens.
  if (element.offsetHeight === 0 || prefersReducedMotion()) {
    element.hidden = !isShown;
    return;
  }
  const { marginTop, marginBottom } = getComputedStyle(element);
  const open = { height: `${element.offsetHeight}px`, marginTop, marginBottom, opacity: 1 };
  const closed = { height: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 };
  const frames = isShown ? [closed, open] : [open, closed];
  const animation = element.animate(
    frames.map((frame) => ({ ...frame, overflow: 'clip' })),
    { duration: MOVE_MS, easing: getEasing('--slide-ease') },
  );
  if (isShown) return;
  folding.set(element, animation);
  animation.onfinish = () => {
    folding.delete(element);
    element.hidden = true;
  };
}

/** Draws attention to something that just changed. */
export function pop(element: Element, from = 0.9) {
  if (prefersReducedMotion()) return;
  const easing = getEasing('--move-ease');
  element.animate([{ scale: from }, { scale: 1 }], { duration: MOVE_MS, easing });
}

/** Counts the number in a text up or down. The last text is always that of `to`. */
export function countTo(
  element: HTMLElement,
  from: number,
  to: number,
  format: (value: number) => string = String,
) {
  // Browsers draw nothing while the page is out of sight.
  const isStill = from === to || document.hidden || prefersReducedMotion();
  element.textContent = format(isStill ? to : from);
  if (isStill) return;
  const start = performance.now();
  const step = (now: number) => {
    const part = Math.min(1, Math.max(0, now - start) / MOVE_MS);
    element.textContent = format(Math.round(from + (to - from) * part));
    if (part < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Every style moves in its own way, which the style sheets decide. */
export function getEasing(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'ease-out';
}
