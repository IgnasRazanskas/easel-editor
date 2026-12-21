// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { Toolbar } from './toolbar';

it('shows the remembered instance count and reports when another is chosen', () => {
  const changed = vi.fn();
  const toolbar = new Toolbar(new Editor(), () => undefined, changed);
  const select = toolbar.element.querySelector<HTMLSelectElement>('.play-instances')!;
  toolbar.playInstances = 2;
  expect([select.value, toolbar.playInstances]).toEqual(['2', 2]);
  expect(select.title).toContain(': 2.');
  expect(changed).not.toHaveBeenCalled();

  select.value = '1';
  select.dispatchEvent(new Event('change'));
  expect(changed.mock.calls).toEqual([[1]]);
});
