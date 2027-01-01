import type { Position } from '../game/types';

const DRAG_THRESHOLD_PX = 10;
const ZOOM_PER_WHEEL_PIXEL = 0.0015;
/** Some mice scroll by lines instead of pixels. */
const PIXELS_PER_WHEEL_LINE = 33;

interface BoardInputHandlers {
  /** Converts viewport coordinates to a cell, or null outside the board. */
  pickCell(clientX: number, clientY: number): Position | null;
  onTap(position: Position): void;
  onHover(position: Position | null): void;
  onRotate(dx: number, dy: number): void;
  onPan(dx: number, dy: number): void;
  /** Zooms in on a point given in viewport coordinates. */
  onZoom(factor: number, clientX: number, clientY: number): void;
}

interface Point {
  x: number;
  y: number;
}

/**
 * What the pointers that are down are doing. A press becomes a drag once it moves far enough
 * and a pinch once a second finger joins. A pinch lasts until every finger is lifted, so that
 * the last one does not turn the board or place a ball.
 */
type Gesture =
  | { kind: 'press'; start: Point; canTap: boolean; pans: boolean }
  | { kind: 'drag'; pans: boolean }
  | { kind: 'pinch' };

/**
 * Turns pointer events on the canvas into taps and hovers, and into changes of the view:
 * dragging rotates, and two fingers or the right button move the board.
 */
export function attachBoardInput(element: HTMLElement, handlers: BoardInputHandlers) {
  /** Where each pointer that is down was last seen. */
  const pointers = new Map<number, Point>();
  let gesture: Gesture | null = null;

  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    const start = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, start);
    const isLeft = e.button === 0;
    gesture =
      pointers.size === 1
        ? { kind: 'press', start, canTap: isLeft, pans: !isLeft || e.shiftKey }
        : { kind: 'pinch' };
  });

  element.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    const point = { x: e.clientX, y: e.clientY };
    if (!last || !gesture) {
      // A finger has no hover state; showing one would leave a stale marker behind.
      if (e.pointerType !== 'touch') handlers.onHover(handlers.pickCell(point.x, point.y));
      return;
    }

    if (gesture.kind === 'press') {
      const { start, pans } = gesture;
      if (Math.hypot(point.x - start.x, point.y - start.y) > DRAG_THRESHOLD_PX) {
        gesture = { kind: 'drag', pans };
        // Keeps the drag going over buttons and outside the window.
        element.setPointerCapture(e.pointerId);
        handlers.onHover(null);
      }
      pointers.set(e.pointerId, point);
      return;
    }

    if (gesture.kind === 'drag') {
      const move = gesture.pans ? handlers.onPan : handlers.onRotate;
      move(point.x - last.x, point.y - last.y);
      pointers.set(e.pointerId, point);
      return;
    }

    const before = measurePinch(pointers);
    pointers.set(e.pointerId, point);
    const after = measurePinch(pointers);
    if (!before || !after) return;
    handlers.onPan(after.x - before.x, after.y - before.y);
    if (before.spread > 0) handlers.onZoom(after.spread / before.spread, after.x, after.y);
  });

  element.addEventListener('pointerup', (e) => {
    const isTap = gesture?.kind === 'press' && gesture.canTap && pointers.has(e.pointerId);
    release(e.pointerId);
    const position = isTap && handlers.pickCell(e.clientX, e.clientY);
    if (position) handlers.onTap(position);
  });

  element.addEventListener('pointercancel', (e) => release(e.pointerId));
  element.addEventListener('pointerleave', (e) => {
    release(e.pointerId);
    handlers.onHover(null);
  });

  element.addEventListener(
    'wheel',
    (e) => {
      // Pinching a trackpad would zoom the whole page.
      e.preventDefault();
      const pixels = e.deltaY * (e.deltaMode === 0 ? 1 : PIXELS_PER_WHEEL_LINE);
      handlers.onZoom(Math.exp(-pixels * ZOOM_PER_WHEEL_PIXEL), e.clientX, e.clientY);
    },
    { passive: false },
  );
  element.addEventListener('contextmenu', (e) => e.preventDefault());

  function release(pointerId: number) {
    pointers.delete(pointerId);
    if (pointers.size === 0) gesture = null;
  }
}

/** Midpoint of the first two fingers and the distance between them. */
function measurePinch(pointers: Map<number, Point>): (Point & { spread: number }) | null {
  const [a, b] = pointers.values();
  if (!b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) };
}
