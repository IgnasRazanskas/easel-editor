import type { Editor } from '../core/editor';
import { h } from './dom';
import { droppedAssets, isAssetDrag } from './drag-types';
import { selectField, type Field } from './fields';
import { icon } from './icons';
import { showNotification } from './notifications';
import { hiddenExtension, nameOf } from './project-entries';

export interface AssetChoices {
  /** The files that can be chosen, by their path. */
  paths: readonly string[];
  /** What else can be chosen, before the files. A value of '' stands for null. */
  others?: readonly { value: string; label: string }[];
  /** Adds a button that shows the chosen file in the Project panel. */
  canShow?: boolean;
}

const NONE = { value: '', label: 'None' };

/**
 * A dropdown of files of the project, stored by their path or null for none. Files can also be
 * dragged onto it from the Project panel.
 */
export function assetField<T>(
  label: string,
  { paths, others = [NONE], canShow = false }: AssetChoices,
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string | null,
  set: (target: T, path: string | null) => void,
): Field {
  const { history, library } = editor;
  const files = paths.map((path) => ({ value: path, label: shortPath(path) }));
  const options = [...others, ...files];
  const field = selectField(
    label,
    options,
    targets,
    (t) => get(t) ?? '',
    (t, value) => set(t, value || null),
    history,
  );
  acceptAssets(field.element, (dropped) => {
    const path = dropped.find((d) => options.some(({ value }) => value === d));
    if (path === undefined) {
      const name = nameOf(dropped[0] ?? '');
      showNotification(`${name} cannot be used as ${label}.`);
      return;
    }
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, path);
    });
  });
  if (!canShow) return field;

  const show = h('button', {
    class: 'icon-button',
    title: 'Show in the Project panel',
    attrs: { type: 'button', 'aria-label': `Show ${label} in the Project panel` },
  });
  show.append(icon('reveal'));
  const shown = (): string | undefined => {
    const [path = null, ...rest] = new Set(targets.map(get));
    return path !== null && rest.length === 0 && paths.includes(path) ? path : undefined;
  };
  show.addEventListener('click', () => {
    const path = shown();
    if (path !== undefined) library.events.emit('reveal-requested', path);
  });
  const refresh = (): void => {
    field.refresh();
    show.disabled = shown() === undefined;
  };
  refresh();
  return { element: h('div', { class: 'list-item' }, field.element, show), refresh };
}

/** `models/Robot/Metal`: the path as the Project panel shows it. */
export function shortPath(path: string): string {
  return path.slice(0, path.length - hiddenExtension(path).length);
}

/** Lets files be dragged onto an element from the Project panel. */
function acceptAssets(element: HTMLElement, drop: (paths: readonly string[]) => void): void {
  element.addEventListener('dragover', (e) => {
    if (!isAssetDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    element.classList.add('drop-target');
  });
  element.addEventListener('dragleave', () => element.classList.remove('drop-target'));
  element.addEventListener('drop', (e) => {
    element.classList.remove('drop-target');
    const paths = droppedAssets(e.dataTransfer);
    if (paths.length === 0) return;
    e.preventDefault();
    drop(paths);
  });
}
