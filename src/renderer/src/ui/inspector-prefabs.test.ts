// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScriptAttribute } from '../../../shared/scripts';
import { CameraComponent } from '../core/components/camera';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Prefab } from '../core/prefabs/prefab';
import { closeContextMenu } from './context-menu';
import { InspectorPanel } from './inspector-panel';

let editor: Editor;
let inspector: HTMLElement;
/** An instance of `prefab`, which is a camera with the `mover` script. */
let object: GameObject;
let prefab: Prefab;

beforeEach(() => {
  closeContextMenu();
  editor = new Editor();
  const speed: ScriptAttribute = { name: 'speed', type: 'number', array: false, default: 1 };
  editor.library.setContents({
    scripts: [{ name: 'mover', path: 'src/scripts/mover.mjs', attributes: [speed] }],
    assets: [],
  });
  inspector = new InspectorPanel(editor).element;
  document.body.replaceChildren(inspector);
  object = editor.createEmpty();
  editor.addComponent(object, new CameraComponent());
  editor.addScript([object], 'mover');
  prefab = editor.prefabs.create(object, 'prefabs');
});

/** The Inspector updates what it shows about prefabs after all changes of an edit. */
const update = (): Promise<void> => Promise.resolve();

function input(label: string): HTMLInputElement {
  const element = inspector.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  if (!element) throw new Error(`No "${label}" in the Inspector`);
  return element;
}

function type(label: string, text: string): void {
  const element = input(label);
  element.focus();
  element.value = text;
  element.dispatchEvent(new Event('input'));
  element.blur();
}

const marked = (): (string | null)[] =>
  [...inspector.querySelectorAll('.overridden')].map(
    (e) =>
      e.querySelector('.field-label, .component-title')?.textContent ??
      e.getAttribute('aria-label'),
  );
const menu = (): (string | null)[] =>
  [...document.querySelectorAll('.menu-item .menu-label')].map((e) => e.textContent);

function choose(label: string): void {
  const items = [...document.querySelectorAll<HTMLElement>('.menu-item')];
  items.find((i) => i.querySelector('.menu-label')?.textContent === label)?.click();
}

function rightClick(element: Element): void {
  element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

describe('prefab instances in the Inspector', () => {
  it('shows the prefab and how much is overridden', async () => {
    await update();
    const bar = inspector.querySelector('.prefab-bar')!;
    expect(bar.querySelector('.prefab-name')?.textContent).toBe('GameObject');
    expect(bar.querySelector('.prefab-overrides')?.textContent).toBe('No Overrides');

    const reveal = vi.fn();
    editor.library.prefabs.events.on('reveal-requested', reveal);
    bar.querySelector<HTMLElement>('.prefab-name')?.click();
    expect(reveal).toHaveBeenCalledWith(prefab);

    type('Near', '1');
    type('Speed', '5');
    await update();
    expect(bar.querySelector('.prefab-overrides')?.textContent).toBe('Overrides (2)');

    editor.prefabs.unpack(object);
    await update();
    expect(inspector.querySelector('.prefab-bar')).toBeNull();
  });

  it('marks overridden values, but not where the instance is', async () => {
    type('Position X', '3');
    type('Scale X', '2');
    type('Speed', '5');
    input('Mover enabled').click();
    await update();
    expect(marked()).toEqual(['Transform', 'Scale', 'Mover', 'Mover enabled', 'Speed']);

    editor.undo();
    editor.undo();
    await update();
    expect(marked()).toEqual(['Transform', 'Scale']);
  });

  it('reverts a particle gradient separately from enabled and script curve overrides', async () => {
    const easing: ScriptAttribute = { name: 'easing', type: 'curve', array: false, default: null };
    editor.library.setContents({
      scripts: [{ name: 'mover', path: 'src/scripts/mover.mjs', attributes: [easing] }],
      assets: [],
    });
    const flame = editor.createParticleSystem();
    editor.addScript([flame], 'mover');
    editor.prefabs.create(flame, 'prefabs');
    await update();
    input('Particle System enabled').click();
    input('Add Color stop').click();
    input('Add Easing key').click();
    await update();
    expect(marked()).toEqual([
      'Particle System',
      'Particle System enabled',
      'Color',
      'Mover',
      'Easing',
    ]);
    rightClick(input('Color'));
    choose('Revert to Prefab');
    await update();
    expect(marked()).toEqual(['Particle System', 'Particle System enabled', 'Mover', 'Easing']);
    rightClick(input('Easing'));
    choose('Revert to Prefab');
    await update();
    expect(marked()).toEqual(['Particle System', 'Particle System enabled']);
  });

  it('applies and reverts one value from its menu', async () => {
    const other = editor.prefabs.instantiate(prefab, { select: false });
    type('Field of View', '30');
    type('Speed', '5');

    rightClick(input('Near'));
    expect(menu()).toEqual([]);
    rightClick(input('Speed'));
    expect(menu()).toEqual(['Apply to GameObject', 'Revert to Prefab']);
    choose('Apply to GameObject');
    await update();
    expect(marked()).toEqual(['Camera', 'Field of View']);
    expect(other.getComponent(CameraComponent)?.fov).not.toBe(30);
    expect(editor.prefabs.overridesOf(other)).toEqual([]);

    rightClick(input('Field of View'));
    choose('Revert to Prefab');
    await update();
    expect(marked()).toEqual([]);
    expect(input('Field of View').value).toBe(String(other.getComponent(CameraComponent)?.fov));
  });

  it('reverts a whole component on several objects', async () => {
    const other = editor.prefabs.instantiate(prefab);
    editor.setSelection([object, other]);
    type('Near', '2');
    type('Far', '50');
    await update();
    expect(marked()).toEqual(['Camera', 'Near', 'Far']);
    expect(inspector.querySelector('.prefab-bar')).toBeNull();

    rightClick(inspector.querySelector('[data-type="camera"] .component-header')!);
    // Both could have other values, so there is no "Apply".
    expect(menu().slice(-2)).toEqual(['Remove Component', 'Revert to Prefab']);
    choose('Revert to Prefab');
    await update();
    expect(marked()).toEqual([]);
    expect(editor.prefabs.overridesOf(object)).toEqual([]);
    expect(editor.prefabs.overridesOf(other)).toEqual([]);
  });

  it('says when the prefab is missing', async () => {
    editor.prefabs.load([]);
    await update();
    expect(inspector.querySelector('.prefab-bar')?.textContent).toContain('missing');
  });
});
