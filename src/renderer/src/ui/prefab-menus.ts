import { getComponentDefinition } from '../core/components/registry';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { labelFromName } from '../core/naming';
import {
  instanceRoot,
  isInstanceRoot,
  type ObjectOverride,
  type Override,
} from '../core/prefabs/overrides';
import { PrefabError, type Prefab } from '../core/prefabs/prefab';
import { showContextMenu, type MenuEntry } from './context-menu';
import { showNotification } from './notifications';

/** Runs something with prefabs, and tells the user if it is not possible. */
export function tryPrefab(action: () => void): void {
  try {
    action();
  } catch (error) {
    if (!(error instanceof PrefabError)) throw error;
    showNotification(error.message);
  }
}

/** Where new prefabs go when no folder was picked, below `public`. */
export const PREFAB_FOLDER = 'prefabs';

/**
 * Duplicates the selected objects as instances of a prefab. Objects that are not instances yet
 * are saved as new prefabs in {@link PREFAB_FOLDER} first, so the copy and the original stay
 * connected: a change applied to the prefab reaches both.
 */
export function duplicateLinked(editor: Editor): void {
  const { prefabs, history } = editor;
  const objects = editor.topLevelSelection();
  const inside = objects.find((o) => o.prefabLink !== null && !isInstanceRoot(o));
  if (inside) {
    showNotification(
      `${inside.name} is part of a prefab instance. Select the root of the instance or unpack it.`,
    );
    return;
  }
  tryPrefab(() =>
    history.transact('Duplicate Linked', () => {
      for (const object of objects) {
        if (!prefabs.prefabOf(object)) prefabs.create(object, PREFAB_FOLDER);
      }
      editor.duplicate(objects);
    }),
  );
}

// --- Dropping objects in the Project panel -----------------------------------------------------

export interface PrefabDrop {
  /** Objects from the Hierarchy. */
  objects: readonly GameObject[];
  /** Where to save prefabs, as a path below `public`. */
  folder: string;
  /** The prefab they were dropped on, if any. */
  onto?: Prefab;
  /** Where to show the menu. */
  x: number;
  y: number;
}

/**
 * Makes prefabs of objects that were dropped in a folder. Objects that are instances of a prefab
 * already, or were dropped on one, can mean several things; then a menu asks.
 * @param done Gets the last prefab that was created or replaced.
 */
export function dropObjects(
  editor: Editor,
  { objects, folder, onto, x, y }: PrefabDrop,
  done: (prefab: Prefab) => void,
): void {
  const { prefabs, history } = editor;
  const isInstance = (o: GameObject): boolean =>
    isInstanceRoot(o) && prefabs.prefabOf(o) !== undefined;
  const run = (label: string, action: (object: GameObject) => Prefab): void =>
    tryPrefab(() => {
      const last = history.transact(label, () => objects.map(action)).at(-1);
      if (last) done(last);
    });
  const create = (): void => run('Create Prefab', (o) => prefabs.create(o, folder));
  const createVariants = (): void =>
    run('Create Prefab Variant', (o) =>
      isInstance(o) ? prefabs.createVariant(o, folder) : prefabs.create(o, folder),
    );
  const replace = (prefab: Prefab): void =>
    run('Replace Prefab', (o) => {
      prefabs.replace(prefab, o);
      return prefab;
    });

  const only = objects.length === 1 ? objects[0] : undefined;
  const own = only && isInstance(only) ? prefabs.prefabOf(only) : undefined;
  const entries: MenuEntry[] = [];
  if (only && onto && onto !== own) {
    entries.push({
      label: `Replace ${onto.name} with ${only.name}`,
      action: () => replace(onto),
    });
  }
  if (only && own) {
    const changes = prefabs.overridesOf(only).length;
    entries.push({
      label: `Replace ${own.name}`,
      shortcut: changes === 1 ? '1 change' : `${changes || 'no'} changes`,
      disabled: changes === 0,
      action: () => replace(own),
    });
  }
  if (objects.some(isInstance)) {
    const label = own ? `Create Variant of ${own.name}` : 'Create Prefab Variants';
    entries.push({ label, action: createVariants });
  }
  if (entries.length === 0) {
    create();
    return;
  }
  entries.push(
    { label: only ? 'Create New Prefab' : 'Create New Prefabs', action: create },
    { separator: true },
    { label: 'Cancel', action: () => undefined },
  );
  showContextMenu(x, y, entries);
}

// --- Overrides ---------------------------------------------------------------------------------

/** Everything an instance overrides, to apply or revert together or one by one. */
export function overridesMenu(editor: Editor, root: GameObject): MenuEntry[] {
  const { prefabs } = editor;
  const prefab = prefabs.prefabOf(root);
  const overrides = prefabs.overridesOf(root);
  if (!prefab || overrides.length === 0) {
    return [{ label: 'No overrides', disabled: true, isNote: true, action: () => undefined }];
  }
  const entriesFor = (some: Override[], all = ''): MenuEntry[] => [
    {
      label: `Apply${all} to ${prefab.name}`,
      action: () => tryPrefab(() => prefabs.apply(root, some)),
    },
    { label: `Revert${all}`, action: () => tryPrefab(() => prefabs.revert(root, some)) },
  ];
  return [
    ...entriesFor(overrides, ' All'),
    { separator: true },
    ...overrides.map((o) => ({ label: describeOverride(o), submenu: entriesFor([o]) })),
  ];
}

/**
 * Entries to apply or revert some values of the selected objects. Applying only works for one
 * object, because several could have different values for the same prefab.
 */
export function overrideEntries(editor: Editor, overrides: readonly ObjectOverride[]): MenuEntry[] {
  const [first] = overrides;
  if (!first) return [];
  const objects = new Set(overrides.map((o) => o.object));
  const entries: MenuEntry[] = [
    {
      label: 'Revert to Prefab',
      action: () =>
        tryPrefab(() =>
          editor.history.transact('Revert to Prefab', () => {
            for (const object of objects) {
              const own = overrides.filter((o) => o.object === object);
              editor.prefabs.revert(object, own);
            }
          }),
        ),
    },
  ];
  const prefab = editor.prefabs.prefabOf(first.object);
  if (prefab && objects.size === 1) {
    entries.unshift({
      label: `Apply to ${prefab.name}`,
      action: () => tryPrefab(() => editor.prefabs.apply(first.object, [...overrides])),
    });
  }
  return entries;
}

function describeOverride(override: Override): string {
  if (override.kind === 'object-removed') return `${override.name} removed`;
  const { name } = override.object;
  switch (override.kind) {
    case 'object-added':
      return `${name} added`;
    case 'name':
      return `${name}: Name`;
    case 'enabled':
      return `${name}: Enabled`;
    case 'tags':
      return `${name}: Tags`;
    case 'static':
      return `${name}: Static`;
    case 'sceneIcon':
      return `${name}: Scene Icon`;
    case 'component-added':
      return `${name}: ${componentName(override.component)} added`;
    case 'component-removed':
      return `${name}: ${componentName(override.component)} removed`;
    case 'property': {
      const property = labelFromName(override.property.replace(/^attributes\./, ''));
      return `${name}: ${componentName(override.component)} › ${property}`;
    }
  }
}

function componentName(type: string): string {
  return getComponentDefinition(type)?.displayName ?? type;
}

// --- Instances ---------------------------------------------------------------------------------

/**
 * The "Prefab" submenu for an object that is part of an instance. Empty for other objects.
 * @param open Opens the prefab of the instance in prefab mode. Without it, the menu has no "Open
 *   Prefab".
 */
export function prefabEntries(
  editor: Editor,
  object: GameObject,
  open?: (prefab: Prefab, instance: GameObject) => void,
): MenuEntry[] {
  const root = instanceRoot(object);
  if (!root) return [];
  const { prefabs, library } = editor;
  const prefab = prefabs.prefabOf(root);
  const opening: MenuEntry[] = open
    ? [{ label: 'Open Prefab', disabled: !prefab, action: () => prefab && open(prefab, root) }]
    : [];
  return [
    { separator: true },
    {
      label: 'Prefab',
      submenu: [
        ...opening,
        {
          label: 'Show in Project',
          disabled: !prefab,
          action: () => prefab && library.prefabs.events.emit('reveal-requested', prefab),
        },
        { label: 'Select Root', disabled: root === object, action: () => editor.select(root) },
        { label: 'Overrides', submenu: overridesMenu(editor, root) },
        { separator: true },
        { label: 'Unpack', action: () => prefabs.unpack(root) },
        { label: 'Unpack Completely', action: () => prefabs.unpack(root, true) },
      ],
    },
  ];
}
