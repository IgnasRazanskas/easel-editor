// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_VIEW_OPTIONS, type ViewOptions } from '../viewport/view-options';
import { SceneViewOptions } from './scene-view-options';

let changes: ViewOptions[];
let element: HTMLElement;

beforeEach(() => {
  changes = [];
  element = new SceneViewOptions((options) => changes.push(options)).element;
  document.body.replaceChildren(element);
});

const button = (label: string): HTMLButtonElement =>
  [...element.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
  )!;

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
    { ...DEFAULT_VIEW_OPTIONS, drawMode: 'wireframe' },
    DEFAULT_VIEW_OPTIONS,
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
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, shadows: true });
});

it('toggles the grid in wireframe independently of gizmos', () => {
  const grid = button('Grid');
  expect(grid.getAttribute('aria-pressed')).toBe('true');
  button('Wireframe').click();
  grid.click();
  expect(grid.getAttribute('aria-pressed')).toBe('false');
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, drawMode: 'wireframe', grid: false });

  button('Gizmos').click();
  expect(grid.getAttribute('aria-pressed')).toBe('false');
  grid.click();
  expect(grid.getAttribute('aria-pressed')).toBe('true');
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, drawMode: 'wireframe', gizmos: false });
});

it('keeps individual gizmo choices when the master switch is toggled', () => {
  const master = button('Gizmos');
  const icon = [...element.querySelectorAll('label')]
    .find((label) => label.textContent === 'Camera Icons')!
    .querySelector('input')!;
  expect(master.getAttribute('aria-pressed')).toBe('true');
  expect(icon.checked).toBe(true);

  icon.click();
  master.click();
  expect(master.getAttribute('aria-pressed')).toBe('false');
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, gizmos: false, cameraIcons: false });

  master.click();
  expect(master.getAttribute('aria-pressed')).toBe('true');
  expect(icon.checked).toBe(false);
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, cameraIcons: false });
});
