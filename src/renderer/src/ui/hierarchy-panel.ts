import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Scene } from '../core/scene';
import { ASSET_DRAG_TYPE } from './drag-types';
import { showContextMenu, type MenuEntry } from './context-menu';
import { createMenuEntries } from './create-menu';
import { h } from './dom';
import { icon } from './icons';

const OBJECT_DRAG_TYPE = 'application/x-easel-gameobject';
const INDENT_PX = 14;

type DropPosition = 'before' | 'inside' | 'after';

/** Tree of the scene's GameObjects: select, rename, reorder and reparent them. */
export class HierarchyPanel {
  readonly element: HTMLElement;
  private readonly tree: HTMLElement;
  private readonly sceneLabel: HTMLElement;
  private readonly collapsed = new Set<string>();
  private readonly rows = new Map<GameObject, HTMLElement>();
  private unsubscribeScene: () => void = () => undefined;
  private dragged: GameObject | null = null;
  private renaming: GameObject | null = null;

  constructor(private readonly editor: Editor) {
    const addButton = h('button', {
      class: 'icon-button',
      title: 'Create',
      attrs: { type: 'button' },
    });
    addButton.append(icon('plus'), h('span', { class: 'caret-down', text: '▾' }));
    addButton.addEventListener('click', () => {
      const rect = addButton.getBoundingClientRect();
      showContextMenu(rect.left, rect.bottom + 2, createMenuEntries(editor, null));
    });

    this.sceneLabel = h('span', { class: 'tree-label' });
    this.tree = h('div', { class: 'tree', attrs: { role: 'tree', 'aria-label': 'Hierarchy' } });
    this.element = h(
      'div',
      { class: 'hierarchy' },
      h('div', { class: 'panel-toolbar' }, addButton),
      h(
        'div',
        { class: 'tree-scroll' },
        h('div', { class: 'tree-row scene-row' }, icon('scene'), this.sceneLabel),
        this.tree,
      ),
    );

    this.attachTreeEvents();
    editor.events.on('scene-replaced', (scene) => this.watch(scene));
    editor.events.on('selection-changed', () => this.updateSelection());
    editor.events.on('document-changed', () => this.updateSceneLabel());
    this.watch(editor.scene);
  }

  /** Starts inline renaming of the selected object (F2). */
  renameSelected(): void {
    const selected = this.editor.selection;
    if (selected) this.startRename(selected);
  }

  private watch(scene: Scene): void {
    this.unsubscribeScene();
    this.collapsed.clear();
    this.unsubscribeScene = scene.events.on('change', (change) => {
      if (change.kind === 'component-changed') return;
      this.render();
    });
    this.render();
  }

  private updateSceneLabel(): void {
    const doc = this.editor.document;
    this.sceneLabel.textContent = `${doc.name}${doc.dirty ? '*' : ''}`;
  }

  private render(): void {
    if (this.renaming) return; // re-rendered when renaming ends
    this.updateSceneLabel();
    this.rows.clear();
    const fragment = document.createDocumentFragment();
    const addRows = (objects: readonly GameObject[], depth: number): void => {
      for (const object of objects) {
        fragment.appendChild(this.buildRow(object, depth));
        if (object.children.length > 0 && !this.collapsed.has(object.id)) {
          addRows(object.children, depth + 1);
        }
      }
    };
    addRows(this.editor.scene.roots, 1);
    this.tree.replaceChildren(fragment);
    this.updateSelection();
  }

  private buildRow(object: GameObject, depth: number): HTMLElement {
    const hasChildren = object.children.length > 0;
    const expanded = hasChildren && !this.collapsed.has(object.id);
    const caret = h('span', { class: `tree-caret${hasChildren ? '' : ' empty'}` });
    if (hasChildren) caret.appendChild(icon('caret'));
    if (expanded) caret.classList.add('expanded');

    const row = h(
      'div',
      {
        class: 'tree-row',
        dataset: { id: object.id },
        attrs: {
          role: 'treeitem',
          draggable: 'true',
          'aria-level': String(depth),
          ...(hasChildren ? { 'aria-expanded': String(expanded) } : {}),
        },
      },
      caret,
      icon('gameObject'),
      h('span', { class: 'tree-label', text: object.name }),
    );
    row.style.paddingLeft = `${depth * INDENT_PX}px`;
    this.rows.set(object, row);
    return row;
  }

  private updateSelection(): void {
    for (const [object, row] of this.rows) {
      const selected = object === this.editor.selection;
      row.classList.toggle('selected', selected);
      row.setAttribute('aria-selected', String(selected));
      if (selected) row.scrollIntoView({ block: 'nearest' });
    }
  }

  private objectAt(target: EventTarget | null): GameObject | null {
    const row = (target as Element | null)?.closest?.('.tree-row');
    const id = row instanceof HTMLElement ? row.dataset['id'] : undefined;
    return id ? (this.editor.scene.findById(id) ?? null) : null;
  }

  private attachTreeEvents(): void {
    const scroll = this.tree.parentElement ?? this.tree;

    scroll.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.tree-caret:not(.empty)')) {
        const object = this.objectAt(e.target);
        if (!object) return;
        if (this.collapsed.has(object.id)) this.collapsed.delete(object.id);
        else this.collapsed.add(object.id);
        this.render();
        return;
      }
      this.editor.select(this.objectAt(e.target));
    });

    scroll.addEventListener('dblclick', (e) => {
      const object = this.objectAt(e.target);
      if (object && (e.target as Element).closest('.tree-label')) this.startRename(object);
      else if (object) this.editor.frameSelected();
    });

    scroll.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const object = this.objectAt(e.target);
      this.editor.select(object);
      const entries: MenuEntry[] = [...createMenuEntries(this.editor, object)];
      if (object) {
        entries.push(
          { separator: true },
          { label: 'Rename', shortcut: 'F2', action: () => this.startRename(object) },
          { label: 'Duplicate', shortcut: 'Ctrl+D', action: () => this.editor.duplicate(object) },
          { label: 'Delete', shortcut: 'Del', action: () => this.editor.delete(object) },
        );
      }
      showContextMenu(e.clientX, e.clientY, entries);
    });

    // Drag rows to reorder or reparent; drag assets in from the Project panel.
    scroll.addEventListener('dragstart', (e) => {
      const object = this.objectAt(e.target);
      if (!object || !e.dataTransfer) return;
      this.dragged = object;
      e.dataTransfer.setData(OBJECT_DRAG_TYPE, object.id);
      e.dataTransfer.effectAllowed = 'move';
    });
    scroll.addEventListener('dragend', () => {
      this.dragged = null;
      this.clearDropMarkers();
    });
    scroll.addEventListener('dragover', (e) => {
      const types = e.dataTransfer?.types ?? [];
      const isObject = types.includes(OBJECT_DRAG_TYPE) && this.dragged;
      const isAsset = types.includes(ASSET_DRAG_TYPE);
      if (!isObject && !isAsset) return;
      const target = this.objectAt(e.target);
      const position = isAsset ? 'inside' : this.dropPosition(e);
      if (isObject && target && this.dragged?.contains(target)) return; // cannot drop into itself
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
      if (asset) {
        this.editor.createMesh(asset, { parent: target });
        return;
      }
      const dragged = this.dragged;
      this.dragged = null;
      if (!dragged || (target && dragged.contains(target))) return;
      this.moveObject(dragged, target, this.dropPosition(e));
    });
  }

  private moveObject(object: GameObject, target: GameObject | null, position: DropPosition): void {
    const scene = this.editor.scene;
    if (!target) {
      scene.setParent(object, null);
    } else if (position === 'inside') {
      scene.setParent(object, target);
      this.collapsed.delete(target.id);
    } else {
      const index = scene.siblingIndex(target) + (position === 'after' ? 1 : 0);
      scene.setParent(object, target.parent, { index });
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

  private startRename(object: GameObject): void {
    const row = this.rows.get(object);
    const label = row?.querySelector('.tree-label');
    if (!row || !label) return;
    this.renaming = object;
    const input = h('input', {
      class: 'tree-rename',
      attrs: { type: 'text', spellcheck: 'false' },
    });
    input.value = object.name;
    label.replaceWith(input);
    input.focus();
    input.select();

    let done = false;
    const finish = (commit: boolean): void => {
      if (done) return;
      done = true;
      this.renaming = null;
      if (commit) this.editor.rename(object, input.value);
      this.render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('dblclick', (e) => e.stopPropagation());
  }
}
