import { Vec3 as PcVec3 } from 'playcanvas';
import { PUBLIC_FOLDER } from '../../../shared/project';
import { TransformComponent } from '../core/components/transform';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { createObjects, editAsStep, requireObject, updateObjects } from '../core/scene-edits';
import { serializeGameObject } from '../core/serialization';
import { worldMatrix, worldPointToLocal } from '../core/world-transform';
import type { UserSettingsStore } from '../ui/user-settings';
import type { ComponentData, SceneAccess, SceneObject } from './editor-api';
import type { PackageScope } from './package-scope';

/** A copy of an object for a package. */
export function describeObject(object: GameObject): SceneObject {
  const { transform } = object;
  const { components, enabled = true, tags = [] } = serializeGameObject(object);
  return {
    id: object.id,
    name: object.name,
    parent: object.parent?.id ?? null,
    children: object.children.map((child) => child.id),
    enabled,
    tags: [...tags],
    static: object.isStatic,
    position: [...transform.position],
    rotation: [...transform.rotation],
    scale: [...transform.scale],
    // Copied, because components hand out the very values they have.
    components: structuredClone(
      components.filter((c) => c.type !== TransformComponent.type) as ComponentData[],
    ),
  };
}

/** The open scene for a package. Everything it changes is checked, and can be undone. */
export function createSceneAccess(
  editor: Editor,
  scope: PackageScope,
  settings: Pick<UserSettingsStore, 'sceneKey'>,
): SceneAccess {
  const find = (id: string): GameObject => requireObject(editor, id);
  const edit = <T>(label: string, change: (notes: string[]) => T): T => {
    const { result, notes } = editAsStep(editor, label, change);
    for (const note of notes) console.warn(`${scope.name}: ${note}`);
    return result;
  };
  return {
    get path() {
      if (editor.focus) return editor.prefabs.focused()?.path ?? null;
      // The editor has where it is on this computer, which is not for packages.
      const file = settings.sceneKey(editor.document.path);
      return file.startsWith(PUBLIC_FOLDER) ? file.slice(PUBLIC_FOLDER.length) : null;
    },
    objects: () => [...editor.scene.objects()].map(describeObject),
    get: (id) => {
      const object = editor.scene.findById(id);
      return object ? describeObject(object) : null;
    },
    get selection() {
      return editor.selection.map((object) => object.id);
    },
    select: (ids) => editor.setSelection(ids.map(find)),
    create: (objects, parent = null) =>
      edit('Create', (notes) => createObjects(editor, objects, parent, notes)).map(({ id }) => id),
    update: (changes) => void edit('Edit', (notes) => updateObjects(editor, changes, notes)),
    delete: (ids) => edit('Delete', () => editor.delete(ids.map(find))),
    step: (label, change) => edit(label, change),
    beginStep: (label) => {
      const { history } = editor;
      history.flush();
      history.begin(label);
      let isOpen = true;
      const close = (action: () => void) => (): void => {
        if (!isOpen) return;
        isOpen = false;
        action();
      };
      const added = scope.add(close(() => history.cancel()));
      const end = close(() => history.end());
      const cancel = close(() => history.cancel());
      return {
        end: () => {
          end();
          added.remove();
        },
        cancel: () => {
          cancel();
          added.remove();
        },
      };
    },
    toWorld: (id, [x, y, z]) => {
      const point = worldMatrix(find(id)).transformPoint(new PcVec3(x, y, z));
      return [point.x, point.y, point.z];
    },
    toLocal: (id, point) => worldPointToLocal(point, find(id)),
    on: (event, listener) => {
      const call = (): void => void scope.run(listener);
      switch (event) {
        case 'changed':
          return scope.add(watchChanges(editor, call));
        case 'selected':
          return scope.add(editor.events.on('selection-changed', call));
        case 'opened': {
          const stops = (['scene-replaced', 'prefab-mode-changed'] as const).map((name) =>
            editor.events.on(name, call),
          );
          return scope.add(() => stops.forEach((stop) => stop()));
        }
        default:
          throw new Error(`There is no event "${String(event)}": changed, selected or opened.`);
      }
    },
  };
}

/** Calls back once after changes that are made in one go. */
function watchChanges(editor: Editor, listener: () => void): () => void {
  let isWaiting = false;
  let isStopped = false;
  const notify = (): void => {
    if (isWaiting) return;
    isWaiting = true;
    queueMicrotask(() => {
      isWaiting = false;
      if (!isStopped) listener();
    });
  };
  let stop = editor.scene.events.on('change', notify);
  // The scene that is shown is another one then.
  const follow = (): void => {
    stop();
    stop = editor.scene.events.on('change', notify);
    notify();
  };
  const stops = [
    editor.events.on('scene-replaced', follow),
    editor.events.on('prefab-mode-changed', follow),
  ];
  return () => {
    isStopped = true;
    stop();
    for (const end of stops) end();
  };
}
