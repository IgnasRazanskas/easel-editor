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
  names.push('Shadow Softness');
  expect(names.filter((name) => !field(name).hidden)).toEqual([]);
  element().setProperty('kind', 'text');
  expect(names.filter((name) => !field(name).hidden)).toEqual(names);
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

it('has a slider from Width to Height for the Scale Blend of an overlay', () => {
  const hud = editor.createUi('overlay-screen');
  const row = field('Scale Blend');
  expect(
    [...row.querySelectorAll('.slider-ends > *')].map(({ textContent }) => textContent),
  ).toEqual(['Width', 'Height']);
  const slider = row.querySelector<HTMLInputElement>('input[type="range"]')!;
  expect([slider.min, slider.value, slider.max]).toEqual(['0', '0.5', '1']);
  slider.value = '1';
  slider.dispatchEvent(new Event('input'));
  expect(hud.getComponentByType('screen')!.getProperty('scaleBlend')).toBe(1);
  hud.getComponentByType('screen')!.setProperty('space', 'world');
  expect(row.hidden).toBe(true);
});

it('has corners and a border for images, and a gradient also for texts', () => {
  const names = ['Color', 'Colors', 'Gradient'];
  names.push('Corner Radius', 'Each Corner', 'Border Width', 'Border Color');
  const shown = () => names.filter((name) => !field(name).hidden);
  expect(shown()).toEqual(['Color', 'Gradient', 'Corner Radius', 'Each Corner', 'Border Width']);
  element().setProperties({ borderWidth: 2, gradient: 'vertical' });
  expect(shown()).toEqual(names.slice(1));
  // A mask only cuts.
  element().setProperty('mask', true);
  expect(shown()).toEqual(['Color', 'Corner Radius', 'Each Corner']);
  element().setProperties({ mask: false, kind: 'text' });
  expect(shown()).toEqual(['Colors', 'Gradient']);
  element().setProperty('kind', 'group');
  expect(shown()).toEqual([]);
});

it('has one picker for both colors of a gradient, each with its opacity', () => {
  element().setProperties({
    color: [1, 0, 0, 1],
    gradient: 'vertical',
    gradientColor: [0, 0, 1, 0.5],
  });
  const picker = field('Colors').querySelector('[role="dialog"]')!;
  const input = (name: string) =>
    picker.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
  const [first, second] = picker.querySelectorAll<HTMLButtonElement>('.color-stop');
  expect([first!.textContent, second!.textContent]).toEqual(['Top', 'Bottom']);
  expect([input('Hex').value, input('Opacity').value]).toEqual(['#ff0000', '1']);

  input('Hex').focus();
  second!.click();
  expect(second!.getAttribute('aria-pressed')).toBe('true');
  expect([input('Hex').value, input('Opacity').value]).toEqual(['#0000ff', '0.5']);

  for (const value of ['0.4', '0.2']) {
    input('Opacity').value = value;
    input('Opacity').dispatchEvent(new Event('input'));
  }
  input('Opacity').dispatchEvent(new Event('change'));
  expect(element().getProperty('color')).toEqual([1, 0, 0, 1]);
  expect(element().getProperty('gradientColor')).toEqual([0, 0, 1, 0.2]);
  expect(input('Colors Opacity').value).toBe('0.2');
  editor.history.undo();
  expect(element().getProperty('gradientColor')).toEqual([0, 0, 1, 0.5]);

  element().setProperty('gradient', 'horizontal');
  expect([first!.textContent, second!.textContent]).toEqual(['Left', 'Right']);
});

it('sets all corners with one number, or each', () => {
  const [all, ...each] = ['Corner Radius', 'Each Corner'].flatMap((name) => [
    ...field(name).querySelectorAll('input'),
  ]);
  const type = (input: HTMLInputElement, value: string) => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.blur();
  };
  type(all!, '8');
  expect(element().getProperty('cornerRadius')).toEqual([8, 8, 8, 8]);
  type(each[2]!, '-3');
  expect(element().getProperty('cornerRadius')).toEqual([8, 8, 0, 8]);
  expect([all!.value, all!.placeholder]).toEqual(['', '—']);
  expect(each[2]!.getAttribute('aria-label')).toBe('Each Corner Bottom Right');
  editor.history.undo();
  editor.history.undo();
  expect(element().getProperty('cornerRadius')).toEqual([0, 0, 0, 0]);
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

  it('moves only the anchor with Ctrl, and leaves the Element where it is', () => {
    element().setProperties({ width: 100, height: 40 });
    editor.placeOfUi = () => ({ size: [100, 40], around: [320, 180] });
    const press = (name: string) =>
      preset(name).dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
    press('Top Left');
    expect(element().getProperty('anchor')).toEqual([0, 1, 0, 1]);
    expect(element().getProperty('pivot')).toEqual([0.5, 0.5]);
    // It was 30 to the right of the middle and 20 below it.
    expect(object.transform.position).toEqual([190, -110, 2]);
    press('Stretch All');
    expect(element().getProperty('margin')).toEqual([140, 50, 80, 90]);
    expect(object.transform.position).toEqual([0, 0, 2]);
    editor.history.undo();
    expect(element().getProperty('anchor')).toEqual([0, 1, 0, 1]);
    expect(object.transform.position).toEqual([190, -110, 2]);
  });

  it('is one undo step', () => {
    const before = element().getProperty('anchor');
    preset('Bottom Right').click();
    editor.history.undo();
    expect(element().getProperty('anchor')).toEqual(before);
    expect(object.transform.position).toEqual([30, -20, 2]);
  });
});
