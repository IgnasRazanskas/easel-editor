import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { ScriptInfo } from '../../../shared/scripts';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import type { Prefab } from '../core/prefabs/prefab';
import { showContextMenu } from './context-menu';
import { h } from './dom';
import { ASSET_DRAG_TYPE, draggedObjects, OBJECT_DRAG_TYPE, PREFAB_DRAG_TYPE } from './drag-types';
import { icon, meshIcon } from './icons';
import { showNotification } from './notifications';
import { dropObjects } from './prefab-menus';

/** Where prefabs are saved when no folder of the project is open. */
const PREFAB_FOLDER = 'prefabs';

const INDENT_PX = 14;

interface Folder {
  /** Tells folders apart, also after the project was read again. */
  key: string;
  name: string;
  /** How deep it is in the tree, starting at 0. */
  depth: number;
  /** Path below the project's `public` folder. Null for folders that are not on disk. */
  path: string | null;
  /** Shown instead of tiles when the folder has none. */
  emptyText: string;
  tiles: () => HTMLElement[];
}

/**
 * What you can place in a scene: the built-in meshes, which every project can use, and the
 * scripts and assets of the open project. Drag a mesh or prefab into the Scene view or the
 * Hierarchy, or double-click to add it. Double-clicking a script adds it to the selected objects.
 *
 * Dropping objects from the Hierarchy saves them as prefabs.
 */
export class ProjectPanel {
  readonly element: HTMLElement;
  private readonly folderTree = h('div', {
    class: 'project-folders',
    attrs: { role: 'tree', 'aria-label': 'Folders' },
  });
  private readonly breadcrumb = h('div', { class: 'breadcrumb' });
  private readonly grid = h('div', {
    class: 'asset-grid',
    attrs: { role: 'list', 'aria-label': 'Assets' },
  });
  private readonly content = h('div', { class: 'project-content' }, this.breadcrumb, this.grid);
  private folders: Folder[] = [];
  /** Key of the folder whose tiles are shown. */
  private open = 'built-in';
  /** Names of the selected tiles of the open folder. */
  private selected = new Set<string>();

  constructor(private readonly editor: Editor) {
    this.folderTree.addEventListener('click', (e) => {
      const key = (e.target as Element).closest<HTMLElement>('.tree-row')?.dataset['key'];
      if (key !== undefined) this.openFolder(key);
    });
    this.grid.addEventListener('click', (e) => this.clickGrid(e));
    this.element = h('div', { class: 'project' }, this.folderTree, this.content);
    this.acceptObjects();

    const { library } = editor;
    library.events.on('changed', () => this.render());
    library.prefabs.events.on('changed', () => this.render());
    library.prefabs.events.on('reveal-requested', (prefab) => this.reveal(prefab));
    this.render();
  }

  /** Selects every entry of the open folder (Ctrl+A in this panel). */
  selectAll(): void {
    this.selected = new Set(this.tiles().map((tile) => tile.dataset['name'] ?? ''));
    this.updateSelection();
  }

  /** Names of the selected entries of the open folder. */
  get selection(): readonly string[] {
    return [...this.selected];
  }

  /** Opens the folder a prefab is in and selects it. */
  reveal(prefab: Prefab): void {
    this.open = keyOf(parentOf(prefab.path) ?? '');
    this.selected = new Set([prefab.name]);
    this.render();
    const tile = this.tiles().find((t) => t.classList.contains('selected'));
    tile?.scrollIntoView({ block: 'nearest' });
  }

  private openFolder(key: string): void {
    if (this.open !== key) this.selected.clear();
    this.open = key;
    this.render();
  }

  private get openedFolder(): Folder {
    return this.folders.find((f) => f.key === this.open) ?? this.folders[0]!;
  }

  // --- Contents --------------------------------------------------------------------------

  private render(): void {
    this.folders = this.listFolders();
    const open = this.openedFolder;
    this.open = open.key;
    this.folderTree.replaceChildren(...this.folders.map((f) => folderRow(f, f === open)));

    this.breadcrumb.textContent =
      open.path === null
        ? open.name
        : ['Assets', ...open.path.split('/')].filter(Boolean).join(' › ');
    const tiles = open.tiles();
    const empty = h('div', { class: 'asset-grid-empty', text: open.emptyText });
    this.grid.replaceChildren(...(tiles.length > 0 ? tiles : [empty]));
    // Keep what was selected when the folder is read again.
    const names = new Set(tiles.map((tile) => tile.dataset['name'] ?? ''));
    this.selected = new Set([...this.selected].filter((name) => names.has(name)));
    this.updateSelection();
  }

  private listFolders(): Folder[] {
    const { library } = this.editor;
    const builtIn: Folder = {
      key: 'built-in',
      name: 'Built-in',
      depth: 0,
      path: null,
      emptyText: '',
      tiles: () => BUILTIN_MESHES.map((mesh) => this.meshTile(mesh)),
    };
    const scripts: Folder = {
      key: 'scripts',
      name: 'Scripts',
      depth: 0,
      path: null,
      emptyText: 'No scripts found in this project',
      tiles: () => library.scripts.map((script) => this.scriptTile(script)),
    };

    // A prefab can be in a folder that was only just created for it.
    const paths = new Set(['', ...library.folders]);
    for (const { path } of library.prefabs.all) {
      for (let p = parentOf(path); p; p = parentOf(p)) paths.add(p);
    }
    const onDisk = [...paths].sort(comparePaths).map((path): Folder => ({
      key: keyOf(path),
      name: path === '' ? 'Assets' : nameOf(path),
      depth: path === '' ? 0 : path.split('/').length,
      path,
      emptyText: 'Drag an object from the Hierarchy here to make a prefab of it',
      tiles: () => this.folderTiles(path, [...paths]),
    }));
    return [builtIn, scripts, ...onDisk];
  }

  /** Folders first, then prefabs, then other files. */
  private folderTiles(folder: string, folders: readonly string[]): HTMLElement[] {
    const { library } = this.editor;
    const isHere = ({ path }: { path: string }): boolean => parentOf(path) === folder;
    // By name, so that "Enemy" comes before "Enemy Variant".
    const prefabs = library.prefabs.all.filter(isHere).sort((a, b) => a.name.localeCompare(b.name));
    const prefabPaths = new Set(prefabs.map((p) => p.path));
    return [
      ...folders.filter((path) => isHere({ path })).map((path) => this.folderTile(path)),
      ...prefabs.map((prefab) => this.prefabTile(prefab)),
      ...library.assets
        .filter((asset) => isHere(asset) && !prefabPaths.has(asset.path))
        .map(({ path }) => assetTile(nameOf(path), path, icon('file'), () => undefined)),
    ];
  }

  private folderTile(path: string): HTMLElement {
    const tile = assetTile(nameOf(path), path, icon('folder'), () => this.openFolder(keyOf(path)));
    tile.dataset['folder'] = path;
    return tile;
  }

  private prefabTile(prefab: Prefab): HTMLElement {
    const base = prefab.base === null ? undefined : this.editor.library.prefabs.find(prefab.base);
    const kind = prefab.base === null ? '' : ` — variant of ${base?.name ?? 'a missing prefab'}`;
    const tip = `${prefab.path}${kind} — drag into the scene, or double-click to add`;
    const thumbnail = icon(prefab.base === null ? 'prefab' : 'prefabVariant');
    const add = (): void => void this.editor.prefabs.instantiate(prefab);
    const tile = assetTile(prefab.name, tip, thumbnail, add);
    tile.classList.add('prefab');
    tile.dataset['prefab'] = prefab.id;
    makeDraggable(tile, PREFAB_DRAG_TYPE, prefab.id);
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const folder = parentOf(prefab.path) ?? '';
      showContextMenu(e.clientX, e.clientY, [
        { label: 'Add to Scene', action: add },
        {
          label: 'Create Variant',
          action: () => this.reveal(this.editor.prefabs.createVariantOf(prefab, folder)),
        },
      ]);
    });
    return tile;
  }

  private meshTile(mesh: (typeof BUILTIN_MESHES)[number]): HTMLElement {
    const tile = assetTile(
      mesh.name,
      `${mesh.name} — drag into the scene, or double-click to add`,
      meshIcon(mesh.primitive),
      () => this.editor.createMesh(mesh.ref),
    );
    tile.dataset['ref'] = mesh.ref;
    makeDraggable(tile, ASSET_DRAG_TYPE, mesh.ref);
    return tile;
  }

  private scriptTile({ name, path }: ScriptInfo): HTMLElement {
    const label = labelFromName(name);
    const tip = `${path} — double-click to add to the selected objects`;
    return assetTile(label, tip, icon('script'), () => {
      if (this.editor.selection.length > 0) this.editor.addScript(this.editor.selection, name);
      else showNotification(`Select an object first to add ${label} to it.`);
    });
  }

  // --- Selection -------------------------------------------------------------------------

  private tiles(): HTMLElement[] {
    return [...this.grid.querySelectorAll<HTMLElement>('.asset-tile')];
  }

  private updateSelection(): void {
    for (const tile of this.tiles()) {
      const selected = this.selected.has(tile.dataset['name'] ?? '');
      tile.classList.toggle('selected', selected);
      tile.setAttribute('aria-selected', String(selected));
    }
  }

  /** Click: select the entry. Ctrl/Cmd+click: toggle it. Click on empty space: select nothing. */
  private clickGrid(e: MouseEvent): void {
    const tile = (e.target as Element).closest<HTMLElement>('.asset-tile');
    const name = tile?.dataset['name'];
    if (!name) {
      if (!e.ctrlKey && !e.metaKey) this.selected.clear();
    } else if (e.ctrlKey || e.metaKey) {
      if (!this.selected.delete(name)) this.selected.add(name);
    } else {
      this.selected = new Set([name]);
    }
    this.updateSelection();
  }

  // --- Dropping objects from the Hierarchy -----------------------------------------------

  private acceptObjects(): void {
    let marked: Element | null = null;
    const mark = (element: Element | null): void => {
      marked?.classList.remove('drop-target');
      marked = element;
      marked?.classList.add('drop-target');
    };
    this.element.addEventListener('dragover', (e) => {
      const target = e.dataTransfer?.types.includes(OBJECT_DRAG_TYPE) ? this.dropTarget(e) : null;
      mark(target?.element ?? null);
      if (!target || !e.dataTransfer) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    this.element.addEventListener('dragleave', (e) => {
      if (!this.element.contains(e.relatedTarget as Node | null)) mark(null);
    });
    this.element.addEventListener('drop', (e) => {
      mark(null);
      const target = this.dropTarget(e);
      const id = e.dataTransfer?.getData(OBJECT_DRAG_TYPE);
      const object = id ? this.editor.scene.findById(id) : undefined;
      if (!target || !object) return;
      e.preventDefault();
      const objects = draggedObjects(this.editor, object);
      const drop = { objects, folder: target.folder, onto: target.prefab };
      dropObjects(this.editor, { ...drop, x: e.clientX, y: e.clientY }, (p) => this.reveal(p));
    });
  }

  /** The folder or prefab under the mouse. Elsewhere, it is the folder that is open. */
  private dropTarget(e: DragEvent): { element: Element; folder: string; prefab?: Prefab } | null {
    const target = e.target as Element;
    const row = target.closest<HTMLElement>('.tree-row');
    if (row || !this.content.contains(target)) {
      const folder = this.folders.find((f) => f.key === row?.dataset['key']);
      return row && folder && folder.path !== null ? { element: row, folder: folder.path } : null;
    }
    const tile = target.closest<HTMLElement>('.asset-tile');
    const inner = tile?.dataset['folder'];
    if (tile && inner !== undefined) return { element: tile, folder: inner };
    const folder = this.openedFolder.path ?? PREFAB_FOLDER;
    const prefab = this.editor.library.prefabs.find(tile?.dataset['prefab'] ?? '');
    return { element: prefab && tile ? tile : this.content, folder, prefab };
  }
}

function folderRow(folder: Folder, isOpen: boolean): HTMLElement {
  const row = h(
    'div',
    {
      class: `tree-row${isOpen ? ' selected' : ''}`,
      dataset: { key: folder.key },
      attrs: {
        role: 'treeitem',
        'aria-level': String(folder.depth + 1),
        'aria-selected': String(isOpen),
      },
    },
    icon('folder'),
    h('span', { class: 'tree-label', text: folder.name }),
  );
  row.style.paddingLeft = `${10 + folder.depth * INDENT_PX}px`;
  return row;
}

/** @param activate Runs on double-click and Enter. */
function assetTile(
  name: string,
  tip: string,
  thumbnail: SVGSVGElement,
  activate: () => void,
): HTMLElement {
  const tile = h(
    'div',
    { class: 'asset-tile', title: tip, attrs: { role: 'listitem', tabindex: '0' } },
    h('div', { class: 'asset-thumb' }, thumbnail),
    h('div', { class: 'asset-name', text: name }),
  );
  tile.dataset['name'] = name;
  tile.addEventListener('dblclick', activate);
  tile.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') activate();
  });
  return tile;
}

function makeDraggable(tile: HTMLElement, type: string, value: string): void {
  tile.draggable = true;
  tile.addEventListener('dragstart', (e) => {
    e.dataTransfer?.setData(type, value);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  });
}

// --- Paths below `public`, such as `prefabs/Enemy.prefab.json` ---------------------------------

function keyOf(folder: string): string {
  return `folder:${folder}`;
}

/** The folder a file or folder is in: `''` at the top, and null for the top itself. */
function parentOf(path: string): string | null {
  if (path === '') return null;
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Sorts folders like a tree: each one is followed by what is inside of it. */
function comparePaths(a: string, b: string): number {
  const [left, right] = [a.split('/'), b.split('/')];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const order = left[i]!.localeCompare(right[i]!);
    if (order !== 0) return order;
  }
  return left.length - right.length;
}
