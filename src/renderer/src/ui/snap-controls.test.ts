// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { SNAP_BASES, SNAP_MODES } from '../core/snapping';
import { SnapControls } from './snap-controls';

let editor: Editor;
let element: HTMLElement;

beforeEach(() => {
  document.body.replaceChildren();
  editor = new Editor();
  element = new SnapControls(editor).element;
  document.body.append(element);
});

const toggle = (): HTMLButtonElement => element.querySelector<HTMLButtonElement>('.snap-button')!;
const optionsButton = (): HTMLButtonElement =>
  element.querySelector<HTMLButtonElement>('.snap-options-button')!;
const popover = (): HTMLElement => element.querySelector<HTMLElement>('.snap-popover')!;
const input = (label: string): HTMLInputElement =>
  element.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const radios = (name: string): HTMLInputElement[] => [
  ...element.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`),
];
const choose = (value: string): void =>
  element.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!.click();
/** The labels of the numbers that are shown. */
const shownAmounts = (): (string | null)[] =>
  [...element.querySelectorAll<HTMLElement>('.snap-amount')]
    .filter((row) => !row.hidden)
    .map((row) => row.querySelector('.snap-amount-label')!.textContent);

it('switches snapping on and off', () => {
  expect(toggle().getAttribute('aria-pressed')).toBe('false');
  toggle().click();
  expect(editor.snap.enabled).toBe(true);
  expect(toggle().getAttribute('aria-pressed')).toBe('true');
  editor.toggleSnap();
  expect(toggle().getAttribute('aria-pressed')).toBe('false');
});

it('opens the options without switching snapping, and changes a step when it is typed', () => {
  expect(popover().hidden).toBe(true);
  optionsButton().click();
  expect(popover().hidden).toBe(false);
  expect(editor.snap.enabled).toBe(false);
  expect(input('Move').value).toBe('1');
  expect(input('Rotate').value).toBe('15');
  expect(input('Scale').value).toBe('0.1');

  input('Rotate').value = '22,5';
  input('Rotate').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(editor.snap.rotate).toBe(22.5);

  input('Move').value = 'abc';
  input('Move').dispatchEvent(new Event('change'));
  expect(editor.snap.move).toBe(1);
  expect(input('Move').value).toBe('1');

  input('Scale').value = '500';
  input('Scale').dispatchEvent(new Event('change'));
  expect(input('Scale').value).toBe('100');
});

it('offers every snap mode and base, and chooses them without closing', () => {
  expect(radios('snap-mode').map((radio) => radio.value)).toEqual(SNAP_MODES);
  expect(radios('snap-base').map((radio) => radio.value)).toEqual(SNAP_BASES);
  optionsButton().click();
  expect(document.activeElement).toBe(radios('snap-mode')[0]);

  choose('face-center');
  choose('median');
  expect(editor.snap).toMatchObject({ enabled: false, mode: 'face-center', base: 'median' });
  expect(popover().hidden).toBe(false);
  expect(toggle().title).toContain('Face Center');

  editor.setSnap({ mode: 'edge', base: 'active' });
  const checked = [...radios('snap-mode'), ...radios('snap-base')].filter((r) => r.checked);
  expect(checked.map((radio) => radio.value)).toEqual(['edge', 'active']);
});

it('shows the properties of the mode, and the base where it matters', () => {
  const base = radios('snap-base')[0]!.closest('fieldset')!;
  expect(shownAmounts()).toEqual(['Move', 'Rotate', 'Scale']);
  expect(base.disabled).toBe(true);
  choose('grid');
  expect(shownAmounts()).toEqual(['Grid size', 'Rotate', 'Scale']);
  expect(base.disabled).toBe(false);
  for (const mode of ['vertex', 'edge', 'edge-center', 'edge-perpendicular']) {
    choose(mode);
    expect(shownAmounts()).toEqual(['Distance', 'Rotate', 'Scale']);
  }
  for (const mode of ['face', 'volume', 'face-center']) {
    choose(mode);
    expect(shownAmounts()).toEqual(['Rotate', 'Scale']);
  }

  choose('grid');
  input('Grid size').value = '0.5';
  input('Grid size').dispatchEvent(new Event('change'));
  expect(editor.snap).toMatchObject({ grid: 0.5, move: 1 });
});

it('closes the options on a click elsewhere', () => {
  optionsButton().click();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(popover().hidden).toBe(true);
});

it('closes the options on Escape, dropping what was typed, and keeps the keys to itself', () => {
  const listener = vi.fn();
  document.body.addEventListener('keydown', listener);
  const press = (target: HTMLElement, key: string): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  };
  optionsButton().click();
  press(radios('snap-mode')[0]!, 'ArrowDown');
  input('Move').focus();
  input('Move').value = '7';
  press(input('Move'), 'Escape');
  expect(listener).not.toHaveBeenCalled();
  expect(popover().hidden).toBe(true);
  expect(document.activeElement).toBe(optionsButton());
  expect(editor.snap.move).toBe(1);
  expect(input('Move').value).toBe('1');

  optionsButton().click();
  press(radios('snap-mode')[0]!, 'w');
  expect(listener).toHaveBeenCalledTimes(1);
});
