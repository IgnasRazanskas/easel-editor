// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu, isMenuOpen } from './context-menu';
import { InspectorPanel } from './inspector-panel';

let editor: Editor;
let a: GameObject;
let b: GameObject;

beforeEach(() => {
  closeContextMenu();
  editor = new Editor();
  document.body.replaceChildren(new InspectorPanel(editor).element);
  [a, b] = [editor.createEmpty(), editor.createEmpty()];
  editor.select(a);
});

const iconButton = (): HTMLButtonElement => document.querySelector('.object-icon-button')!;
const button = (title: string): HTMLButtonElement =>
  document.querySelector(`.scene-icon-picker button[title="${title}"]`)!;
const isPressed = (title: string): boolean => button(title).getAttribute('aria-pressed') === 'true';

it('gives an object an icon, which the header shows', () => {
  iconButton().click();
  expect(isPressed('No icon')).toBe(true);
  button('Color green').click(); // for the icon that is chosen next
  expect(a.sceneIcon).toBeNull();
  button('Flag').click();
  expect(a.sceneIcon).toEqual({ icon: 'flag', color: 'green' });
  expect(isMenuOpen()).toBe(true);
  expect([isPressed('Flag'), isPressed('Color green'), isPressed('No icon')]).toEqual([
    true,
    true,
    false,
  ]);
  expect(iconButton().classList.contains('colored')).toBe(true);

  button('Label, red').click();
  expect(a.sceneIcon).toEqual({ icon: 'label', color: 'red' });
  button('No icon').click();
  expect(a.sceneIcon).toBeNull();
  expect(iconButton().classList.contains('colored')).toBe(false);
  editor.undo();
  expect(a.sceneIcon).toEqual({ icon: 'label', color: 'red' });
  expect(iconButton().classList.contains('colored')).toBe(true);
});

it('changes all selected objects, and only the color of different icons', () => {
  a.setSceneIcon({ icon: 'star', color: 'red' });
  b.setSceneIcon({ icon: 'label', color: 'blue' });
  editor.setSelection([a, b]);
  expect(iconButton().classList.contains('colored')).toBe(false);
  iconButton().click();
  expect([isPressed('No icon'), isPressed('Star')]).toEqual([false, false]);
  button('Color teal').click();
  expect([a.sceneIcon, b.sceneIcon]).toEqual([
    { icon: 'star', color: 'teal' },
    { icon: 'label', color: 'teal' },
  ]);
  button('Pin').click();
  expect([a.sceneIcon, b.sceneIcon]).toEqual(Array(2).fill({ icon: 'pin', color: 'teal' }));
});
