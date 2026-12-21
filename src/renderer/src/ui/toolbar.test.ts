// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { Toolbar } from './toolbar';

it('shows the remembered instance count and reports when another is chosen', () => {
  const changed = vi.fn();
  const toolbar = new Toolbar(new Editor(), () => undefined, changed);
  const arrow = toolbar.element.querySelector<HTMLButtonElement>('.play-menu-button')!;
  const items = [...toolbar.element.querySelectorAll<HTMLButtonElement>('.play-option')];
  const checked = (): (string | null)[] => items.map((item) => item.getAttribute('aria-checked'));
  toolbar.playInstances = 2;
  expect([checked(), toolbar.playInstances]).toEqual([['false', 'true'], 2]);
  expect(arrow.title).toContain(': 2.');
  expect(changed).not.toHaveBeenCalled();

  // Choosing the same one again reports nothing.
  items[0]!.click();
  items[0]!.click();
  expect([checked(), toolbar.playInstances]).toEqual([['true', 'false'], 1]);
  expect(changed.mock.calls).toEqual([[1]]);
});
