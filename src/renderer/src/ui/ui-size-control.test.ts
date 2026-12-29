// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Editor } from '../core/editor';
import { dragUiSize } from '../core/ui-size';
import { UiSizeControl } from './ui-size-control';

it('chooses the window that the UI is shown for, and leaves the scene as it is', () => {
  const editor = new Editor();
  const hud = editor.createUi('overlay-screen');
  const { element } = new UiSizeControl(editor);
  document.body.replaceChildren(element);
  const button = (name: string) =>
    [...element.querySelectorAll('button')].find(
      (each) => each.firstChild?.textContent === name || each.ariaLabel === name,
    )!;
  const isPressed = (name: string) => button(name).getAttribute('aria-pressed') === 'true';
  const changes: unknown[] = [];
  editor.scene.events.on('change', (change) => changes.push(change));

  expect(isPressed('Resolution of the Screen')).toBe(true);
  button('16:9').click();
  expect(editor.uiSize).toEqual({ width: 1920, height: 1080 });
  expect([isPressed('16:9'), isPressed('Full HD'), isPressed('HD')]).toEqual([true, true, false]);

  // What is chosen next stays upright.
  button('Swap width and height').click();
  button('Android phone').click();
  expect(editor.uiSize).toEqual({ width: 1080, height: 2400 });
  expect([isPressed('20:9'), isPressed('Android phone')]).toEqual([true, true]);

  const width = element.querySelector<HTMLInputElement>('[aria-label="Preview width"]')!;
  width.value = '3';
  width.dispatchEvent(new Event('change'));
  expect(editor.uiSize).toEqual({ width: 50, height: 2400 });
  expect(width.value).toBe('50');

  button('Resolution of the Screen').click();
  expect(editor.uiSize).toBeNull();
  expect(width.value).toBe('1280');
  expect(changes).toEqual([]);
  expect(hud.getComponentByType('screen')!.getProperty('resolution')).toEqual([1280, 720]);
});

it('keeps the middle of the window while a side is dragged', () => {
  const size = { width: 1280, height: 720 };
  expect(dragUiSize(size, { x: 1, y: 0 }, [-100, 50])).toEqual({ width: 1080, height: 720 });
  expect(dragUiSize(size, { x: -1, y: 1 }, [-10.2, 9999])).toEqual({ width: 1300, height: 10000 });
});
