// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu } from './context-menu';
import { OBJECT_DRAG_TYPE } from './drag-types';
import { ProjectPanel } from './project-panel';

let editor: Editor;
let panel: ProjectPanel;

beforeEach(() => {
  closeContextMenu();
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  editor = new Editor();
  editor.library.setContents({
    scripts: [],
    assets: [{ path: 'enemies/skin.png', type: 'texture' }],
    folders: ['enemies', 'enemies/bosses', 'enemies-old'],
  });
  panel = new ProjectPanel(editor);
  document.body.replaceChildren(panel.element);
});

const texts = (selector: string): (string | null)[] =>
  [...document.querySelectorAll(selector)].map((e) => e.textContent);
const folders = (): (string | null)[] => texts('.project-folders .tree-row');
const tiles = (): (string | null)[] => texts('.asset-tile');
const menu = (): (string | null)[] => texts('.menu-item .menu-label');

function find(selector: string, text: string): HTMLElement {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  const element = all.find((e) => e.textContent === text);
  if (!element) throw new Error(`No "${text}" among ${all.map((e) => e.textContent).join(', ')}`);
  return element;
}

const folder = (name: string): HTMLElement => find('.project-folders .tree-row', name);
const tile = (name: string): HTMLElement => find('.asset-tile', name);
const choose = (label: string): void => find('.menu-item .menu-label', label).click();

/** Drops an object from the Hierarchy. Returns false if it is not possible there. */
function drop(object: GameObject, target: Element): boolean {
  const dataTransfer = { types: [OBJECT_DRAG_TYPE], getData: () => object.id, dropEffect: 'none' };
  const send = (type: string): boolean => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    return !target.dispatchEvent(Object.assign(event, { dataTransfer }));
  };
  return send('dragover') && send('drop');
}

function createObject(name: string): GameObject {
  const object = editor.createEmpty();
  editor.rename(object, name);
  return object;
}

const prefabPaths = (): string[] => editor.library.prefabs.all.map((p) => p.path);

describe('folders of the Project panel', () => {
  it('shows the folders of the project as a tree', () => {
    expect(folders()).toEqual([
      'Built-in',
      'Scripts',
      'Assets',
      'enemies',
      'bosses',
      'enemies-old',
    ]);
    expect(folder('bosses').getAttribute('aria-level')).toBe('3');

    folder('enemies').click();
    expect(tiles()).toEqual(['bosses', 'skin.png']);
    tile('bosses').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(document.querySelector('.breadcrumb')?.textContent).toBe('Assets › enemies › bosses');
  });

  it('stays in the open folder when the project is read again', () => {
    folder('enemies').click();
    tile('skin.png').click();
    const assets = [...editor.library.assets, { path: 'enemies/a.png', type: 'texture' as const }];
    editor.library.setContents({ scripts: [], assets, folders: ['enemies'] });
    expect(tiles()).toEqual(['skin.png', 'a.png']);
    expect(panel.selection).toEqual(['skin.png']);
  });
});

describe('dropping objects in the Project panel', () => {
  it('makes a prefab in the open folder and shows it', () => {
    const enemy = createObject('Enemy');
    folder('enemies').click();
    expect(drop(enemy, document.querySelector('.asset-grid')!)).toBe(true);
    expect(prefabPaths()).toEqual(['enemies/Enemy.prefab.json']);
    expect(editor.prefabs.prefabOf(enemy)?.name).toBe('Enemy');
    expect(tiles()).toEqual(['bosses', 'Enemy', 'skin.png']);
    expect(panel.selection).toEqual(['Enemy']);
  });

  it('uses the folder it is dropped on, or "prefabs" if the open one is not on disk', () => {
    drop(createObject('Boss'), folder('bosses'));
    expect(prefabPaths()).toEqual(['enemies/bosses/Boss.prefab.json']);

    folder('Built-in').click();
    expect(drop(createObject('Tree'), folder('Scripts'))).toBe(false);
    drop(createObject('Tree'), document.querySelector('.project-content')!);
    expect(prefabPaths()).toContain('prefabs/Tree.prefab.json');
    expect(folder('prefabs').classList.contains('selected')).toBe(true);
  });

  it('makes prefabs of all selected objects in one undo step', () => {
    const objects = [createObject('A'), createObject('B')];
    editor.setSelection(objects);
    drop(objects[0]!, folder('Assets'));
    expect(prefabPaths()).toEqual(['A.prefab.json', 'B.prefab.json']);
    editor.undo();
    expect(objects.map((o) => o.prefabLink)).toEqual([null, null]);
  });

  it('asks what to do with an object that is a prefab already', () => {
    const enemy = createObject('Enemy');
    drop(enemy, folder('Assets'));
    const other = editor.prefabs.instantiate(editor.prefabs.prefabOf(enemy)!);
    enemy.transform.setScale([2, 2, 2]);

    drop(enemy, folder('Assets'));
    expect(menu()).toEqual([
      'Replace Enemy',
      'Create Variant of Enemy',
      'Create New Prefab',
      'Cancel',
    ]);
    choose('Cancel');
    expect(prefabPaths()).toEqual(['Enemy.prefab.json']);

    drop(enemy, folder('Assets'));
    choose('Replace Enemy');
    expect(other.transform.scale).toEqual([2, 2, 2]);
    expect(prefabPaths()).toEqual(['Enemy.prefab.json']);

    // Nothing is left to replace.
    drop(enemy, folder('Assets'));
    expect(find('.menu-item', 'Replace Enemyno changes').classList).toContain('disabled');
  });

  it('makes variants, also of variants', () => {
    const enemy = createObject('Enemy');
    drop(enemy, folder('Assets'));
    const base = editor.prefabs.prefabOf(enemy)!;
    drop(enemy, folder('Assets'));
    choose('Create Variant of Enemy');
    const variant = editor.prefabs.prefabOf(enemy)!;
    expect([variant.name, variant.base]).toEqual(['Enemy Variant', base.id]);

    drop(enemy, folder('Assets'));
    choose('Create Variant of Enemy Variant');
    expect(editor.prefabs.prefabOf(enemy)?.base).toBe(variant.id);
    expect(tile('Enemy Variant').title).toContain('variant of Enemy');
  });

  it('can replace the prefab it is dropped on', () => {
    drop(createObject('Enemy'), folder('Assets'));
    const enemy = editor.library.prefabs.all[0]!;
    const stronger = createObject('Stronger');
    stronger.transform.setScale([3, 3, 3]);
    drop(stronger, tile('Enemy'));
    expect(menu()).toEqual(['Replace Enemy with Stronger', 'Create New Prefab', 'Cancel']);
    choose('Replace Enemy with Stronger');
    expect(prefabPaths()).toEqual(['Enemy.prefab.json']);
    expect(editor.prefabs.instantiate(enemy).prefabLink?.prefab).toBe(enemy.id);
    expect(editor.prefabs.prefabOf(stronger)?.id).toBe(enemy.id);
  });
});

describe('prefabs in the Project panel', () => {
  it('adds an instance on double-click and creates variants from the menu', () => {
    drop(createObject('Enemy'), folder('enemies'));
    tile('Enemy').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Enemy', 'Enemy (1)']);

    tile('Enemy').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    choose('Create Variant');
    expect(prefabPaths()).toContain('enemies/Enemy Variant.prefab.json');
    expect(tiles()).toEqual(['bosses', 'Enemy', 'Enemy Variant', 'skin.png']);
    expect(panel.selection).toEqual(['Enemy Variant']);
  });
});
