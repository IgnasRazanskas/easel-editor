import {
  fileNameProblem,
  isInScripts,
  isInPackages,
  isPackageAsset,
  PACKAGES_FOLDER,
  movedPath,
  SCRIPTS_FOLDER,
  toProjectPath,
  type FileMove,
} from '../../../shared/project';
import { assetUrl } from '../../../shared/asset-url';
import { ANIM_GRAPH_FILE_EXTENSION, isAnimGraphPath } from '../../../shared/anim-graph';
import { SPRITE_FILE_EXTENSION, isSpritePath } from '../../../shared/sprites';
import { imageName, packSprite, spriteSource } from './pack-sprite';
import { editSprite } from './sprite-editor';
import { reasonOf } from './reason-of';
import { isCodeFile } from '../../../shared/code-files';
import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import { isMaterialPath, MATERIAL_FILE_EXTENSION } from '../../../shared/materials';
import {
  isPostProcessingPath,
  POST_PROCESSING_FILE_EXTENSION,
} from '../../../shared/post-processing';
import { isMeshPath, isModelPath } from '../../../shared/models/model-files';
import type { NewScriptTemplate } from '../../../shared/packages';
import { scriptFileName, scriptNameProblem } from '../../../shared/script-template';
import type { Editor } from '../core/editor';
import { Emitter } from '../core/events';
import type { GameObject } from '../core/game-object';
import { labelFromName, uniqueName } from '../core/naming';
import type { Prefab } from '../core/prefabs/prefab';
import { attachBoxSelect } from './box-select';
import { AssetPreview, createPreviewRenderer } from './asset-preview';
import { AssetThumbnails } from './asset-thumbnails';
import { showContextMenu, type MenuEntry } from './context-menu';
import { h } from './dom';
import {
  ASSET_DRAG_TYPE,
  DESKTOP_DRAG_TYPE,
  draggedObjects,
  droppedObject,
  FILE_DRAG_TYPE,
  MATERIAL_DRAG_TYPE,
  OBJECT_DRAG_TYPE,
  PREFAB_DRAG_TYPE,
  SCRIPT_DRAG_TYPE,
  SPRITE_DRAG_TYPE,
} from './drag-types';
import { icon } from './icons';
import { renameInPlace } from './inline-rename';
import { KeptElements, type ListItem } from './kept-elements';
import { showNotification } from './notifications';
import { piecePicture } from './piece-picture';
import { dropObjects, PREFAB_FOLDER, tryPrefab } from './prefab-menus';
import { prefabModeOf, type PrefabMode } from './prefab-mode';
import type { FileActions } from './project-controller';
import { entryIcon, projectDetails, type ProjectDetails } from './project-details';
import {
  BUILT_IN_FOLDER,
  ENTRY_TYPES,
  entryType,
  folderKey,
  hiddenExtension,
  isBelow,
  isFixedFolder,
  joinPath,
  listFolders,
  meshRef,
  nameOf,
  outermost,
  parentOf,
  searchEntries,
  withPieces,
  type EntryType,
  type ProjectEntry,
  type ProjectFolder,
} from './project-entries';
import { hasSources, usePieces } from './use-pieces';

/** What a new script is called until the user names it. */
const NEW_SCRIPT_NAME = 'NewScript';

const INDENT_PX = 14;

/** How the entries of a folder can be shown, from the smallest: rows, then larger and larger tiles. */
export const ZOOM_LEVELS = ['list', 'small', 'medium', 'large'] as const;

/** How the panel shows the project. */
export interface ProjectPanelView {
  zoom: (typeof ZOOM_LEVELS)[number];
  /** Key of the folder whose tiles are shown. */
  openFolder: string;
  /** Keys of the folders whose own folders are hidden in the tree. */
  collapsed: string[];
  /** Width of the folder tree, in pixels. */
  folderWidth: number;
}

/** The narrowest and widest the folder tree can be made, in pixels. */
export const FOLDER_WIDTH_RANGE = { min: 80, max: 600 } as const;

export function clampFolderWidth(width: number): number {
  return Math.round(Math.min(FOLDER_WIDTH_RANGE.max, Math.max(FOLDER_WIDTH_RANGE.min, width)));
}

export const DEFAULT_PANEL_VIEW: Readonly<ProjectPanelView> = {
  zoom: 'medium',
  openFolder: BUILT_IN_FOLDER,
  collapsed: [],
  folderWidth: 180,
};

/**
 * Makes the panel a way to choose one thing of the project, in a window of its own, instead of a way
 * to work on its files: nothing can be changed, dragged or opened, and the Inspector is left alone.
 */
export interface ProjectPicker {
  /** The kinds of entries that can be chosen. Only they are listed, besides folders to look in. */
  types: readonly EntryType[];
  /** Leaves out entries of these types that cannot be chosen. */
  accepts?: (entry: ProjectEntry) => boolean;
  /** Also lists the frames of sprites, to choose one of them. */
  pieces?: boolean;
  /** Gets an entry that was double-clicked, or that Enter was pressed on. */
  choose: (entry: ProjectEntry) => void;
}

/**
 * The files of the project, with its scripts, and the built-in meshes that every project can use.
 * Drag a mesh or prefab into the Scene view or the Hierarchy, or double-click a mesh to add it.
 * Double-clicking a prefab opens it in prefab mode, a scene opens it, and a script or other code
 * file opens in the code editor.
 * Materials and images are edited in the Inspector, and animation graphs in a window of their own.
 *
 * Files and folders can be created, renamed, moved and deleted. What is selected is described in the
 * Inspector. Dropping objects from the Hierarchy saves them as prefabs. While something is searched
 * for, what is found in all folders takes the place of the open folder's entries. The list next to
 * the search field limits that to one kind of file, and it also works without a word to search.
 */
export class ProjectPanel {
  private readonly thumbnails?: AssetThumbnails;
  /** What the Inspector shows above the type of the selected file. */
  private readonly preview?: AssetPreview;
  readonly element: HTMLElement;
  /**
   * `selection-changed` also tells when what is selected, or the open folder, may have changed
   * itself, and `view-changed` when {@link view} may have.
   */
  readonly events = new Emitter<{ 'selection-changed': void; 'view-changed': void }>();
  private readonly folderTree = h('div', {
    class: 'project-folders',
    attrs: { role: 'tree', 'aria-label': 'Folders' },
  });
  private readonly resizer = h('div', {
    class: 'project-resizer',
    title: 'Drag to resize the folders, double-click to reset',
    attrs: {
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': 'Folders width',
      tabindex: '0',
    },
  });
  private folderWidth = DEFAULT_PANEL_VIEW.folderWidth;
  private readonly breadcrumb = h('div', { class: 'breadcrumb' });
  private readonly grid = h('div', {
    class: 'asset-grid',
    attrs: { role: 'list', 'aria-label': 'Assets' },
  });
  private readonly tiles = new KeptElements<string>(this.grid);
  private readonly zoomSlider = h('input', {
    class: 'project-zoom',
    title: 'Zoom: all the way to the left shows a list',
    attrs: {
      type: 'range',
      min: '0',
      max: String(ZOOM_LEVELS.length - 1),
      step: '1',
      'aria-label': 'Zoom',
    },
  });
  private readonly searchField = h('input', {
    class: 'project-search',
    attrs: { type: 'search', placeholder: 'Search', spellcheck: 'false', 'aria-label': 'Search' },
  });
  /** Limits what is listed to one kind of file. Its first option is for all of them. */
  private readonly typeField = h('select', {
    class: 'project-filter',
    title: 'Show only one kind of file',
    attrs: { 'aria-label': 'Type' },
  });
  readonly toolbar = h(
    'div',
    { class: 'project-toolbar' },
    this.breadcrumb,
    this.searchField,
    this.typeField,
    this.zoomSlider,
  );
  private readonly content = h('div', { class: 'project-content' }, this.toolbar, this.grid);
  private readonly unsubscribe: (() => void)[] = [];
  private folders: ProjectFolder[] = [];
  /** What is shown: the entries of the open folder, or what a search found. */
  private entries: ProjectEntry[] = [];
  /** Key of the folder whose tiles are shown. */
  private open = DEFAULT_PANEL_VIEW.openFolder;
  /** Keys of the folders whose own folders are hidden in the tree. */
  private collapsed = new Set<string>();
  /** Keys of the selected entries. */
  private selected = new Set<string>();
  /** How often the user selected something, to tell whether that happened while files were moved. */
  private picks = 0;
  /** Source paths for subsequent Project paste commands. */
  private clipboard: string[] = [];
  /** True after using the folder tree: file commands then act on the open folder itself. */
  private isTreeActive = false;
  private isRenaming = false;
  /** Files and folders being dragged. A drag only tells what it carries when it is dropped. */
  private draggedPaths: string[] = [];
  /** Whose objects the panel acts on, see {@link actOn}. */
  private target: Editor;
  private readonly followed = new WeakSet<Editor>();
  /** What was selected when a game started. */
  private selectedBefore: string[] = [];

  /**
   * @param files Left out if the files of the project cannot be changed.
   * @param prefabMode Opens prefabs in prefab mode, asking about unsaved changes of another one.
   * @param picker Given for a panel that only chooses something. Call {@link dispose} when it is
   *   no longer shown.
   */
  constructor(
    private readonly editor: Editor,
    private readonly files?: FileActions,
    private readonly prefabMode: PrefabMode = prefabModeOf(editor),
    private readonly picker?: ProjectPicker,
  ) {
    this.target = editor;
    const types = ENTRY_TYPES.filter(({ type }) => !picker || picker.types.includes(type));
    this.typeField.append(
      h('option', { text: 'All types', attrs: { value: '' } }),
      ...types.map(({ type, label }) => h('option', { text: label, attrs: { value: type } })),
    );
    this.typeField.addEventListener('change', () => this.search());
    // Focusable itself, so that clicking empty space or a folder in the tree keeps the keys here.
    this.element = h(
      'div',
      { class: 'project', attrs: { tabindex: '-1' } },
      this.folderTree,
      this.resizer,
      this.content,
    );
    this.element.addEventListener('keydown', (e) => this.onKey(e));
    this.setFolderWidth(this.folderWidth);
    this.attachResizer();
    this.folderTree.addEventListener('click', (e) => {
      const folder = this.folderAt(e.target);
      const isCaret = (e.target as Element).closest('.tree-caret:not(.empty)') !== null;
      if (folder && isCaret) this.toggleFolder(folder);
      else if (folder) this.openFromTree(folder);
    });
    this.grid.addEventListener('click', (e) => this.clickGrid(e));
    this.grid.addEventListener('dblclick', (e) => {
      const entry = this.entryAt(e.target);
      if (entry) this.activate(entry);
    });
    this.content.addEventListener('pointerdown', (e) => {
      // Using a control of the toolbar does not change what Delete and F2 act on.
      if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) {
        this.isTreeActive = false;
      }
    });
    this.zoomSlider.addEventListener('input', () => {
      this.applyZoom();
      this.events.emit('view-changed', undefined);
    });
    this.element.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey || e.deltaY === 0) return;
        e.preventDefault();
        const step = e.deltaY < 0 ? 1 : -1;
        const next = Math.max(
          0,
          Math.min(ZOOM_LEVELS.length - 1, Number(this.zoomSlider.value) + step),
        );
        if (next === Number(this.zoomSlider.value)) return;
        this.zoomSlider.value = String(next);
        this.applyZoom();
        this.events.emit('view-changed', undefined);
      },
      { passive: false },
    );
    this.setZoom(DEFAULT_PANEL_VIEW.zoom);
    this.searchField.addEventListener('input', () => this.search());
    this.searchField.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.searchField.value === '') return;
      e.preventDefault();
      this.clearSearch();
      this.search();
    });
    this.element.addEventListener('contextmenu', (e) => this.showMenu(e));
    this.attachBoxSelect();

    const { library } = editor;
    this.unsubscribe.push(
      library.events.on('changed', () => this.render()),
      library.prefabs.events.on('changed', () => this.render()),
      library.events.on('unsaved-changed', () => this.markUnsaved()),
    );
    if (picker) {
      // A window of its own does not touch the Inspector, the files or the panel behind it.
      this.render();
      return;
    }
    this.attachDragEvents();
    this.follow(editor);
    if (typeof IntersectionObserver !== 'undefined') this.thumbnails = new AssetThumbnails(library);
    this.preview = new AssetPreview(createPreviewRenderer());
    library.prefabs.events.on('reveal-requested', (prefab) => this.reveal(prefab));
    library.events.on('reveal-requested', (path) => this.show(parentOf(path) ?? '', [path]));
    this.render();
  }

  /** Stops listening to the project, for a panel that is not used any more. */
  dispose(): void {
    for (const unsubscribe of this.unsubscribe.splice(0)) unsubscribe();
  }

  /**
   * Makes the panel act on the objects of the game that runs in the editor, or on those of the open scene
   * again. Then it selects again what was selected before the game. The files are the same.
   */
  actOn(target: Editor): void {
    if (target === this.target) return;
    if (this.target === this.editor) this.selectedBefore = [...this.selected];
    this.target = target;
    this.follow(target);
    if (target !== this.editor) return;
    this.select(target.inspected === 'project' ? this.selectedBefore : []);
  }

  private follow(editor: Editor): void {
    if (this.followed.has(editor)) return;
    this.followed.add(editor);
    editor.events.on('inspected-changed', (inspected) => {
      if (editor !== this.target) return;
      if (inspected === 'objects' && this.selected.size > 0) this.select([]);
    });
  }

  /** The entry that is selected, if it is only one and not a folder. */
  get chosen(): ProjectEntry | undefined {
    const [entry, ...others] = this.selectedEntries;
    return entry && others.length === 0 && entry.kind !== 'folder' ? entry : undefined;
  }

  /** The zoom, and which folders are open. Set it after the contents of the project are loaded. */
  get view(): ProjectPanelView {
    return {
      zoom: this.zoom,
      openFolder: this.open,
      collapsed: [...this.collapsed],
      folderWidth: this.folderWidth,
    };
  }

  set view({ zoom, openFolder, collapsed, folderWidth }: ProjectPanelView) {
    this.setZoom(zoom);
    this.setFolderWidth(folderWidth);
    this.open = openFolder;
    this.collapsed = new Set(collapsed);
    this.render();
  }

  /** Selects every entry that is shown (Ctrl+A in this panel). */
  selectAll(): void {
    this.isTreeActive = false;
    this.pick(this.entries.map((entry) => entry.key));
  }

  /** Describes what is selected, or the open folder if nothing is, for the Inspector. */
  describeSelection(): ProjectDetails {
    const selected = this.selectedEntries;
    const { target } = this;
    const shown = selected.length === 1 ? selected[0] : undefined;
    const preview = this.preview?.show(target.library, shown);
    const { clip } = this.preview ?? {};
    return projectDetails(target, this.openedFolder, selected, this.files, preview, clip);
  }

  /** Names of the selected entries. */
  get selection(): readonly string[] {
    return this.selectedEntries.map((entry) => entry.name);
  }

  /** Opens the folder a prefab is in and selects it. */
  reveal(prefab: Prefab): void {
    this.show(parentOf(prefab.path) ?? '', [prefab.path]);
  }

  /** Opens the folder an entry is in and selects it. */
  showEntry(entry: ProjectEntry): void {
    // Built-in meshes are in a folder of their own, which is not on disk.
    const folder = entry.kind === 'mesh' ? BUILT_IN_FOLDER : folderKey(parentOf(entry.key) ?? '');
    this.openFolder(folder);
    this.select([entry.key]);
    this.grid.querySelector('.asset-tile.selected')?.scrollIntoView({ block: 'nearest' });
  }

  copySelected(): void {
    if (this.canChangeFiles) this.copyPaths(this.targetPaths());
  }

  paste(folder = this.isSearching ? null : this.openedFolder.path): void {
    if (folder !== null && !isInPackages(folder) && this.clipboard.length > 0)
      void this.copyTo(this.clipboard, folder);
  }

  duplicateSelected(): void {
    if (this.canChangeFiles) void this.copyTo(this.targetPaths(), null);
  }

  /**
   * Asks to delete what is selected (Delete in this panel).
   * @returns False if a folder is open that is not on disk, so there is nothing to delete.
   */
  deleteSelected(): boolean {
    if (!this.canChangeFiles) return false;
    const paths = this.targetPaths();
    if (paths.length > 0) void this.deletePaths(paths);
    return true;
  }

  /** Starts renaming what is selected (F2 in this panel). Returns the same as deleting. */
  renameSelected(): boolean {
    if (!this.canChangeFiles) return false;
    const { path } = this.openedFolder;
    const [entry, ...others] = this.selectedEntries;
    if (this.isTreeActive) this.startRenameFolder(path ?? '');
    else if (entry && others.length === 0) this.startRename(entry);
    return true;
  }

  /** The open folder. If that is gone, the folder it was in. */
  private get openedFolder(): ProjectFolder {
    const find = (key: string): ProjectFolder | undefined =>
      this.folders.find((folder) => folder.key === key);
    const root = folderKey('');
    if (!this.open.startsWith(root)) return find(this.open) ?? this.folders[0]!;
    let path: string | null = this.open.slice(root.length);
    while (path && !find(folderKey(path))) path = parentOf(path);
    return find(folderKey(path ?? '')) ?? this.folders[0]!;
  }

  private get selectedEntries(): ProjectEntry[] {
    return this.entries.filter((entry) => this.selected.has(entry.key));
  }

  /** Whether what is shown is found in all folders, by a word or by the kind of file. */
  private get isSearching(): boolean {
    return this.searchField.value.trim() !== '' || this.typeField.value !== '';
  }

  /** The kinds of entries that searching lists. Undefined for all of them. */
  private get searchTypes(): readonly EntryType[] | undefined {
    const chosen = ENTRY_TYPES.find(({ type }) => type === this.typeField.value);
    return chosen ? [chosen.type] : this.picker?.types;
  }

  /** Leaves out what a picker cannot choose, but not the folders it can look in. */
  private choosable(entries: ProjectEntry[]): ProjectEntry[] {
    const { picker } = this;
    if (!picker) return entries;
    return entries.filter((entry) => {
      const type = entryType(entry);
      return type === null || (picker.types.includes(type) && (picker.accepts?.(entry) ?? true));
    });
  }

  /** Whether what is shown can be on disk. What a search finds is from all over the project. */
  private get canChangeFiles(): boolean {
    return this.files !== undefined && (this.isSearching || this.openedFolder.path !== null);
  }

  /** The files and folders that the keyboard acts on. */
  private targetPaths(): string[] {
    const { path } = this.openedFolder;
    if (this.isTreeActive) return path !== null && !isFixedFolder(path) ? [path] : [];
    return this.selectedPaths();
  }

  /** The selected files and folders that can be changed. */
  private selectedPaths(): string[] {
    const paths = this.selectedEntries.flatMap((e) => (isChangeable(e) ? [e.path] : []));
    return outermost(paths);
  }

  // --- Contents --------------------------------------------------------------------------

  /** Shows what was typed in the search field, or the open folder again if that is nothing. */
  private search(): void {
    this.isTreeActive = false;
    this.render();
    this.grid.scrollTop = 0;
  }

  private clearSearch(): void {
    this.searchField.value = '';
    this.typeField.value = '';
  }

  /** Shows the selected entries in the Inspector, unless this panel only chooses something. */
  private inspectProject(): void {
    if (!this.picker) this.target.inspect('project');
  }

  private openFolder(key: string): void {
    this.clearSearch();
    if (this.open !== key) this.selected.clear();
    this.open = key;
    this.render();
    this.inspectProject();
  }

  /** Clicking a folder in the tree shows what it is, also when something in it was selected. */
  private openFromTree(folder: ProjectFolder): void {
    this.isTreeActive = true;
    this.selected.clear();
    this.openFolder(folder.key);
  }

  /** Shows or hides the folders inside of a folder. */
  private toggleFolder({ key, path }: ProjectFolder): void {
    if (this.collapsed.delete(key)) {
      this.render();
      return;
    }
    this.collapsed.add(key);
    // The open folder is always in the tree, so it is never unclear what Delete would delete.
    const open = this.openedFolder.path;
    if (path !== null && open !== null && isBelow(open, path)) {
      this.open = key;
      if (!this.isSearching) this.selected.clear();
    }
    this.render();
  }

  /** Opens a folder of the project and selects files or folders in it. */
  private show(folder: string, paths: readonly string[]): void {
    this.clearSearch();
    this.isTreeActive = false;
    this.open = folderKey(folder);
    this.selected = new Set(paths);
    this.render();
    this.inspectProject();
    const tile = this.grid.querySelector('.asset-tile.selected');
    tile?.scrollIntoView({ block: 'nearest' });
  }

  private setFolderWidth(width: number): void {
    this.folderWidth = clampFolderWidth(width);
    this.element.style.setProperty('--folder-width', `${this.folderWidth}px`);
    this.resizer.setAttribute('aria-valuenow', String(this.folderWidth));
  }

  /** Dragging the bar between the folders and the assets, or using the arrow keys on it. */
  private attachResizer(): void {
    const change = (width: number): void => {
      const before = this.folderWidth;
      this.setFolderWidth(width);
      if (this.folderWidth !== before) this.events.emit('view-changed', undefined);
    };
    this.resizer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = this.folderWidth;
      this.resizer.setPointerCapture(e.pointerId);
      this.resizer.classList.add('dragging');
      const move = (ev: PointerEvent): void => change(startWidth + ev.clientX - startX);
      const end = (): void => {
        this.resizer.classList.remove('dragging');
        this.resizer.removeEventListener('pointermove', move);
        this.resizer.removeEventListener('pointerup', end);
        this.resizer.removeEventListener('pointercancel', end);
      };
      this.resizer.addEventListener('pointermove', move);
      this.resizer.addEventListener('pointerup', end);
      this.resizer.addEventListener('pointercancel', end);
    });
    this.resizer.addEventListener('dblclick', () => change(DEFAULT_PANEL_VIEW.folderWidth));
    this.resizer.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 40 : 10;
      if (e.key === 'ArrowLeft') change(this.folderWidth - step);
      else if (e.key === 'ArrowRight') change(this.folderWidth + step);
      else return;
      e.preventDefault();
    });
  }

  private get zoom(): ProjectPanelView['zoom'] {
    return ZOOM_LEVELS[Number(this.zoomSlider.value)] ?? DEFAULT_PANEL_VIEW.zoom;
  }

  private setZoom(zoom: ProjectPanelView['zoom']): void {
    this.zoomSlider.value = String(ZOOM_LEVELS.indexOf(zoom));
    this.applyZoom();
  }

  private applyZoom(): void {
    const { zoom } = this;
    this.grid.dataset['zoom'] = zoom;
    this.zoomSlider.setAttribute('aria-valuetext', zoom === 'list' ? 'List' : `${zoom} tiles`);
    this.grid.querySelector('.asset-tile.selected')?.scrollIntoView({ block: 'nearest' });
  }

  private render(): void {
    if (this.isRenaming) return; // rendered when that is done
    this.folders = listFolders(this.editor.library);
    const open = this.openedFolder;
    this.open = open.key;
    for (let path = parentOf(open.path ?? ''); path !== null; path = parentOf(path)) {
      this.collapsed.delete(folderKey(path));
    }
    this.folderTree.replaceChildren(
      ...this.visibleFolders().flatMap((folder) => {
        const row = this.folderRow(folder, folder === open);
        return folder.isBuiltIn ? [folderGap(), row] : [row];
      }),
    );

    const search = this.searchField.value.trim();
    const { isSearching } = this;
    const { library } = this.editor;
    const pieces = this.picker?.pieces ?? false;
    const inFolder = (): ProjectEntry[] =>
      pieces ? withPieces(library, open.entries()) : open.entries();
    this.entries = this.choosable(
      isSearching ? searchEntries(library, search, this.searchTypes, pieces) : inFolder(),
    );
    const found = `${this.entries.length} ${this.entries.length === 1 ? 'result' : 'results'}`;
    const path = open.path === null ? open.name : this.pathNames(open.path).join(' › ');
    this.breadcrumb.textContent = isSearching ? `Search: ${found}` : path;
    const emptyText = search
      ? `Nothing is named like “${search}”`
      : isSearching
        ? 'Nothing of this type in the project'
        : this.picker
          ? 'Nothing to choose in this folder'
          : open.emptyText;
    const hadFocus = this.grid.contains(document.activeElement);
    this.tiles.draw(this.entries.map((entry) => this.tileItem(entry)));
    if (this.entries.length === 0) {
      this.grid.append(h('div', { class: 'asset-grid-empty', text: emptyText }));
    }
    this.thumbnails?.show(
      this.entries.map((entry) => {
        const tile = this.tiles.drawn.get(entry.key)!;
        return [tile.querySelector<HTMLElement>('.asset-thumb')!, entry] as const;
      }),
    );
    // Keep what was selected when the folder is read again.
    this.select(this.selectedEntries.map((entry) => entry.key));
    // The tile that had the focus may be gone or moved, and the keys must go on working.
    if (hadFocus) this.focusSelected();
    this.events.emit('view-changed', undefined);
  }

  /** Gives the keyboard focus to the selected tile, or to the panel if there is none. */
  private focusSelected(): void {
    const tile = this.grid.querySelector<HTMLElement>('.asset-tile.selected');
    (tile ?? this.element).focus({ preventScroll: true });
  }

  /** The folders that are not inside of a collapsed one. */
  private visibleFolders(): ProjectFolder[] {
    const isHidden = ({ path }: ProjectFolder): boolean => {
      for (let p = parentOf(path ?? ''); p !== null; p = parentOf(p)) {
        if (this.collapsed.has(folderKey(p))) return true;
      }
      return false;
    };
    return this.folders.filter((folder) => !isHidden(folder));
  }

  /** The names of the folders that lead to a folder, and of that one itself. */
  private pathNames(path: string): string[] {
    if (path === PACKAGES_FOLDER) return ['Packages'];
    const parent = parentOf(path);
    return parent === null ? ['Assets'] : [...this.pathNames(parent), nameOf(path)];
  }

  private folderRow(folder: ProjectFolder, isOpen: boolean): HTMLElement {
    const isExpanded = folder.hasFolders && !this.collapsed.has(folder.key);
    const caret = h('span', { class: `tree-caret${folder.hasFolders ? '' : ' empty'}` });
    if (folder.hasFolders) caret.append(icon('caret'));
    caret.classList.toggle('expanded', isExpanded);
    const row = h(
      'div',
      {
        class: 'tree-row',
        dataset: { key: folder.key },
        attrs: {
          role: 'treeitem',
          'aria-level': String(folder.depth + 1),
          'aria-selected': String(isOpen),
          ...(folder.hasFolders ? { 'aria-expanded': String(isExpanded) } : {}),
        },
      },
      caret,
      icon('folder'),
      h('span', { class: 'tree-label', text: folder.name }),
      folder.isBuiltIn ? icon('lock') : null,
    );
    row.classList.toggle('selected', isOpen);
    row.classList.toggle('built-in', folder.isBuiltIn);
    row.draggable = this.files !== undefined && folder.path !== null && !isFixedFolder(folder.path);
    row.style.paddingLeft = `${4 + (folder.depth + 1) * INDENT_PX}px`;
    return row;
  }

  private tileItem(entry: ProjectEntry): ListItem<string> {
    const { key, name, kind } = entry;
    const tip = this.tipFor(entry);
    const isDraggable = this.isDraggable(entry);
    // What decides on the picture, besides the kind of entry and its path.
    const picture =
      kind === 'piece'
        ? [entry.texture, entry.frame, this.editor.library.fileVersion(entry.texture)]
        : kind === 'prefab' && entry.prefab.base === null;
    return {
      key,
      look: { name, kind, tip, isDraggable, picture },
      build: () => this.tile(entry, tip, isDraggable),
    };
  }

  /** The tile stays while its look is the same, so what it does later must not use this entry. */
  private tile(entry: ProjectEntry, tip: string, isDraggable: boolean): HTMLElement {
    const tile = h(
      'div',
      {
        class: 'asset-tile',
        title: tip,
        dataset: { key: entry.key },
        attrs: { role: 'listitem', tabindex: '0' },
      },
      h('div', { class: 'asset-thumb' }, this.pictureOf(entry)),
      h('div', { class: 'asset-name', text: entry.name }),
    );
    tile.classList.toggle('prefab', entry.kind === 'prefab');
    tile.classList.toggle('built-in', entry.kind === 'mesh');
    tile.classList.toggle('unsaved', this.editor.library.unsaved.has(entry.key));
    tile.draggable = isDraggable;
    return tile;
  }

  /** Marks the files with changes that are not saved. */
  private markUnsaved(): void {
    const { unsaved } = this.editor.library;
    for (const [key, tile] of this.tiles.drawn) tile.classList.toggle('unsaved', unsaved.has(key));
  }

  private isDraggable(entry: ProjectEntry): boolean {
    // Scripts can be dragged to the Inspector, to add them to an object.
    const isPlaceable =
      ['prefab', 'script'].includes(entry.kind) ||
      meshRef(entry) !== null ||
      (entry.kind === 'file' &&
        (isPackageAsset(entry.path) ||
          this.editor.library.materials.get(entry.path) !== undefined));
    return !this.picker && (isPlaceable || (isChangeable(entry) && this.files !== undefined));
  }

  /** What a tile shows at first. Pictures that take time to draw replace it later. */
  private pictureOf(entry: ProjectEntry): SVGSVGElement {
    if (entry.kind !== 'piece') return entryIcon(entry);
    const { frame, texture } = entry;
    const version = this.editor.library.fileVersion(texture);
    if (version === undefined) return entryIcon(entry);
    return piecePicture(assetUrl(texture, version), frame);
  }

  private tipFor(entry: ProjectEntry): string {
    if (entry.kind === 'piece') return `${toProjectPath(entry.sprite)} — ${entry.name}`;
    if (this.picker) return 'path' in entry ? toProjectPath(entry.path) : entry.name;
    switch (entry.kind) {
      case 'folder':
        return toProjectPath(entry.path);
      case 'file': {
        const path = toProjectPath(entry.path);
        if (meshRef(entry)) return `${path} — drag into the scene, or double-click to add`;
        if (this.editor.library.sprites.get(entry.path))
          return `${path} — drag into the scene, or double-click to edit`;
        if (this.editor.library.materials.get(entry.path))
          return `${path} — drag onto a mesh in the scene to apply`;
        if (this.editor.library.postProcessing.get(entry.path))
          return `${path} — drag onto Post-Processing of a camera in the Inspector to use`;
        if (this.files && isScene(entry.path) && !isInPackages(entry.path))
          return `${path} — double-click to open the scene`;
        if (this.files && (isAnimGraphPath(entry.path) || isSpritePath(entry.path)))
          return `${path} — double-click to edit`;
        if (!this.opensInCodeEditor(entry.path)) return path;
        return `${path} — double-click to open in the code editor`;
      }
      case 'prefab': {
        const { path, base } = entry.prefab;
        const name = base === null ? undefined : this.editor.library.prefabs.find(base)?.name;
        const kind = base === null ? '' : ` — variant of ${name ?? 'a missing prefab'}`;
        return `${path}${kind} — double-click to open, drag into the scene to add`;
      }
      case 'script': {
        const path = entry.scripts[0]?.path ?? '';
        return `${path}${this.files ? ' — double-click to open in the code editor' : ''}`;
      }
      case 'mesh':
        return `${entry.name} — drag into the scene, or double-click to add`;
    }
  }

  /**
   * What double-clicking an entry does: open the folder or the prefab, or use the asset in the
   * scene.
   */
  private activate(entry: ProjectEntry): void {
    const { editor, target } = this;
    if (this.picker && entry.kind !== 'folder') {
      this.picker.choose(entry);
      return;
    }
    switch (entry.kind) {
      case 'folder':
        this.openFolder(folderKey(entry.path));
        break;
      case 'file':
        if (isMeshPath(entry.path)) target.createMesh(entry.path);
        else if (isScene(entry.path) && !isInPackages(entry.path))
          void this.files?.openScene(toProjectPath(entry.path));
        else if (this.files && isSpritePath(entry.path)) editSprite(editor, entry.path);
        else if (this.files && isAnimGraphPath(entry.path)) {
          editor.library.events.emit('graph-requested', entry.path);
        } else if (this.opensInCodeEditor(entry.path)) {
          void this.files?.openInCodeEditor(toProjectPath(entry.path));
        }
        break;
      case 'prefab':
        // Prefabs are placed by dragging them; double-clicking edits them on their own.
        void this.prefabMode.openPrefab(entry.prefab);
        break;
      case 'mesh':
        target.createMesh(entry.mesh.ref);
        break;
      case 'script': {
        // Adding it to objects is in the menu and by dragging; opening it is what a file does.
        const path = pathInProject(entry);
        if (path !== null) void this.files?.openInCodeEditor(path);
        break;
      }
    }
  }

  /**
   * Whether double-clicking a file opens it in the code editor: it is code, markup, a style, a
   * shader or data. Scenes, animation graphs and materials are not opened this way, because they are
   * for the editor itself: the Inspector shows a material once it is selected.
   * @param path Like those of assets, so relative to `public`.
   */
  private opensInCodeEditor(path: string): boolean {
    const isForEasel =
      (isScene(path) && !isInPackages(path)) ||
      isMaterialPath(path) ||
      isPostProcessingPath(path) ||
      isAnimGraphPath(path) ||
      isSpritePath(path);
    return this.files !== undefined && isCodeFile(path) && !isForEasel;
  }

  /** Adds a script to the objects selected when its menu opened. */
  private addScript(file: string, script: string, objects: readonly GameObject[]): void {
    const { target } = this;
    const targets = objects.filter((object) => object.scene === target.scene);
    if (targets.length === 0) {
      showNotification(`Select an object, then right-click ${file} to add it.`);
      return;
    }
    target.setSelection(targets);
    target.addScript(targets, script);
  }

  // --- Selection -------------------------------------------------------------------------

  /** Selects entries because the user asked for it, so the Inspector shows them. */
  private pick(keys: Iterable<string>): void {
    this.picks++;
    this.select(keys);
    this.inspectProject();
  }

  private select(keys: Iterable<string>): void {
    this.selected = new Set(keys);
    for (const tile of this.grid.querySelectorAll<HTMLElement>('.asset-tile')) {
      const selected = this.selected.has(tile.dataset['key'] ?? '');
      // Setting it again would make the browser go over the styles of all tiles.
      if (tile.getAttribute('aria-selected') === String(selected)) continue;
      tile.classList.toggle('selected', selected);
      tile.setAttribute('aria-selected', String(selected));
    }
    this.events.emit('selection-changed', undefined);
  }

  /** Click: select the entry. Ctrl/Cmd+click: toggle it. Click on empty space: select nothing. */
  private clickGrid(e: MouseEvent): void {
    const key = this.entryAt(e.target)?.key;
    const isToggle = e.ctrlKey || e.metaKey;
    if (key === undefined) {
      if (!isToggle) this.pick([]);
    } else if (!isToggle) {
      this.pick([key]);
    } else if (this.selected.has(key)) {
      this.pick([...this.selected].filter((k) => k !== key));
    } else {
      this.pick([...this.selected, key]);
    }
  }

  // --- Keyboard --------------------------------------------------------------------------

  /**
   * Enter opens the selected entry like a double-click, the arrow keys move the selection (or the
   * open folder, after using the tree) and Backspace goes to the folder above. Shift+arrow adds to
   * the selection.
   */
  private onKey(e: KeyboardEvent): void {
    const target = e.target as Element;
    const isField =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement;
    if (e.defaultPrevented || isField || this.resizer.contains(target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const isHandled = this.isTreeActive ? this.keyInTree(e.key) : this.keyInGrid(e, target);
    if (isHandled) e.preventDefault();
  }

  private keyInGrid(e: KeyboardEvent, target: Element): boolean {
    switch (e.key) {
      case 'Enter': {
        const [selected, ...others] = this.selectedEntries;
        const entry = others.length === 0 && selected ? selected : this.entryAt(target);
        if (entry) this.activate(entry);
        return entry !== undefined;
      }
      case 'Backspace':
        return this.openParent();
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        return this.moveSelection(e.key, e.shiftKey);
      default:
        return false;
    }
  }

  private keyInTree(key: string): boolean {
    const visible = this.visibleFolders();
    const open = this.openedFolder;
    const at = visible.findIndex((folder) => folder.key === open.key);
    switch (key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const next = visible[at + (key === 'ArrowDown' ? 1 : -1)];
        if (next) this.openFromTree(next);
        return true;
      }
      case 'ArrowRight':
        if (open.hasFolders && this.collapsed.has(open.key)) this.toggleFolder(open);
        return true;
      case 'ArrowLeft':
        if (open.hasFolders && !this.collapsed.has(open.key)) this.toggleFolder(open);
        else this.openParentFromTree();
        return true;
      case 'Backspace':
        this.openParentFromTree();
        return true;
      default:
        return false;
    }
  }

  /** Opens the folder that the open one is in, and selects the open one there. */
  private openParent(): boolean {
    const { path } = this.openedFolder;
    const parent = path === null ? null : parentOf(path);
    if (path === null || parent === null) return false;
    this.show(parent, [path]);
    return true;
  }

  private openParentFromTree(): void {
    const { path } = this.openedFolder;
    const parent = path === null ? null : parentOf(path);
    const folder = this.folders.find((f) => f.path === parent);
    if (folder) this.openFromTree(folder);
  }

  /** Selects the tile next to the one that was selected last, in the direction of an arrow key. */
  private moveSelection(key: string, isExtending: boolean): boolean {
    const tiles = [...this.grid.querySelectorAll<HTMLElement>('.asset-tile[data-key]')];
    if (tiles.length === 0) return false;
    const keys = tiles.map((tile) => tile.dataset['key'] ?? '');
    const lead = [...this.selected].filter((k) => keys.includes(k)).at(-1);
    const current = lead === undefined ? -1 : keys.indexOf(lead);
    const isBackward = key === 'ArrowLeft' || key === 'ArrowUp';
    const next = current < 0 ? (isBackward ? tiles.length - 1 : 0) : neighbour(tiles, current, key);
    const picked = keys[next]!;
    this.pick(isExtending ? [...[...this.selected].filter((k) => k !== picked), picked] : [picked]);
    const tile = tiles[next]!;
    tile.focus({ preventScroll: true });
    tile.scrollIntoView({ block: 'nearest' });
    return true;
  }

  /** Dragging a box from the space between the tiles selects the ones it touches. */
  private attachBoxSelect(): void {
    let before: string[] = [];
    attachBoxSelect({
      area: this.grid,
      items: () => this.grid.querySelectorAll<HTMLElement>('.asset-tile'),
      canStart: (target) => !target.closest('.asset-tile'),
      begin: () => (before = [...this.selected]),
      update: (tiles, additive) => {
        const keys = tiles.map((tile) => tile.dataset['key'] ?? '');
        this.pick(additive ? [...before, ...keys] : keys);
      },
      cancel: () => this.pick(before),
    });
  }

  private entryAt(target: EventTarget | null): ProjectEntry | undefined {
    const tile = (target as Element | null)?.closest<HTMLElement>('.asset-tile');
    return tile ? this.entries.find((entry) => entry.key === tile.dataset['key']) : undefined;
  }

  private folderAt(target: EventTarget | null): ProjectFolder | undefined {
    const row = (target as Element | null)?.closest<HTMLElement>('.tree-row');
    return row ? this.folders.find((folder) => folder.key === row.dataset['key']) : undefined;
  }

  // --- Context menu ----------------------------------------------------------------------

  private showMenu(e: MouseEvent): void {
    const target = e.target as Element;
    e.preventDefault();
    if (target instanceof HTMLInputElement || this.picker) return;
    const entries = this.folderTree.contains(target)
      ? this.folderMenu(this.folderAt(target))
      : this.gridMenu(this.entryAt(target));
    if (entries.length > 0) showContextMenu(e.clientX, e.clientY, entries);
  }

  /** @param folder Undefined for the empty space below the folders. */
  private folderMenu(folder: ProjectFolder | undefined): MenuEntry[] {
    if (folder) this.openFromTree(folder);
    if (folder?.isBuiltIn) return [lockedEntry()];
    const path = folder ? folder.path : '';
    if (path === null || !this.files) return [];
    if (isInPackages(path)) return this.packageEntries(path);
    return [
      ...this.createEntries(path),
      { separator: true },
      ...this.codeEntries(null),
      ...this.explorerEntries(toProjectPath(path)),
      { separator: true },
      ...(isFixedFolder(path)
        ? this.changeEntries([], null, path)
        : this.changeEntries([path], () => this.startRenameFolder(path), path)),
    ];
  }

  /** @param entry Undefined for the empty space around the tiles. */
  private gridMenu(entry: ProjectEntry | undefined): MenuEntry[] {
    this.isTreeActive = false;
    // The script action uses the objects selected before this tile takes over the selection.
    const objects = this.target.selection;
    // Right-clicking outside the selection selects just that tile, like in the Hierarchy.
    const isSelected = entry !== undefined && this.selected.has(entry.key);
    this.pick(isSelected ? this.selected : entry ? [entry.key] : []);
    return this.entriesFor(entry, objects);
  }

  /** What can be done with what is selected, or in the open folder if nothing is. */
  menuEntries(): MenuEntry[] {
    return [
      ...this.entriesFor(this.selectedEntries[0], this.target.selection),
      // The open folder may not allow them, such as Built-in, which new projects start with.
      ...(this.files ? this.createEntries('') : []),
    ];
  }

  /**
   * @param entry One of those that are selected, or undefined if none is.
   * @param objects What a script is added to.
   */
  private entriesFor(entry: ProjectEntry | undefined, objects: readonly GameObject[]): MenuEntry[] {
    // Search results are in no particular folder to create one in.
    const folder = this.isSearching ? null : this.openedFolder.path;
    const create =
      this.files && folder !== null && !isInPackages(folder) ? this.createEntries(folder) : [];
    if (!entry) {
      if (folder === null) return create;
      if (isInPackages(folder)) return this.packageEntries(folder);
      const where = toProjectPath(folder);
      const entries = [...this.codeEntries(null), ...this.explorerEntries(where)];
      if (this.files) entries.push({ separator: true }, this.pasteEntry(folder));
      return withCreateEntries(create, entries);
    }

    const use = this.selected.size === 1 ? this.useEntries(entry, objects) : [];
    if ('path' in entry && isInPackages(entry.path)) {
      return [...use, ...this.packageEntries(entry.path, entry.kind !== 'folder')];
    }
    const images = this.selectedEntries.flatMap((item) =>
      item.kind === 'file' &&
      spriteSource(item.path) &&
      !isInScripts(item.path) &&
      !isInPackages(item.path)
        ? [item.path]
        : [],
    );
    if (this.files && entry.kind === 'file' && images.length === this.selected.size) {
      use.push({
        label: images.length === 1 ? 'Create Sprite' : 'Pack Texture Atlas',
        action: () => void this.makeSprite(parentOf(entry.path) ?? '', images),
      });
    }
    const path = pathInProject(entry);
    const code = entry.kind === 'folder' || path === null ? [] : this.codeEntries(path);
    const entries = [...use, ...code, ...this.explorerEntries(path)];
    const separator: MenuEntry[] = entries.length > 0 ? [{ separator: true }] : [];
    if (entry.kind === 'mesh') return [...entries, ...separator, lockedEntry()];
    if (entry.kind === 'script' && !('path' in entry)) {
      return [
        ...entries,
        ...separator,
        lockedEntry('Not in the scripts folder, cannot be changed'),
      ];
    }
    if (!this.canChangeFiles) return entries;
    const canRename = this.selected.size === 1 && isChangeable(entry);
    return withCreateEntries(create, [
      ...entries,
      ...separator,
      ...this.changeEntries(
        this.selectedPaths(),
        canRename ? () => this.startRename(entry) : null,
        entry.kind === 'folder' ? entry.path : folder,
      ),
    ]);
  }

  private packageEntries(path: string, file = false): MenuEntry[] {
    if (path === PACKAGES_FOLDER) return [];
    const key = toProjectPath(path);
    return [
      ...(file ? this.codeEntries(key) : []),
      ...this.explorerEntries(key),
      lockedEntry(this.packageNote(path)),
    ];
  }

  private packageNote(path: string): string {
    const { library } = this.editor;
    if (library.readOnlyReason(`${path}/`) !== null)
      return 'Downloaded version • cannot be changed';
    const item = library.packages.find(({ name }) => path.split('/')[1] === name);
    return item?.own ? 'Your folder for this project' : 'Linked • edits affect every project';
  }

  /** What can be done with a single entry without changing its file. */
  private useEntries(entry: ProjectEntry, objects: readonly GameObject[]): MenuEntry[] {
    const { target } = this;
    const action = (): void => this.activate(entry);
    // In prefab mode, what is added goes into the open prefab.
    const place = target.isGame ? 'Game' : target.focus ? 'Prefab' : 'Scene';
    const add = `Add to ${place}`;
    switch (entry.kind) {
      case 'piece':
        return []; // only listed in windows that choose something, which have no menu
      case 'folder':
        return [{ label: 'Open', action }];
      case 'file':
        if (isMeshPath(entry.path)) return [{ label: add, action }];
        if (this.editor.library.sprites.get(entry.path)) {
          const entries: MenuEntry[] = [
            { label: 'Open', action },
            { label: add, action: () => target.createSprite(entry.path) },
          ];
          if (hasSources(target, entry.path)) {
            entries.push({
              label: `Use for Images in ${place}`,
              action: () => usePieces(target, entry.path),
            });
          }
          return entries;
        }
        if (
          this.files &&
          ((isScene(entry.path) && !isInPackages(entry.path)) ||
            isAnimGraphPath(entry.path) ||
            isSpritePath(entry.path))
        ) {
          return [{ label: 'Open', action }];
        }
        if (!this.files || !isModelPath(entry.path) || isInPackages(entry.path)) return [];
        return [{ label: 'Split Into Assets', action: () => void this.splitModel(entry.path) }];
      case 'mesh':
        return [{ label: add, action }];
      case 'script':
        return entry.scripts.map((script) => ({
          label:
            entry.scripts.length === 1
              ? 'Add to Selected Objects'
              : `Add ${labelFromName(script.name)} to Selected Objects`,
          action: () => this.addScript(entry.name, script.name, objects),
        }));
      case 'prefab': {
        const { prefabs } = this.editor;
        const folder = parentOf(entry.path) ?? '';
        const createVariant = (): void =>
          this.reveal(prefabs.createVariantOf(entry.prefab, folder));
        const isOpen = target.focus?.prefab === entry.prefab.id;
        return [
          { label: 'Open', disabled: isOpen, action },
          {
            label: add,
            // A prefab cannot be put inside itself.
            disabled: isOpen,
            action: () =>
              tryPrefab(() => target.showInView([target.prefabs.instantiate(entry.prefab)])),
          },
          { label: 'Create Variant', action: createVariant },
        ];
      }
    }
  }

  /**
   * Opening in the code editor.
   * @param path Relative to the project. Null to open the project itself.
   */
  private codeEntries(path: string | null): MenuEntry[] {
    const { files } = this;
    if (!files || (path !== null && !isCodeFile(path))) return [];
    const label = path === null ? 'Open Project in Code Editor' : 'Open in Code Editor';
    return [{ label, action: () => void files.openInCodeEditor(path) }];
  }

  /** @param path Relative to the project. Null for what is not on disk. */
  private explorerEntries(path: string | null): MenuEntry[] {
    const { files } = this;
    if (!files || path === null) return [];
    return [{ label: 'Show in Explorer', action: () => void files.showInExplorer(path) }];
  }

  /** What can be made in a folder. */
  private createEntries(folder: string): MenuEntry[] {
    const { files } = this;
    const createScene = (): void =>
      void this.createFile(folder, 'New Scene', SCENE_FILE_EXTENSION, (p) => files?.createScene(p));
    const createMaterial = (): void =>
      void this.createFile(folder, 'New Material', MATERIAL_FILE_EXTENSION, (path) =>
        files?.createMaterial(path),
      );
    const createPostProcessing = (): void =>
      void this.createFile(
        folder,
        'New Post-Processing Profile',
        POST_PROCESSING_FILE_EXTENSION,
        (path) => files?.createPostProcessing(path),
      );
    const createAnimGraph = (): void =>
      void this.createFile(folder, 'New Animation Graph', ANIM_GRAPH_FILE_EXTENSION, (path) =>
        files?.createAnimGraph(path),
      );
    return [
      {
        label: 'New Folder',
        icon: () => icon('folder'),
        action: () => void this.createFolder(folder),
      },
      {
        label: 'New Script',
        icon: () => icon('script'),
        action: () => this.startNewScript(folder),
      },
      ...(files?.scriptTemplates ?? []).map(({ title, package: name, file }) => ({
        label: `New ${title}`,
        icon: () => icon('script'),
        action: () => this.startNewScript(folder, { package: name, file }),
      })),
      // The game loads the others as they are, which the scripts folder does not allow.
      ...(isInScripts(folder)
        ? []
        : [
            { label: 'New Scene', icon: () => icon('scene'), action: createScene },
            { label: 'New Material', icon: () => icon('material'), action: createMaterial },
            {
              label: 'New Post-Processing Profile',
              icon: () => icon('postProcessing'),
              action: createPostProcessing,
            },
            {
              label: 'New Animation Graph',
              icon: () => icon('animGraph'),
              action: createAnimGraph,
            },
          ]),
    ];
  }

  /**
   * @param paths What to copy, duplicate or delete.
   * @param rename Null if there is not a single file or folder that can be renamed.
   * @param folder Where Paste goes, if there is a destination.
   */
  private changeEntries(
    paths: string[],
    rename: (() => void) | null,
    folder: string | null,
  ): MenuEntry[] {
    return [
      {
        label: 'Copy',
        shortcut: 'Ctrl+C',
        disabled: paths.length === 0,
        action: () => this.copyPaths(paths),
      },
      this.pasteEntry(folder),
      {
        label: 'Duplicate',
        shortcut: 'Ctrl+D',
        disabled: paths.length === 0,
        action: () => void this.copyTo(paths, null),
      },
      {
        label: 'Rename',
        shortcut: 'F2',
        disabled: rename === null,
        action: () => rename?.(),
      },
      {
        label: 'Delete',
        shortcut: 'Del',
        disabled: paths.length === 0,
        action: () => void this.deletePaths(paths),
      },
    ];
  }

  private pasteEntry(folder: string | null): MenuEntry {
    return {
      label: 'Paste',
      shortcut: 'Ctrl+V',
      disabled: folder === null || this.clipboard.length === 0,
      action: () => this.paste(folder),
    };
  }

  // --- Changing files --------------------------------------------------------------------

  private copyPaths(paths: string[]): void {
    if (paths.length > 0) this.clipboard = paths;
  }

  private async copyTo(paths: readonly string[], folder: string | null): Promise<void> {
    if (!this.files || paths.length === 0) return;
    const { open, isTreeActive, isSearching } = this;
    const search = this.searchField.value;
    const selected = [...this.selected];
    const { target } = this;
    const { inspected } = target;
    const added = await this.files.copy(paths, folder);
    // Keep the user's newer selection or navigation if the disk operation took a while.
    if (
      added.length === 0 ||
      this.target !== target ||
      target.inspected !== inspected ||
      this.open !== open ||
      this.isTreeActive !== isTreeActive ||
      this.searchField.value !== search ||
      this.selected.size !== selected.length ||
      selected.some((key) => !this.selected.has(key))
    )
      return;
    const parent = folder ?? parentOf(added[0]!);
    if (parent !== null && (folder !== null || !isSearching)) this.show(parent, added);
    else
      this.pick(
        this.entries.filter((entry) => added.includes(entry.key)).map((entry) => entry.key),
      );
  }

  /** Creates a folder, then lets the user name it. */
  private async createFolder(parent: string): Promise<void> {
    const siblings = this.folders.find((f) => f.path === parent)?.entries() ?? [];
    const taken = siblings.flatMap((entry) => ('path' in entry ? [nameOf(entry.path)] : []));
    const path = joinPath(parent, uniqueName('New Folder', taken));
    if (!(await this.files?.createFolder(path))) return;
    this.show(parent, [path]);
    const [entry] = this.selectedEntries;
    if (entry) this.startRename(entry);
  }

  /**
   * Creates a file in a folder, then lets the user name it. It is not opened.
   * @param name What it is called until then.
   * @param create Writes the file at a path.
   */
  private async createFile(
    parent: string,
    name: string,
    extension: string,
    create: (path: string) => Promise<boolean> | undefined,
  ): Promise<void> {
    const siblings = this.folders.find((f) => f.path === parent)?.entries() ?? [];
    const isSameKind = (entry: ProjectEntry): boolean =>
      'path' in entry && entry.path.endsWith(`.${extension}`);
    const taken = siblings.filter(isSameKind).map((entry) => entry.name);
    const path = joinPath(parent, `${uniqueName(name, taken)}.${extension}`);
    if (!(await create(path))) return;
    this.show(parent, [path]);
    const [entry] = this.selectedEntries;
    if (entry) this.startRename(entry);
  }

  /**
   * Lets the user name a new script where it will be, then writes it from the template. Scripts
   * are only built in the scripts folder, so elsewhere they are made in the top of that one.
   * @param folder Where the menu was opened.
   * @param from The template of a package. Without one, it is that of Easel.
   */
  private startNewScript(folder: string, from?: NewScriptTemplate): void {
    if (!this.files) return;
    const target = isInScripts(folder) ? folder : SCRIPTS_FOLDER;
    this.show(target, []);
    const siblings = this.folders.find((f) => f.path === target)?.entries() ?? [];
    const taken = siblings.map((entry) => entry.name.replace(/\.[^.]+$/, ''));
    const name = uniqueName(NEW_SCRIPT_NAME, taken);
    const label = h('div', { class: 'asset-name', text: name });
    const tile = h(
      'div',
      { class: 'asset-tile', attrs: { role: 'listitem' } },
      h('div', { class: 'asset-thumb' }, icon('script')),
      label,
    );
    this.grid.querySelector('.asset-grid-empty')?.remove();
    this.grid.append(tile);
    tile.scrollIntoView({ block: 'nearest' });
    this.isRenaming = true; // so the tile is not replaced when files change meanwhile
    renameInPlace(label, name, (typed) => {
      this.isRenaming = false;
      tile.remove();
      this.render();
      if (typed?.trim()) void this.createScript(target, typed, from);
    });
  }

  private async createScript(
    folder: string,
    typed: string,
    from?: NewScriptTemplate,
  ): Promise<void> {
    const name = scriptFileName(typed, from?.file);
    const problem = fileNameProblem(name) ?? scriptNameProblem(name, from?.file);
    if (problem !== null) {
      showNotification(problem);
      return;
    }
    const path = joinPath(folder, name);
    if (await this.files?.createScript(path, from)) this.show(folder, [path]);
  }

  /** Brings in files from the desktop and selects them. */
  private async importFiles(files: readonly File[], folder: string): Promise<void> {
    const added = (await this.files?.importFiles(files, folder)) ?? [];
    if (added.length > 0) this.show(folder, added);
  }

  private async makeSprite(folder: string, images: string[]): Promise<void> {
    const { library } = this.editor;
    const packing = images.length > 1;
    const taken = library.files
      .filter(
        (file) =>
          parentOf(file.path) === folder &&
          (isSpritePath(file.path) || (packing && /\.png$/i.test(file.path))),
      )
      .map((file) => nameOf(file.path).replace(/\.(sprite\.json|png)$/i, ''));
    const name = uniqueName(packing ? 'Atlas' : imageName(images[0]!), taken);
    const base = joinPath(folder, name);
    const path = base + '.' + SPRITE_FILE_EXTENSION;
    try {
      images.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const { data, atlas } = await packSprite(library, images, base + '.png');
      if (await this.files?.createSprite(path, data, atlas)) this.show(folder, [path]);
    } catch (error) {
      showNotification(reasonOf(error));
    }
  }

  /** Splits a model into files in a folder next to it, and opens that folder. */
  private async splitModel(path: string): Promise<void> {
    const [folder] = (await this.files?.splitModel(path)) ?? [];
    if (folder !== undefined) this.show(folder, []);
  }

  private startRename(entry: ProjectEntry): void {
    if (!isChangeable(entry)) return;
    const { path, name, kind } = entry;
    const extension = kind === 'folder' ? '' : hiddenExtension(path);
    const dot = kind === 'folder' || extension ? -1 : name.lastIndexOf('.');
    this.editName(this.grid, entry.key, path, {
      name,
      extension,
      selectTo: dot > 0 ? dot : undefined,
    });
  }

  private startRenameFolder(path: string): void {
    if (isFixedFolder(path)) return;
    this.editName(this.folderTree, folderKey(path), path, { name: nameOf(path), extension: '' });
  }

  /** @param shown The part of the file name that is edited, and the extension left out of it. */
  private editName(
    parent: HTMLElement,
    key: string,
    path: string,
    shown: { name: string; extension: string; selectTo?: number },
  ): void {
    const elements = [...parent.querySelectorAll<HTMLElement>('[data-key]')];
    const element = elements.find((e) => e.dataset['key'] === key);
    const label = element?.querySelector('.asset-name, .tree-label');
    if (!element || !label || !this.files) return;
    this.isRenaming = true;
    element.draggable = false; // so the mouse can select text
    element.scrollIntoView({ block: 'nearest' });
    const done = (typed: string | null): void => {
      this.isRenaming = false;
      this.tiles.remake(element); // the text field took the place of its label
      this.render();
      const name = typed?.trim();
      if (name && name !== shown.name) void this.rename(path, name + shown.extension);
    };
    renameInPlace(label, shown.name, done, shown.selectTo);
  }

  private async rename(path: string, name: string): Promise<void> {
    const problem = fileNameProblem(name);
    if (problem !== null) showNotification(problem);
    else await this.move([{ from: path, to: joinPath(parentOf(path) ?? '', name) }]);
  }

  private async move(moves: FileMove[]): Promise<void> {
    const { path } = this.openedFolder;
    const { picks } = this;
    let selected = [...this.selected];
    if (!(await this.files?.move(moves))) return;
    // What was clicked meanwhile stays selected, such as the file that was clicked to end renaming.
    if (this.picks !== picks && this.selected.size > 0) selected = [...this.selected];
    // Stay in the open folder, also if that is what was moved.
    if (path !== null) this.open = folderKey(movedPath(path, moves));
    const collapsed = [...this.collapsed].map((key) => key.slice(folderKey('').length));
    this.collapsed = new Set(collapsed.map((p) => folderKey(movedPath(p, moves))));
    this.selected = new Set(selected.map((key) => movedPath(key, moves)));
    this.clipboard = this.clipboard.map((path) => movedPath(path, moves));
    this.render();
  }

  private async deletePaths(paths: string[]): Promise<void> {
    // Pressing Delete again must not go on with the folder that is shown next.
    if (await this.files?.delete(paths)) this.isTreeActive = false;
  }

  // --- Dragging --------------------------------------------------------------------------

  private attachDragEvents(): void {
    let marked: Element | null = null;
    const mark = (element: Element | null): void => {
      marked?.classList.remove('drop-target');
      marked = element;
      marked?.classList.add('drop-target');
    };
    this.element.addEventListener('dragstart', (e) => this.startDrag(e));
    this.element.addEventListener('dragend', () => {
      this.draggedPaths = [];
      mark(null);
    });
    this.element.addEventListener('dragover', (e) => {
      const types = e.dataTransfer?.types ?? [];
      const isMove = types.includes(FILE_DRAG_TYPE);
      let target: { element: Element } | null = null;
      if (isMove) target = this.fileDropTarget(e);
      else if (types.includes(OBJECT_DRAG_TYPE)) target = this.prefabDropTarget(e);
      else if (types.includes(DESKTOP_DRAG_TYPE)) target = this.folderDropTarget(e);
      mark(target?.element ?? null);
      if (!target || !e.dataTransfer) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = isMove ? 'move' : 'copy';
    });
    this.element.addEventListener('dragleave', (e) => {
      if (!this.element.contains(e.relatedTarget as Node | null)) mark(null);
    });
    this.element.addEventListener('drop', (e) => {
      mark(null);
      if (e.dataTransfer?.types.includes(FILE_DRAG_TYPE)) {
        const target = this.fileDropTarget(e);
        this.draggedPaths = [];
        if (!target) return;
        e.preventDefault();
        void this.move(target.moves);
      } else if (e.dataTransfer?.types.includes(DESKTOP_DRAG_TYPE)) {
        const target = this.folderDropTarget(e);
        if (!target) return;
        e.preventDefault();
        void this.importFiles([...e.dataTransfer.files], target.folder);
      } else {
        this.dropObjects(e);
      }
    });
  }

  private startDrag(e: DragEvent): void {
    const data = e.dataTransfer;
    const entry = this.entryAt(e.target);
    if (!data) return;
    data.effectAllowed = 'copyMove';
    const mesh = entry ? meshRef(entry) : null;
    if (mesh !== null) data.setData(ASSET_DRAG_TYPE, mesh);
    if (entry?.kind === 'file' && this.editor.library.sprites.get(entry.path)) {
      data.setData(SPRITE_DRAG_TYPE, entry.path);
    }
    if (entry?.kind === 'file' && this.editor.library.materials.get(entry.path)) {
      data.setData(MATERIAL_DRAG_TYPE, entry.path);
    }
    if (entry?.kind === 'prefab') data.setData(PREFAB_DRAG_TYPE, entry.prefab.id);
    if (entry?.kind === 'script') {
      data.setData(SCRIPT_DRAG_TYPE, JSON.stringify(entry.scripts.map((s) => s.name)));
    }

    const path = entry ? 'path' in entry && entry.path : this.folderAt(e.target)?.path;
    if (path && isPackageAsset(path)) {
      this.draggedPaths = [];
      data.setData(FILE_DRAG_TYPE, JSON.stringify([path]));
      return;
    }
    if (!path || isFixedFolder(path) || !this.files) return;
    const isSelected = entry !== undefined && this.selected.has(entry.key);
    this.draggedPaths = isSelected ? this.selectedPaths() : [path];
    data.setData(FILE_DRAG_TYPE, JSON.stringify(this.draggedPaths));
  }

  /** Where the dragged files would go. Null if they are there already or cannot go there. */
  private fileDropTarget(e: DragEvent): { element: Element; moves: FileMove[] } | null {
    const target = this.folderDropTarget(e);
    if (!target) return null;
    const { element, folder } = target;
    const isInItself = (path: string): boolean => folder === path || isBelow(folder, path);
    const moves = this.draggedPaths
      .filter((path) => parentOf(path) !== folder)
      .map((path) => ({ from: path, to: joinPath(folder, nameOf(path)) }));
    if (moves.length === 0 || this.draggedPaths.some(isInItself)) return null;
    return { element, moves };
  }

  /** The folder that files dropped here go into. Null if there is none, or it is not on disk. */
  private folderDropTarget(e: DragEvent): { element: Element; folder: string } | null {
    const target = this.dropTarget(e);
    const isInContent = this.content.contains(target?.element ?? null);
    if (
      !this.files ||
      !target ||
      isInPackages(target.folder) ||
      (isInContent && !this.canChangeFiles)
    )
      return null;
    // Search results are from all folders, so only a folder among them says where to go.
    if (isInContent && this.isSearching && this.entryAt(e.target)?.kind !== 'folder') return null;
    return { element: target.prefab ? this.content : target.element, folder: target.folder };
  }

  private dropObjects(e: DragEvent): void {
    const target = this.prefabDropTarget(e);
    if (this.target.isGame && target) {
      showNotification('Stop the game to make prefabs of objects.');
      return;
    }
    const object = droppedObject(this.editor, e.dataTransfer);
    if (!target || !object) return;
    e.preventDefault();
    const objects = draggedObjects(this.editor, object);
    const drop = { objects, folder: target.folder, onto: target.prefab };
    dropObjects(this.editor, { ...drop, x: e.clientX, y: e.clientY }, (p) => this.reveal(p));
  }

  /** Where objects can be saved as prefabs. The game could not load those next to its scripts. */
  private prefabDropTarget(e: DragEvent): ReturnType<ProjectPanel['dropTarget']> {
    const target = this.dropTarget(e);
    if (target && isInPackages(target.folder) && !isPackageAsset(target.folder)) return null;
    if (!target || !isInScripts(target.folder)) return target;
    return target.element === this.content ? { ...target, folder: PREFAB_FOLDER } : null;
  }

  /** The folder or prefab under the mouse. Elsewhere, it is the folder that is open. */
  private dropTarget(e: DragEvent): { element: Element; folder: string; prefab?: Prefab } | null {
    const target = e.target as Element;
    if (!this.content.contains(target)) {
      const row = target.closest('.tree-row');
      const path = this.folderAt(target)?.path;
      return row && typeof path === 'string' ? { element: row, folder: path } : null;
    }
    const tile = target.closest('.asset-tile');
    const entry = this.entryAt(target);
    if (tile && entry?.kind === 'folder') return { element: tile, folder: entry.path };
    const prefab = entry?.kind === 'prefab' ? entry.prefab : undefined;
    // A search result can be in another folder than the open one.
    const folder = (prefab ? parentOf(prefab.path) : this.openedFolder.path) ?? PREFAB_FOLDER;
    return { element: prefab && tile ? tile : this.content, folder, prefab };
  }
}

/**
 * The index of the tile that an arrow key goes to from another one. Left and right go to the one
 * before and after; up and down to the one in the row above or below that is closest to it, and
 * nowhere from the first or last row. Without layout, all tiles count as one column.
 */
function neighbour(tiles: readonly HTMLElement[], current: number, key: string): number {
  const last = tiles.length - 1;
  if (key === 'ArrowLeft') return Math.max(0, current - 1);
  if (key === 'ArrowRight') return Math.min(last, current + 1);
  const sign = key === 'ArrowDown' ? 1 : -1;
  const rects = tiles.map((tile) => tile.getBoundingClientRect());
  const here = rects[current]!;
  if (here.height === 0) return Math.min(last, Math.max(0, current + sign));
  const centre = (r: DOMRect): number => r.left + r.width / 2;
  const beyond = rects.flatMap((r, index) => (sign * (r.top - here.top) > 1 ? [{ r, index }] : []));
  if (beyond.length === 0) return current;
  // The nearest row, and in it the tile that is closest in the other direction.
  const rowTop = Math.min(...beyond.map(({ r }) => sign * r.top)) * sign;
  const row = beyond.filter(({ r }) => Math.abs(r.top - rowTop) <= 1);
  const distance = ({ r }: { r: DOMRect }): number => Math.abs(centre(r) - centre(here));
  return row.reduce((best, item) => (distance(item) < distance(best) ? item : best)).index;
}

/** Sets what comes with the editor apart from the folders of the project. */
function folderGap(): HTMLElement {
  return h('div', { class: 'folder-gap', attrs: { role: 'separator' } });
}

/** A menu with what makes new assets on top, set apart from what else it offers. */
function withCreateEntries(create: MenuEntry[], others: MenuEntry[]): MenuEntry[] {
  if (create.length === 0 || others.length === 0) return [...create, ...others];
  return [...create, { separator: true }, ...others];
}

function lockedEntry(label = 'Built-in, cannot be changed'): MenuEntry {
  return { label, disabled: true, isNote: true, action: () => undefined };
}

function isScene(path: string): boolean {
  return path.endsWith(`.${SCENE_FILE_EXTENSION}`);
}

/** Where an entry is on disk, relative to the project. Null for built-in meshes. */
function pathInProject(entry: ProjectEntry): string | null {
  if ('path' in entry) return toProjectPath(entry.path);
  return entry.kind === 'script' ? (entry.scripts[0]?.path ?? null) : null;
}

/** True for files and folders that can be renamed, moved and deleted. */
function isChangeable(entry: ProjectEntry): entry is ProjectEntry & { path: string } {
  return 'path' in entry && !isFixedFolder(entry.path);
}
