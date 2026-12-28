// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_VIEW_OPTIONS, type ViewOptions } from '../viewport/view-options';
import { SceneViewOptions } from './scene-view-options';

let changes: ViewOptions[];
let options: SceneViewOptions;
let element: HTMLElement;

beforeEach(() => {
  changes = [];
  options = new SceneViewOptions((changed) => changes.push(changed));
  ({ element } = options);
  document.body.replaceChildren(element);
});

const button = (label: string): HTMLButtonElement =>
  [...element.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
  )!;

const checkbox = (name: string): HTMLInputElement =>
  [...element.querySelectorAll('label')]
    .find((label) => label.textContent === name)!
    .querySelector('input')!;
const shadows = (): HTMLInputElement => checkbox('Shadows');

it('starts in material preview, without reporting a change', () => {
  expect(button('Material Preview').getAttribute('aria-checked')).toBe('true');
  expect(button('Wireframe').getAttribute('aria-checked')).toBe('false');
  expect(changes).toEqual([]);
});

it('has an icon button for each draw mode, joined with the arrow of its options', () => {
  const modes = element.querySelector('[role="radiogroup"]')!;
  const radios = [...modes.querySelectorAll('[role="radio"]')];
  expect(radios.map((radio) => radio.getAttribute('aria-label'))).toEqual([
    'Wireframe',
    'Solid',
    'Material Preview',
    'Rendered',
  ]);
  for (const radio of radios) {
    expect(radio.textContent).toBe('');
    expect(radio.querySelector('svg')).not.toBeNull();
  }
  expect(modes.lastElementChild).toBe(button('Draw mode options'));
});

it('switches between the draw modes', () => {
  button('Wireframe').click();
  expect(button('Wireframe').getAttribute('aria-checked')).toBe('true');
  expect(button('Material Preview').getAttribute('aria-checked')).toBe('false');
  button('Solid').click();
  button('Rendered').click();
  button('Material Preview').click();
  expect(changes.map((options) => options.drawMode)).toEqual([
    'wireframe',
    'solid',
    'rendered',
    'material',
  ]);
  expect(changes.at(-1)).toEqual(DEFAULT_VIEW_OPTIONS);
});

it('turns shadows on and off in the menu of the draw modes', () => {
  expect(shadows().checked).toBe(true);
  shadows().click();
  expect(shadows().checked).toBe(false);
  shadows().click();
  expect(changes.map((options) => options.shadows)).toEqual([false, true]);
});

it('hides post-processing in the same menu', () => {
  expect(checkbox('Post-Processing').checked).toBe(true);
  checkbox('Post-Processing').click();
  expect(changes).toEqual([{ ...DEFAULT_VIEW_OPTIONS, postProcessing: false }]);
});

it('keeps the shadows choice when the draw mode changes', () => {
  shadows().click();
  button('Wireframe').click();
  button('Rendered').click();
  expect(shadows().checked).toBe(false);
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, drawMode: 'rendered', shadows: false });
});

it('locks what does nothing while a game plays, and says why', () => {
  const modes = ['Wireframe', 'Solid', 'Material Preview', 'Rendered'].map(button);
  const postProcessing = checkbox('Post-Processing');
  const titles = modes.map(({ title }) => title);
  options.lock(true);
  for (const mode of modes) {
    expect(mode.disabled).toBe(true);
    expect(mode.title).toContain('Stop the game');
  }
  expect(button('Material Preview').getAttribute('aria-checked')).toBe('true');
  expect([shadows().disabled, postProcessing.disabled]).toEqual([true, true]);
  expect(shadows().closest('label')!.title).toContain('Stop the game');
  expect(button('Grid').disabled).toBe(false);

  options.lock(false);
  expect(modes.map(({ title }) => title)).toEqual(titles);
  expect([modes[0]!.disabled, shadows().disabled, postProcessing.disabled]).not.toContain(true);

  // Effects can be hidden while playing too, in the mode that has them.
  button('Rendered').click();
  options.lock(true);
  expect(postProcessing.disabled).toBe(false);
  postProcessing.click();
  expect(changes.at(-1)).toMatchObject({ drawMode: 'rendered', postProcessing: false });
});

it('toggles the grid in wireframe independently of gizmos', () => {
  const grid = button('Grid');
  expect(grid.getAttribute('aria-pressed')).toBe('true');
  button('Wireframe').click();
  grid.click();
  expect(grid.getAttribute('aria-pressed')).toBe('false');
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, drawMode: 'wireframe', grid: false });

  button('Gizmos').click();
  expect(grid.getAttribute('aria-pressed')).toBe('false');
  grid.click();
  expect(grid.getAttribute('aria-pressed')).toBe('true');
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, drawMode: 'wireframe', gizmos: false });
});

it('turns the icons of each kind of component off on their own', () => {
  const checkbox = (name: string): HTMLInputElement =>
    [...element.querySelectorAll('label')]
      .find((label) => label.textContent === name)!
      .querySelector('input')!;
  const kinds = [
    ['Object Icons and Labels', 'objectIcons'],
    ['Light Icons', 'lightIcons'],
    ['Particle System Icons', 'particleIcons'],
    ['Sound Icons', 'soundIcons'],
    ['Audio Listener Icons', 'audioListenerIcons'],
  ] as const;
  for (const [label, kind] of kinds) {
    expect(checkbox(label).checked).toBe(true);
    checkbox(label).click();
    expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, [kind]: false });
    checkbox(label).click();
    expect(changes.at(-1)).toEqual(DEFAULT_VIEW_OPTIONS);
  }
});

it('sets how visible child colliders are, while colliders are shown', () => {
  const slider = element.querySelector<HTMLInputElement>('[aria-label="Child Collider Opacity"]')!;
  const shown = (): string => slider.closest('label')!.querySelector('output')!.textContent;
  expect([slider.value, shown()]).toEqual(['0.4', '40%']);
  slider.value = '0';
  slider.dispatchEvent(new Event('input'));
  expect(changes).toEqual([{ ...DEFAULT_VIEW_OPTIONS, childColliderOpacity: 0 }]);
  expect(shown()).toBe('0%');

  checkbox('Colliders').click();
  expect(slider.disabled).toBe(true);
  checkbox('Colliders').click();
  expect(slider.disabled).toBe(false);
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, childColliderOpacity: 0 });
});

it('sets how visible parent dots are, while they are shown', () => {
  const slider = element.querySelector<HTMLInputElement>('[aria-label="Parent Dot Opacity"]')!;
  expect(slider.value).toBe('1');
  slider.value = '0.5';
  slider.dispatchEvent(new Event('input'));
  expect(changes).toEqual([{ ...DEFAULT_VIEW_OPTIONS, parentDotOpacity: 0.5 }]);
  expect(slider.closest('label')!.querySelector('output')!.textContent).toBe('50%');

  checkbox('Parent Dots').click();
  expect(slider.disabled).toBe(true);
  expect(changes.at(-1)).toMatchObject({ parentDots: false, parentDotOpacity: 0.5 });
});

it('keeps individual gizmo choices when the master switch is toggled', () => {
  const master = button('Gizmos');
  const icon = [...element.querySelectorAll('label')]
    .find((label) => label.textContent === 'Camera Icons')!
    .querySelector('input')!;
  expect(master.getAttribute('aria-pressed')).toBe('true');
  expect(icon.checked).toBe(true);

  icon.click();
  master.click();
  expect(master.getAttribute('aria-pressed')).toBe('false');
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, gizmos: false, cameraIcons: false });

  master.click();
  expect(master.getAttribute('aria-pressed')).toBe('true');
  expect(icon.checked).toBe(false);
  expect(changes.at(-1)).toEqual({ ...DEFAULT_VIEW_OPTIONS, cameraIcons: false });
});
