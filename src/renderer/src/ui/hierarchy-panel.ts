import { LOOK_COLOR_NAMES, LOOK_COLORS, type LookColor } from '../../../shared/object-looks';
import type { Editor } from '../core/editor';
import { Emitter } from '../core/events';
import { CameraComponent } from '../core/components/camera';
import { LightComponent } from '../core/components/light';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { SpriteComponent } from '../core/components/sprite';
import { WorldUiComponent } from '../core/components/world-ui';
import { AudioListenerComponent, SoundComponent } from '../core/components/sound';
import { getComponentDefinition } from '../core/components/registry';
import type { GameObject } from '../core/game-object';
import { searchScene, searchWords } from '../core/object-search';
import { instanceRoot, isInstanceRoot, overriddenObjects } from '../core/prefabs/overrides';
import type { Scene } from '../core/scene';
import {
  ASSET_DRAG_TYPE,
  draggedObjects,
  dragObject,
  droppedPrefab,
  OBJECT_DRAG_TYPE,
  PREFAB_DRAG_TYPE,
  SPRITE_DRAG_TYPE,
} from './drag-types';
import { attachBoxSelect } from './box-select';
import { acceptComponentDrops, type DraggedComponent } from './component-drag';
import { isMenuOpen, showContextMenu, type MenuEntry } from './context-menu';
import { objectActionEntries, type ActionView } from './object-actions';
import { createMenuEntries } from './create-menu';
import { h, isTyping } from './dom';
import { icon, swatchIcon, type IconName } from './icons';
import { renameInPlace } from './inline-rename';
import { KeptElements, type ListItem } from './kept-elements';
import { showNotification } from './notifications';
import { duplicateLinked, prefabEntries, tryPrefab } from './prefab-menus';
import { replaceableObjects, replaceSelection } from './replace-with';
import {
  backTargetName,
  backTitle,
  prefabModeOf,
  prefabTitle,
  type PrefabMode,
} from './prefab-mode';

const INDENT_PX = 14;
/** Space left of the arrows, equal to the gap between an arrow and the icon after it. */
const ROW_INSET_PX = 4;

/** Show a component icon on objects with UI, a camera, light, audio, particles or a sprite. */
function componentIcon(object: GameObject): IconName {
  // First, so that a button with a sound or a sprite still reads as UI.
  if (object.components.some((c) => c instanceof WorldUiComponent)) return 'ui';
  if (object.getComponent(CameraComponent)) return 'camera';
  if (object.getComponent(LightComponent)) return 'light';
  if (object.getComponent(SoundComponent)) return 'sound';
  if (object.getComponent(AudioListenerComponent)) return 'audioListener';
  if (object.getComponent(ParticleSystemComponent)) return 'particles';
  if (object.getComponent(SpriteComponent)) return 'image';
  return 'gameObject';
}

/** The color of an object's row: its own, or that of the closest object around it that has one. */
function rowColor(object: GameObject): LookColor | null {
  for (let o: GameObject | null = object; o; o = o.parent) {
    if (o.hierarchyColor) return o.hierarchyColor;
  }
  return null;
}

/** The colors for the rows of the selection. The one that `object` has itself is checked. */
function colorEntries(editor: Editor, object: GameObject): MenuEntry[] {
  const entry = (label: string, color: LookColor | null): MenuEntry => ({
    label,
    icon: () => swatchIcon(color && LOOK_COLORS[color], object.hierarchyColor === color),
    action: () => editor.setHierarchyColor(editor.selection, color),
  });
  return [
    entry('No Color', null),
    { separator: true },
    ...LOOK_COLOR_NAMES.map((name) => entry(name[0]!.toUpperCase() + name.slice(1), name)),
  ];
}

/** Those of the objects, and of everything inside them, that have children. */
function parentsIn(tops: readonly GameObject[]): GameObject[] {
  return tops.flatMap((top) => [...top.walk()].filter((object) => object.children.length > 0));
}

type DropPosition = 'before' | 'inside' | 'after';

/**
 * Everything the row of an object shows, except what changes without drawing the tree again: whether
 * it is selected, bold or dropped on. A row is only made again when this is different.
 */
interface RowLook {
  id: string;
  name: string;
  depth: number;
  icon: IconName;
  /** The arrow in front of objects with children. Null without one. */
  children: 'shown' | 'collapsed' | null;
  /** The object was hidden in the scene view, or something it is inside. */
  hidden: 'itself' | 'inherited' | null;
  color: LookColor | null;
  /** Switched off, or inside something that is. */
  isOff: boolean;
  prefab: 'found' | 'missing' | null;
  /** The name of the prefab that the arrow at the end of the row opens. */
  opens: string | null;
  /** Only listed because a search found something inside it. */
  isContext: boolean;
}

/**
 * Tree of the scene's GameObjects: select, rename, reorder and reparent them. The names of objects
 * that were changed on a prefab instance are bold. The arrow at the end of an instance's row opens
 * its prefab in prefab mode, where the tree shows the prefab's objects instead.
 *
 * It can also show the objects of the game that runs in the editor, see `Editor.isGame`.
 */
export class HierarchyPanel {
  readonly element: HTMLElement;
  readonly events = new Emitter<{
    /** The user showed or hid the children of an object. */
    'collapsed-changed': void;
    /** The panel has to be visible, because a name is about to be typed in it. */
    'reveal-requested': void;
  }>();
  private readonly tree: HTMLElement;
  private readonly rowList: KeptElements<GameObject>;
  /** The top row: the scene, or in prefab mode the prefab, with the way back to the scene. */
  private readonly sceneRow: HTMLElement;
  private readonly sceneLabel: HTMLElement;
  private readonly searchField: HTMLInputElement;
  /** The words the search looks for. None shows all objects. */
  private words: string[] = [];
  private readonly collapsed = new Set<string>();
  /** What was collapsed in the scene, while the tree shows a prefab in prefab mode. */
  private sceneCollapsed: string[] | null = null;
  private unsubscribeScene: () => void = () => undefined;
  /** Objects being dragged within the tree: the selection if the row was selected. */
  private dragged: GameObject[] = [];
  private renaming: GameObject | null = null;
  private isBoxSelecting = false;
  private renderQueued = false;
  private markQueued = false;

  /** @param prefabMode Opens and leaves prefab mode, asking about unsaved changes. */
  constructor(
    private readonly editor: Editor,
    private readonly prefabMode: PrefabMode = prefabModeOf(editor),
    /** The scene view, for the Transform actions that need it. Null if there is none. */
    private readonly actionView: () => ActionView | null = () => null,
    /** What packages add to the menu of the selected objects. */
    private readonly packageEntries: () => MenuEntry[] = () => [],
    /** What they add to the menu that creates objects. */
    private readonly packageObjects: (parent: GameObject | null) => MenuEntry[] = () => [],
  ) {
    const addButton = h('button', {
      class: 'icon-button',
      title: 'Create',
      attrs: { type: 'button' },
    });
    addButton.append(icon('plus'), icon('caretDown'));
    addButton.addEventListener('click', () => {
      const rect = addButton.getBoundingClientRect();
      showContextMenu(rect.left, rect.bottom + 2, this.createEntries(null));
    });

    this.searchField = h('input', {
      class: 'project-search hierarchy-search',
      attrs: {
        type: 'search',
        placeholder: 'Search',
        spellcheck: 'false',
        title: 'Finds objects by name, tag, component or script',
        'aria-label': 'Search Hierarchy',
      },
    });
    this.searchField.addEventListener('input', () => this.applySearch());
    this.searchField.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.searchField.value === '') return;
      e.preventDefault();
      e.stopPropagation(); // not also "deselect"
      this.searchField.value = '';
      this.applySearch();
    });

    this.sceneLabel = h('span', { class: 'tree-label' });
    this.sceneRow = h('div', { class: 'tree-row scene-row' });
    this.tree = h('div', { class: 'tree', attrs: { role: 'tree', 'aria-label': 'Hierarchy' } });
    this.rowList = new KeptElements(this.tree);
    this.element = h(
      'div',
      { class: 'hierarchy' },
      h('div', { class: 'panel-toolbar' }, addButton, this.searchField),
      h('div', { class: 'tree-scroll' }, this.sceneRow, this.tree),
    );

    this.attachTreeEvents();
    editor.events.on('scene-replaced', (scene) => this.watch(scene));
    editor.events.on('prefab-mode-changed', (focus) => {
      // The scene's rows come back as they were, also if another prefab was opened meanwhile.
      const isEntering = focus !== null && this.sceneCollapsed === null;
      const collapsed = focus ? [] : (this.sceneCollapsed ?? []);
      if (isEntering) this.sceneCollapsed = [...this.collapsed];
      if (!focus) this.sceneCollapsed = null;
      this.watch(editor.scene, collapsed);
    });
    editor.events.on('prefab-focus-changed', () => this.updateSceneLabel());
    editor.events.on('selection-changed', () => this.updateSelection());
    editor.events.on('visibility-changed', () => this.render());
    editor.events.on('document-changed', () => this.updateSceneLabel());
    editor.library.prefabs.events.on('changed', () => this.renderSoon());
    this.watch(editor.scene);
  }

  /** Starts inline renaming of the selected object (F2). */
  renameSelected(): void {
    const active = this.editor.activeObject;
    if (active) this.startRename(active);
  }

  /** Everything that adds an object. @param parent The one it goes into. */
  createEntries(parent: GameObject | null): MenuEntry[] {
    return [...createMenuEntries(this.editor, parent), ...this.packageObjects(parent)];
  }

  /** What the menu of the selected objects has, without what packages add. */
  menuEntries(): MenuEntry[] {
    const active = this.editor.activeObject;
    return active ? this.objectEntries(active) : [];
  }

  /**
   * Shows the right-click menu, also for the scene view: what can be done with the selected objects,
   * or with the whole scene if there are none.
   * @param object The selected object that is meant most.
   */
  showMenu(x: number, y: number, object: GameObject | null = this.editor.activeObject): void {
    const entries = [...this.createEntries(object), { separator: true } as const];
    if (object) {
      entries.push(
        ...this.objectEntries(object),
        { separator: true },
        ...this.collapseEntries(this.editor.selection),
        ...this.packageEntries(),
      );
    } else {
      entries.push(
        {
          label: 'Paste',
          shortcut: 'Ctrl+V',
          disabled: !this.editor.hasCopiedObjects,
          action: () => this.editor.pasteObjects(null),
        },
        { separator: true },
        ...this.collapseEntries(this.editor.scene.roots),
      );
    }
    showContextMenu(x, y, entries);
  }

  /** What can be done with the selected objects. @param object The one that is meant most. */
  private objectEntries(object: GameObject): MenuEntry[] {
    const canPaste = this.editor.hasCopiedObjects;
    return [
      { label: 'Cut', shortcut: 'Ctrl+X', action: () => this.editor.cutSelection() },
      { label: 'Copy', shortcut: 'Ctrl+C', action: () => this.editor.copySelection() },
      {
        label: 'Paste',
        shortcut: 'Ctrl+V',
        disabled: !canPaste,
        action: () => this.editor.pasteObjects(object.parent, object),
      },
      {
        label: 'Paste As Child',
        disabled: !canPaste,
        action: () => {
          this.setCollapsed(object, false);
          this.editor.pasteObjects(object);
        },
      },
      { separator: true },
      { label: 'Rename', shortcut: 'F2', action: () => this.startRename(object) },
      {
        label: object.enabled ? 'Disable' : 'Enable',
        action: () => this.editor.setEnabled(this.editor.selection, !object.enabled),
      },
      {
        label: 'Duplicate',
        shortcut: 'Ctrl+D',
        action: () => this.editor.duplicateSelection(),
      },
      // It makes prefabs, which a game cannot.
      ...(this.editor.isGame
        ? []
        : [{ label: 'Duplicate Linked', action: () => duplicateLinked(this.editor) }]),
      {
        label: 'Replace With…',
        disabled: replaceableObjects(this.editor).length === 0,
        action: () => void replaceSelection(this.editor),
      },
      { label: 'Delete', shortcut: 'Del', action: () => this.editor.deleteSelection() },
      { label: 'Color', submenu: colorEntries(this.editor, object) },
      { label: 'Transform', submenu: objectActionEntries(this.editor, this.actionView()) },
      ...prefabEntries(this.editor, object, (_, root) => this.openPrefab(root)),
    ];
  }

  /** Moves through the displayed tree when the Hierarchy is the active panel. */
  handleNavigation(e: KeyboardEvent): boolean {
    if (e.defaultPrevented || isTyping(e.target) || isMenuOpen()) return false;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;

    const active = this.editor.activeObject;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const visible = [...this.rows.keys()];
        const at = active ? visible.indexOf(active) : -1;
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const from = at < 0 && step < 0 ? visible.length : at;
        const next = visible[from + step];
        if (next) this.editor.select(next);
        return true;
      }
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (!active || !this.rows.has(active)) return true;
        const collapse = e.key === 'ArrowLeft';
        const canToggle = active.children.length > 0 && this.words.length === 0;
        if (canToggle && this.collapsed.has(active.id) !== collapse) {
          this.toggleCollapsed(active);
        } else if (collapse && active.parent && this.rows.has(active.parent)) {
          this.editor.select(active.parent);
        }
        return true;
      }
      default:
        return false;
    }
  }

  /** Ids of the objects whose children are hidden. A scene that is opened starts with none. */
  get collapsedObjects(): string[] {
    return [...this.collapsed].filter((id) => this.editor.scene.findById(id));
  }

  set collapsedObjects(ids: readonly string[]) {
    this.collapsed.clear();
    for (const id of ids) this.collapsed.add(id);
    this.render();
  }

  private setCollapsed(object: GameObject, isCollapsed: boolean): void {
    if (isCollapsed === this.collapsed.has(object.id)) return;
    if (isCollapsed) this.collapsed.add(object.id);
    else this.collapsed.delete(object.id);
    this.events.emit('collapsed-changed', undefined);
  }

  /** Expands everything that these objects are inside, so that their rows show. */
  expandTo(objects: readonly GameObject[]): void {
    let changed = false;
    for (const object of objects) {
      for (let o = object.parent; o; o = o.parent) {
        if (this.collapsed.delete(o.id)) changed = true;
      }
    }
    if (!changed) return;
    this.events.emit('collapsed-changed', undefined);
    this.render(); // which also scrolls to the active object
  }

  private toggleCollapsed(object: GameObject): void {
    this.setCollapsed(object, !this.collapsed.has(object.id));
    this.render();
  }

  /** Shows or hides the children of these objects and of everything inside them. */
  private setAllCollapsed(tops: readonly GameObject[], isCollapsed: boolean): void {
    for (const object of parentsIn(tops)) {
      if (isCollapsed) this.collapsed.add(object.id);
      else this.collapsed.delete(object.id);
    }
    this.events.emit('collapsed-changed', undefined);
    this.render();
  }

  /** Expand All and Collapse All, for these objects and everything inside them. */
  private collapseEntries(tops: readonly GameObject[]): MenuEntry[] {
    // A search decides itself what shows.
    const parents = this.words.length > 0 ? [] : parentsIn(tops);
    return [
      {
        label: 'Expand All',
        disabled: !parents.some((object) => this.collapsed.has(object.id)),
        action: () => this.setAllCollapsed(tops, false),
      },
      {
        label: 'Collapse All',
        disabled: parents.every((object) => this.collapsed.has(object.id)),
        action: () => this.setAllCollapsed(tops, true),
      },
    ];
  }

  /** @param collapsed The objects whose children are hidden at first. */
  private watch(scene: Scene, collapsed: readonly string[] = []): void {
    this.unsubscribeScene();
    this.collapsed.clear();
    for (const id of collapsed) this.collapsed.add(id);
    this.unsubscribeScene = scene.events.on('change', (change) => {
      if (change.kind === 'settings-changed') return;
      if (change.kind === 'component-changed') {
        // Values don't change the tree, only which names are bold.
        if (instanceRoot(change.object)) this.markOverriddenSoon();
        return;
      }
      this.renderSoon();
    });
    this.render();
  }

  /** In prefab mode, the top row names the prefab, with a button to go back. */
  private updateSceneLabel(): void {
    const { editor } = this;
    const doc = editor.document;
    const scene = `${doc.name}${doc.dirty ? '*' : ''}${editor.isGame ? ' (playing)' : ''}`;
    if (!editor.focus) {
      this.sceneLabel.textContent = scene;
      this.sceneRow.classList.remove('in-prefab');
      this.sceneRow.replaceChildren(icon('scene'), this.sceneLabel);
      return;
    }
    const back = h('button', {
      class: 'tree-back',
      title: backTitle(editor),
      attrs: { type: 'button', 'aria-label': `Back to ${backTargetName(editor)}` },
    });
    back.appendChild(icon('back'));
    back.addEventListener('click', () => void this.prefabMode.closePrefab());
    const isVariant = (editor.prefabs.focused()?.base ?? null) !== null;
    this.sceneLabel.textContent = prefabTitle(editor);
    this.sceneRow.classList.add('in-prefab');
    this.sceneRow.replaceChildren(
      back,
      icon(isVariant ? 'prefabVariant' : 'prefab'),
      this.sceneLabel,
    );
  }

  /**
   * Renders once for all changes of an edit, before anything is painted. An edit can add hundreds of
   * objects, each with its components.
   */
  private renderSoon(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    queueMicrotask(() => {
      if (this.renderQueued) this.render();
    });
  }

  /** The rows of the objects as the scene is now, also right after a change. */
  private get rows(): ReadonlyMap<GameObject, HTMLElement> {
    if (this.renderQueued) this.render();
    return this.rowList.drawn;
  }

  /** Comparing instances with their prefabs is done once for all changes of an edit. */
  private markOverriddenSoon(): void {
    if (this.markQueued || this.editor.isGame) return;
    this.markQueued = true;
    queueMicrotask(() => {
      this.markQueued = false;
      this.markOverridden();
    });
  }

  private markOverridden(): void {
    const overridden = new Set<GameObject>();
    for (const top of this.editor.scene.roots) {
      for (const object of top.walk()) {
        if (!isInstanceRoot(object)) continue;
        const prefab = this.editor.prefabs.prefabOf(object);
        if (!prefab) continue;
        for (const changed of overriddenObjects(object, prefab)) overridden.add(changed);
      }
    }
    for (const [object, row] of this.rows) {
      row.classList.toggle('overridden', overridden.has(object));
    }
  }

  /** Shows only the objects that match the search field, and the ones they are in. */
  private applySearch(): void {
    this.words = searchWords(this.searchField.value);
    this.render();
  }

  private render(): void {
    this.renderQueued = false;
    if (this.renaming) return; // re-rendered when renaming ends
    this.updateSceneLabel();
    const items: ListItem<GameObject>[] = [];
    const isSearching = this.words.length > 0;
    const { found, shown } = searchScene(this.editor.scene.roots, this.words);
    const addRows = (objects: readonly GameObject[], depth: number): void => {
      for (const object of objects) {
        if (isSearching && !shown.has(object)) continue;
        const look = this.rowLook(object, depth, isSearching, found);
        items.push({ key: object, look, build: () => buildRow(look, !this.editor.isGame) });
        // A search shows everything it found, whatever is collapsed.
        if (object.children.length > 0 && (isSearching || !this.collapsed.has(object.id))) {
          addRows(object.children, depth + 1);
        }
      }
    };
    addRows(this.editor.scene.roots, 1);
    this.rowList.draw(items);
    if (isSearching && found.size === 0) {
      this.tree.appendChild(h('div', { class: 'tree-empty', text: 'No objects match' }));
    }
    this.updateSelection();
    this.markOverriddenSoon();
  }

  /**
   * @param isSearching Rows cannot be collapsed then, because the search decides what shows.
   * @param found What matches the search.
   */
  private rowLook(
    object: GameObject,
    depth: number,
    isSearching: boolean,
    found: ReadonlySet<GameObject>,
  ): RowLook {
    const { editor } = this;
    const prefab = instanceRoot(object) ? editor.prefabs.prefabOf(object) : undefined;
    const isRoot = isInstanceRoot(object);
    const prefabIcon = (prefab?.base ?? null) === null ? 'prefab' : 'prefabVariant';
    const hasArrow = object.children.length > 0 && !isSearching;
    return {
      id: object.id,
      name: object.name,
      depth,
      icon: isRoot ? prefabIcon : componentIcon(object),
      children: hasArrow ? (this.collapsed.has(object.id) ? 'collapsed' : 'shown') : null,
      hidden: editor.isHidden(object)
        ? 'itself'
        : editor.isHiddenInView(object)
          ? 'inherited'
          : null,
      color: rowColor(object),
      isOff: !object.enabledInHierarchy,
      prefab: instanceRoot(object) ? (prefab ? 'found' : 'missing') : null,
      opens: isRoot && prefab ? prefab.name : null,
      isContext: isSearching && !found.has(object),
    };
  }

  /** Opens the prefab of an instance, with the scene around it greyed out. */
  private openPrefab(instance: GameObject): void {
    const prefab = this.editor.prefabs.prefabOf(instance);
    if (prefab) void this.prefabMode.openPrefab(prefab, instance);
  }

  /** Hides or shows the object, and the rest of the selection if the object is part of it. */
  private toggleHidden(object: GameObject): void {
    const targets = this.editor.isSelected(object) ? this.editor.selection : [object];
    this.editor.setHidden(targets, !this.editor.isHidden(object));
  }

  private updateSelection(): void {
    if (this.renderQueued) return; // which does this too
    const active = this.editor.activeObject;
    const selection = new Set(this.editor.selection);
    for (const [object, row] of this.rows) {
      const selected = selection.has(object);
      // Setting it again would make the browser go over the styles of all rows.
      if (row.getAttribute('aria-selected') === String(selected)) continue;
      row.classList.toggle('selected', selected);
      row.setAttribute('aria-selected', String(selected));
    }
    // While dragging a box, the mouse decides what is in view.
    if (active && !this.isBoxSelecting) {
      this.rows.get(active)?.scrollIntoView({ block: 'nearest' });
    }
  }

  private objectAt(target: EventTarget | null): GameObject | null {
    const row = (target as Element | null)?.closest?.('.tree-row');
    const id = row instanceof HTMLElement ? row.dataset['id'] : undefined;
    return id ? (this.editor.scene.findById(id) ?? null) : null;
  }

  /**
   * Dragging a box selects the rows it touches. Rows fill the whole width, so it can also start
   * next to the name of a row, as in Explorer. A selected row is dragged by any part of it.
   */
  private attachBoxSelect(area: HTMLElement): void {
    let before: GameObject[] = [];
    const select = (objects: readonly GameObject[]): void => {
      this.isBoxSelecting = true;
      this.editor.setSelection(objects);
      this.isBoxSelecting = false;
    };
    attachBoxSelect({
      area,
      items: () => this.rows.values(),
      canStart: (target) => {
        if (target.closest('.tree-caret, .tree-label, .tree-eye, .tree-open, svg, input')) {
          return false;
        }
        const object = this.objectAt(target);
        return !object || !this.editor.isSelected(object);
      },
      begin: () => (before = [...this.editor.selection]),
      update: (rows, additive) => {
        const objects = rows.flatMap((row) => this.objectAt(row) ?? []);
        const kept = additive ? before.filter((object) => !objects.includes(object)) : [];
        select([...kept, ...objects]);
      },
      cancel: () => select(before),
    });
  }

  /** A component dragged from the Inspector goes to the object of the row it is dropped on. */
  private componentDropSpot({ type, sources }: DraggedComponent, under: Element) {
    const target = this.objectAt(under);
    const row = target && this.rows.get(target);
    if (!target || !row || sources.includes(target)) return null;
    if (target.hasComponent(type)) {
      const name = getComponentDefinition(type)?.displayName ?? type;
      return { refusal: `${target.name} has a ${name} component already.` };
    }
    return {
      mark: row,
      markClass: 'drop-inside',
      canCopy: true,
      drop: (copy: boolean) => this.editor.transferComponent(sources, target, type, { copy }),
    };
  }

  private attachTreeEvents(): void {
    const scroll = this.tree.parentElement ?? this.tree;
    this.attachBoxSelect(scroll);
    acceptComponentDrops(scroll, (component, under) => this.componentDropSpot(component, under));

    scroll.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.tree-open')) {
        const object = this.objectAt(e.target);
        if (object) this.openPrefab(object);
        return;
      }
      // The eye only hides: it leaves the selection as it is.
      if ((e.target as Element).closest('.tree-eye')) {
        const object = this.objectAt(e.target);
        if (object) this.toggleHidden(object);
        return;
      }
      if ((e.target as Element).closest('.tree-caret:not(.empty)')) {
        const object = this.objectAt(e.target);
        if (object) this.toggleCollapsed(object);
        return;
      }
      this.clickRow(this.objectAt(e.target), e);
    });

    scroll.addEventListener('dblclick', (e) => {
      const object = this.objectAt(e.target);
      if (!object || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.target as Element).closest('.tree-eye, .tree-open')) return;
      if ((e.target as Element).closest('.tree-label')) this.startRename(object);
      else this.editor.frameSelected();
    });

    scroll.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const object = this.objectAt(e.target);
      // Right-clicking outside the selection selects just that row, like Unity.
      if (!object) this.editor.select(null);
      else if (!this.editor.isSelected(object)) this.editor.select(object);
      this.showMenu(e.clientX, e.clientY, object);
    });

    // Drag rows to reorder or reparent, or to the Project panel to make a prefab. Meshes and
    // prefabs can be dragged in from there.
    scroll.addEventListener('dragstart', (e) => {
      const object = this.objectAt(e.target);
      if (!object || !e.dataTransfer) return;
      this.dragged = draggedObjects(this.editor, object);
      dragObject(this.editor, e.dataTransfer, object);
      e.dataTransfer.effectAllowed = 'copyMove';
    });
    scroll.addEventListener('dragend', () => {
      this.dragged = [];
      this.clearDropMarkers();
    });
    scroll.addEventListener('dragover', (e) => {
      const types = e.dataTransfer?.types ?? [];
      const isObject = types.includes(OBJECT_DRAG_TYPE) && this.dragged.length > 0;
      const isAsset = [ASSET_DRAG_TYPE, PREFAB_DRAG_TYPE, SPRITE_DRAG_TYPE].some((type) =>
        types.includes(type),
      );
      if (!isObject && !isAsset) return;
      const target = this.objectAt(e.target);
      const position = isAsset ? 'inside' : this.dropPosition(e);
      if (isObject && target && this.dragged.some((d) => d.contains(target))) return; // into itself
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = isAsset ? 'copy' : 'move';
      this.showDropMarker(target, position);
    });
    scroll.addEventListener('dragleave', (e) => {
      if (!scroll.contains(e.relatedTarget as Node | null)) this.clearDropMarkers();
    });
    scroll.addEventListener('drop', (e) => {
      e.preventDefault();
      this.clearDropMarkers();
      const target = this.objectAt(e.target);
      const asset = e.dataTransfer?.getData(ASSET_DRAG_TYPE);
      const sprite = e.dataTransfer?.getData(SPRITE_DRAG_TYPE);
      if (sprite && this.editor.library.sprites.get(sprite)) {
        this.editor.createSprite(sprite, { parent: target });
        return;
      }
      if (asset) {
        this.editor.createMesh(asset, { parent: target });
        return;
      }
      const prefab = droppedPrefab(this.editor, e.dataTransfer);
      if (prefab) {
        // In prefab mode, a prefab cannot go inside itself.
        tryPrefab(() =>
          this.editor.showInView([this.editor.prefabs.instantiate(prefab, { parent: target })]),
        );
        return;
      }
      const dragged = this.dragged;
      this.dragged = [];
      if (dragged.length === 0 || (target && dragged.some((d) => d.contains(target)))) return;
      this.moveObjects(dragged, target, this.dropPosition(e));
    });
  }

  private moveObjects(
    objects: GameObject[],
    target: GameObject | null,
    position: DropPosition,
  ): void {
    if (!target) {
      this.editor.reparent(objects, null);
    } else if (position === 'inside') {
      this.setCollapsed(target, false);
      this.editor.reparent(objects, target);
    } else {
      this.editor.reparent(objects, target.parent, { object: target, place: position });
    }
    this.editor.setSelection(objects);
  }

  /** Click: select. Ctrl/Cmd+click: toggle. Shift+click: select the range from the active row. */
  private clickRow(object: GameObject | null, e: MouseEvent): void {
    if (!object) {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) this.editor.select(null);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      this.editor.toggleSelected(object);
      return;
    }
    const anchor = this.editor.activeObject;
    if (e.shiftKey && anchor) {
      const visible = [...this.rows.keys()];
      const from = visible.indexOf(anchor);
      const to = visible.indexOf(object);
      if (from >= 0 && to >= 0) {
        const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
        // Keep the anchor active (last) so further Shift+clicks extend from it.
        this.editor.setSelection([...range.filter((o) => o !== anchor), anchor]);
        return;
      }
    }
    this.editor.select(object);
  }

  private dropPosition(e: DragEvent): DropPosition {
    const row = (e.target as Element).closest('.tree-row');
    if (!row) return 'inside';
    const rect = row.getBoundingClientRect();
    const t = (e.clientY - rect.top) / rect.height;
    return t < 0.25 ? 'before' : t > 0.75 ? 'after' : 'inside';
  }

  private showDropMarker(target: GameObject | null, position: DropPosition): void {
    this.clearDropMarkers();
    const row = target ? this.rows.get(target) : null;
    if (row) row.classList.add(`drop-${position}`);
    else this.tree.classList.add('drop-root');
  }

  private clearDropMarkers(): void {
    this.tree.classList.remove('drop-root');
    for (const row of this.rows.values()) {
      row.classList.remove('drop-before', 'drop-inside', 'drop-after');
    }
  }

  /** Expands what the object is inside, and ends a search that leaves it out. */
  private revealRow(object: GameObject): void {
    if (this.rows.has(object)) return;
    this.expandTo([object]);
    if (this.rows.has(object)) return;
    this.searchField.value = '';
    this.applySearch();
  }

  private startRename(object: GameObject): void {
    if (this.element.hidden) {
      showNotification('Stop the game to rename objects of the scene.');
      return;
    }
    this.events.emit('reveal-requested', undefined);
    this.revealRow(object);
    const row = this.rows.get(object);
    const label = row?.querySelector('.tree-label');
    if (!row || !label) return;
    this.renaming = object;
    renameInPlace(label, object.name, (name) => {
      this.renaming = null;
      this.rowList.remake(row); // the text field took the place of its label
      if (name !== null) this.editor.rename(object, name);
      this.render();
    });
  }
}

/** @param hasEye Whether the object can be hidden in the scene view. */
function buildRow(look: RowLook, hasEye: boolean): HTMLElement {
  const { children, color, prefab } = look;
  const caret = h('span', { class: `tree-caret${children ? '' : ' empty'}` });
  if (children) caret.appendChild(icon('caret'));
  if (children === 'shown') caret.classList.add('expanded');

  const row = h(
    'div',
    {
      class: 'tree-row',
      dataset: { id: look.id },
      attrs: {
        role: 'treeitem',
        draggable: 'true',
        'aria-level': String(look.depth),
        ...(children ? { 'aria-expanded': String(children === 'shown') } : {}),
      },
    },
    caret,
    icon(look.icon),
    h('span', { class: 'tree-label', text: look.name }),
    hasEye && eyeButton(look),
    look.opens !== null && openButton(look.opens),
  );
  row.style.paddingLeft = `${ROW_INSET_PX + look.depth * INDENT_PX}px`;
  if (color) {
    row.classList.add('colored');
    row.style.setProperty('--row-color', LOOK_COLORS[color]);
  }
  if (look.isOff) row.classList.add('off');
  if (prefab) row.classList.add(prefab === 'missing' ? 'prefab-missing' : 'prefab');
  if (prefab === 'missing') row.title = 'The prefab of this object is missing';
  if (look.isContext) row.classList.add('context');
  return row;
}

/**
 * The eye that hides the meshes of the object and of its children in the scene view. It shows
 * crossed out when this object was hidden, and dimmed when something it is inside was.
 */
function eyeButton({ name, hidden }: RowLook): HTMLElement {
  const isHidden = hidden === 'itself';
  const isInherited = hidden === 'inherited';
  const title = isHidden
    ? 'Show in the scene view'
    : isInherited
      ? 'Hidden in the scene view by the object it is inside'
      : 'Hide in the scene view';
  const classes = ['tree-eye', isHidden ? 'on' : '', isInherited ? 'inherited' : ''];
  const button = h('button', {
    class: classes.filter(Boolean).join(' '),
    title,
    attrs: {
      type: 'button',
      draggable: 'false',
      'aria-label': `${isHidden ? 'Show' : 'Hide'} ${name} in the scene view`,
      'aria-pressed': String(isHidden),
    },
  });
  button.appendChild(icon(hidden ? 'eyeOff' : 'eye'));
  return button;
}

/** The arrow at the end of an instance's row, that opens its prefab in prefab mode. */
function openButton(prefab: string): HTMLElement {
  const button = h('button', {
    class: 'tree-open',
    title: `Open ${prefab} in prefab mode`,
    attrs: {
      type: 'button',
      draggable: 'false',
      'aria-label': `Open ${prefab} in prefab mode`,
    },
  });
  button.appendChild(icon('caret'));
  return button;
}
