// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { materialToJson } from '../../../shared/materials';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { InspectorPanel } from './inspector-panel';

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
  buttons.find((b) => b.textContent === text)!.click();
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

it('offers built-in meshes and those of the project, with no way to choose none', async () => {
  open('Mesh');
  expect(dialog()!.querySelector('.asset-tile.selected .asset-name')?.textContent).toBe('Cube');
  expect([...dialog()!.querySelectorAll('option')].map((o) => o.text)).toEqual([
    'All types',
    'Meshes',
  ]);
  expect([...dialog()!.querySelectorAll('footer button')].map((b) => b.textContent)).toEqual([
    'Cancel',
    'Choose',
  ]);
  filter('mesh');
  expect(names()).toContain('Torus');
  expect(names()).toContain('Body');
  press('Cancel');
  await Promise.resolve();
  expect(mesh().mesh).toBe('builtin:cube');
});
