// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { WorldUiComponent } from '../core/components/world-ui';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { InspectorPanel } from './inspector-panel';

let editor: Editor;
let inspector: HTMLElement;
let object: GameObject;

beforeEach(() => {
  editor = new Editor();
  inspector = new InspectorPanel(editor).element;
  document.body.replaceChildren(inspector);
  object = editor.createUi('panel');
  object.transform.setPosition([30, -20, 2]);
});

const element = () => object.getComponentByType('element') as WorldUiComponent;

const preset = (name: string) =>
  inspector.querySelector<HTMLButtonElement>(`.anchor-preset[aria-label="${name}"]`)!;

const field = (name: string) =>
  [...inspector.querySelectorAll('.field-label')].find(({ textContent }) => textContent === name)!
    .parentElement!;

it('has an outline and a shadow only for texts', () => {
  const names = ['Outline Color', 'Outline Thickness', 'Shadow Color', 'Shadow Offset'];
  expect(names.map((name) => field(name).hidden)).toEqual([true, true, true, true]);
  element().setProperty('kind', 'text');
  expect(names.map((name) => field(name).hidden)).toEqual([false, false, false, false]);
  expect(field('Outline Color').querySelector('[aria-haspopup="dialog"]')).not.toBeNull();
});

it('shows the limits of Auto Size only with it, and Max Lines only where there can be several', () => {
  const names = ['Letter Spacing', 'Auto Size', 'Min Font Size', 'Max Lines'];
  const hidden = () => names.map((name) => field(name).hidden);
  expect(hidden()).toEqual([true, true, true, true]);
  element().setProperty('kind', 'text');
  expect(hidden()).toEqual([false, false, true, true]);
  element().setProperty('autoSize', true);
  expect(hidden()).toEqual([false, false, false, !element().getProperty('wrapLines')]);
  element().setProperty('wrapLines', !element().getProperty('wrapLines'));
  expect(hidden()[3]).toBe(!element().getProperty('wrapLines'));
  element().setProperty('kind', 'image');
  expect(hidden()).toEqual([true, true, true, true]);
});

describe('anchor presets', () => {
  it('puts the Element in a corner of its parent', () => {
    preset('Top Left').click();
    expect(element().getProperty('anchor')).toEqual([0, 1, 0, 1]);
    expect(element().getProperty('pivot')).toEqual([0, 1]);
    expect(object.transform.position).toEqual([0, 0, 2]);
    expect(preset('Top Left').getAttribute('aria-pressed')).toBe('true');
  });

  it('stretches the width or both axes without a margin', () => {
    element().setProperty('margin', [1, 2, 3, 4]);
    preset('Top, Stretch Width').click();
    expect(element().getProperty('anchor')).toEqual([0, 1, 1, 1]);
    expect(element().getProperty('pivot')).toEqual([0.5, 1]);
    expect(element().getProperty('margin')).toEqual([0, 0, 0, 0]);
    preset('Stretch All').click();
    expect(element().getProperty('anchor')).toEqual([0, 0, 1, 1]);
    expect(preset('Top, Stretch Width').getAttribute('aria-pressed')).toBe('false');
  });

  it('is one undo step', () => {
    const before = element().getProperty('anchor');
    preset('Bottom Right').click();
    editor.history.undo();
    expect(element().getProperty('anchor')).toEqual(before);
    expect(object.transform.position).toEqual([30, -20, 2]);
  });
});
