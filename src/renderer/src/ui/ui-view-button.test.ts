// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Editor } from '../core/editor';
import { SceneViewOptions } from './scene-view-options';
import { UiViewButton } from './ui-view-button';

it('switches to the UI, where there are no draw modes and no grid, but not while a game plays', () => {
  const editor = new Editor();
  const options = new SceneViewOptions(() => undefined);
  const button = new UiViewButton(editor, (isShown) => options.showForUi(isShown));
  const { element } = button;
  const modes = options.element.querySelector<HTMLElement>('[role="radiogroup"]')!;

  element.click();
  expect(editor.uiView).toBe(true);
  expect(element.getAttribute('aria-pressed')).toBe('true');
  expect(modes.hidden).toBe(true);

  button.lock(true);
  element.click();
  expect(editor.uiView).toBe(true);
  expect(modes.hidden).toBe(false);

  button.lock(false);
  expect(modes.hidden).toBe(true);
  element.click();
  expect(editor.uiView).toBe(false);
  expect(modes.hidden).toBe(false);
});
