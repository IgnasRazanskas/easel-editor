import { Emitter } from './events';
import { GameObject } from './game-object';
import type { Scene, SceneChange } from './scene';

/** A change to something outside the scene, such as a material, that belongs to an undo step. */
export interface ExternalChange {
  kind: 'external';
  undo: () => void;
  redo: () => void;
}

/** One undo step: every change made by one user action, plus the selection around it. */
export interface Transaction {
  readonly id: number;
  readonly label: string;
  readonly changes: readonly (SceneChange | ExternalChange)[];
  readonly selectionBefore: readonly GameObject[];
  readonly selectionAfter: readonly GameObject[];
}

export interface HistoryEvents {
  /** The undo or redo stack changed. */
  changed: void;
  /** A step with changes of the scene is about to end. What listeners change now is a part of it. */
  ending: void;
}

export interface SelectionAccess {
  get(): readonly GameObject[];
  set(objects: readonly GameObject[]): void;
}

const DEFAULT_LIMIT = 500;

/**
 * Undo/redo for a scene.
 *
 * It does not need to know about individual features: it records the {@link SceneChange}s the
 * scene emits, and every change carries its old and new state. Any component property set
 * through `Component.setProperties` is therefore undoable automatically.
 *
 * Changes are grouped into transactions. Wrap a user action in {@link transact}, or call
 * {@link begin}/{@link end} around a continuous edit such as a gizmo drag. Changes made
 * outside any transaction are grouped until the current task finishes, so nothing is lost.
 */
export class History {
  readonly events = new Emitter<HistoryEvents>();

  private readonly undoStack: Transaction[] = [];
  private readonly redoStack: Transaction[] = [];
  private open: {
    label: string;
    changes: (SceneChange | ExternalChange)[];
    selectionBefore: GameObject[];
    depth: number;
    implicit: boolean;
  } | null = null;
  private applying = false;
  private nextId = 1;
  /** The marker of the scene before the first step that can still be undone. */
  private firstMarker = 0;
  private scene: Scene | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly selection: SelectionAccess,
    private readonly limit = DEFAULT_LIMIT,
  ) {}

  /** Starts recording a scene. Clears all history. */
  attach(scene: Scene): void {
    this.unsubscribe?.();
    this.scene = scene;
    this.open = null;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.firstMarker = 0;
    this.unsubscribe = scene.events.on('change', (change) => this.record(change));
    this.events.emit('changed', undefined);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0 || this.hasPendingChanges;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0 && !this.hasPendingChanges;
  }

  get undoLabel(): string | null {
    if (this.hasPendingChanges) return this.open?.label ?? null;
    return this.undoStack.at(-1)?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoStack.at(-1)?.label ?? null;
  }

  /** True while a transaction is open and has recorded something. */
  get hasPendingChanges(): boolean {
    return (this.open?.changes.length ?? 0) > 0;
  }

  /** Like {@link hasPendingChanges}, but only for changes of the scene itself. */
  get hasPendingSceneChanges(): boolean {
    return this.open !== null && hasSceneChange(this.open);
  }

  /** True during an edit that takes time, such as while a gizmo is dragged. */
  get isInEdit(): boolean {
    return this.open !== null && !this.open.implicit;
  }

  /**
   * Identifies the current state of the scene: equal markers mean equal content. Used to tell
   * whether the scene still matches what was saved, even after undoing and redoing. Steps that
   * only changed something outside the scene, such as a material, do not count.
   */
  get marker(): number {
    return this.undoStack.findLast(hasSceneChange)?.id ?? this.firstMarker;
  }

  /** Opens a transaction. Calls nest; changes are committed when the outermost one ends. */
  begin(label: string): void {
    if (this.open && !this.open.implicit) {
      this.open.depth += 1;
      return;
    }
    if (this.open?.implicit) this.commit();
    this.open = {
      label,
      changes: [],
      selectionBefore: [...this.selection.get()],
      depth: 1,
      implicit: false,
    };
  }

  end(): void {
    if (!this.open || this.open.implicit) return;
    this.open.depth -= 1;
    if (this.open.depth === 0) this.commit();
  }

  /** Takes back everything since the outermost {@link begin}, which redo does not bring back. */
  cancel(): void {
    if (!this.open || this.open.implicit) return;
    this.rewind(0, this.open.selectionBefore);
    this.open = null;
  }

  /**
   * Runs `fn` like {@link transact}. If it throws, everything it changed is taken back, also when it
   * is only a part of a step.
   */
  attempt<T>(label: string, fn: () => T): T {
    this.begin(label);
    const start = this.open!.changes.length;
    const selection = [...this.selection.get()];
    try {
      return fn();
    } catch (error) {
      this.rewind(start, selection);
      throw error;
    } finally {
      this.end();
    }
  }

  /** Runs `fn` as one undo step. */
  transact<T>(label: string, fn: () => T): T {
    this.begin(label);
    try {
      return fn();
    } finally {
      this.end();
    }
  }

  /**
   * Adds a change that was just made outside the scene to the current undo step. Changes the
   * scene goes through as a result are recorded as usual, so do not repeat them here.
   */
  recordExternal(undo: () => void, redo: () => void): void {
    this.record({ kind: 'external', undo, redo });
  }

  /**
   * Runs `fn` without recording what it changes, so undo leaves that as it is. For changes that
   * come from elsewhere, such as a prefab that was saved in prefab mode.
   */
  untracked<T>(fn: () => T): T {
    const wasApplying = this.applying;
    this.applying = true;
    try {
      return fn();
    } finally {
      this.applying = wasApplying;
    }
  }

  /** Commits an open implicit transaction (changes made outside any `transact`). */
  flush(): void {
    if (this.open?.implicit) this.commit();
  }

  undo(): boolean {
    this.closeAll();
    const transaction = this.undoStack.pop();
    if (!transaction || !this.scene) return false;
    this.replay(() => {
      for (let i = transaction.changes.length - 1; i >= 0; i--) {
        revert(transaction.changes[i]!, this.scene!);
      }
    });
    this.redoStack.push(transaction);
    this.restoreSelection(transaction, transaction.selectionBefore);
    this.events.emit('changed', undefined);
    return true;
  }

  redo(): boolean {
    this.closeAll();
    const transaction = this.redoStack.pop();
    if (!transaction || !this.scene) return false;
    this.replay(() => {
      for (const change of transaction.changes) reapply(change, this.scene!);
    });
    this.undoStack.push(transaction);
    this.restoreSelection(transaction, transaction.selectionAfter);
    this.events.emit('changed', undefined);
    return true;
  }

  /**
   * Forgets every undo and redo step. The scene and its {@link marker} stay as they are, and an
   * edit that is going on still becomes a step when it ends.
   */
  clear(): void {
    this.flush();
    this.firstMarker = this.marker;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.events.emit('changed', undefined);
  }

  /**
   * Forgets the steps with objects that something else than an edit took out of the scene, because these
   * steps cannot be undone anymore. The {@link marker} can become another one.
   */
  forget(gone: ReadonlySet<GameObject>): void {
    const isAbout = ({ changes }: Pick<Transaction, 'changes'>): boolean =>
      changes.some((change) =>
        Object.values(change).some((value) => value instanceof GameObject && gone.has(value)),
      );
    const isKept = (step: Transaction): boolean => !isAbout(step);
    const count = this.undoStack.length + this.redoStack.length;
    this.undoStack.splice(0, Infinity, ...this.undoStack.filter(isKept));
    this.redoStack.splice(0, Infinity, ...this.redoStack.filter(isKept));
    if (this.undoStack.length + this.redoStack.length < count)
      this.events.emit('changed', undefined);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private record(change: SceneChange | ExternalChange): void {
    if (this.applying) return;
    if (!this.open) {
      this.open = {
        label: describe(change),
        changes: [],
        selectionBefore: [...this.selection.get()],
        depth: 1,
        implicit: true,
      };
      queueMicrotask(() => this.flush());
    }
    this.open.changes.push(change);
    if (this.open.changes.length === 1) this.events.emit('changed', undefined);
  }

  /** Takes back the changes of the open transaction, except for this many at its start. */
  private rewind(start: number, selection: readonly GameObject[]): void {
    const { scene } = this;
    const changes = this.open?.changes.splice(start).toReversed() ?? [];
    if (changes.length === 0 || !scene) return;
    this.replay(() => {
      for (const change of changes) revert(change, scene);
    });
    this.selection.set(selection.filter((o) => o.scene === scene));
    this.events.emit('changed', undefined);
  }

  /** Ends any open transaction, however deeply nested, so undo acts on a complete step. */
  private closeAll(): void {
    if (this.open) this.commit();
  }

  private commit(): void {
    if (this.hasPendingSceneChanges) this.events.emit('ending', undefined);
    const open = this.open;
    this.open = null;
    if (!open || open.changes.length === 0) return;
    this.undoStack.push({
      id: this.nextId++,
      label: open.label,
      changes: open.changes,
      selectionBefore: open.selectionBefore,
      selectionAfter: [...this.selection.get()],
    });
    if (this.undoStack.length > this.limit) {
      const dropped = this.undoStack.shift();
      if (dropped && hasSceneChange(dropped)) this.firstMarker = dropped.id;
    }
    this.redoStack.length = 0;
    this.events.emit('changed', undefined);
  }

  private replay(fn: () => void): void {
    this.applying = true;
    try {
      fn();
    } finally {
      this.applying = false;
    }
  }

  /** Undoing a change to a file, such as a material, leaves what is selected alone. */
  private restoreSelection(transaction: Transaction, objects: readonly GameObject[]): void {
    if (!hasSceneChange(transaction)) return;
    this.selection.set(objects.filter((o) => o.scene === this.scene));
  }
}

function hasSceneChange({ changes }: Pick<Transaction, 'changes'>): boolean {
  return changes.some((change) => change.kind !== 'external');
}

function revert(change: SceneChange | ExternalChange, scene: Scene): void {
  switch (change.kind) {
    case 'external':
      change.undo();
      break;
    case 'settings-changed':
      scene.setSettings(change.oldValue);
      break;
    case 'prefab-link-changed':
      change.object.setPrefabLink(change.oldLink);
      break;
    case 'object-added':
      scene.remove(change.object);
      break;
    case 'object-removed':
      scene.add(change.object, change.parent, change.index);
      break;
    case 'object-moved':
      scene.move(change.object, change.oldParent, change.oldIndex);
      break;
    case 'object-renamed':
      change.object.setName(change.oldName);
      break;
    case 'object-enabled-changed':
      change.object.setEnabled(change.oldValue);
      break;
    case 'object-tags-changed':
      change.object.setTags(change.oldTags);
      break;
    case 'object-static-changed':
      change.object.setStatic(change.oldValue);
      break;
    case 'scene-icon-changed':
      change.object.setSceneIcon(change.oldIcon);
      break;
    case 'hierarchy-color-changed':
      change.object.setHierarchyColor(change.oldColor);
      break;
    case 'component-added':
      change.object.removeComponent(change.component);
      break;
    case 'component-removed':
      change.object.addComponent(change.component, change.index);
      break;
    case 'component-moved':
      change.object.moveComponent(change.component, change.oldIndex);
      break;
    case 'component-changed':
      change.component.applyValues(
        Object.fromEntries(change.changes.map((c) => [c.property, c.oldValue])),
      );
      break;
  }
}

function reapply(change: SceneChange | ExternalChange, scene: Scene): void {
  switch (change.kind) {
    case 'external':
      change.redo();
      break;
    case 'settings-changed':
      scene.setSettings(change.newValue);
      break;
    case 'prefab-link-changed':
      change.object.setPrefabLink(change.newLink);
      break;
    case 'object-added':
      scene.add(change.object, change.parent, change.index);
      break;
    case 'object-removed':
      scene.remove(change.object);
      break;
    case 'object-moved':
      scene.move(change.object, change.newParent, change.newIndex);
      break;
    case 'object-renamed':
      change.object.setName(change.newName);
      break;
    case 'object-enabled-changed':
      change.object.setEnabled(change.newValue);
      break;
    case 'object-tags-changed':
      change.object.setTags(change.newTags);
      break;
    case 'object-static-changed':
      change.object.setStatic(change.newValue);
      break;
    case 'scene-icon-changed':
      change.object.setSceneIcon(change.newIcon);
      break;
    case 'hierarchy-color-changed':
      change.object.setHierarchyColor(change.newColor);
      break;
    case 'component-added':
      change.object.addComponent(change.component, change.index);
      break;
    case 'component-removed':
      change.object.removeComponent(change.component);
      break;
    case 'component-moved':
      change.object.moveComponent(change.component, change.newIndex);
      break;
    case 'component-changed':
      change.component.applyValues(
        Object.fromEntries(change.changes.map((c) => [c.property, c.newValue])),
      );
      break;
  }
}

function describe(change: SceneChange | ExternalChange): string {
  switch (change.kind) {
    case 'external':
    case 'prefab-link-changed':
      return 'Edit Prefab';
    case 'settings-changed':
      return 'Scene Settings';
    case 'object-added':
      return `Create ${change.object.name}`;
    case 'object-removed':
      return `Delete ${change.object.name}`;
    case 'object-moved':
      return 'Reparent';
    case 'object-renamed':
      return 'Rename';
    case 'object-enabled-changed':
      return change.newValue ? 'Enable' : 'Disable';
    case 'object-tags-changed':
      return 'Edit Tags';
    case 'object-static-changed':
      return 'Edit Static';
    case 'scene-icon-changed':
      return 'Scene Icon';
    case 'hierarchy-color-changed':
      return 'Hierarchy Color';
    case 'component-added':
      return 'Add Component';
    case 'component-removed':
      return 'Remove Component';
    case 'component-moved':
      return 'Move Component';
    case 'component-changed':
      return `Modify ${change.changes.map((c) => c.property).join(', ')}`;
  }
}
