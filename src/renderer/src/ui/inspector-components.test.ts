// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraComponent } from '../core/components/camera';
import { LightComponent } from '../core/components/light';
import { gameSettings } from '../../../shared/game-settings';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu } from './context-menu';
import { SCRIPT_DRAG_TYPE } from './drag-types';
import { InspectorPanel } from './inspector-panel';

let editor: Editor;
let inspector: HTMLElement;
/** Has a Transform, a Mesh Renderer, a Camera and the `mover` script, in that order. */
let object: GameObject;

beforeEach(() => {
  closeContextMenu();
  editor = new Editor();
  editor.library.setContents({
    scripts: [
      { name: 'mover', path: 'src/scripts/mover.mjs', attributes: [] },
      { name: 'spinner', path: 'src/scripts/spinner.mjs', attributes: [] },
      { name: 'jumper', path: 'src/scripts/moves/jumper.mjs', attributes: [] },
    ],
    assets: [],
  });
  inspector = new InspectorPanel(editor).element;
  document.body.replaceChildren(inspector);
  object = editor.createEmpty();
  editor.addComponent(object, new MeshRendererComponent());
  editor.addComponent(object, new CameraComponent());
  editor.addScript([object], 'mover');
});

const titles = (): (string | null)[] =>
  [...inspector.querySelectorAll('.component-title')].map((e) => e.textContent);
const section = (title: string): HTMLElement => {
  const found = [...inspector.querySelectorAll<HTMLElement>('.component')].find(
    (s) => s.querySelector('.component-title')?.textContent === title,
  );
  if (!found) throw new Error(`No "${title}" in the Inspector`);
  return found;
};
const header = (title: string): HTMLElement => section(title).querySelector('.component-header')!;
const menu = (): (string | null)[] =>
  [...document.querySelectorAll('.menu-item .menu-label')].map((e) => e.textContent);

function openMenu(title: string): void {
  closeContextMenu();
  header(title).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

function choose(label: string): void {
  const items = [...document.querySelectorAll<HTMLElement>('.menu-item')];
  items.find((i) => i.querySelector('.menu-label')?.textContent === label)?.click();
}

const isDisabled = (label: string): boolean =>
  [...document.querySelectorAll('.menu-item')]
    .find((i) => i.querySelector('.menu-label')?.textContent === label)
    ?.classList.contains('disabled') ?? false;

it('opens the source of a script component from its menu, and of no other', () => {
  const openInCodeEditor = vi.fn(() => Promise.resolve());
  inspector = new InspectorPanel(editor, undefined, { openInCodeEditor }).element;
  document.body.replaceChildren(inspector);
  editor.select(object);

  openMenu('Camera');
  expect(menu()).not.toContain('Edit Script');
  openMenu('Mover');
  choose('Edit Script');
  expect(openInCodeEditor).toHaveBeenCalledWith('src/scripts/mover.mjs');

  editor.library.setContents({ scripts: [], assets: [] });
  editor.select(null);
  editor.select(object);
  openMenu(titles().at(-1)!);
  expect(menu()).not.toContain('Edit Script');
});

/** Drags a component header over a component, in its upper or lower half. */
function dragComponent(from: string, over: string, half: 'upper' | 'lower'): boolean {
  section(over).getBoundingClientRect = () => ({ top: 100, height: 100 }) as DOMRect;
  document.elementFromPoint = () => header(over); // jsdom has no layout
  const at = { button: 0, clientX: 10, clientY: half === 'upper' ? 110 : 190 };
  header(from).dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
  window.dispatchEvent(new PointerEvent('pointermove', at));
  const marked = inspector.querySelectorAll('.drop-before, .drop-after').length;
  window.dispatchEvent(new PointerEvent('pointerup', at));
  window.dispatchEvent(new MouseEvent('click')); // as a browser does, which the drag swallows
  expect(inspector.querySelectorAll('.drop-before, .drop-after')).toHaveLength(0);
  return marked === 1;
}

/** Drags scripts from the Project panel over a component. False if they cannot be dropped there. */
function dropScripts(names: string[], over: string | null, half: 'upper' | 'lower'): boolean {
  const dataTransfer = {
    types: [SCRIPT_DRAG_TYPE],
    getData: (type: string) => (type === SCRIPT_DRAG_TYPE ? JSON.stringify(names) : ''),
    dropEffect: 'none',
  };
  // Below the last component, there is only the button to add one.
  const target = over === null ? inspector.querySelector('.add-component-row')! : section(over);
  target.getBoundingClientRect = () => ({ top: 100, height: 100 }) as DOMRect;
  const clientY = half === 'upper' ? 110 : 190;
  const send = (type: string): boolean => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
    return !target.dispatchEvent(Object.assign(event, { dataTransfer }));
  };
  const isOver = send('dragover');
  const marked = inspector.querySelectorAll('.drop-before, .drop-after').length;
  const isDropped = isOver && send('drop');
  expect(inspector.querySelectorAll('.drop-before, .drop-after')).toHaveLength(0);
  return isDropped && marked === 1;
}

describe('dropping scripts in the Inspector', () => {
  it('adds a script at the place where it is dropped', () => {
    expect(dropScripts(['spinner'], 'Mesh Renderer', 'upper')).toBe(true);
    expect(titles()).toEqual(['Transform', 'Spinner', 'Mesh Renderer', 'Camera', 'Mover']);
    expect(dropScripts(['jumper'], 'Camera', 'lower')).toBe(true);
    expect(titles()).toEqual([
      'Transform',
      'Spinner',
      'Mesh Renderer',
      'Camera',
      'Jumper',
      'Mover',
    ]);
  });

  it('adds it below the Transform when it is dropped above it', () => {
    expect(dropScripts(['spinner'], 'Transform', 'upper')).toBe(true);
    expect(titles()).toEqual(['Transform', 'Spinner', 'Mesh Renderer', 'Camera', 'Mover']);
  });

  it('adds it last when it is dropped below the components', () => {
    expect(dropScripts(['spinner'], null, 'lower')).toBe(true);
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Camera', 'Mover', 'Spinner']);
  });

  it('adds the scripts of a file in the order they have there, as one undo step', () => {
    dropScripts(['spinner', 'jumper'], 'Mesh Renderer', 'lower');
    expect(titles()).toEqual([
      'Transform',
      'Mesh Renderer',
      'Spinner',
      'Jumper',
      'Camera',
      'Mover',
    ]);
    editor.history.undo();
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Camera', 'Mover']);
  });

  it('does not add a script twice', () => {
    dropScripts(['mover'], 'Transform', 'lower');
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Camera', 'Mover']);
    expect(document.querySelector('.notifications')?.textContent).toMatch(/already/);
  });

  it('adds it on every selected object', () => {
    const other = editor.createEmpty();
    editor.addComponent(other, new CameraComponent());
    editor.setSelection([other, object]);
    dropScripts(['spinner'], 'Camera', 'upper');
    expect(other.components.map((c) => c.type)).toEqual(['transform', 'script:spinner', 'camera']);
    expect(object.components.map((c) => c.type)).toEqual([
      'transform',
      'mesh-renderer',
      'script:spinner',
      'camera',
      'script:mover',
    ]);
  });
});

describe('adding components in the Inspector', () => {
  const rows = (): (string | null)[] =>
    [...document.querySelectorAll('.add-row .add-label')].map((e) => e.textContent);
  const click = (label: string): void => {
    const row = [...document.querySelectorAll<HTMLElement>('.add-row')].find(
      (r) => r.querySelector('.add-label')?.textContent === label,
    );
    row?.click();
  };
  const openList = (): void => inspector.querySelector<HTMLElement>('.add-component')?.click();

  it('focuses the search field, and lists the scripts by folder', () => {
    openList();
    expect(document.activeElement).toBe(document.querySelector('.add-search'));
    // What the object has already is left out.
    expect(rows()).toEqual(['Animation', 'Audio', 'Physics', 'Rendering', 'Scripts', 'UI']);
    click('Rendering');
    expect(rows()).toEqual(['GSplat', 'Light', 'Particle System', 'Sprite']);
    document.querySelector<HTMLElement>('.add-back')!.click();
    click('Scripts');
    expect(rows()).toEqual(['moves', 'Spinner']);
    click('moves');
    expect(rows()).toEqual(['Jumper']);
  });

  it('switches collider dimensions and saves axis locks on multiple bodies', () => {
    const second = editor.createEmpty();
    editor.setSelection([object, second]);
    openList();
    click('Physics');
    click('Collider');
    openList();
    click('Physics');
    click('Rigidbody');
    const field = (name: string) =>
      inspector.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
    const shape = section('Collider').querySelector('select')!;
    expect(field('Radius').closest<HTMLElement>('.field-row')!.hidden).toBe(true);
    shape.value = 'capsule';
    shape.dispatchEvent(new Event('change'));
    expect(field('Radius').closest<HTMLElement>('.field-row')!.hidden).toBe(false);
    expect(field('Size X').closest<HTMLElement>('.field-row')!.hidden).toBe(true);
    field('Trigger').click();
    field('Lock Rotation Y').click();
    for (const target of [object, second]) {
      expect(target.getComponentByType('collider')!.toJSON()).toEqual({
        type: 'collider',
        shape: 'capsule',
        trigger: true,
      });
      expect(target.getComponentByType('rigidbody')!.toJSON()).toEqual({
        type: 'rigidbody',
        lockRotation: [false, true, false],
      });
    }
    editor.undo();
    expect(object.getComponentByType('rigidbody')!.toJSON()).toEqual({ type: 'rigidbody' });
    expect(second.getComponentByType('rigidbody')!.toJSON()).toEqual({ type: 'rigidbody' });
  });

  it('edits aligned RGB stops across particle systems and undoes the changes together', () => {
    openList();
    click('Rendering');
    click('Particle System');
    const other = editor.createParticleSystem();
    editor.setSelection([object, other]);
    const first = object.getComponent(ParticleSystemComponent)!;
    const second = other.getComponent(ParticleSystemComponent)!;
    const field = (name: string) =>
      section('Particle System').querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
    field('Add Color stop').click();
    const hex =
      field('Stop Color color picker').querySelector<HTMLInputElement>('[aria-label="Hex"]')!;
    hex.value = '#0000ff';
    hex.dispatchEvent(new Event('input'));
    hex.dispatchEvent(new Event('blur'));
    const graph = first.getProperty('colorGraph');
    expect(graph.keys).toEqual([
      [0, 1, 0.5, 0, 1, 1],
      [0, 0.8, 0.5, 0, 1, 0.05],
      [0, 0.2, 0.5, 1, 1, 0],
    ]);
    expect(second.getProperty('colorGraph')).toEqual(graph);
    field('Remove Color stop').click();
    expect(first.toJSON()).toEqual({ type: 'particle-system' });
    editor.undo();
    expect(first.getProperty('colorGraph')).toEqual(graph);
    expect(second.getProperty('colorGraph')).toEqual(graph);
    expect(ParticleSystemComponent.fromJSON(first.toJSON()).toJSON()).toEqual(first.toJSON());
  });

  it('adds the script that is chosen', () => {
    openList();
    click('Scripts');
    click('Spinner');
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Camera', 'Mover', 'Spinner']);
    expect(document.querySelector('.add-popup')).toBeNull();
  });

  it('adds one that is found by searching', () => {
    openList();
    const search = document.querySelector<HTMLInputElement>('.add-search')!;
    search.value = 'jump';
    search.dispatchEvent(new Event('input'));
    expect(rows()).toEqual(['Jumper']);
    click('Jumper');
    expect(titles()).toContain('Jumper');
  });
});

describe('collapsing components in the Inspector', () => {
  const isCollapsed = (title: string): boolean => section(title).classList.contains('collapsed');

  it('collapses a component on the other objects too', () => {
    const other = editor.createEmpty();
    editor.addComponent(other, new MeshRendererComponent());
    editor.select(object);
    header('Mesh Renderer').click();
    expect(isCollapsed('Mesh Renderer')).toBe(true);
    expect(isCollapsed('Camera')).toBe(false);

    editor.select(other);
    expect(isCollapsed('Mesh Renderer')).toBe(true);
    editor.select(object);
    expect(isCollapsed('Mesh Renderer')).toBe(true);
  });

  it('expands it again everywhere', () => {
    header('Camera').click();
    header('Camera').click();
    editor.select(null);
    editor.select(object);
    expect(isCollapsed('Camera')).toBe(false);
  });

  it('keeps it collapsed when the components change', () => {
    header('Mover').click();
    editor.addScript([object], 'spinner');
    expect(titles()).toContain('Spinner');
    expect(isCollapsed('Mover')).toBe(true);
    expect(isCollapsed('Spinner')).toBe(false);
  });
});

describe('moving components in the Inspector', () => {
  it('shows the components in the order of the object', () => {
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Camera', 'Mover']);
  });

  it('moves a component up and down from its menu', () => {
    openMenu('Camera');
    choose('Move Up');
    expect(titles()).toEqual(['Transform', 'Camera', 'Mesh Renderer', 'Mover']);
    openMenu('Camera');
    choose('Move Down');
    openMenu('Camera');
    choose('Move Down');
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Mover', 'Camera']);
  });

  it('cannot move the first and last components further', () => {
    openMenu('Mesh Renderer');
    expect(isDisabled('Move Up')).toBe(true); // it would go above the Transform
    expect(isDisabled('Move Down')).toBe(false);
    openMenu('Mover');
    expect(isDisabled('Move Up')).toBe(false);
    expect(isDisabled('Move Down')).toBe(true);
  });

  it('does not let the Transform be moved', () => {
    openMenu('Transform');
    expect(menu()).not.toContain('Move Up');
    expect(menu()).not.toContain('Move Down');
    expect(dragComponent('Transform', 'Camera', 'lower')).toBe(false);
    expect(dragComponent('Camera', 'Mover', 'lower')).toBe(true);
  });

  it('moves a component by dragging it, and can undo that', () => {
    expect(dragComponent('Mover', 'Mesh Renderer', 'upper')).toBe(true);
    expect(titles()).toEqual(['Transform', 'Mover', 'Mesh Renderer', 'Camera']);
    expect(dragComponent('Mover', 'Camera', 'lower')).toBe(true);
    expect(titles()).toEqual(['Transform', 'Mesh Renderer', 'Camera', 'Mover']);
    editor.history.undo();
    expect(titles()).toEqual(['Transform', 'Mover', 'Mesh Renderer', 'Camera']);
  });

  it('keeps a component below the Transform when it is dragged above it', () => {
    expect(dragComponent('Camera', 'Transform', 'upper')).toBe(true);
    expect(titles()).toEqual(['Transform', 'Camera', 'Mesh Renderer', 'Mover']);
  });

  it('puts the component in the same place on all selected objects', () => {
    const other = editor.createEmpty();
    editor.addComponent(other, new MeshRendererComponent());
    editor.addComponent(other, new CameraComponent());
    editor.setSelection([other, object]); // the last one is active, which sets the order shown
    openMenu('Camera');
    choose('Move Up');
    expect(object.components.map((c) => c.type)).toEqual([
      'transform',
      'camera',
      'mesh-renderer',
      'script:mover',
    ]);
    expect(other.components.map((c) => c.type)).toEqual(['transform', 'camera', 'mesh-renderer']);
  });
});

describe('tags', () => {
  const field = (): HTMLInputElement =>
    inspector.querySelector<HTMLInputElement>('input[aria-label="Tags"]')!;
  const shown = (): (string | null)[] =>
    [...inspector.querySelectorAll('.tag-text')].map((e) => e.textContent);
  const type = (text: string): void => {
    field().value = text;
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };

  it('are added by typing, with several at once separated by commas', () => {
    type('enemy, boss');
    expect(object.tags).toEqual(['enemy', 'boss']);
    expect(shown()).toEqual(['enemy', 'boss']);
    expect(field().value).toBe('');
  });

  it('are removed with their ×, and that can be undone', () => {
    editor.addTags([object], ['enemy', 'boss']);
    inspector.querySelector<HTMLElement>('button[aria-label="Remove tag enemy"]')?.click();
    expect(object.tags).toEqual(['boss']);
    editor.history.undo();
    expect(shown()).toEqual(['enemy', 'boss']);
  });

  it('show those that all selected objects have, and are added to all', () => {
    const other = editor.createEmpty();
    editor.addTags([object, other], ['shared']);
    editor.addTags([object], ['mine']);
    editor.setSelection([other, object]);
    expect(shown()).toEqual(['shared']);
    type('both');
    expect(other.tags).toEqual(['shared', 'both']);
    expect(object.tags).toEqual(['shared', 'mine', 'both']);
  });
});

describe('editing several objects', () => {
  it('edits layer membership independently on lights, renderers and cameras', () => {
    editor.addComponent(object, new LightComponent());
    editor.library.setGame(gameSettings({ layers: [{ name: 'Glow' }] }));
    for (const title of ['Light', 'Camera', 'Mesh Renderer']) {
      section(title).querySelector<HTMLInputElement>('[aria-label="Glow"]')!.click();
    }
    for (const type of ['light', 'camera', 'mesh-renderer']) {
      expect(object.components.find((c) => c.type === type)?.toJSON()).toMatchObject({
        layers: ['World', 'Glow'],
      });
    }
    editor.undo();
    expect(object.getComponent(MeshRendererComponent)?.toJSON()).not.toHaveProperty('layers');
  });
  it('gives all of them the same choice, also where one had it already', () => {
    const others = [editor.createEmpty(), editor.createEmpty()];
    for (const other of others) editor.addComponent(other, new CameraComponent());
    editor.setSelection([...others, object]);
    const cameras = [...others, object].map((o) => o.getComponent(CameraComponent)!);

    const projection = inspector.querySelector<HTMLSelectElement>('[aria-label="Projection"]')!;
    projection.value = 'orthographic';
    projection.dispatchEvent(new Event('change'));
    expect(cameras.map((c) => c.projection)).toEqual(Array(3).fill('orthographic'));

    const culling = inspector.querySelector<HTMLElement>('[aria-label="Frustum Culling"]')!;
    culling.click();
    expect(cameras.map((c) => c.getProperty('frustumCulling'))).toEqual([false, false, false]);
    culling.click();
    expect(cameras.map((c) => c.getProperty('frustumCulling'))).toEqual([true, true, true]);
  });
});

describe('Static', () => {
  const box = (): HTMLInputElement => inspector.querySelector('input[aria-label="Static"]')!;

  it('covers what is in an object, and leaves out what is unticked there', () => {
    expect(box().checked).toBe(false);
    box().click();
    expect(object.static).toBe(true);

    const child = editor.createEmpty({ parent: object });
    editor.setSelection([child]);
    expect(box().checked).toBe(true);
    expect(box().closest('label')!.title).toContain('because "GameObject" is');
    box().click();
    expect([child.isStatic, child.static]).toEqual([false, false]);
    box().click();
    expect([child.isStatic, child.static]).toEqual([true, null]);

    object.makeStatic(false);
    expect(box().checked).toBe(false);
    editor.history.undo();
    expect(box().checked).toBe(true);
  });

  it('is told only to the parent when both are selected', () => {
    const child = editor.createEmpty({ parent: object });
    editor.setSelection([child, object]);
    box().click();
    expect([object.static, child.static]).toEqual([true, null]);
    box().click();
    expect([object.static, child.static]).toEqual([null, null]);
  });
});

describe('enabling', () => {
  const checkbox = (label: string): HTMLInputElement | null =>
    inspector.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);

  it('has a checkbox for the object and every component but the Transform', () => {
    expect(checkbox('Enabled')?.checked).toBe(true);
    expect(checkbox('Mesh Renderer enabled')).not.toBeNull();
    expect(checkbox('Camera enabled')).not.toBeNull();
    expect(checkbox('Mover enabled')).not.toBeNull();
    expect(checkbox('Transform enabled')).toBeNull();
    expect(header('Transform').querySelector('.checkbox')).toBeNull();
  });

  it('switches the object off and on, which can be undone', () => {
    checkbox('Enabled')?.click();
    expect(object.enabled).toBe(false);
    editor.history.undo();
    expect(object.enabled).toBe(true);
    expect(checkbox('Enabled')?.checked).toBe(true);
  });

  it('switches a component off without touching the object', () => {
    checkbox('Camera enabled')?.click();
    expect(object.getComponent(CameraComponent)?.enabled).toBe(false);
    expect(object.getComponent(MeshRendererComponent)?.enabled).toBe(true);
    expect(object.enabled).toBe(true);
  });

  it('shows a dash for objects that differ, and switches all of them on when clicked', () => {
    const other = editor.createEmpty();
    other.setEnabled(false);
    editor.setSelection([other, object]);
    expect(checkbox('Enabled')?.indeterminate).toBe(true);
    checkbox('Enabled')?.click();
    expect([object.enabled, other.enabled]).toEqual([true, true]);
  });
});

it('greys out Z of UI that covers the window, and not of what else is in it', () => {
  const axis = (name: string): HTMLInputElement =>
    section('Transform').querySelector(`[aria-label="Position ${name}"]`)!;
  const hud = editor.createUi('overlay-screen');
  const image = editor.createUi('image', { parent: hud });
  const mesh = editor.createEmpty({ parent: hud });
  editor.select(image);
  expect([axis('X').disabled, axis('Z').disabled]).toEqual([false, true]);
  expect(axis('Z').parentElement!.title).toContain('Hierarchy');
  editor.select(hud);
  expect(axis('Z').disabled).toBe(true);
  editor.select(mesh);
  expect(axis('Z').disabled).toBe(false);

  hud.getComponentByType('screen')!.setProperties({ space: 'world' });
  editor.select(image);
  expect(axis('Z').disabled).toBe(false);
  expect(axis('Z').parentElement!.title).toBe('');
});
