// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startPointerDrag } from '../ui/pointer-drag';
import { CLICK_MS, CLICK_TOLERANCE_PX, listenForRightClick } from './right-click';

let canvas: HTMLElement;
let stop: () => void;
const clicks: [number, number][] = [];

beforeEach(() => {
  vi.useFakeTimers();
  clicks.length = 0;
  canvas = document.createElement('canvas');
  document.body.replaceChildren(canvas);
  stop = listenForRightClick(canvas, (x, y) => clicks.push([x, y]));
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

const pointer = (type: string, clientX: number, button = 2): void => {
  const init = { bubbles: true, pointerId: 1, button, clientX, clientY: 40 };
  canvas.dispatchEvent(new PointerEvent(type, init));
};
/** @returns Whether the page can still see the browser's request for a menu. */
const menuRequest = (): boolean => {
  const seen = vi.fn();
  canvas.addEventListener('contextmenu', seen, { once: true });
  canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  canvas.removeEventListener('contextmenu', seen);
  return seen.mock.calls.length > 0;
};

it('reports a right click when the button is let go, without a request for a menu', () => {
  pointer('pointerdown', 30);
  expect(clicks).toEqual([]);
  pointer('pointermove', 32);
  pointer('pointerup', 32);
  expect(clicks).toEqual([[30, 40]]);
});

it('stops the request for a menu that belongs to the click, before or after the release', () => {
  pointer('pointerdown', 30);
  expect(menuRequest()).toBe(false);
  pointer('pointerup', 30);
  expect(menuRequest()).toBe(false);
  expect(clicks).toHaveLength(1);
  vi.advanceTimersByTime(1000);
  expect(menuRequest()).toBe(true);
});

it('ignores a drag, also one that comes back, and holding the button', () => {
  pointer('pointerdown', 30);
  pointer('pointermove', 60);
  pointer('pointermove', 30);
  pointer('pointerup', 30);
  pointer('pointerdown', 30);
  vi.advanceTimersByTime(CLICK_MS);
  pointer('pointerup', 30);
  expect(clicks).toEqual([]);
});

it('ignores a short flight with the keys, but not other keys', () => {
  const press = (code: string) =>
    canvas.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  pointer('pointerdown', 30);
  press('KeyD');
  pointer('pointerup', 30);
  expect(clicks).toEqual([]);
  pointer('pointerdown', 30);
  press('ShiftLeft');
  pointer('pointerup', 30);
  expect(clicks).toHaveLength(1);
});

it('ignores the other buttons', () => {
  pointer('pointerdown', 30, 0);
  pointer('pointerup', 30, 0);
  expect(clicks).toEqual([]);
});

it('leaves the pointer free during a click, and locks it for a drag or a hold', () => {
  const lock = vi.fn(() => Promise.resolve());
  canvas.requestPointerLock = lock;
  const move = vi.fn();
  canvas.addEventListener('pointerdown', (e) => {
    const startAfter = { distance: CLICK_TOLERANCE_PX, time: CLICK_MS };
    startPointerDrag(canvas, e, { lockPointer: true, startAfter, move });
  });
  pointer('pointerdown', 30);
  pointer('pointermove', 32);
  pointer('pointerup', 32);
  vi.advanceTimersByTime(CLICK_MS);
  expect(lock).not.toHaveBeenCalled();
  expect(move).not.toHaveBeenCalled();

  pointer('pointerdown', 30);
  pointer('pointermove', 40);
  pointer('pointermove', 43);
  expect(lock).toHaveBeenCalledTimes(1);
  expect(move.mock.calls.map(([dx]) => dx as number)).toEqual([10, 3]);
  pointer('pointerup', 43);

  pointer('pointerdown', 30);
  vi.advanceTimersByTime(CLICK_MS);
  expect(lock).toHaveBeenCalledTimes(2);
  pointer('pointerup', 30);
});

it('reads the mouse itself on Windows, and locks the usual way where that is not possible', async () => {
  const lock = vi.fn<(options?: PointerLockOptions) => Promise<void>>(() => Promise.resolve());
  canvas.requestPointerLock = lock;
  canvas.addEventListener('pointerdown', (e) => {
    startPointerDrag(canvas, e, { lockPointer: true, move: vi.fn() });
  });
  const drag = async (): Promise<void> => {
    pointer('pointerdown', 30);
    await vi.advanceTimersByTimeAsync(0);
    pointer('pointerup', 30);
  };
  const system = vi.spyOn(navigator, 'userAgent', 'get');
  system.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  await drag();
  expect(lock.mock.calls).toEqual([[{ unadjustedMovement: true }]]);
  lock.mockClear().mockRejectedValueOnce(new DOMException('', 'NotSupportedError'));
  await drag();
  expect(lock.mock.calls).toEqual([[{ unadjustedMovement: true }], []]);

  lock.mockClear();
  system.mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
  await drag();
  expect(lock.mock.calls).toEqual([[]]);
  system.mockRestore();
});
