import type { Editor } from '../core/editor';
import { h } from './dom';
import { DEFAULT_PANEL_VIEW, ProjectPanel } from './project-panel';
import { folderKey, type EntryType, type ProjectEntry } from './project-entries';
import { button, closeButton } from './settings-dialog';

export interface PickerOptions {
  title: string;
  /** The kinds of entries that can be chosen. The panel lists only these, besides folders. */
  types: readonly EntryType[];
  /** The label of the button that chooses the selected entry. */
  confirm: string;
  /** Leaves out entries of these types that cannot be chosen. */
  accepts?: (entry: ProjectEntry) => boolean;
  /** Also lists the frames of sprites, to choose one of them. */
  pieces?: boolean;
  /** An entry that is selected, in its folder, when the window opens. */
  selected?: ProjectEntry;
  /** Adds a button that closes the window and chooses nothing instead of an entry. */
  none?: { label: string; choose: () => void };
}

/**
 * Opens a window with the Project panel, to choose one of the things in the project. Double-click
 * an entry, press Enter on it, or select it and use the button of the window. Escape closes it.
 * Search and the list of types next to it work as in the panel.
 * @returns The entry that was chosen, or null if the window was closed without choosing.
 */
export function pickProjectEntry(
  editor: Editor,
  { title, types, confirm, accepts, pieces, selected, none }: PickerOptions,
): Promise<ProjectEntry | null> {
  return new Promise((resolve) => {
    let chosen: ProjectEntry | null = null;
    const dialog = h('dialog', {
      class: 'game-settings asset-picker',
      attrs: { 'aria-label': title },
    });
    const finish = (entry: ProjectEntry | null): void => {
      chosen = entry;
      dialog.close();
    };
    const panel = new ProjectPanel(editor, undefined, undefined, {
      types,
      accepts,
      pieces,
      choose: finish,
    });
    panel.view = {
      ...DEFAULT_PANEL_VIEW,
      zoom: 'small',
      openFolder: folderKey(''),
    };
    const ok = button(confirm, () => {
      const entry = panel.chosen;
      if (entry) finish(entry);
    });
    ok.classList.add('primary');
    ok.disabled = true;
    panel.events.on('selection-changed', () => {
      ok.disabled = panel.chosen === undefined;
    });
    dialog.append(
      h('h2', { text: title }),
      h('div', { class: 'asset-picker-body' }, panel.element),
      h(
        'footer',
        {},
        h('span', { text: 'Double-click to choose.' }),
        none
          ? button(none.label, () => {
              finish(null);
              none.choose();
            })
          : null,
        ok,
      ),
      closeButton(() => finish(null)),
    );
    dialog.addEventListener('close', () => {
      panel.dispose();
      dialog.remove();
      resolve(chosen);
    });
    document.body.append(dialog);
    dialog.showModal();
    // Once the window is shown, so that the entry can be scrolled into view.
    if (selected) panel.showEntry(selected);
  });
}
