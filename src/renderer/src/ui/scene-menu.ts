import type { Editor } from '../core/editor';
import { showContextMenu, type MenuEntry } from './context-menu';
import { objectActionEntries, type ActionView } from './object-actions';
import { duplicateLinked } from './prefab-menus';

/** The entries of the menu of the selected objects in the scene view. */
export function sceneMenuEntries(editor: Editor, view: ActionView | null): MenuEntry[] {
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
    { separator: true },
    { label: 'Transform', submenu: objectActionEntries(editor, view) },
  ];
}

/** Shows the menu of the selected objects where the scene view was right-clicked. */
export function showSceneMenu(editor: Editor, view: ActionView | null, x: number, y: number): void {
  showContextMenu(x, y, sceneMenuEntries(editor, view));
}
