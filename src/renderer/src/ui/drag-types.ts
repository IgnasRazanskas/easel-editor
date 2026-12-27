import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Prefab } from '../core/prefabs/prefab';

/** Drag-and-drop data type for meshes dragged from the Project panel. Value: asset ref. */
export const ASSET_DRAG_TYPE = 'application/x-easel-asset';

/** Path of the sprite grabbed in Project. */
export const SPRITE_DRAG_TYPE = 'application/x-easel-sprite';

/** Path of the material grabbed in Project, even when several files are selected. */
export const MATERIAL_DRAG_TYPE = 'application/x-easel-material';

/** Data type for prefabs dragged from the Project panel. Value: the prefab's id. */
export const PREFAB_DRAG_TYPE = 'application/x-easel-prefab';

/** Data type for files and folders dragged within the Project panel. Value: their paths, as JSON. */
export const FILE_DRAG_TYPE = 'application/x-easel-files';

/** Data type for GameObjects dragged from the Hierarchy. Value: the object's id. */
export const OBJECT_DRAG_TYPE = 'application/x-easel-gameobject';

/** Along with {@link OBJECT_DRAG_TYPE}: the object is one of the game that runs in the editor. */
const GAME_DRAG_TYPE = 'application/x-easel-game';

/** Data type for scripts dragged from the Project panel. Value: the names in a file, as JSON. */
export const SCRIPT_DRAG_TYPE = 'application/x-easel-scripts';

/** Data type for the scripts and groups dragged in the load order of Game Settings. */
export const SCRIPT_ORDER_DRAG_TYPE = 'application/x-easel-script-order';

/** What browsers call files and folders that are dragged in from the desktop. */
export const DESKTOP_DRAG_TYPE = 'Files';

/**
 * Keeps files from the desktop from doing anything where nothing takes them. The browser would
 * open them in place of the editor.
 */
export function ignoreStrayFiles(target: Window): void {
  const ignore = (e: DragEvent): void => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes(DESKTOP_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  };
  target.addEventListener('dragover', ignore);
  target.addEventListener('drop', ignore);
}

/** A 1×1 transparent GIF. */
const EMPTY_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * Hides the faded copy of the dragged row or tile that browsers draw at the cursor. The highlight
 * where it would drop shows what a drag does.
 */
export function hideDragImages(target: Window): void {
  const image = new Image(1, 1);
  image.src = EMPTY_IMAGE;
  target.addEventListener(
    'dragstart',
    (e) => {
      e.dataTransfer?.setDragImage(image, 0, 0);
    },
    { capture: true },
  );
}

/** The names of the scripts in a drop, none if something else was dropped. */
export function droppedScripts(data: DataTransfer | null): string[] {
  return parseList(data?.getData(SCRIPT_DRAG_TYPE));
}

/** Whether files or built-in meshes are dragged. Which ones is only known when they are dropped. */
export function isAssetDrag(data: DataTransfer | null): boolean {
  return [ASSET_DRAG_TYPE, FILE_DRAG_TYPE].some((type) => data?.types.includes(type));
}

/** The files in a drop by their paths, or the built-in mesh. None if it was something else. */
export function droppedAssets(data: DataTransfer | null): string[] {
  const files = parseList(data?.getData(FILE_DRAG_TYPE));
  const mesh = data?.getData(ASSET_DRAG_TYPE);
  return files.length === 0 && mesh ? [mesh] : files;
}

function parseList(text: string | undefined): string[] {
  if (!text) return [];
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** The prefab in a drop, or undefined if something else was dropped. */
export function droppedPrefab(editor: Editor, data: DataTransfer | null): Prefab | undefined {
  const id = data?.getData(PREFAB_DRAG_TYPE);
  return id ? editor.library.prefabs.find(id) : undefined;
}

/** Fills in the data for dragging an object. */
export function dragObject(editor: Editor, data: DataTransfer, object: GameObject): void {
  data.setData(OBJECT_DRAG_TYPE, object.id);
  if (editor.isGame) data.setData(GAME_DRAG_TYPE, '');
}

/**
 * The object in a drop, or undefined if it is none of this editor. Those of a running game have the same
 * ids as those of the open scene.
 */
export function droppedObject(editor: Editor, data: DataTransfer | null): GameObject | undefined {
  const id = data?.getData(OBJECT_DRAG_TYPE);
  if (!id || editor.isGame !== data!.types.includes(GAME_DRAG_TYPE)) return undefined;
  return editor.scene.findById(id);
}

/** What dragging an object takes along: the whole selection, if the object is part of that. */
export function draggedObjects(editor: Editor, object: GameObject): GameObject[] {
  return editor.isSelected(object) ? editor.topLevelSelection() : [object];
}
