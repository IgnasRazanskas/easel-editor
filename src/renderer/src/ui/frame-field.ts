import { frameRef } from '../../../shared/sprites';
import type { Editor } from '../core/editor';
import { h } from './dom';
import { selectField, type Field } from './fields';

/**
 * A dropdown of the frames of the sprites that the targets use. It is rebuilt when a different
 * sprite is assigned, including on undo.
 * @param pathOf The sprite of a target, or null if it has none.
 * @param get The index of its frame, or the name.
 */
export function frameField<T>(
  label: string,
  editor: Editor,
  targets: readonly T[],
  pathOf: (target: T) => string | null,
  get: (target: T) => number | string,
  set: (target: T, frame: number | string) => void,
): Field {
  const { sprites } = editor.library;
  const element = h('div');
  let field: Field;
  let previous: string | undefined;
  const framesOf = (target: T) => sprites.get(pathOf(target))?.frames ?? [];
  const refresh = (): void => {
    const paths = targets.map(pathOf);
    const key = JSON.stringify(paths);
    if (key !== previous) {
      previous = key;
      const lists = targets.map(framesOf);
      const count = Math.min(...lists.map((list) => list.length));
      const same = new Set(paths).size === 1;
      const choices = Array.from({ length: count }, (_, i) => ({
        value: String(i),
        label: same ? i + ' · ' + lists[0]![i]!.name : String(i),
      }));
      field = selectField(
        label,
        choices,
        targets,
        (target) => {
          const frame = get(target);
          if (typeof frame === 'number') return String(frame);
          const index = framesOf(target).findIndex(({ name }) => name === frame);
          return index === -1 ? JSON.stringify(frame) : String(index);
        },
        (target, value) => {
          const index = Number(value);
          set(target, frameRef(framesOf(target)[index], index));
        },
        editor.history,
      );
      element.replaceChildren(field.element);
    }
    field.refresh();
  };
  refresh();
  return { element, refresh };
}
