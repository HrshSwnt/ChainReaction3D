import { describe, expect, it, vi } from 'vitest';
import { attachBoardInput } from './boardInput';

interface Options {
  id?: number;
  type?: string;
  button?: number;
  shiftKey?: boolean;
}

/** Every 100 pixels is a cell, and nothing is left of or above zero. */
function setup() {
  const element = Object.assign(new EventTarget(), { setPointerCapture: vi.fn() });
  const handlers = {
    pickCell: (x: number, y: number) =>
      x < 0 || y < 0 ? null : { x: Math.floor(x / 100), y: Math.floor(y / 100) },
    onTap: vi.fn(),
    onHover: vi.fn(),
    onRotate: vi.fn(),
    onPan: vi.fn(),
    onZoom: vi.fn(),
  };
  attachBoardInput(element as unknown as HTMLElement, handlers);

  const send = (type: string, props: object) => {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    element.dispatchEvent(event);
    return event;
  };
  const point =
    (type: string) =>
    (x: number, y: number, { id = 1, type: pointerType = 'mouse', ...rest }: Options = {}) =>
      send(type, { pointerId: id, pointerType, button: 0, clientX: x, clientY: y, ...rest });
  return {
    element,
    ...handlers,
    send,
    down: point('pointerdown'),
    move: point('pointermove'),
    up: point('pointerup'),
    leave: point('pointerleave'),
    cancel: point('pointercancel'),
  };
}

const finger = (id: number) => ({ id, type: 'touch' });

describe('board input', () => {
  it('taps a cell, even if the pointer trembles', () => {
    const { down, move, up, onTap, onRotate } = setup();
    down(150, 250);
    move(155, 253);
    up(155, 253);
    expect(onTap).toHaveBeenCalledExactlyOnceWith({ x: 1, y: 2 });
    expect(onRotate).not.toHaveBeenCalled();
  });

  it('ignores taps beside the board and with the right button', () => {
    const { down, up, onTap } = setup();
    down(-5, 50);
    up(-5, 50);
    down(50, 50, { button: 2 });
    up(50, 50, { button: 2 });
    expect(onTap).not.toHaveBeenCalled();
  });

  it('turns the board by dragging, without a jump or a tap', () => {
    const { element, down, move, up, onTap, onRotate, onHover } = setup();
    down(100, 100);
    move(112, 100);
    expect(onRotate).not.toHaveBeenCalled();
    expect(element.setPointerCapture).toHaveBeenCalledWith(1);
    expect(onHover).toHaveBeenLastCalledWith(null);
    move(115, 104);
    // Coming back to where it started does not make it a tap.
    move(100, 100);
    up(100, 100);
    expect(onRotate.mock.calls).toEqual([
      [3, 4],
      [-15, -4],
    ]);
    expect(onTap).not.toHaveBeenCalled();
  });

  it.each([{ button: 2 }, { shiftKey: true }])('moves the board by dragging with %o', (options) => {
    const { down, move, onPan, onRotate } = setup();
    down(100, 100, options);
    move(120, 100);
    move(125, 103);
    expect(onPan).toHaveBeenCalledExactlyOnceWith(5, 3);
    expect(onRotate).not.toHaveBeenCalled();
  });

  it('zooms and moves with two fingers, and does nothing else until both are lifted', () => {
    const { down, move, up, onPan, onZoom, onTap, onRotate } = setup();
    down(100, 100, finger(1));
    down(200, 100, finger(2));
    move(300, 100, finger(2));
    expect(onPan).toHaveBeenCalledExactlyOnceWith(50, 0);
    expect(onZoom).toHaveBeenCalledExactlyOnceWith(2, 200, 100);

    up(300, 100, finger(2));
    move(150, 150, finger(1));
    up(150, 150, finger(1));
    expect(onPan).toHaveBeenCalledOnce();
    expect(onRotate).not.toHaveBeenCalled();
    expect(onTap).not.toHaveBeenCalled();

    down(150, 150, finger(3));
    up(150, 150, finger(3));
    expect(onTap).toHaveBeenCalledOnce();
  });

  it('zooms with the wheel instead of scrolling the page', () => {
    const { send, onZoom } = setup();
    const event = send('wheel', { deltaY: -100, deltaMode: 0, clientX: 30, clientY: 40 });
    expect(event.defaultPrevented).toBe(true);
    send('wheel', { deltaY: 3, deltaMode: 1, clientX: 30, clientY: 40 });
    const [[closer, ...at], [farther]] = onZoom.mock.calls;
    expect(closer).toBeGreaterThan(1);
    expect(at).toEqual([30, 40]);
    expect(farther).toBeLessThan(1);
  });

  it('shows where a mouse is, but not where a finger was', () => {
    const { move, leave, onHover } = setup();
    move(150, 50);
    expect(onHover).toHaveBeenLastCalledWith({ x: 1, y: 0 });
    leave(-1, 50);
    expect(onHover).toHaveBeenLastCalledWith(null);
    onHover.mockClear();
    move(150, 50, finger(2));
    expect(onHover).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'leave'] as const)('forgets a press after a pointer %s', (end) => {
    const input = setup();
    input.down(50, 50);
    input[end](50, 50);
    input.up(50, 50);
    expect(input.onTap).not.toHaveBeenCalled();
  });
});
