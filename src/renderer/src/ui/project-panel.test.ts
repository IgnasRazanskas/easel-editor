// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetTags } from '../../../shared/asset-tags';
import type { DroppedFile } from '../../../shared/ipc';
import { Editor } from '../core/editor';
import { movedPath, toProjectPath, type FileInfo, type FileMove } from '../../../shared/project';
import type { MeshInfo } from '../../../shared/models/mesh-info';
import type { PackageInfo } from '../../../shared/packages';
import type { ScriptInfo } from '../../../shared/scripts';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import type { GameObject } from '../core/game-object';
import { closeContextMenu } from './context-menu';
import { OBJECT_DRAG_TYPE, SCRIPT_DRAG_TYPE } from './drag-types';
import { InspectorPanel } from './inspector-panel';
import type { FileActions } from './project-controller';
import { formatSize } from './project-details';
import { DEFAULT_PANEL_VIEW, ProjectPanel } from './project-panel';

let editor: Editor;
let panel: ProjectPanel;
let disk: FakeDisk;

/** @param path Like those of assets, so relative to `public`. */
const file = (path: string, size = 10): FileInfo => ({
  path: toProjectPath(path),
  size,
  modified: 0,
});

/** Changes what the library lists, as if the files in the project's folder changed. */
class FakeDisk implements FileActions {
  readonly deleted: string[][] = [];
  readonly shown: string[] = [];

  showInExplorer(path: string): Promise<void> {
    this.shown.push(path);
    return Promise.resolve();
  }

  setAssetTags(tags: AssetTags): Promise<boolean> {
    editor.library.setAssetTags(tags);
    return Promise.resolve(true);
  }

  readonly scenes: string[] = [];
  openScene(path: string): Promise<void> {
    this.scenes.push(path);
    return Promise.resolve();
  }

  readonly opened: (string | null)[] = [];
  openInCodeEditor(path: string | null): Promise<void> {
    this.opened.push(path);
    return Promise.resolve();
  }

  createFolder(path: string): Promise<boolean> {
    return this.show([...editor.library.folders, path], [...editor.library.files]);
  }

  readonly createdScenes: string[] = [];
  createScene(path: string): Promise<boolean> {
    this.createdScenes.push(path);
    const created = { path, size: 10, modified: 0 };
    return this.show([...editor.library.folders], [...editor.library.files, created]);
  }

  createMaterial(path: string): Promise<boolean> {
    const created = { path, size: 10, modified: 0 };
    return this.show([...editor.library.folders], [...editor.library.files, created]);
  }

  createPostProcessing(path: string): Promise<boolean> {
    return this.createMaterial(path);
  }

  createAnimGraph(path: string): Promise<boolean> {
    return this.createMaterial(path);
  }

  createSprite(path: string): Promise<boolean> {
    return this.createMaterial(path);
  }

  scriptTemplates: FileActions['scriptTemplates'] = [];
  readonly createdScripts: string[] = [];
  readonly usedTemplates: unknown[] = [];
  createScript(path: string, from?: object): Promise<boolean> {
    this.createdScripts.push(path);
    if (from) this.usedTemplates.push(from);
    const { folders, files, scripts } = editor.library;
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    const info: ScriptInfo = { name, path: toProjectPath(path), attributes: [] };
    return this.show([...folders], [...files, { path, size: 10, modified: 0 }], [...scripts, info]);
  }

  readonly imported: [names: string[], folder: string][] = [];
  async importFiles(dropped: readonly DroppedFile[], folder: string): Promise<string[]> {
    this.imported.push([dropped.map((f) => f.name), folder]);
    const added = dropped.map((f) => (folder === '' ? f.name : `${folder}/${f.name}`));
    const files = added.map((path) => ({ path, size: 10, modified: 0 }));
    await this.show([...editor.library.folders], [...editor.library.files, ...files]);
    return added;
  }

  async splitModel(path: string): Promise<string[]> {
    const folder = path.replace(/\.glb$/, '');
    const mesh = { path: `${folder}/Body.mesh.glb`, size: 10, modified: 0 };
    await this.show([...editor.library.folders, folder], [...editor.library.files, mesh]);
    return [folder];
  }

  copy(): Promise<string[]> {
    return Promise.resolve([]);
  }

  move(moves: FileMove[]): Promise<boolean> {
    const { folders, files, scripts } = editor.library;
    return this.show(
      folders.map((path) => movedPath(path, moves)),
      files.map((f) => ({ ...f, path: movedPath(f.path, moves) })),
      scripts.map((s) => ({ ...s, path: movedPath(`../${s.path}`, moves).slice('../'.length) })),
    );
  }

  delete(paths: string[]): Promise<boolean> {
    this.deleted.push(paths);
    const isLeft = (path: string): boolean =>
      !paths.some((p) => path === p || path.startsWith(`${p}/`));
    const { folders, files } = editor.library;
    return this.show(
      folders.filter(isLeft),
      files.filter((f) => isLeft(f.path)),
    );
  }

  private show(
    folders: string[],
    files: FileInfo[],
    scripts = [...editor.library.scripts],
  ): Promise<boolean> {
    const listed = files.map((f) => ({ ...f, path: toProjectPath(f.path) }));
    editor.library.setContents({ scripts, assets: [], folders, files: listed });
    return Promise.resolve(true);
  }
}

beforeEach(() => {
  closeContextMenu();
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  editor = new Editor();
  disk = new FakeDisk();
  editor.library.setContents({
    scripts: [],
    assets: [{ path: 'enemies/skin.png', type: 'texture' }],
    folders: ['enemies', 'enemies/bosses', 'enemies-old'],
    files: [file('enemies/skin.png', 2048)],
  });
  panel = new ProjectPanel(editor, disk);
  document.body.replaceChildren(panel.element, new InspectorPanel(editor, panel).element);
});

const texts = (selector: string): (string | null)[] =>
  [...document.querySelectorAll(selector)].map((e) => e.textContent);
const folders = (): (string | null)[] => texts('.project-folders .tree-row');
const tiles = (): (string | null)[] => texts('.asset-tile');
const breadcrumb = (): string | null => document.querySelector('.breadcrumb')!.textContent;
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

it('browses linked files in Packages and keeps file operations away from the links', async () => {
  const folderPath = '__packages/tween/scripts';
  const path = folderPath + '/slide.ts';
  editor.library.setContents({
    scripts: [{ name: 'slide', path: toProjectPath(path), attributes: [] }],
    assets: [],
    folders: ['__packages/tween', folderPath, '__packages/tween/assets'],
    files: [file(path)],
  });
  expect(editor.library.startupScripts).toContain(toProjectPath(path));
  folder('Assets').click();
  expect(tiles()).not.toContain('__packages');
  folder('Packages').click();
  expect(tiles()).toEqual(['tween']);
  document.querySelector<HTMLElement>('[data-key="folder:__packages/tween/scripts"]')!.click();
  expect(breadcrumb()).toBe('Packages › tween › scripts');
  rightClick(tile('slide.ts'));
  expect(menu()).toContain('Add to Selected Objects');
  expect(menu()).not.toContain('Delete');
  choose('Open in Code Editor');
  await settle();
  expect(disk.opened).toEqual([toProjectPath(path)]);
  panel.deleteSelected();
  expect(disk.deleted).toEqual([]);
  expect(await drag(tile('slide.ts'), folder('Assets'))).toBe(false);
});

it('shows in the Inspector what a package says about itself', () => {
  const tween = '__packages/tween';
  const show = (info?: PackageInfo): void => {
    editor.library.setContents({
      scripts: [],
      assets: [],
      folders: [tween, `${tween}/scripts`],
      files: [file(`${tween}/index.js`)],
      packages: [{ name: 'tween', folder: 'D:/Tween', linked: true, available: true, info }],
    });
  };
  const inspector = document.querySelector('.inspector')!;
  const heading = () => inspector.querySelector('.details-title')?.textContent;
  show({
    title: 'Easy Tween',
    description: 'Moves things.',
    version: '1.2.0',
    thumbnail: { image: 'a b.png', modified: 7 },
  });
  const rows = [
    'Type: Package',
    'Name in code: tween',
    'Version: 1.2.0',
    'Contains: 1 folder, 1 file',
    'Size: 10 bytes',
    'Folder: D:/Tween',
  ];
  folder('Packages').click();
  tile('tween').click();
  expect(heading()).toBe('Easy Tween');
  expect(details()).toEqual(rows);
  // The same when the folder is open.
  document.querySelector<HTMLElement>(`[data-key="folder:${tween}"]`)!.click();
  expect(heading()).toBe('Easy Tween');
  expect(details()).toEqual(rows);
  expect(inspector.querySelector('.details-description')?.textContent).toBe('Moves things.');
  expect(inspector.querySelector('img')?.src).toBe('easel-asset://package/tween/a%20b.png?v=7');

  show();
  expect(heading()).toBe('tween');
  expect(details()).not.toContain('Version: 1.2.0');
  expect(inspector.querySelector('img')).toBeNull();
  expect(inspector.textContent).toContain('add package.json');
  tile('scripts').click();
  expect(details()[0]).toBe('Type: Folder');
});

function rightClick(element: Element): void {
  closeContextMenu();
  element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

/** Types a name in the field that replaced the one of a file or folder. */
async function typeName(name: string, key = 'Enter'): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('.inline-rename')!;
  input.value = name;
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  await settle();
}

/** Waits until a change to the files is shown. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/** What the details say, as `Label: value`. */
const details = (): string[] =>
  [...document.querySelectorAll('.inspector .project-details dt')].map(
    (dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`,
  );

/** Drags a tile or folder somewhere. Returns false if it cannot be dropped there. */
async function drag(source: Element, target: Element): Promise<boolean> {
  const data = new Map<string, string>();
  const dataTransfer = {
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
  };
  const send = (type: string, element: Element): boolean => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    return !element.dispatchEvent(Object.assign(event, { dataTransfer }));
  };
  send('dragstart', source);
  const isDropped = send('dragover', target) && send('drop', target);
  await settle();
  return isDropped;
}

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
      'Assets',
      'enemies',
      'bosses',
      'enemies-old',
      'scripts',
      'Built-in',
    ]);
    expect(folder('bosses').getAttribute('aria-level')).toBe('3');

    folder('enemies').click();
    expect(tiles()).toEqual(['bosses', 'skin.png']);
    tile('bosses').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(breadcrumb()).toBe('Assets › enemies › bosses');
  });

  it('collapses and expands folders with their arrows', async () => {
    const toggle = (name: string): boolean =>
      folder(name)
        .querySelector('.tree-caret')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const expanded = (name: string): string | null => folder(name).getAttribute('aria-expanded');
    expect([expanded('enemies'), expanded('bosses')]).toEqual(['true', null]);

    toggle('enemies');
    expect(expanded('enemies')).toBe('false');
    expect(folders()).toEqual(['Assets', 'enemies', 'enemies-old', 'scripts', 'Built-in']);
    expect(breadcrumb()).toBe('Built-in'); // the arrow does not open the folder
    toggle('Assets');
    expect(folders()).toEqual(['Assets', 'Built-in']);
    toggle('Assets');
    expect(expanded('enemies')).toBe('false');

    // It stays collapsed when it gets another name, until a folder inside of it is opened.
    rightClick(folder('enemies'));
    choose('Rename');
    await typeName('monsters');
    expect(expanded('monsters')).toBe('false');
    tile('bosses').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(expanded('monsters')).toBe('true');
    expect(folder('bosses').classList).toContain('selected');

    // The open folder never is one that the tree does not show.
    toggle('monsters');
    expect(breadcrumb()).toBe('Assets › monsters');
  });

  it('stays in the open folder when the project is read again', () => {
    folder('enemies').click();
    tile('skin.png').click();
    const files = [file('enemies/skin.png'), file('enemies/a.png')];
    editor.library.setContents({ scripts: [], assets: [], folders: ['enemies'], files });
    expect(tiles()).toEqual(['a.png', 'skin.png']);
    expect(panel.selection).toEqual(['skin.png']);
  });

  it('opens the folder above if the open one disappears', () => {
    folder('bosses').click();
    editor.library.setContents({ scripts: [], assets: [], folders: ['enemies'] });
    expect(breadcrumb()).toBe('Assets › enemies');
  });

  it('sets what is built in apart from the project, at the bottom', () => {
    const rows = [...document.querySelector('.project-folders')!.children];
    expect(rows.at(-2)?.getAttribute('role')).toBe('separator');
    expect(rows.at(-1)?.classList).toContain('built-in');
    expect((rows.at(-1) as HTMLElement).draggable).toBe(false);

    folder('Built-in').click();
    rightClick(tile('Cube'));
    expect(menu()).toEqual(['Add to Scene', 'Built-in, cannot be changed']);
    rightClick(folder('Built-in'));
    expect(menu()).toEqual(['Built-in, cannot be changed']);
    expect(panel.deleteSelected()).toBe(false);
    expect(panel.renameSelected()).toBe(false);
  });
});

describe('width of the folders of the Project panel', () => {
  const resizer = (): HTMLElement => document.querySelector<HTMLElement>('.project-resizer')!;
  const key = (name: string, shiftKey = false): void => {
    resizer().dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }));
  };

  it('changes with the arrow keys, within limits, and is part of the view', () => {
    const changed = vi.fn();
    panel.events.on('view-changed', changed);
    key('ArrowRight');
    expect(panel.view.folderWidth).toBe(190);
    expect(changed).toHaveBeenCalledTimes(1);
    key('ArrowLeft', true);
    expect(panel.view.folderWidth).toBe(150);
    for (let i = 0; i < 20; i++) key('ArrowLeft', true);
    expect(panel.view.folderWidth).toBe(80);
    expect(panel.element.style.getPropertyValue('--folder-width')).toBe('80px');
  });

  it('is restored by the view, and reset by a double-click', () => {
    panel.view = { ...panel.view, folderWidth: 300 };
    expect(panel.element.style.getPropertyValue('--folder-width')).toBe('300px');
    resizer().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(panel.view.folderWidth).toBe(180);
  });
});

describe('zoom of the Project panel', () => {
  const zoom = (): string | undefined =>
    document.querySelector<HTMLElement>('.asset-grid')!.dataset['zoom'];
  const slider = (): HTMLInputElement => document.querySelector('.project-zoom')!;
  const slide = (value: number): void => {
    slider().value = String(value);
    slider().dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('goes from a list to large tiles, and stays when another folder is opened', () => {
    expect(zoom()).toBe('medium');
    const levels = [0, 1, 2, 3].map((value) => {
      slide(value);
      return zoom();
    });
    expect(levels).toEqual(['list', 'small', 'medium', 'large']);
    slide(0);
    folder('enemies').click();
    expect(zoom()).toBe('list');
    expect(tiles()).toEqual(['bosses', 'skin.png']);
  });

  it('zooms one level per Ctrl+wheel step and clamps at each end', () => {
    const wheel = (deltaY: number): void => {
      document
        .querySelector<HTMLElement>('.project')!
        .dispatchEvent(
          new WheelEvent('wheel', { deltaY, ctrlKey: true, cancelable: true, bubbles: true }),
        );
    };
    slide(2);
    wheel(-100);
    expect(zoom()).toBe('large');
    wheel(100);
    expect(zoom()).toBe('medium');
    slide(0);
    wheel(100);
    expect(zoom()).toBe('list');
  });

  it('does not change what Delete acts on', async () => {
    folder('bosses').click();
    slider().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    panel.deleteSelected();
    await settle();
    expect(disk.deleted).toEqual([['enemies/bosses']]);
  });
});

describe('search in the Project panel', () => {
  const field = (): HTMLInputElement => document.querySelector('.project-search')!;
  const type = (text: string): void => {
    field().value = text;
    field().dispatchEvent(new Event('input', { bubbles: true }));
  };
  const grid = (): Element => document.querySelector('.asset-grid')!;

  it('finds what is in any folder, by all the words and whatever their case', () => {
    folder('enemies-old').click();
    type('S');
    const folderNames = ['bosses', 'enemies', 'enemies-old', 'scripts'];
    expect(tiles()).toEqual([...folderNames, 'Capsule', 'skin.png', 'Sphere', 'Torus']);
    expect(breadcrumb()).toBe('Search: 8 results');
    type(' PNG  ski ');
    expect(tiles()).toEqual(['skin.png']);
    expect(breadcrumb()).toBe('Search: 1 result');
    type('nothing');
    expect(tiles()).toEqual([]);
    expect(grid().textContent).toBe('Nothing is named like “nothing”');
    type('  ');
    expect(breadcrumb()).toBe('Assets › enemies-old');
  });

  it('ends with Escape, or by opening a folder', () => {
    type('skin');
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(field().value).toBe('');
    expect(breadcrumb()).toBe('Built-in');

    type('bosses');
    tile('bosses').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(field().value).toBe('');
    expect(breadcrumb()).toBe('Assets › enemies › bosses');

    type('skin');
    folder('enemies').click();
    expect(tiles()).toEqual(['bosses', 'skin.png']);
  });

  it('renames and deletes what it finds, also if the open folder is built in', async () => {
    type('skin');
    rightClick(tile('skin.png'));
    expect(menu()).toEqual([
      'Create Sprite',
      'Show in Explorer',
      'Copy',
      'Paste',
      'Duplicate',
      'Rename',
      'Delete',
    ]);
    expect(document.querySelectorAll('.menu-separator')).toHaveLength(1);
    choose('Rename');
    await typeName('skin2.png');
    expect(panel.selection).toEqual(['skin2.png']);
    expect(editor.library.files.map((f) => f.path)).toEqual(['enemies/skin2.png']);
    expect(panel.deleteSelected()).toBe(true);
    await settle();
    expect(disk.deleted).toEqual([['enemies/skin2.png']]);
  });

  it('leaves out what goes along with a selected folder', async () => {
    type('s');
    panel.selectAll();
    expect(details()).toEqual(['Folders: 4', 'Files: 1', 'Size: 2 KB']);
    panel.deleteSelected();
    await settle();
    expect(disk.deleted).toEqual([['enemies', 'enemies-old']]);
  });

  it('only lets files be dropped on a folder that was found', async () => {
    type('s');
    expect(await drag(tile('skin.png'), grid())).toBe(false);
    expect(await drag(tile('skin.png'), tile('Sphere'))).toBe(false);
    expect(await drag(tile('skin.png'), tile('enemies-old'))).toBe(true);
    expect(editor.library.files.map((f) => f.path)).toEqual(['enemies-old/skin.png']);
  });

  it('replaces a prefab it finds in the folder of that prefab', () => {
    drop(createObject('Enemy'), folder('bosses'));
    folder('Assets').click();
    type('enemy');
    drop(createObject('Other'), tile('Enemy'));
    choose('Create New Prefab');
    expect(prefabPaths()).toEqual([
      'enemies/bosses/Enemy.prefab.json',
      'enemies/bosses/Other.prefab.json',
    ]);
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
    expect(drop(createObject('Tree'), folder('scripts'))).toBe(false);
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
  it('opens prefab mode on double-click, and adds instances and variants from the menu', () => {
    drop(createObject('Enemy'), folder('enemies'));
    const enemy = editor.library.prefabs.all[0]!;
    tile('Enemy').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(editor.focus?.prefab).toBe(enemy.id);
    expect(editor.focus?.instance).toBeNull();
    expect(editor.documentScene.roots.map((o) => o.name)).toEqual(['Enemy']);

    // In prefab mode, what is added goes into the prefab: but not the prefab itself.
    rightClick(tile('Enemy'));
    expect(menu()).toContain('Add to Prefab');
    choose('Add to Prefab');
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Enemy']);
    expect(editor.focus?.root.children).toHaveLength(0);
    editor.closePrefab();

    rightClick(tile('Enemy'));
    choose('Add to Scene');
    expect(editor.scene.roots).toHaveLength(2);
    expect(editor.scene.roots[1]?.prefabLink?.prefab).toBe(enemy.id);

    rightClick(tile('Enemy'));
    choose('Create Variant');
    expect(prefabPaths()).toContain('enemies/Enemy Variant.prefab.json');
    expect(tiles()).toEqual(['bosses', 'Enemy', 'Enemy Variant', 'skin.png']);
    expect(panel.selection).toEqual(['Enemy Variant']);
  });
});

describe('changing files in the Project panel', () => {
  const paths = (): string[] => [
    ...editor.library.folders,
    ...editor.library.files.map((f) => f.path),
  ];

  it('creates a folder from the menu and lets you name it', async () => {
    folder('enemies').click();
    rightClick(document.querySelector('.asset-grid')!);
    expect(menu()).toEqual([
      'New Folder',
      'New Script',
      'New Scene',
      'New Material',
      'New Post-Processing Profile',
      'New Animation Graph',
      'Open Project in Code Editor',
      'Show in Explorer',
      'Paste',
    ]);
    choose('New Folder');
    await settle();
    await typeName('textures');
    expect(tiles()).toEqual(['bosses', 'textures', 'skin.png']);
    expect(panel.selection).toEqual(['textures']);

    // The one above keeps its name, and the next one gets a different one.
    rightClick(folder('enemies'));
    choose('New Folder');
    await settle();
    await typeName('ignored', 'Escape');
    rightClick(folder('enemies'));
    choose('New Folder');
    await settle();
    await typeName('ignored', 'Escape');
    expect(tiles()).toEqual(['bosses', 'New Folder', 'New Folder (1)', 'textures', 'skin.png']);
  });

  it('renames files, and folders in the tree while staying in them', async () => {
    folder('enemies').click();
    tile('skin.png').click();
    tile('skin.png').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(panel.renameSelected()).toBe(true);
    const input = document.querySelector<HTMLInputElement>('.inline-rename')!;
    expect(input.value.slice(0, input.selectionEnd!)).toBe('skin');
    await typeName('fur.png');
    expect(panel.selection).toEqual(['fur.png']);

    folder('enemies').click();
    panel.renameSelected();
    await typeName('monsters');
    expect(breadcrumb()).toBe('Assets › monsters');
    expect(paths()).toEqual(['monsters', 'monsters/bosses', 'enemies-old', 'monsters/fur.png']);
  });

  it('selects the file that is clicked to end renaming', async () => {
    await disk.createMaterial('enemies/a.material.json');
    await disk.createMaterial('enemies/b.material.json');
    folder('enemies').click();
    rightClick(tile('a'));
    choose('Rename');
    const input = document.querySelector<HTMLInputElement>('.inline-rename')!;
    input.value = 'renamed';
    const other = tile('b');
    input.dispatchEvent(new FocusEvent('blur')); // pressing the mouse, before the click
    other.click();
    expect(tile('b')).toBe(other);
    await settle();
    expect(tiles()).toContain('renamed');
    expect(panel.selection).toEqual(['b']);
  });

  it('keeps the extension it does not show, and refuses names that are not possible', async () => {
    drop(createObject('Enemy'), folder('Assets'));
    const move = vi.spyOn(disk, 'move');
    rightClick(tile('Enemy'));
    choose('Rename');
    await typeName('a/b');
    expect(move).not.toHaveBeenCalled();
    rightClick(tile('Enemy'));
    choose('Rename');
    await typeName('Orc');
    expect(move).toHaveBeenCalledWith([{ from: 'Enemy.prefab.json', to: 'Orc.prefab.json' }]);
  });

  it('does not offer to change the top folder', () => {
    rightClick(folder('Assets'));
    expect(menu()).toEqual([
      'New Folder',
      'New Script',
      'New Scene',
      'New Material',
      'New Post-Processing Profile',
      'New Animation Graph',
      'Open Project in Code Editor',
      'Show in Explorer',
      'Copy',
      'Paste',
      'Duplicate',
      'Rename',
      'Delete',
    ]);
    expect(texts('.menu-item.disabled .menu-label')).toEqual([
      'Copy',
      'Paste',
      'Duplicate',
      'Rename',
      'Delete',
    ]);
  });

  it('deletes the selection, or the open folder after using the tree', async () => {
    folder('Assets').click();
    panel.selectAll();
    expect(panel.deleteSelected()).toBe(true);
    await settle();
    expect(disk.deleted).toEqual([['enemies', 'enemies-old']]);
    expect(tiles()).toEqual(['scripts']); // every project needs it
    panel.deleteSelected();
    expect(disk.deleted).toHaveLength(1);

    await disk.createFolder('a');
    await disk.createFolder('a/b');
    folder('b').click();
    panel.deleteSelected();
    await settle();
    expect(breadcrumb()).toBe('Assets › a');
    // Nothing is selected now, so pressing Delete again is harmless.
    panel.deleteSelected();
    expect(disk.deleted.slice(1)).toEqual([['a/b']]);
  });

  it('moves what is dragged to another folder, with the rest of the selection', async () => {
    folder('enemies').click();
    panel.selectAll();
    expect(await drag(tile('skin.png'), folder('enemies-old'))).toBe(true);
    expect(paths()).toEqual([
      'enemies',
      'enemies-old/bosses',
      'enemies-old',
      'enemies-old/skin.png',
    ]);

    // From the tree into the folder that is open.
    expect(await drag(folder('bosses'), document.querySelector('.asset-grid')!)).toBe(true);
    expect(paths()).toContain('enemies/bosses');
    folder('Assets').click();
    expect(await drag(tile('enemies-old'), tile('enemies'))).toBe(true);
    expect(paths()).toContain('enemies/enemies-old/skin.png');
  });

  it('does not move anything to where it is, into itself or out of the project', async () => {
    folder('Assets').click();
    const enemies = tile('enemies');
    expect(await drag(enemies, document.querySelector('.asset-grid')!)).toBe(false);
    expect(await drag(enemies, folder('enemies'))).toBe(false);
    expect(await drag(enemies, folder('bosses'))).toBe(false);
    expect(await drag(enemies, folder('Built-in'))).toBe(false);
    folder('Built-in').click();
    expect(await drag(folder('enemies'), document.querySelector('.asset-grid')!)).toBe(false);
    expect(await drag(tile('Cube'), folder('Assets'))).toBe(false);
  });
});

describe('importing files in the Project panel', () => {
  /** Drops files from the desktop. Returns false if nothing takes them there. */
  async function dropFiles(names: string[], target: Element): Promise<boolean> {
    const files = names.map((name) => new File([], name));
    const dataTransfer = { types: ['Files'], files, getData: () => '', dropEffect: 'none' };
    const send = (type: string): boolean => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      return !target.dispatchEvent(Object.assign(event, { dataTransfer }));
    };
    const isDropped = send('dragover') && send('drop');
    await settle();
    return isDropped;
  }

  it('copies what is dropped into the open folder, and selects it', async () => {
    folder('enemies').click();
    const grid = document.querySelector('.asset-grid')!;
    expect(await dropFiles(['sky.png', 'wood.png'], grid)).toBe(true);
    expect(disk.imported).toEqual([[['sky.png', 'wood.png'], 'enemies']]);
    expect(panel.selection).toEqual(['sky.png', 'wood.png']);
  });

  it('opens the folder that files are dropped on', async () => {
    folder('Assets').click();
    expect(await dropFiles(['sky.png'], tile('enemies'))).toBe(true);
    expect(breadcrumb()).toBe('Assets › enemies');
    expect(await dropFiles(['wood.png'], folder('Assets'))).toBe(true);
    expect(disk.imported.map(([, where]) => where)).toEqual(['enemies', '']);
    expect(tiles()).toContain('wood.png');
  });

  it('takes nothing where files cannot be', async () => {
    folder('Built-in').click();
    expect(await dropFiles(['sky.png'], document.querySelector('.asset-grid')!)).toBe(false);
    expect(await dropFiles(['sky.png'], folder('Built-in'))).toBe(false);
    expect(disk.imported).toEqual([]);
  });

  it('splits a model that is in the project already', async () => {
    const files = [file('robot.glb'), file('arm.mesh.glb')];
    editor.library.setContents({ scripts: [], assets: [], folders: [], files });
    folder('Assets').click();
    rightClick(tile('arm'));
    expect(menu()).not.toContain('Split Into Assets');
    rightClick(tile('robot.glb'));
    choose('Split Into Assets');
    await settle();
    expect(breadcrumb()).toBe('Assets › robot');
    expect(tiles()).toEqual(['Body']);
  });
});

describe('meshes, materials and clips in the Project panel', () => {
  const dblclick = (element: Element): boolean =>
    element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

  beforeEach(() => {
    const names = ['Arm.mesh.glb', 'Metal.material.json', 'Walk.anim.glb', 'wood.png'];
    const files = names.map((name) => file(name, 10));
    const bounds = { center: [0, 0, 0], halfExtents: [0.5, 1, 1 / 3] } satisfies MeshInfo['bounds'];
    const mesh = { path: 'Arm.mesh.glb', slots: ['Metal', 'Glass'], bones: ['Hip'], bounds };
    editor.library.setContents({
      scripts: [],
      assets: [{ path: mesh.path, type: 'render' }],
      folders: [],
      files,
      meshes: [mesh],
    });
    folder('Assets').click();
  });

  it('are shown by their names, with what they are in the Inspector', () => {
    expect(tiles()).toEqual(['scripts', 'Arm', 'Metal', 'Walk', 'wood.png']);
    tile('Walk').click();
    expect(details()[0]).toBe('Type: Animation clip');
    tile('Arm').click();
    expect(details()[0]).toBe('Type: Mesh');
    expect(document.querySelector('[aria-label="Preload"]')).not.toBeNull();
    expect(details().slice(1, 4)).toEqual([
      'Dimensions: 1 × 2 × 0.667',
      'Material slots: Metal, Glass',
      'Bones: 1',
    ]);
  });

  it('adds meshes to the scene like the built-in ones', () => {
    dblclick(tile('Arm'));
    const [arm] = editor.scene.roots;
    expect(arm?.name).toBe('Arm');
    expect(arm?.getComponent(MeshRendererComponent)?.mesh).toBe('Arm.mesh.glb');
    rightClick(tile('Arm'));
    choose('Add to Scene');
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Arm', 'Arm (1)']);
  });

  it('makes materials, which are not opened in the code editor', async () => {
    rightClick(folder('Assets'));
    choose('New Material');
    await settle();
    await typeName('Gold');
    expect(panel.selection).toEqual(['Gold']);
    expect(editor.library.files.map((f) => f.path)).toContain('Gold.material.json');
    dblclick(tile('Gold'));
    expect(disk.opened).toEqual([]);
    rightClick(folder('scripts'));
    expect(menu()).not.toContain('New Material');
  });

  it('makes animation graphs, and asks for their window to edit them', async () => {
    const request = vi.fn();
    editor.library.events.on('graph-requested', request);
    rightClick(folder('Assets'));
    choose('New Animation Graph');
    await settle();
    await typeName('Robot');
    dblclick(tile('Robot'));
    expect(request).toHaveBeenLastCalledWith('Robot.animgraph.json');
    rightClick(tile('Robot'));
    choose('Open');
    expect(request).toHaveBeenCalledTimes(2);
    expect(disk.opened).toEqual([]);
    rightClick(folder('scripts'));
    expect(menu()).not.toContain('New Animation Graph');
  });
});

describe('Show in Explorer in the Project panel', () => {
  const show = (element: Element): void => {
    rightClick(element);
    choose('Show in Explorer');
  };
  const grid = (): Element => document.querySelector('.asset-grid')!;

  it('shows files, folders, prefabs and the open folder', () => {
    drop(createObject('Enemy'), folder('enemies'));
    show(tile('Enemy'));
    show(tile('skin.png'));
    show(tile('bosses'));
    show(grid());
    show(folder('enemies-old'));
    show(folder('scripts'));
    show(folder('Assets'));
    expect(disk.shown).toEqual([
      'public/enemies/Enemy.prefab.json',
      'public/enemies/skin.png',
      'public/enemies/bosses',
      'public/enemies',
      'public/enemies-old',
      'src/scripts',
      'public/',
    ]);
  });

  it('shows scripts wherever they are', () => {
    const scripts = [{ name: 'player', path: 'src/player.mjs', attributes: [] }];
    editor.library.setContents({ scripts, assets: [] });
    folder('scripts').click();
    show(tile('player.mjs'));
    expect(disk.shown).toEqual(['src/player.mjs']);
  });

  it('is not offered for what is built in, which is not a file of the project', () => {
    folder('Built-in').click();
    rightClick(grid());
    expect(menu()).toEqual([]);
    rightClick(tile('Cube'));
    expect(menu()).not.toContain('Show in Explorer');
  });
});

describe('scripts in the Project panel', () => {
  const script = (name: string, path: string): ScriptInfo => ({ name, path, attributes: [] });
  const open = (element: HTMLElement): boolean =>
    element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

  beforeEach(() => {
    editor.library.setContents({
      scripts: [
        script('walk', 'src/scripts/walk.mjs'),
        script('bite', 'src/scripts/ai/zombie.mjs'),
        script('moan', 'src/scripts/ai/zombie.mjs'),
        script('old', 'public/enemies/old.js'),
        script('player', 'src/player.mjs'),
      ],
      assets: [],
      folders: ['enemies', '../src/scripts', '../src/scripts/ai'],
      files: [
        file('enemies/old.js'),
        file('../src/scripts/math.mjs'),
        file('../src/scripts/walk.mjs'),
        file('../src/scripts/ai/zombie.mjs'),
        { path: 'src/player.mjs', size: 10, modified: 0 },
      ],
    });
  });

  it('are files in a folder inside Assets', () => {
    expect(folders()).toEqual(['Assets', 'enemies', 'scripts', 'ai', 'Built-in']);
    expect(folder('scripts').getAttribute('aria-level')).toBe('2');
    folder('Assets').click();
    expect(tiles()).toEqual(['enemies', 'scripts']);
    open(tile('scripts'));
    expect(breadcrumb()).toBe('Assets › scripts');
    // One that is elsewhere in the project comes last, so it can still be used.
    expect(tiles()).toEqual(['ai', 'math.mjs', 'walk.mjs', 'player.mjs']);
    folder('enemies').click();
    expect(tiles()).toEqual(['old.js']);
  });

  it('can be put in folders, moved, renamed and deleted', async () => {
    folder('scripts').click();
    rightClick(document.querySelector('.asset-grid')!);
    choose('New Folder');
    await settle();
    await typeName('player');
    expect(breadcrumb()).toBe('Assets › scripts');
    expect(await drag(tile('walk.mjs'), tile('player'))).toBe(true);
    folder('player').click();
    expect(tiles()).toEqual(['walk.mjs']);
    expect(editor.library.findScript('walk')?.path).toBe('src/scripts/player/walk.mjs');

    rightClick(tile('walk.mjs'));
    expect(menu()).toEqual([
      'New Folder',
      'New Script',
      'Add to Selected Objects',
      'Open in Code Editor',
      'Show in Explorer',
      'Copy',
      'Paste',
      'Duplicate',
      'Rename',
      'Delete',
    ]);
    choose('Rename');
    await typeName('run.mjs');
    expect(panel.selection).toEqual(['run.mjs']);
    panel.deleteSelected();
    expect(disk.deleted).toEqual([['../src/scripts/player/run.mjs']]);
  });

  it('keeps the folder itself, and scripts that are elsewhere, where they are', async () => {
    rightClick(folder('scripts'));
    expect(menu()).toEqual([
      'New Folder',
      'New Script',
      'Open Project in Code Editor',
      'Show in Explorer',
      'Copy',
      'Paste',
      'Duplicate',
      'Rename',
      'Delete',
    ]);
    expect(texts('.menu-item.disabled .menu-label')).toEqual([
      'Copy',
      'Paste',
      'Duplicate',
      'Rename',
      'Delete',
    ]);
    expect(folder('scripts').draggable).toBe(false);
    panel.deleteSelected();
    expect(await drag(folder('scripts'), folder('enemies'))).toBe(false);

    rightClick(tile('player.mjs'));
    expect(menu()).toEqual([
      'Add to Selected Objects',
      'Open in Code Editor',
      'Show in Explorer',
      'Not in the scripts folder, cannot be changed',
    ]);
    panel.deleteSelected();
    expect(disk.deleted).toEqual([]);
  });

  it('open in the code editor on double-click without adding a component', () => {
    const object = createObject('Zombie');
    folder('scripts').click();
    open(tile('walk.mjs'));
    open(tile('player.mjs')); // also one that is elsewhere in the project
    folder('ai').click();
    open(tile('zombie.mjs'));
    expect(disk.opened).toEqual([
      'src/scripts/walk.mjs',
      'src/player.mjs',
      'src/scripts/ai/zombie.mjs',
    ]);
    expect(object.components.map((c) => c.type)).toEqual(['transform']);
  });

  it('are added to the objects selected when the menu opened', () => {
    folder('scripts').click();
    const object = createObject('Zombie');
    const added = (): string[] => object.components.slice(1).map((c) => c.type);
    rightClick(tile('walk.mjs'));
    expect(texts('.inspector .details-title')).toEqual(['walk.mjs']);
    expect(editor.selection).toEqual([]);
    choose('Add to Selected Objects');
    expect(added()).toEqual(['script:walk']);
    expect(editor.selection).toEqual([object]);
    expect(panel.selection).toEqual([]);
    expect(texts('.inspector .component-title')).toEqual(['Transform', 'Walk']);

    // A file with several scripts does not tell which one is meant.
    folder('ai').click();
    editor.select(object);
    rightClick(tile('zombie.mjs'));
    expect(menu().slice(2, 4)).toEqual([
      'Add Bite to Selected Objects',
      'Add Moan to Selected Objects',
    ]);
    choose('Add Moan to Selected Objects');
    expect(added()).toEqual(['script:walk', 'script:moan']);
  });

  it('tell the Inspector which scripts they have when they are dragged to it', () => {
    const data = new Map<string, string>();
    const dataTransfer = { setData: (type: string, value: string) => data.set(type, value) };
    const event = new MouseEvent('dragstart', { bubbles: true });
    folder('ai').click();
    expect(tile('zombie.mjs').draggable).toBe(true);
    tile('zombie.mjs').dispatchEvent(Object.assign(event, { dataTransfer }));
    expect(data.get(SCRIPT_DRAG_TYPE)).toBe('["bite","moan"]');
    folder('scripts').click();
    expect(tile('player.mjs').draggable).toBe(true); // also if it cannot be changed
  });

  it('do not get prefabs next to them, because the game could not load those', () => {
    folder('scripts').click();
    expect(drop(createObject('Tree'), tile('ai'))).toBe(false);
    expect(drop(createObject('Bush'), document.querySelector('.asset-grid')!)).toBe(true);
    expect(prefabPaths()).toEqual(['prefabs/Bush.prefab.json']);
  });
});

describe('the code editor in the Project panel', () => {
  const grid = (): Element => document.querySelector('.asset-grid')!;

  beforeEach(() => {
    editor.library.setContents({
      scripts: [{ name: 'walk', path: 'src/scripts/walk.mjs', attributes: [] }],
      assets: [{ path: 'skin.png', type: 'texture' }],
      folders: ['data', 'ui'],
      files: [
        file('skin.png'),
        file('Main.scene.json'),
        file('ui/hud.html'),
        file('ui/hud.css'),
        file('ui/Menu.vue'),
        file('data/levels.json'),
        file('data/water.frag'),
        file('../src/scripts/walk.mjs'),
      ],
    });
  });

  it('opens a file from the menu, by its path in the project', () => {
    folder('ui').click();
    for (const name of ['hud.html', 'hud.css', 'Menu.vue']) {
      rightClick(tile(name));
      choose('Open in Code Editor');
    }
    folder('data').click();
    rightClick(tile('levels.json'));
    choose('Open in Code Editor');
    rightClick(tile('water.frag'));
    choose('Open in Code Editor');
    folder('scripts').click();
    rightClick(tile('walk.mjs'));
    choose('Open in Code Editor');
    expect(disk.opened).toEqual([
      'public/ui/hud.html',
      'public/ui/hud.css',
      'public/ui/Menu.vue',
      'public/data/levels.json',
      'public/data/water.frag',
      'src/scripts/walk.mjs',
    ]);
  });

  it('is not offered for images, folders and the built-in meshes', () => {
    folder('Assets').click();
    rightClick(tile('skin.png'));
    expect(menu()).not.toContain('Open in Code Editor');
    rightClick(tile('ui'));
    expect(menu()).not.toContain('Open in Code Editor');
    folder('Built-in').click();
    rightClick(tile('Cube'));
    expect(menu().join()).not.toContain('Code Editor');
  });

  it('opens the project from the menu of a folder or of the empty space', () => {
    rightClick(folder('ui'));
    choose('Open Project in Code Editor');
    rightClick(grid());
    choose('Open Project in Code Editor');
    expect(disk.opened).toEqual([null, null]);
  });

  it('opens files on double-click, and scenes in the editor itself', () => {
    const open = (element: HTMLElement): boolean =>
      element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    folder('Assets').click();
    open(tile('skin.png'));
    expect(disk.opened).toEqual([]);
    expect(disk.scenes).toEqual([]);
    open(tile('Main'));
    expect(disk.scenes).toEqual(['public/Main.scene.json']);
    expect(disk.opened).toEqual([]);

    folder('data').click();
    open(tile('levels.json'));
    expect(disk.opened).toEqual(['public/data/levels.json']);
    folder('scripts').click();
    open(tile('walk.mjs'));
    expect(disk.opened).toEqual(['public/data/levels.json', 'src/scripts/walk.mjs']);
    expect(disk.scenes).toHaveLength(1);

    rightClick(tile('walk.mjs'));
    expect(menu()).toContain('Open in Code Editor');
    folder('Assets').click();
    rightClick(tile('Main'));
    choose('Open');
    expect(disk.scenes).toEqual(['public/Main.scene.json', 'public/Main.scene.json']);
  });

  it('is not offered when the files of the project cannot be reached', () => {
    const readOnly = new ProjectPanel(editor);
    readOnly.view = { ...DEFAULT_PANEL_VIEW, openFolder: 'folder:ui' };
    document.body.replaceChildren(readOnly.element);
    rightClick(readOnly.element.querySelector('.asset-grid')!);
    expect(menu()).toEqual([]);
    rightClick(readOnly.element.querySelector('.asset-tile')!);
    expect(menu()).toEqual([]);
  });
});

describe('New Script in the Project panel', () => {
  const grid = (): Element => document.querySelector('.asset-grid')!;

  it('asks for a name in the scripts folder, then creates the script and selects it', async () => {
    folder('scripts').click();
    rightClick(grid());
    choose('New Script');
    expect(document.querySelector<HTMLInputElement>('.inline-rename')!.value).toBe('NewScript');
    await typeName('enemy-spawner');
    expect(disk.createdScripts).toEqual(['../src/scripts/enemy-spawner.mjs']);
    expect(tiles()).toEqual(['enemy-spawner.mjs']);
    expect(panel.selection).toEqual(['enemy-spawner.mjs']);
  });

  it('keeps the extension of a script, and gives a name that is taken another one', async () => {
    folder('scripts').click();
    rightClick(grid());
    choose('New Script');
    await typeName('Boss.ts');
    rightClick(grid());
    choose('New Script');
    await typeName('NewScript');
    rightClick(grid());
    choose('New Script');
    expect(document.querySelector<HTMLInputElement>('.inline-rename')!.value).toBe('NewScript (1)');
    await typeName('ignored', 'Escape');
    expect(disk.createdScripts).toEqual(['../src/scripts/Boss.ts', '../src/scripts/NewScript.mjs']);
    expect(tiles()).toEqual(['Boss.ts', 'NewScript.mjs']);
  });

  it('offers the templates of packages too, in the language that they are written in', async () => {
    const template = { package: 'bots', file: 'templates/bot.ts' };
    disk.scriptTemplates = [{ ...template, title: 'Bot' }];
    folder('scripts').click();
    rightClick(grid());
    choose('New Bot');
    await typeName('guard.mjs');
    expect(document.querySelector('.notification')!.textContent).toContain('has to end in .ts');
    rightClick(grid());
    choose('New Bot');
    await typeName('guard');
    expect(disk.createdScripts).toEqual(['../src/scripts/guard.ts']);
    expect(disk.usedTemplates).toEqual([template]);
  });

  it('makes it in the scripts folder, or in the folder of scripts that is open', async () => {
    folder('enemies').click();
    rightClick(grid());
    choose('New Script');
    await typeName('Zombie');
    expect(breadcrumb()).toBe('Assets › scripts');
    expect(disk.createdScripts).toEqual(['../src/scripts/Zombie.mjs']);

    await disk.createFolder('../src/scripts/ai');
    folder('ai').click();
    rightClick(folder('ai'));
    choose('New Script');
    await typeName('Brain');
    expect(breadcrumb()).toBe('Assets › scripts › ai');
    expect(disk.createdScripts[1]).toBe('../src/scripts/ai/Brain.mjs');
  });

  it('does not create anything when the name is not possible or Escape is pressed', async () => {
    folder('scripts').click();
    rightClick(grid());
    choose('New Script');
    await typeName('a/b');
    rightClick(grid());
    choose('New Script');
    await typeName('---');
    rightClick(grid());
    choose('New Script');
    await typeName('x', 'Escape');
    expect(disk.createdScripts).toEqual([]);
    expect(tiles()).toEqual([]);
    expect(document.querySelector('.asset-tile .inline-rename')).toBeNull();
  });

  it('is not offered for what is built in', () => {
    folder('Built-in').click();
    rightClick(grid());
    expect(menu()).toEqual([]);
  });
});

describe('New Scene in the Project panel', () => {
  it('makes a scene in the open folder, lets you name it, and does not open it', async () => {
    folder('enemies').click();
    rightClick(document.querySelector('.asset-grid')!);
    choose('New Scene');
    await settle();
    expect(disk.createdScenes).toEqual(['enemies/New Scene.scene.json']);
    expect(document.querySelector<HTMLInputElement>('.inline-rename')!.value).toBe('New Scene');
    const move = vi.spyOn(disk, 'move');
    await typeName('Arena');
    expect(move).toHaveBeenCalledWith([
      { from: 'enemies/New Scene.scene.json', to: 'enemies/Arena.scene.json' },
    ]);
    expect(tiles()).toEqual(['bosses', 'Arena', 'skin.png']);
    expect(editor.document.path).toBeNull();
  });

  it('is offered on folders and empty space, gives names that are taken another one', async () => {
    rightClick(folder('enemies-old'));
    choose('New Scene');
    await settle();
    await typeName('ignored', 'Escape');
    rightClick(folder('enemies-old'));
    choose('New Scene');
    await settle();
    expect(disk.createdScenes).toEqual([
      'enemies-old/New Scene.scene.json',
      'enemies-old/New Scene (1).scene.json',
    ]);
  });

  it('is not offered in the scripts folder, which only holds code, or for what is built in', () => {
    rightClick(folder('scripts'));
    expect(menu()).not.toContain('New Scene');
    folder('Built-in').click();
    rightClick(document.querySelector('.asset-grid')!);
    expect(menu()).not.toContain('New Scene');
  });
});

describe('keyboard in the Project panel', () => {
  const press = (
    key: string,
    target: Element = panel.element,
    init: KeyboardEventInit = {},
  ): void => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
  };

  /** Using the tiles, as opposed to the tree, which is what the keys then act on. */
  const useTiles = (): void => {
    const grid = document.querySelector('.asset-grid')!;
    grid.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  };

  it('moves the selection with the arrow keys', () => {
    folder('enemies').click();
    useTiles();
    expect(tiles()).toEqual(['bosses', 'skin.png']);
    press('ArrowDown');
    expect(panel.selection).toEqual(['bosses']);
    press('ArrowRight');
    expect(panel.selection).toEqual(['skin.png']);
    press('ArrowRight'); // there is nothing after the last one
    expect(panel.selection).toEqual(['skin.png']);
    press('ArrowLeft');
    expect(panel.selection).toEqual(['bosses']);
    press('ArrowDown'); // without layout, tiles are in one column
    expect(panel.selection).toEqual(['skin.png']);
    press('ArrowUp');
    expect(panel.selection).toEqual(['bosses']);
    expect(document.activeElement).toBe(tile('bosses'));
  });

  it('starts at the end the key points to, and Shift adds to the selection', () => {
    folder('enemies').click();
    useTiles();
    press('ArrowUp');
    expect(panel.selection).toEqual(['skin.png']);
    press('ArrowLeft', panel.element, { shiftKey: true });
    expect(panel.selection).toEqual(['bosses', 'skin.png']);
  });

  it('goes to the tile above or below in the same column of a grid', () => {
    folder('Assets').click();
    const names = tiles();
    expect(names).toEqual(['enemies', 'enemies-old', 'scripts']);
    // Two columns: enemies | enemies-old, then scripts under enemies.
    const places = [
      [0, 0],
      [100, 0],
      [0, 100],
    ];
    document.querySelectorAll<HTMLElement>('.asset-tile').forEach((element, i) => {
      const [left, top] = places[i]!;
      element.getBoundingClientRect = () => new DOMRect(left, top, 90, 90);
    });
    useTiles();
    tile('enemies-old').click();
    press('ArrowDown');
    expect(panel.selection).toEqual(['scripts']); // the closest one in the row below
    press('ArrowUp');
    expect(panel.selection).toEqual(['enemies']);
    press('ArrowUp'); // the first row is the top
    expect(panel.selection).toEqual(['enemies']);
  });

  it('opens what is selected with Enter, like a double-click', () => {
    folder('Assets').click();
    useTiles();
    tile('enemies').click();
    press('Enter', tile('enemies'));
    expect(breadcrumb()).toBe('Assets › enemies');
    tile('skin.png').click();
    press('Enter', tile('skin.png')); // an image is not opened anywhere
    expect(disk.opened).toEqual([]);
  });

  it('goes up one folder with Backspace and selects the folder it came from', () => {
    folder('bosses').click();
    useTiles();
    press('Backspace');
    expect(breadcrumb()).toBe('Assets › enemies');
    expect(panel.selection).toEqual(['bosses']);
    press('Backspace');
    expect(breadcrumb()).toBe('Assets');
    expect(panel.selection).toEqual(['enemies']);
    press('Backspace'); // there is nothing above Assets
    expect(breadcrumb()).toBe('Assets');
  });

  it('keeps the keys working after Enter has opened a folder', () => {
    folder('Assets').click();
    useTiles();
    tile('enemies').click();
    tile('enemies').focus();
    press('Enter', tile('enemies'));
    expect(panel.element.contains(document.activeElement)).toBe(true);
    press('ArrowDown');
    expect(panel.selection).toEqual(['bosses']);
  });

  it('moves among the folders after using the tree, which Left and Right collapse and expand', () => {
    folder('enemies').click();
    press('ArrowDown');
    expect(breadcrumb()).toBe('Assets › enemies › bosses');
    press('Backspace');
    expect(breadcrumb()).toBe('Assets › enemies');
    press('ArrowLeft'); // collapses it
    expect(folders()).not.toContain('bosses');
    press('ArrowLeft'); // and then goes up
    expect(breadcrumb()).toBe('Assets');
    press('ArrowDown');
    press('ArrowRight');
    expect(folders()).toContain('bosses');
  });

  it('leaves the keys of a text field alone', () => {
    folder('enemies').click();
    tile('skin.png').click();
    const search = document.querySelector<HTMLInputElement>('.project-search')!;
    press('Backspace', search);
    press('ArrowLeft', search);
    expect(breadcrumb()).toBe('Assets › enemies');
    expect(panel.selection).toEqual(['skin.png']);
  });
});

describe('details of the Project panel in the Inspector', () => {
  const heading = (): string | null => document.querySelector('.details-title')!.textContent;

  it('take turns with the selected objects', () => {
    const inspector = document.querySelector('.inspector')!;
    const shown = (): string | undefined =>
      inspector.querySelector<HTMLInputElement>('.name-input')?.value;
    const enemy = createObject('Enemy');
    expect(shown()).toBe('Enemy');
    folder('enemies').click();
    expect(heading()).toBe('enemies');
    expect(shown()).toBeUndefined();
    expect(panel.element.querySelector('.project-details')).toBeNull();

    expect(editor.selection).toEqual([]);
    editor.select(enemy);
    expect(shown()).toBe('Enemy');

    // Reading the project again does not take the Inspector away from the object.
    const files = [file('enemies/skin.png', 100)];
    editor.library.setContents({ scripts: [], assets: [], folders: [], files });
    expect(shown()).toBe('Enemy');
    tile('skin.png').click();
    expect(details()).toContain('Size: 100 bytes');
    files[0] = file('enemies/skin.png', 200);
    editor.library.setContents({ scripts: [], assets: [], folders: [], files });
    expect(details()).toContain('Size: 200 bytes');

    editor.select(null);
    expect(inspector.textContent).toBe('Nothing selected');
    expect(panel.selection).toEqual([]);
    expect(tile('skin.png').classList.contains('selected')).toBe(false);
    expect(tile('skin.png').getAttribute('aria-selected')).toBe('false');
  });

  it('counts what is in a folder, also in the folders inside of it', () => {
    folder('Assets').click();
    expect(heading()).toBe('Assets');
    expect(details()).toEqual([
      'Type: Folder',
      'Contains: 4 folders, 1 file',
      'Size: 2 KB',
      'Location: public',
    ]);
    tile('enemies-old').click();
    expect(details()).toContain('Contains: Nothing');
    panel.selectAll();
    expect(heading()).toBe('3 selected');
    expect(details()).toEqual(['Folders: 4', 'Files: 1', 'Size: 2 KB']);
  });

  it('describes files and prefabs', () => {
    folder('enemies').click();
    tile('skin.png').click();
    expect(heading()).toBe('skin.png');
    expect(details()).toEqual([
      'Type: Texture (PNG)',
      'Size: 2 KB',
      expect.stringMatching(/^Modified: ./),
      'Location: public/enemies/skin.png',
    ]);

    const cube = editor.createMesh('builtin:cube');
    drop(cube, folder('enemies'));
    expect(details()).toEqual(
      expect.arrayContaining(['Type: Prefab', 'Objects: 1', 'Components: Mesh Renderer']),
    );
  });

  it('lists the attributes of a script', () => {
    const speed = { name: 'moveSpeed', type: 'number' as const, array: false, default: 5 };
    const script = { name: 'walk', path: 'src/scripts/player.mjs', attributes: [speed] };
    const files = [{ path: script.path, size: 300, modified: 0 }];
    editor.library.setContents({ scripts: [script], assets: [], files });
    folder('scripts').click();
    tile('player.mjs').click();
    expect(details()).toEqual([
      'Type: Script',
      'Size: 300 bytes',
      expect.stringMatching(/^Modified: ./),
      'Location: src/scripts/player.mjs',
      'Name in code: walk',
      'Move Speed: number, 5',
    ]);
    expect(texts('.details-heading')).toEqual(['Walk']);
  });

  it('formats sizes', () => {
    const sizes = [1, 1023, 1024, 1536, 20_480, 1_048_000, 5 * 1024 ** 3].map(formatSize);
    expect(sizes).toEqual(['1 byte', '1023 bytes', '1 KB', '1.5 KB', '20 KB', '1023 KB', '5 GB']);
  });
});
