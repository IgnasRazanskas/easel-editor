import type { EaselBridge } from '../../../shared/ipc';
import type { Editor } from '../core/editor';
import { buttonActions, menuEntryActions, uniqueActions, type Action } from './actions';
import type { MenuEntry } from './context-menu';
import { createMenuEntries } from './create-menu';
import type { Layout } from './layout';
import { objectActionEntries, type ActionView } from './object-actions';

export interface ActionSources {
  editor: Editor;
  layout: Layout;
  /** The whole editor, with its toolbar and panels. */
  root: HTMLElement;
  view: ActionView | null;
  bridge: Pick<EaselBridge, 'readMenu' | 'runMenuAction'> | undefined;
  toolbar: HTMLElement;
  hierarchy: { menuEntries(): MenuEntry[] };
  project: { menuEntries(): MenuEntry[] };
  inspector: { menuEntries(): MenuEntry[] };
  renameSelected(): void;
}

/**
 * Everything that can be done in the editor now: what its menus have, also those of the selected
 * objects, files and components, and the buttons of the toolbar and of the panels that are shown.
 */
export async function editorActions(sources: ActionSources): Promise<Action[]> {
  const { editor, layout, root, view, bridge, toolbar } = sources;
  const menu = (await bridge?.readMenu().catch(console.error)) ?? [];

  const inProject = menuEntryActions(sources.project.menuEntries(), ['Project']).map((action) => ({
    ...action,
    // Names of new files are typed in the panel.
    run: () => {
      layout.show('project');
      action.run();
    },
  }));
  const rename: Action = {
    label: 'Rename',
    path: ['Edit'],
    shortcut: 'F2',
    disabled: !editor.activeObject,
    run: () => sources.renameSelected(),
  };
  const inPanels = [...root.querySelectorAll('.panel.active')].flatMap((panel) =>
    buttonActions(panel, [panel.getAttribute('aria-label') ?? '']),
  );

  // Of what is in several places, the first one is listed.
  return uniqueActions([
    // Before the native menu, which does not know whether objects are selected.
    ...menuEntryActions(objectActionEntries(editor, view), ['GameObject', 'Transform']),
    // These act on what was used last, such as files in the Project panel.
    ...menu.map(({ id, ...item }) => ({ ...item, run: () => void bridge?.runMenuAction(id) })),
    ...menuEntryActions(createMenuEntries(editor, null), ['GameObject']),
    ...layout.panels().map(({ id, title }) => ({
      label: title,
      path: ['View'],
      about: `Show the ${title} panel`,
      run: () => layout.show(id),
    })),
    rename,
    ...menuEntryActions(sources.hierarchy.menuEntries(), ['Edit']),
    ...inProject,
    ...menuEntryActions(sources.inspector.menuEntries(), ['Inspector']),
    ...buttonActions(toolbar, ['Toolbar']),
    ...inPanels,
  ]);
}
