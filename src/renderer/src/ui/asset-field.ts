import { isImagePath } from '../../../shared/texture-settings';
import type { SpritePiece } from '../../../shared/sprites';
import type { Editor } from '../core/editor';
import { isInstanceRoot } from '../core/prefabs/overrides';
import { pickProjectEntry } from './asset-picker';
import { h } from './dom';
import { droppedAssets, droppedObject, isAssetDrag, OBJECT_DRAG_TYPE } from './drag-types';
import { fieldRow, MIXED, sharedValue, type Field } from './fields';
import { icon, type IconName } from './icons';
import { showNotification } from './notifications';
import {
  easelFile,
  ENTRY_TYPES,
  entryType,
  hiddenExtension,
  isAudioPath,
  nameOf,
  searchEntries,
} from './project-entries';
import { referenceButton } from './reference-button';
import { showSearchMenu, type SearchItem } from './search-menu';

export interface AssetChoices {
  /** The files that can be chosen, by their path. */
  paths: readonly string[];
  /** What else can be chosen, before the files. A value of '' stands for null. */
  others?: readonly { value: string; label: string }[];
  /** Adds a button that shows the chosen file in the Project panel. */
  canShow?: boolean;
  /** What to show for values that are not a file and cannot be chosen. */
  names?: Readonly<Record<string, string>>;
}

const NONE = { value: '', label: 'None' };

/** Meshes that come with the editor, which have no file. */
const BUILT_IN_PREFIX = 'builtin:';

/**
 * A file of the project, stored by its path or null for none. Drag it from the Project panel onto
 * the field, click the field to search for it, or choose it in a window with the Project panel. A
 * prefab instance can also be dragged from the Hierarchy, for the file of its prefab.
 * @param setPiece Given for fields that can show one frame of a sprite. The window then lists the
 *   frames too, and an image that is packed in an atlas is taken from there.
 */
export function assetField<T>(
  label: string,
  { paths, others = [NONE], canShow = false, names = {} }: AssetChoices,
  editor: Editor,
  targets: readonly T[],
  get: (target: T) => string | null,
  set: (target: T, path: string | null) => void,
  setPiece?: (target: T, piece: SpritePiece) => void,
): Field {
  const { history, library } = editor;
  const pieceOf = (value: string): SpritePiece | undefined =>
    setPiece && value !== '' ? library.findPiece(value) : undefined;
  const valueOf = (target: T): string => get(target) ?? '';
  const assign = (value: string): void => {
    if (sharedValue(targets, valueOf) === value) return;
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) {
        const piece = pieceOf(value);
        if (piece) setPiece?.(target, piece);
        else set(target, value || null);
      }
    });
  };
  const options = [...others, ...paths.map((path) => ({ value: path, label: shortPath(path) }))];
  const offers = (value: string): boolean =>
    options.some((o) => o.value === value) || pieceOf(value) !== undefined;

  const { button, show: showValue } = referenceButton(
    label,
    'Drop a file from the Project panel here, or click to search for one',
  );
  button.addEventListener('click', () => {
    const rect = button.getBoundingClientRect();
    const items = options.map((option) => searchItem(option, () => assign(option.value)));
    showSearchMenu(rect.left, rect.bottom + 2, `Search ${label}`, items);
  });

  const pick = h('button', {
    class: 'icon-button',
    title: 'Choose in a window with the Project panel',
    attrs: { type: 'button', 'aria-label': `Choose ${label}`, 'aria-haspopup': 'dialog' },
  });
  pick.append(icon('target'));
  pick.addEventListener('click', () => {
    const current = sharedValue(targets, valueOf);
    void chooseAsset(editor, label, options, current, assign, setPiece !== undefined);
  });

  const reveal = canShow
    ? h('button', {
        class: 'icon-button',
        title: 'Show in the Project panel',
        attrs: { type: 'button', 'aria-label': `Show ${label} in the Project panel` },
      })
    : null;
  const content = h('div', { class: 'asset-input' }, button, pick, reveal);
  const element = fieldRow(label, content);

  const drop = (dropped: readonly string[]): void => {
    const path = dropped.find((d) => d !== '' && offers(d));
    if (path !== undefined) assign(path);
    else showNotification(`${nameOf(dropped[0] ?? '')} cannot be used as ${label}.`);
  };
  acceptAssets(element, editor, drop);

  const revealable = (): string | undefined => {
    const path = sharedValue(targets, valueOf);
    return path !== undefined && paths.includes(path) ? path : undefined;
  };
  reveal?.append(icon('reveal'));
  reveal?.addEventListener('click', () => {
    const path = revealable();
    if (path !== undefined) library.events.emit('reveal-requested', path);
  });

  const refresh = (): void => {
    const value = sharedValue(targets, valueOf);
    if (reveal) reveal.disabled = revealable() === undefined;
    if (value === undefined) {
      showValue(MIXED, 'file');
      return;
    }
    const option = options.find((o) => o.value === value);
    const isFile = paths.includes(value);
    // Keep unknown references visible instead of silently showing none.
    const unknown = value === '' ? 'None' : (names[value] ?? `Missing (${value})`);
    const text = option?.label ?? unknown;
    showValue(text, value === '' ? 'circle' : iconOf(value), value === '', {
      shown: isFile ? nameOf(text) : text,
      title: isFile ? value : undefined,
    });
  };
  refresh();
  return { element, refresh };
}

function iconOf(value: string): IconName {
  if (value.startsWith(BUILT_IN_PREFIX)) return 'mesh';
  if (isImagePath(value)) return 'image';
  if (isAudioPath(value)) return 'sound';
  return easelFile(value)?.icon ?? 'file';
}

/** An option of an asset field as it is in the menu of the field: in its folder, by its name. */
function searchItem(
  { value, label }: { value: string; label: string },
  action: () => void,
): SearchItem {
  if (value.startsWith(BUILT_IN_PREFIX)) {
    return { label, folders: ['Built-in'], icon: 'mesh', action };
  }
  // What is not a file, such as None, stays on top.
  if (value === '' || !value.includes('.')) {
    return { label, folders: [], icon: 'circle', pinned: true, action };
  }
  const folders = value.split('/').slice(0, -1);
  return { label: nameOf(label), folders, icon: iconOf(value), action };
}

/** Asks for one of the options of an asset field in a window with the Project panel. */
export async function chooseAsset(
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

/**
 * Lets files be dragged onto an element from the Project panel, and prefab instances from the
 * Hierarchy, which stand for the file of their prefab.
 */
function acceptAssets(
  element: HTMLElement,
  editor: Editor,
  drop: (paths: readonly string[]) => void,
): void {
  const isObjectDrag = (data: DataTransfer | null): boolean =>
    data?.types.includes(OBJECT_DRAG_TYPE) ?? false;
  element.addEventListener('dragover', (e) => {
    if (!isAssetDrag(e.dataTransfer) && !isObjectDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    element.classList.add('drop-target');
  });
  element.addEventListener('dragleave', () => element.classList.remove('drop-target'));
  element.addEventListener('drop', (e) => {
    element.classList.remove('drop-target');
    if (isObjectDrag(e.dataTransfer)) {
      const object = droppedObject(editor, e.dataTransfer);
      if (!object) return;
      e.preventDefault();
      const prefab = isInstanceRoot(object) ? editor.prefabs.prefabOf(object) : undefined;
      drop([prefab?.path ?? object.name]);
      return;
    }
    const paths = droppedAssets(e.dataTransfer);
    if (paths.length === 0) return;
    e.preventDefault();
    drop(paths);
  });
}
