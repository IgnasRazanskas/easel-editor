// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listenForRightClick } from './right-click';

let canvas: HTMLElement;
let stop: () => void;
const clicks: [number, number][] = [];

beforeEach(() => {
  vi.useFakeTimers();
  clicks.length = 0;
  canvas = document.createElement('canvas');
  stop = listenForRightClick(canvas, (x, y) => clicks.push([x, y]));
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

const pointer = (target: EventTarget, type: string, init: PointerEventInit): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, ...init }));
};
const menuRequest = (): void => {
  window.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }));
};

it('reports a right click when the browser asks for a menu after the button is let go', () => {
  pointer(canvas, 'pointerdown', { button: 2, clientX: 30, clientY: 40 });
  pointer(document, 'pointerup', { button: 2, clientX: 30, clientY: 40 });
  expect(clicks).toEqual([]);
  menuRequest();
  expect(clicks).toEqual([[30, 40]]);
});

it('reports a right click once the button is let go if the menu was asked for before', () => {
  pointer(canvas, 'pointerdown', { button: 2, clientX: 30, clientY: 40 });
  menuRequest();
  expect(clicks).toEqual([]);
  pointer(document, 'pointerup', { button: 2, clientX: 31, clientY: 40 });
  expect(clicks).toEqual([[30, 40]]);
});

it('ignores a right drag, which flies the camera', () => {
  pointer(canvas, 'pointerdown', { button: 2, clientX: 30, clientY: 40 });
  pointer(document, 'pointermove', { clientX: 60, clientY: 40 });
  pointer(document, 'pointerup', { button: 2, clientX: 60, clientY: 40 });
  menuRequest();
  expect(clicks).toEqual([]);
});

it('ignores the other buttons and menu requests that are not after a right click', () => {
  pointer(canvas, 'pointerdown', { button: 0, clientX: 30, clientY: 40 });
  pointer(document, 'pointerup', { button: 0, clientX: 30, clientY: 40 });
  menuRequest();
  pointer(canvas, 'pointerdown', { button: 2, clientX: 30, clientY: 40 });
  pointer(document, 'pointerup', { button: 2, clientX: 30, clientY: 40 });
  vi.advanceTimersByTime(1000);
  menuRequest();
  expect(clicks).toEqual([]);
});
