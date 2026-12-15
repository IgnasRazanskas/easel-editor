import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { MenuEntry } from './context-menu';

/** "Create Empty" and "3D Object ▸" entries, shared by the Hierarchy's + button and its menu. */
export function createMenuEntries(editor: Editor, parent: GameObject | null): MenuEntry[] {
  return [
    { label: 'Create Empty', action: () => editor.createEmpty({ parent }) },
    { label: 'Camera', action: () => editor.createCamera({ parent }) },
    {
      label: '3D Object',
      submenu: BUILTIN_MESHES.map((mesh) => ({
        label: mesh.name,
        action: () => editor.createMesh(mesh.ref, { parent }),
      })),
    },
  ];
}
