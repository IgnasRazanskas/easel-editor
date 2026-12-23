import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { OBJECT_DRAG_TYPE } from './drag-types';
import { fieldRow, MIXED, sharedValue, type Field } from './fields';
import { referenceButton } from './reference-button';
import { showSearchMenu, type SearchItem } from './search-menu';

/**
 * A reference to a GameObject in the scene, stored as its id. Drop an object from the Hierarchy
 * on it, or click it to search for one.
 */
export function objectField<T>(
  label: string,
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string | null,
  set: (target: T, id: string | null) => void,
): Field {
  const { button, show } = referenceButton(
    label,
    'Drop an object from the Hierarchy here, or click to choose one',
  );
  const assign = (id: string | null): void => {
    editor.history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, id);
    });
  };

  button.addEventListener('click', () => {
    const rect = button.getBoundingClientRect();
    const none: SearchItem = {
      label: 'None',
      folders: [],
      icon: 'circle',
      pinned: true,
      action: () => assign(null),
    };
    const objects = [...editor.scene.objects()].map((object): SearchItem => ({
      label: object.name,
      folders: [],
      detail: pathOf(object.parent),
      icon: 'gameObject',
      action: () => assign(object.id),
    }));
    showSearchMenu(rect.left, rect.bottom + 2, `Choose ${label}`, [none, ...objects]);
  });

  button.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes(OBJECT_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    button.classList.add('drop-target');
  });
  button.addEventListener('dragleave', () => button.classList.remove('drop-target'));
  button.addEventListener('drop', (e) => {
    button.classList.remove('drop-target');
    const id = e.dataTransfer?.getData(OBJECT_DRAG_TYPE);
    if (!id) return;
    e.preventDefault();
    assign(id);
  });

  const refresh = (): void => {
    const id = sharedValue(targets, get);
    if (id === undefined) show(MIXED, 'gameObject');
    else if (id === null || id === '') show('None', 'gameObject', true);
    else show(editor.scene.findById(id)?.name ?? 'Missing', 'gameObject');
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
