import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { ScriptInfo } from '../../../shared/scripts';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import { h } from './dom';
import { ASSET_DRAG_TYPE } from './drag-types';
import { icon, meshIcon } from './icons';
import { showNotification } from './notifications';

interface Folder {
  name: string;
  /** Shown instead of tiles when the folder has none. */
  emptyText: string;
  tiles: () => HTMLElement[];
}

/**
 * What you can place in a scene: the built-in meshes, which every project can use, and the
 * scripts of the open project. Drag a mesh into the Scene view or the Hierarchy, or double-click
 * to add it. Double-clicking a script adds it to the selected objects.
 */
export class ProjectPanel {
  readonly element: HTMLElement;
  private readonly rows = new Map<Folder, HTMLElement>();
  private readonly breadcrumb = h('div', { class: 'breadcrumb' });
  private readonly grid = h('div', {
    class: 'asset-grid',
    attrs: { role: 'list', 'aria-label': 'Assets' },
  });
  private open: Folder;
  /** Names of the selected tiles of the open folder. */
  private selected = new Set<string>();

  constructor(private readonly editor: Editor) {
    const builtIn: Folder = {
      name: 'Built-in',
      emptyText: '',
      tiles: () => BUILTIN_MESHES.map((mesh) => this.meshTile(mesh)),
    };
    const scripts: Folder = {
      name: 'Scripts',
      emptyText: 'No scripts found in this project',
      tiles: () => editor.library.scripts.map((script) => this.scriptTile(script)),
    };
    this.open = builtIn;

    const folders = h('div', {
      class: 'project-folders',
      attrs: { role: 'tree', 'aria-label': 'Folders' },
    });
    for (const folder of [builtIn, scripts]) {
      const row = h(
        'div',
        { class: 'tree-row', attrs: { role: 'treeitem' } },
        icon('folder'),
        h('span', { class: 'tree-label', text: folder.name }),
      );
      row.addEventListener('click', () => {
        if (this.open !== folder) this.selected.clear();
        this.open = folder;
        this.render();
      });
      this.rows.set(folder, row);
      folders.appendChild(row);
    }

    this.grid.addEventListener('click', (e) => this.clickGrid(e));
    const content = h('div', { class: 'project-content' }, this.breadcrumb, this.grid);
    this.element = h('div', { class: 'project' }, folders, content);
    editor.library.events.on('changed', () => this.render());
    this.render();
  }

  private render(): void {
    for (const [folder, row] of this.rows) {
      row.classList.toggle('selected', folder === this.open);
      row.setAttribute('aria-selected', String(folder === this.open));
    }
    this.breadcrumb.textContent = this.open.name;
    const tiles = this.open.tiles();
    const { emptyText } = this.open;
    const empty = h('div', { class: 'asset-grid-empty', text: emptyText });
    this.grid.replaceChildren(...(tiles.length > 0 ? tiles : [empty]));
    // Keep what was selected when the folder is read again.
    const names = new Set(tiles.map((tile) => tile.dataset['name'] ?? ''));
    this.selected = new Set([...this.selected].filter((name) => names.has(name)));
    this.updateSelection();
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

  private meshTile(mesh: (typeof BUILTIN_MESHES)[number]): HTMLElement {
    const tile = assetTile(
      mesh.name,
      `${mesh.name} — drag into the scene, or double-click to add`,
      meshIcon(mesh.primitive),
      () => this.editor.createMesh(mesh.ref),
    );
    tile.dataset['ref'] = mesh.ref;
    tile.draggable = true;
    tile.addEventListener('dragstart', (e) => {
      e.dataTransfer?.setData(ASSET_DRAG_TYPE, mesh.ref);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
    });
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
