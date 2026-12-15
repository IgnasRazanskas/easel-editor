import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { showContextMenu, type MenuEntry } from './context-menu';
import { h } from './dom';
import { OBJECT_DRAG_TYPE } from './drag-types';
import { fieldRow, MIXED, sharedValue, type Field } from './fields';
import { icon } from './icons';

/**
 * A reference to a GameObject in the scene, stored as its id. Drop an object from the Hierarchy
 * on it, or click it to pick one from a list.
 */
export function objectField<T>(
  label: string,
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string | null,
  set: (target: T, id: string | null) => void,
): Field {
  const name = h('span', { class: 'object-name' });
  const button = h(
    'button',
    {
      class: 'object-field',
      title: 'Drop an object from the Hierarchy here, or click to choose one',
      attrs: { type: 'button' },
    },
    icon('gameObject'),
    name,
  );
  const assign = (id: string | null): void => {
    editor.history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, id);
    });
  };

  button.addEventListener('click', () => {
    const rect = button.getBoundingClientRect();
    const objects: MenuEntry[] = [...editor.scene.objects()].map((object) => ({
      label: pathOf(object),
      action: () => assign(object.id),
    }));
    if (objects.length > 0) objects.unshift({ separator: true });
    showContextMenu(rect.left, rect.bottom + 2, [
      { label: 'None', action: () => assign(null) },
      ...objects,
    ]);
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

  const describe = (): string => {
    const id = sharedValue(targets, get);
    if (id === undefined) return MIXED;
    if (id === null || id === '') return 'None';
    return editor.scene.findById(id)?.name ?? 'Missing';
  };
  const refresh = (): void => {
    const text = describe();
    name.textContent = text;
    button.classList.toggle('empty', text === 'None');
    button.setAttribute('aria-label', `${label}: ${text}`);
  };
  refresh();
  return { element: fieldRow(label, button), refresh };
}

/** `Player / Head / Camera`, to tell objects with the same name apart. */
function pathOf(object: GameObject): string {
  const names: string[] = [];
  for (let o: GameObject | null = object; o; o = o.parent) names.unshift(o.name);
  return names.join(' / ');
}
