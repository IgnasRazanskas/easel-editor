import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { pickProjectEntry } from './asset-picker';
import { tryPrefab } from './prefab-menus';
import { entryType, type EntryType, type ProjectEntry } from './project-entries';

/** What an object can be replaced with: things that become a GameObject of their own. */
export const REPLACEMENT_TYPES: readonly EntryType[] = ['prefab', 'mesh', 'sprite'];

/** Makes the object for an entry below a parent. Null if an entry makes none. */
function creatorFor(
  editor: Editor,
  entry: ProjectEntry,
): ((parent: GameObject | null) => GameObject) | null {
  const options = (parent: GameObject | null) => ({ parent, select: false });
  switch (entry.kind) {
    case 'prefab':
      return (parent) => editor.prefabs.instantiate(entry.prefab, options(parent));
    case 'mesh':
      return (parent) => editor.createMesh(entry.mesh.ref, options(parent));
    case 'file':
      if (entryType(entry) === 'mesh') {
        return (parent) => editor.createMesh(entry.path, options(parent));
      }
      if (entryType(entry) === 'sprite' && editor.library.sprites.get(entry.path)) {
        return (parent) => editor.createSprite(entry.path, options(parent));
      }
      return null;
    default:
      return null;
  }
}

/** The objects that Replace With can act on: the selection, without the root of an open prefab. */
export function replaceableObjects(editor: Editor): GameObject[] {
  return editor.topLevelSelection().filter((object) => !editor.isPrefabRoot(object));
}

/**
 * Puts what an entry makes in the place of each object. See {@link Editor.replaceObjects}.
 * @returns The new objects, none if the entry cannot be used or a prefab cannot hold itself.
 */
export function replaceObjectsWith(
  editor: Editor,
  objects: readonly GameObject[],
  entry: ProjectEntry,
): GameObject[] {
  const create = creatorFor(editor, entry);
  if (!create) return [];
  let replacements: GameObject[] = [];
  tryPrefab(() => {
    replacements = editor.replaceObjects(objects, create);
  });
  return replacements;
}

/** Asks what to replace the selected objects with in a window with the Project panel. */
export async function replaceSelection(editor: Editor): Promise<void> {
  const objects = replaceableObjects(editor);
  if (objects.length === 0) return;
  const entry = await pickProjectEntry(editor, {
    title:
      objects.length === 1 ? `Replace ${objects[0]!.name} With` : 'Replace Selected Objects With',
    types: REPLACEMENT_TYPES,
    confirm: 'Replace',
  });
  // The scene may have changed while the window was open.
  if (entry) replaceObjectsWith(editor, objects, entry);
}
