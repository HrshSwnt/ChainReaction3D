import type { Position } from '../game/types';

const DRAG_THRESHOLD_PX = 10;

interface BoardInputHandlers {
  /** Converts viewport coordinates to a cell, or null outside the board. */
  pickCell(clientX: number, clientY: number): Position | null;
  onTap(position: Position): void;
  onHover(position: Position | null): void;
}

/** Turns pointer events on the canvas into cell taps and hovers. */
export function attachBoardInput(element: HTMLElement, handlers: BoardInputHandlers) {
  let press: { id: number; x: number; y: number } | null = null;

  element.addEventListener('pointerdown', (e) => {
    if (e.isPrimary && e.button === 0) press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });

  element.addEventListener('pointermove', (e) => {
    // A finger has no hover state; showing one would leave a stale ring behind.
    if (e.pointerType !== 'touch') handlers.onHover(handlers.pickCell(e.clientX, e.clientY));
  });

  element.addEventListener('pointerup', (e) => {
    if (press?.id !== e.pointerId) return;
    const distance = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    press = null;
    if (distance > DRAG_THRESHOLD_PX) return;

    const position = handlers.pickCell(e.clientX, e.clientY);
    if (position) handlers.onTap(position);
  });

  element.addEventListener('pointercancel', () => (press = null));
  element.addEventListener('pointerleave', () => {
    press = null;
    handlers.onHover(null);
  });
}
