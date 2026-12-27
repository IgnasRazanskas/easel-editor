// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { materialToJson } from '../../../shared/materials';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { SpriteComponent } from '../core/components/sprite';
import type { WorldUiComponent } from '../core/components/world-ui';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { FILE_DRAG_TYPE } from './drag-types';
import { InspectorPanel } from './inspector-panel';
import { chooseInMenu, referenceOf, valueOf } from './reference-field.test-helpers';

const BODY = 'Robot/Body.mesh.glb';
const METAL = 'Robot/Metal.material.json';

let editor: Editor;
let object: GameObject;

beforeEach(() => {
  // jsdom has no dialogs and no scrolling.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  Element.prototype.scrollIntoView = vi.fn();
  editor = new Editor();
  editor.library.setContents({
    scripts: [],
    assets: [],
    documents: [{ path: METAL, contents: materialToJson({ metalness: 1 }) }],
    meshes: [
      {
        path: BODY,
        slots: ['Material'],
        bones: [],
        bounds: { center: [0, 0, 0], halfExtents: [1, 1, 1] },
      },
    ],
    files: [METAL, BODY, 'wood.png'].map((path) => ({
      path: `public/${path}`,
      size: 1,
      modified: 0,
    })),
  });
  document.body.replaceChildren(new InspectorPanel(editor).element);
  object = editor.createMesh('builtin:cube');
});

const mesh = (): MeshRendererComponent => object.getComponent(MeshRendererComponent)!;
const dialog = (): HTMLDialogElement | null => document.querySelector('dialog');

function open(label: string): void {
  document.querySelector<HTMLButtonElement>(`[aria-label="Choose ${label}"]`)!.click();
}

const names = (): (string | null)[] =>
  [...dialog()!.querySelectorAll('.asset-tile .asset-name')].map((e) => e.textContent);

function press(text: string): void {
  const buttons = [...dialog()!.querySelectorAll('button')];
  buttons.find((b) => (b.ariaLabel ?? b.textContent) === text)!.click();
}

function filter(type: string): void {
  const select = dialog()!.querySelector<HTMLSelectElement>('[aria-label="Type"]')!;
  select.value = type;
  select.dispatchEvent(new Event('change'));
}

function doubleClick(name: string): void {
  const tiles = [...dialog()!.querySelectorAll('.asset-tile')];
  const tile = tiles.find((t) => t.querySelector('.asset-name')?.textContent === name)!;
  tile.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
}

it('chooses a material in a window that lists only what the field takes', async () => {
  open('Material');
  expect(dialog()!.querySelector('h2')?.textContent).toBe('Choose Material');
  filter('material');
  expect(names()).toEqual(['Metal']);
  doubleClick('Metal');
  await vi.waitFor(() => expect(mesh().materials).toEqual([METAL]));
  expect(dialog()).toBeNull();

  // It opens where the chosen file is, and its button for none clears the field.
  open('Material');
  expect(dialog()!.querySelector('.asset-tile.selected .asset-name')?.textContent).toBe('Metal');
  press('Default');
  expect(mesh().materials).toEqual([]);
  editor.undo();
  expect(mesh().materials).toEqual([METAL]);
});

describe('pieces of atlases', () => {
  const ATLAS = 'ui/Atlas.sprite.json';
  const SHEET = 'ui/Run.sprite.json';

  function open2D(files: readonly string[]): void {
    const frame = (name: string, source?: string) => ({ name, rect: [0, 0, 8, 8], source });
    const sprite = (texture: string, frames: object[]): string =>
      JSON.stringify({ format: 'easel-sprite', version: 1, texture, frames });
    const images = ['ui/coin.png', 'ui/gem.png', 'ui/other.png'];
    editor.library.setContents({
      scripts: [],
      assets: images.map((path) => ({ path, type: 'texture' })),
      documents: [
        {
          path: ATLAS,
          contents: sprite('ui/Atlas.png', [
            frame('coin', 'ui/coin.png'),
            frame('gem', 'ui/gem.png'),
          ]),
        },
        { path: SHEET, contents: sprite('ui/Run.png', [frame('idle'), frame('walk')]) },
      ],
      files: [ATLAS, SHEET, ...images, ...files].map((path) => ({
        path: `public/${path}`,
        size: 1,
        modified: 0,
      })),
    });
  }

  const input = (label: string): HTMLSelectElement =>
    document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;

  function dropOn(label: string, path: string): void {
    const data: Record<string, string> = { [FILE_DRAG_TYPE]: JSON.stringify([path]) };
    const dataTransfer = { types: Object.keys(data), getData: (type: string) => data[type] ?? '' };
    const event = new MouseEvent('drop', { bubbles: true, cancelable: true });
    referenceOf(label).dispatchEvent(Object.assign(event, { dataTransfer }));
  }

  it('chooses one frame of a sprite, by name if it was packed there', async () => {
    open2D(['ui/Atlas.png', 'ui/Run.png']);
    const sprite = new SpriteComponent({ animated: true });
    editor.addComponent(object, sprite);
    open('Sprite');
    filter('sprite');
    expect(names()).toEqual(['Atlas', 'coin', 'gem', 'idle', 'Run', 'walk']);
    expect(dialog()!.querySelectorAll('.piece-picture')).toHaveLength(4);
    doubleClick('gem');
    await vi.waitFor(() => expect(sprite.asset).toBe(ATLAS));
    expect(sprite.toJSON()).toEqual({ type: 'sprite', asset: ATLAS, frame: 'gem' });
    expect(input('Frame').selectedOptions[0]?.text).toBe('1 · gem');

    open('Sprite');
    filter('sprite');
    doubleClick('walk');
    await vi.waitFor(() => expect(sprite.asset).toBe(SHEET));
    expect(sprite.getProperty('frame')).toBe(1);
    editor.undo();
    expect(sprite.toJSON()).toEqual({ type: 'sprite', asset: ATLAS, frame: 'gem' });

    dropOn('Sprite', 'ui/coin.png');
    expect(sprite.getProperty('frame')).toBe('coin');
    dropOn('Sprite', 'ui/other.png');
    expect(sprite.getProperty('frame')).toBe('coin');
  });

  it('takes an image from the atlas it is packed in, unless that has no texture', () => {
    open2D(['ui/Atlas.png']);
    const panel = editor.createUi('panel');
    const element = panel.getComponentByType('element') as WorldUiComponent;
    const choose = (path: string): unknown[] => {
      chooseInMenu('Image', path.slice(path.lastIndexOf('/') + 1));
      return [element.getProperty('image'), element.getProperty('spriteFrame')];
    };
    expect(choose('ui/gem.png')).toEqual([ATLAS, 'gem']);
    expect(valueOf('Image')).toBe('ui/Atlas');
    expect(input('Sprite Frame').selectedOptions[0]?.text).toBe('1 · gem');
    expect(choose('ui/other.png')).toEqual(['ui/other.png', 0]);

    open2D([]);
    expect(choose('ui/gem.png')).toEqual(['ui/gem.png', 0]);
  });
});

it('offers built-in meshes and those of the project, with no way to choose none', async () => {
  open('Mesh');
  expect(dialog()!.querySelector('.asset-tile.selected .asset-name')?.textContent).toBe('Cube');
  expect([...dialog()!.querySelectorAll('option')].map((o) => o.text)).toEqual([
    'All types',
    'Meshes',
  ]);
  expect([...dialog()!.querySelectorAll('footer button')].map((b) => b.textContent)).toEqual([
    'Choose',
  ]);
  filter('mesh');
  expect(names()).toContain('Torus');
  expect(names()).toContain('Body');
  press('Close');
  await Promise.resolve();
  expect(mesh().mesh).toBe('builtin:cube');
});
