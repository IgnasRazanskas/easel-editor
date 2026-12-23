import { PREFAB_FILE_EXTENSION } from '../../../shared/project';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { droppedAssets, isAssetDrag, OBJECT_DRAG_TYPE } from './drag-types';
import { fieldRow, MIXED, sharedValue, type Field } from './fields';
import { showNotification } from './notifications';
import { nameOf } from './project-entries';
import { referenceButton } from './reference-button';
import { showSearchMenu, showTabbedSearchMenu, type SearchItem } from './search-menu';

export interface ObjectFieldOptions {
  /** The field can also hold a prefab, stored as its path below `public`. */
  prefabs?: boolean;
}

/**
 * A reference to a GameObject in the scene, stored as its id. Drop an object from the Hierarchy
 * on it, or click it to search for one. With prefabs, the menu has a tab for the objects of the
 * scene, as the tree of the Hierarchy, and one for the prefabs among the assets.
 */
export function objectField<T>(
  label: string,
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string | null,
  set: (target: T, id: string | null) => void,
  { prefabs = false }: ObjectFieldOptions = {},
): Field {
  const { button, show } = referenceButton(
    label,
    prefabs
      ? 'Drop an object from the Hierarchy or a prefab from the Project panel here, or click to choose one'
      : 'Drop an object from the Hierarchy here, or click to choose one',
  );
  const assign = (id: string | null): void => {
    editor.history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, id);
    });
  };
  const isPrefab = (value: string): boolean =>
    prefabs && value.endsWith(`.${PREFAB_FILE_EXTENSION}`);
  const findPrefab = (path: string) => editor.library.prefabs.all.find((p) => p.path === path);

  button.addEventListener('click', () => {
    const rect = button.getBoundingClientRect();
    const [x, y] = [rect.left, rect.bottom + 2];
    const none: SearchItem = {
      label: 'None',
      folders: [],
      icon: 'circle',
      pinned: true,
      action: () => assign(null),
    };
    const objectItem = (object: GameObject): SearchItem => ({
      label: object.name,
      folders: [],
      detail: pathOf(object.parent),
      icon: 'gameObject',
      action: () => assign(object.id),
    });
    if (!prefabs) {
      const all = [...editor.scene.objects()].map(objectItem);
      showSearchMenu(x, y, `Choose ${label}`, [none, ...all]);
      return;
    }
    const treeItem = (object: GameObject): SearchItem => ({
      ...objectItem(object),
      ...(object.children.length > 0 ? { children: object.children.map(treeItem) } : {}),
    });
    const objects = editor.scene.roots.map(treeItem);
    const assets = editor.library.prefabs.all.map(({ name, path }): SearchItem => ({
      label: name,
      folders: path.split('/').slice(0, -1),
      icon: 'prefab',
      action: () => assign(path),
    }));
    const value = sharedValue(targets, get);
    showTabbedSearchMenu(
      x,
      y,
      `Choose ${label}`,
      [
        {
          label: 'Scene',
          items: [none, ...objects],
          empty: 'No objects in the scene',
          ordered: true,
        },
        { label: 'Assets', items: [none, ...assets], empty: 'No prefabs in the project' },
      ],
      value && isPrefab(value) ? 1 : 0,
    );
  });

  button.addEventListener('dragover', (e) => {
    const data = e.dataTransfer;
    const isObject = data?.types.includes(OBJECT_DRAG_TYPE) ?? false;
    if (!data || !(isObject || (prefabs && isAssetDrag(data)))) return;
    e.preventDefault();
    data.dropEffect = isObject ? 'move' : 'copy';
    button.classList.add('drop-target');
  });
  button.addEventListener('dragleave', () => button.classList.remove('drop-target'));
  button.addEventListener('drop', (e) => {
    button.classList.remove('drop-target');
    const id = e.dataTransfer?.getData(OBJECT_DRAG_TYPE);
    if (id) {
      e.preventDefault();
      assign(id);
      return;
    }
    const dropped = prefabs ? droppedAssets(e.dataTransfer) : [];
    if (dropped.length === 0) return;
    e.preventDefault();
    const prefab = dropped.find((path) => findPrefab(path));
    if (prefab !== undefined) assign(prefab);
    else showNotification(`${nameOf(dropped[0]!)} cannot be used as ${label}.`);
  });

  const refresh = (): void => {
    const id = sharedValue(targets, get);
    if (id === undefined) show(MIXED, 'gameObject');
    else if (id === null || id === '') show('None', 'gameObject', true);
    else if (isPrefab(id)) {
      const prefab = findPrefab(id);
      show(prefab?.name ?? `Missing (${id})`, 'prefab', false, { title: id });
    } else show(editor.scene.findById(id)?.name ?? 'Missing', 'gameObject');
  };
  refresh();
  return { element: fieldRow(label, button), refresh };
}

/** `Player / Head`, to tell objects with the same name apart. Empty for the top of the scene. */
function pathOf(object: GameObject | null): string {
  const names: string[] = [];
  for (let o = object; o; o = o.parent) names.unshift(o.name);
  return names.join(' / ');
}
