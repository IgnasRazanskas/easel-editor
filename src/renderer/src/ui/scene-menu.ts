import type { Editor } from '../core/editor';
import { showContextMenu, type MenuEntry } from './context-menu';
import { duplicateLinked } from './prefab-menus';

/** The entries of the menu of the selected objects in the scene view. */
export function sceneMenuEntries(editor: Editor): MenuEntry[] {
  return [
    { label: 'Copy', shortcut: 'Ctrl+C', action: () => editor.copySelection() },
    {
      label: 'Paste',
      shortcut: 'Ctrl+V',
      disabled: !editor.hasCopiedObjects,
      action: () => editor.pasteSelection(),
    },
    { separator: true },
    { label: 'Duplicate', shortcut: 'Ctrl+D', action: () => editor.duplicateSelection() },
    { label: 'Duplicate Linked', action: () => duplicateLinked(editor) },
  ];
}

/** Shows the menu of the selected objects where the scene view was right-clicked. */
export function showSceneMenu(editor: Editor, x: number, y: number): void {
  showContextMenu(x, y, sceneMenuEntries(editor));
}
