// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import { handleShortcut, type CommandContext } from './commands';
import { closeContextMenu, showContextMenu } from './context-menu';

const listeners = new AbortController();

afterEach(() => {
  listeners.abort();
  closeContextMenu();
});

it('closes on Escape without clearing the selection', () => {
  const editor = new Editor();
  const ctx = { editor, exitFullscreen: () => false } as unknown as CommandContext;
  // The editor listens before any menu opens.
  window.addEventListener('keydown', (e) => void handleShortcut(ctx, e), {
    signal: listeners.signal,
  });
  const object = editor.createEmpty();
  showContextMenu(0, 0, [{ label: 'Copy', action: () => undefined }]);

  const pressEscape = () =>
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  pressEscape();
  expect(document.querySelector('.menu')).toBeNull();
  expect(editor.selection).toEqual([object]);

  // Without a menu it clears the selection.
  pressEscape();
  expect(editor.selection).toEqual([]);
});
