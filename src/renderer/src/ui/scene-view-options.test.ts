// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { ViewOptions } from '../viewport/view-options';
import { SceneViewOptions } from './scene-view-options';

let changes: ViewOptions[];
let element: HTMLElement;

beforeEach(() => {
  changes = [];
  element = new SceneViewOptions((options) => changes.push(options)).element;
});

const button = (label: string): HTMLButtonElement =>
  [...element.querySelectorAll('button')].find((b) => b.textContent === label)!;

it('starts shaded, without reporting a change', () => {
  expect(button('Shaded').getAttribute('aria-checked')).toBe('true');
  expect(button('Wireframe').getAttribute('aria-checked')).toBe('false');
  expect(changes).toEqual([]);
});

it('switches between the draw modes', () => {
  button('Wireframe').click();
  expect(button('Wireframe').getAttribute('aria-checked')).toBe('true');
  expect(button('Shaded').getAttribute('aria-checked')).toBe('false');
  button('Shaded').click();
  expect(changes).toEqual([
    { drawMode: 'wireframe', shadows: false },
    { drawMode: 'shaded', shadows: false },
  ]);
});

it('toggles shadows', () => {
  button('Shadows').click();
  expect(button('Shadows').getAttribute('aria-pressed')).toBe('true');
  button('Shadows').click();
  expect(button('Shadows').getAttribute('aria-pressed')).toBe('false');
  expect(changes.map((options) => options.shadows)).toEqual([true, false]);
});

it('keeps the shadows choice while the view is a wireframe', () => {
  button('Shadows').click();
  button('Wireframe').click();
  expect(button('Shadows').disabled).toBe(true);
  button('Shaded').click();
  expect(button('Shadows').disabled).toBe(false);
  expect(changes.at(-1)).toEqual({ drawMode: 'shaded', shadows: true });
});
