// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { ViewAngle } from '../viewport/camera-math';
import { SceneViewAngles } from './scene-view-angles';

let angles: ViewAngle[];
let projections: boolean[];
let element: HTMLElement;

beforeEach(() => {
  angles = [];
  projections = [];
  element = new SceneViewAngles(
    (angle) => angles.push(angle),
    (orthographic) => projections.push(orthographic),
  ).element;
});

const button = (label: string): HTMLButtonElement =>
  [...element.querySelectorAll('button')].find((b) => b.textContent === label)!;

it('has a button for each angle', () => {
  for (const label of ['Top', 'Bottom', 'Front', 'Back', 'Left', 'Right']) button(label).click();
  expect(angles).toEqual(['top', 'bottom', 'front', 'back', 'left', 'right']);
});

it('starts in perspective, without reporting a change', () => {
  expect(button('Perspective').getAttribute('aria-checked')).toBe('true');
  expect(button('Orthographic').getAttribute('aria-checked')).toBe('false');
  expect(projections).toEqual([]);
});

it('switches between perspective and orthographic', () => {
  button('Orthographic').click();
  expect(button('Orthographic').getAttribute('aria-checked')).toBe('true');
  button('Perspective').click();
  expect(projections).toEqual([true, false]);
});
