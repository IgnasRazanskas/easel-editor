import './styles.css';
import { Editor } from './core/editor';
import { handleShortcut, runCommand, type CommandContext } from './ui/commands';
import { DocumentController } from './ui/document-controller';
import { HierarchyPanel } from './ui/hierarchy-panel';
import { InspectorPanel } from './ui/inspector-panel';
import { createLayout } from './ui/layout';
import { showNotification } from './ui/notifications';
import { ProjectController } from './ui/project-controller';
import { ProjectPanel } from './ui/project-panel';
import { Toolbar } from './ui/toolbar';
import { Viewport } from './viewport/viewport';

function start(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app element');

  const editor = new Editor();
  const layout = createLayout(root);
  const hierarchy = new HierarchyPanel(editor);
  layout.mount({
    toolbar: new Toolbar(editor).element,
    hierarchy: hierarchy.element,
    inspector: new InspectorPanel(editor).element,
    project: new ProjectPanel(editor).element,
  });

  const bridge = window.easel;
  let viewport: Viewport | null = null;
  try {
    viewport = new Viewport(layout.sceneView, editor, {
      onAltSuppressionChange: (suppressed) => bridge?.setAltMenuSuppressed(suppressed),
    });
  } catch (error) {
    console.error(error);
    layout.sceneView.append(`The scene view could not start: ${String(error)}`);
    layout.sceneView.classList.add('scene-view-error');
  }

  const notify = (message: string): void => showNotification(message);
  const documents = new DocumentController(editor, bridge, notify);
  const ctx: CommandContext = {
    editor,
    documents,
    renameSelected: () => hierarchy.renameSelected(),
    isNavigating: () => viewport?.isNavigating ?? false,
  };

  bridge?.onMenuCommand((command) => runCommand(ctx, command));
  if (bridge) void new ProjectController(editor, documents, notify).load(bridge);
  window.addEventListener('keydown', (e) => {
    if (handleShortcut(ctx, e)) e.preventDefault();
  });
}

start();
