import { Editor } from './core/editor';
import { handleShortcut, runCommand, type CommandContext } from './ui/commands';
import { DocumentController } from './ui/document-controller';
import { FocusTracker, type FocusArea } from './ui/focus-area';
import { HierarchyPanel } from './ui/hierarchy-panel';
import { InspectorPanel } from './ui/inspector-panel';
import { createLayout } from './ui/layout';
import { showNotification } from './ui/notifications';
import { PlayController } from './ui/play-controller';
import { ProjectController } from './ui/project-controller';
import { ProjectPanel } from './ui/project-panel';
import { SceneViewOptions } from './ui/scene-view-options';
import { Toolbar } from './ui/toolbar';
import { Viewport } from './viewport/viewport';

/** Shows the editor in the window and loads the project it was opened for. */
export function startEditor(root: HTMLElement): void {
  const editor = new Editor();
  const layout = createLayout(root);
  const bridge = window.easel;
  const notify = (message: string): void => showNotification(message);
  const documents = new DocumentController(editor, bridge, notify);
  const controller = bridge && new ProjectController(editor, documents, bridge, notify);
  const hierarchy = new HierarchyPanel(editor);
  const project = new ProjectPanel(editor, controller);
  const toolbar = new Toolbar(editor, () => void game.play());
  const game = new PlayController(editor, bridge, notify, (is) => toolbar.setStarting(is));
  layout.mount({
    toolbar: toolbar.element,
    hierarchy: hierarchy.element,
    inspector: new InspectorPanel(editor, project).element,
    project: project.element,
  });
  editor.library.prefabs.events.on('reveal-requested', () => layout.show('project'));
  const focus = new FocusTracker();
  /** While the Inspector shows something of the project, Delete and F2 there must not mean objects. */
  const focusArea = (): FocusArea | null =>
    focus.area === 'inspector' && editor.inspected === 'project' ? 'project' : focus.area;

  let viewport: Viewport | null = null;
  try {
    const view = new Viewport(layout.sceneView, editor, {
      onAltSuppressionChange: (suppressed) => bridge?.setAltMenuSuppressed(suppressed),
    });
    viewport = view;
    const viewOptions = new SceneViewOptions((options) => view.setViewOptions(options));
    layout.sceneToolbar.append(viewOptions.element);
  } catch (error) {
    console.error(error);
    layout.sceneView.append(`The scene view could not start: ${String(error)}`);
    layout.sceneView.classList.add('scene-view-error');
  }

  const ctx: CommandContext = {
    editor,
    documents,
    renameSelected: () => {
      if (editor.activeObject) layout.show('hierarchy');
      hierarchy.renameSelected();
    },
    isNavigating: () => viewport?.isNavigating ?? false,
    focusArea,
    selectAllAssets: () => project.selectAll(),
    deleteAssets: () => project.deleteSelected(),
    renameAsset: () => {
      layout.show('project');
      return project.renameSelected();
    },
    play: () => void game.play(),
    resetLayout: () => layout.reset(),
    toggleFullscreen: () => {
      const isToggled = layout.toggleFullscreen();
      // Delete and the like must not act on a panel that cannot be seen.
      if (layout.fullscreen) focus.moveTo(layout.fullscreen);
      return isToggled;
    },
  };

  bridge?.onMenuCommand((command) => runCommand(ctx, command));
  void controller?.load();
  window.addEventListener('keydown', (e) => {
    if (handleShortcut(ctx, e)) e.preventDefault();
  });
}
