// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { ViewAngle } from './camera-math';
import { ViewGizmo } from './view-gizmo';

let calls: string[];
let container: HTMLElement;
let gizmo: ViewGizmo;
let reachedScene: number;

beforeEach(() => {
  document.body.replaceChildren();
  calls = [];
  reachedScene = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  container.addEventListener('pointerdown', () => reachedScene++);
  gizmo = new ViewGizmo(container, {
    align: (angle: ViewAngle) => calls.push(`align ${angle}`),
    toggleProjection: () => calls.push('projection'),
    reset: () => calls.push('reset'),
    orbit: (dx, dy) => calls.push(`orbit ${dx} ${dy}`),
  });
  gizmo.update(35, -25, false);
});

const part = (name: string): Element => container.querySelector(`[data-part="${name}"]`)!;
const label = (): HTMLButtonElement => container.querySelector('.view-gizmo-label')!;

function pointer(type: string, target: EventTarget, init: PointerEventInit = {}): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init }));
}

function click(target: Element, init: PointerEventInit = {}): void {
  pointer('pointerdown', target, init);
  pointer('pointerup', document, init);
}

it('sits in the scene view with a cone for every side and a cube', () => {
  expect(container.querySelector('.view-gizmo')).not.toBeNull();
  for (const angle of ['top', 'bottom', 'front', 'back', 'left', 'right']) {
    expect(part(angle).querySelector('polygon')!.getAttribute('points')).toMatch(/\d/);
  }
  expect(part('cube')).not.toBeNull();
  const letters = [...container.querySelectorAll('text')].map((t) => t.textContent);
  expect(letters.sort()).toEqual(['X', 'Y', 'Z']);
});

it('looks from the side of the cone that is clicked', () => {
  click(part('right').querySelector('polygon')!);
  click(part('top').querySelector('text')!);
  click(part('back'));
  expect(calls).toEqual(['align right', 'align top', 'align back']);
});

it('switches the projection from the cube and from the label', () => {
  click(part('cube').querySelector('polygon')!);
  click(label());
  expect(calls).toEqual(['projection', 'projection']);
});

it('goes back to the default angle on Shift+click on the cube', () => {
  click(part('cube').querySelector('polygon')!, { shiftKey: true });
  expect(calls).toEqual(['reset']);
});

it('orbits when dragged, without clicking what it was dragged from', () => {
  pointer('pointerdown', part('front'), { clientX: 10, clientY: 10 });
  pointer('pointermove', document, { clientX: 12, clientY: 10 });
  pointer('pointermove', document, { clientX: 20, clientY: 15 });
  pointer('pointerup', document);
  expect(calls).toEqual(['orbit 8 5']);
});

it('keeps its clicks from the scene, but lets other buttons through', () => {
  click(part('cube').querySelector('polygon')!);
  expect(reachedScene).toBe(0);
  pointer('pointerdown', part('cube'), { button: 2 });
  expect(reachedScene).toBe(1);
  pointer('pointerdown', part('cube'), { altKey: true });
  expect(reachedScene).toBe(2);
});

it('names the projection, and the side it looks from when it looks along an axis', () => {
  expect(label().textContent).toBe('Persp');
  gizmo.update(35, -25, true);
  expect(label().textContent).toBe('Iso');
  gizmo.update(0, -90, true);
  expect(label().textContent).toBe('Top · Iso');
  gizmo.update(90, 0, false);
  expect(label().textContent).toBe('Right · Persp');
});

it('fades out the cone that points at the viewer, so it does not hide the cube', () => {
  gizmo.update(0, 0, false); // looking from the front, along -Z
  expect(part('front').classList.contains('hidden')).toBe(true);
  expect(part('back').classList.contains('hidden')).toBe(false);
  expect(part('right').classList.contains('hidden')).toBe(false);
});

it('switches the projection with the keyboard on the label', () => {
  label().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
  expect(calls).toEqual(['projection']);
});
