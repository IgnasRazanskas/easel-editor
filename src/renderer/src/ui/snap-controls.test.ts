// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { Editor } from '../core/editor';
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
const stepsButton = (): HTMLButtonElement =>
  element.querySelector<HTMLButtonElement>('.snap-steps-button')!;
const popover = (): HTMLElement => element.querySelector<HTMLElement>('.snap-popover')!;
const input = (label: string): HTMLInputElement =>
  element.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

it('switches snapping on and off', () => {
  expect(toggle().getAttribute('aria-pressed')).toBe('false');
  toggle().click();
  expect(editor.snap.enabled).toBe(true);
  expect(toggle().getAttribute('aria-pressed')).toBe('true');
  editor.toggleSnap();
  expect(toggle().getAttribute('aria-pressed')).toBe('false');
});

it('opens the steps, and changes one when it is typed', () => {
  expect(popover().hidden).toBe(true);
  stepsButton().click();
  expect(popover().hidden).toBe(false);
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

it('closes the steps on a click elsewhere', () => {
  stepsButton().click();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(popover().hidden).toBe(true);
});
