// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import { SpaceMenu } from './space-menu';

let editor: Editor;
let element: HTMLElement;

beforeEach(() => {
  document.body.replaceChildren();
  editor = new Editor();
  element = new SpaceMenu(editor).element;
  document.body.append(element);
});

const button = (): HTMLButtonElement =>
  element.querySelector<HTMLButtonElement>('button[aria-label="Gizmo space"]')!;
const items = (): HTMLButtonElement[] => [
  ...element.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
];
const item = (label: string): HTMLButtonElement => items().find((i) => i.textContent === label)!;

it('lists the spaces like Blender, with the current one checked', () => {
  expect(items().map((i) => i.textContent)).toEqual([
    'Global',
    'Local',
    'Normal',
    'View',
    'Parent',
  ]);
  expect(button().textContent).toBe('Global');
  expect(button().getAttribute('aria-haspopup')).toBe('menu');
  expect(item('Global').getAttribute('aria-checked')).toBe('true');
  expect(item('View').getAttribute('aria-checked')).toBe('false');
});

it('chooses a space from the menu', () => {
  item('View').click();
  expect(editor.space).toBe('view');
  expect(button().textContent).toBe('View');
  expect(item('View').getAttribute('aria-checked')).toBe('true');
  expect(item('Global').getAttribute('aria-checked')).toBe('false');
});

it('says in its tooltip where X goes', () => {
  expect(button().title).toContain('press X for Local');
  item('Parent').click();
  expect(button().title).toContain('press X for Global');
  editor.toggleSpace();
  expect(button().textContent).toBe('Global');
  expect(button().title).toContain('press X for Parent');
});
