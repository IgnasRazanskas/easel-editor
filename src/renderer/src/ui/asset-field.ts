import type { SpritePiece } from '../../../shared/sprites';
import type { Editor } from '../core/editor';
import { pickProjectEntry } from './asset-picker';
import { h } from './dom';
import { droppedAssets, isAssetDrag } from './drag-types';
import { dropdown, fieldRow, sharedValue, type Field } from './fields';
import { icon } from './icons';
import { showNotification } from './notifications';
import { ENTRY_TYPES, entryType, hiddenExtension, nameOf, searchEntries } from './project-entries';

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
 * chosen in a window with the Project panel, or dragged onto it from the panel.
 * @param setPiece Given for fields that can show one frame of a sprite. The window then lists the
 *   frames too, and an image that is packed in an atlas is taken from there.
 */
export function assetField<T>(
  label: string,
  { paths, others = [NONE], canShow = false }: AssetChoices,
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string | null,
  set: (target: T, path: string | null) => void,
  setPiece?: (target: T, piece: SpritePiece) => void,
): Field {
  const { history, library } = editor;
  const pieceOf = (value: string): SpritePiece | undefined =>
    setPiece && value !== '' ? library.findPiece(value) : undefined;
  const assign = (target: T, value: string): void => {
    const piece = pieceOf(value);
    if (piece) setPiece?.(target, piece);
    else set(target, value || null);
  };
  const files = paths.map((path) => ({ value: path, label: shortPath(path) }));
  const options = [...others, ...files];
  const show = canShow
    ? h('button', {
        class: 'icon-button',
        title: 'Show in the Project panel',
        attrs: { type: 'button', 'aria-label': `Show ${label} in the Project panel` },
      })
    : null;
  const field = assetDropdown(label, options, editor, targets, (t) => get(t) ?? '', assign, {
    buttons: show ? [show] : [],
    pieces: setPiece !== undefined,
  });
  acceptAssets(field.element, (dropped) => {
    const path = dropped.find((d) => options.some(({ value }) => value === d) || pieceOf(d));
    if (path === undefined) {
      const name = nameOf(dropped[0] ?? '');
      showNotification(`${name} cannot be used as ${label}.`);
      return;
    }
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) assign(target, path);
    });
  });
  if (!show) return field;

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
  return { element: field.element, refresh };
}

/**
 * A dropdown of assets with a button that chooses one in a window with the Project panel, which
 * lists only what the dropdown offers. A value of '' stands for none.
 * @param more `buttons` come after that one. With `pieces`, the window also lists the frames of the
 *   sprites, and `set` can get the key of one.
 */
export function assetDropdown<T>(
  label: string,
  options: readonly { value: string; label: string }[],
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string,
  set: (target: T, value: string) => void,
  { buttons = [], pieces = false }: { buttons?: HTMLElement[]; pieces?: boolean } = {},
): Field {
  const { history } = editor;
  const { input, refresh } = dropdown(label, options, targets, get, set, history);
  const assign = (value: string): void => {
    if (sharedValue(targets, get) === value) return;
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, value);
    });
  };
  const pick = h('button', {
    class: 'icon-button',
    title: 'Choose in a window with the Project panel',
    attrs: { type: 'button', 'aria-label': `Choose ${label}`, 'aria-haspopup': 'dialog' },
  });
  pick.append(icon('target'));
  pick.addEventListener('click', () => {
    void chooseAsset(editor, label, options, sharedValue(targets, get), assign, pieces);
  });
  const content = h('div', { class: 'asset-input' }, input, pick, ...buttons);
  return { element: fieldRow(label, content), refresh };
}

/** Asks for one of the options of an asset dropdown in a window with the Project panel. */
async function chooseAsset(
  editor: Editor,
  label: string,
  options: readonly { value: string; label: string }[],
  current: string | undefined,
  assign: (value: string) => void,
  pieces: boolean,
): Promise<void> {
  // Entries of the Project panel have the path of their file, or the name of their mesh, as key.
  const values = new Set(options.map(({ value }) => value));
  const offered = searchEntries(editor.library, '').filter(({ key }) => values.has(key));
  const found = new Set(offered.map(entryType));
  const none = options.find(({ value }) => value === '');
  const entry = await pickProjectEntry(editor, {
    title: `Choose ${label}`,
    types: ENTRY_TYPES.map(({ type }) => type).filter((type) => found.has(type)),
    confirm: 'Choose',
    accepts: (entry) => values.has(entry.kind === 'piece' ? entry.sprite : entry.key),
    pieces,
    selected: offered.find(({ key }) => key === current),
    none: none && { label: none.label, choose: () => assign('') },
  });
  if (entry) assign(entry.key);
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
