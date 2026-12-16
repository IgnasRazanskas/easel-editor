import { Dock, type DockPanel } from './dock';
import { defaultTree, parseTree, type DockNode, type PanelId } from './dock-tree';
import { h } from './dom';

export interface LayoutPanels {
  toolbar: HTMLElement;
  hierarchy: HTMLElement;
  inspector: HTMLElement;
  project: HTMLElement;
}

export interface Layout {
  /** Element the scene view should render into. */
  sceneView: HTMLElement;
  /** Strip above the scene view, for its display options. Not shown while empty. */
  sceneToolbar: HTMLElement;
  mount(panels: LayoutPanels): void;
  /** Makes sure a panel can be seen, also if it is behind another one. */
  show(panel: PanelId): void;
  /** Puts all panels back to where they are at first. */
  reset(): void;
}

/** Where the arrangement of the panels is remembered. It is the same for all projects. */
export const LAYOUT_KEY = 'easel.layout';

/** The toolbar, and below it the panels, which the user can arrange. */
export function createLayout(root: HTMLElement): Layout {
  const sceneView = h('div', { class: 'scene-view' });
  const sceneToolbar = h('div', { class: 'panel-toolbar scene-toolbar' });
  const toolbarSlot = h('div');
  const hierarchyBody = h('div', { class: 'panel-body' });
  const inspectorBody = h('div', { class: 'panel-body' });
  const projectBody = h('div', { class: 'panel-body' });

  const panel = (id: PanelId, title: string, ...content: HTMLElement[]): DockPanel => ({
    title,
    element: h(
      'section',
      { class: 'panel', dataset: { panel: id }, attrs: { 'aria-label': title } },
      ...content,
    ),
  });
  const panels = {
    hierarchy: panel('hierarchy', 'Hierarchy', hierarchyBody),
    scene: panel('scene', 'Scene', sceneToolbar, h('div', { class: 'panel-body' }, sceneView)),
    inspector: panel('inspector', 'Inspector', inspectorBody),
    project: panel('project', 'Project', projectBody),
  };
  const dock = new Dock(panels, loadTree() ?? defaultTree(), saveTree);

  root.classList.add('editor-layout');
  root.replaceChildren(toolbarSlot, dock.element);

  return {
    sceneView,
    sceneToolbar,
    mount(panels) {
      toolbarSlot.replaceChildren(panels.toolbar);
      hierarchyBody.replaceChildren(panels.hierarchy);
      inspectorBody.replaceChildren(panels.inspector);
      projectBody.replaceChildren(panels.project);
    },
    show: (id) => dock.open(id),
    reset: () => dock.arrange(defaultTree()),
  };
}

function loadTree(): DockNode | null {
  try {
    return parseTree(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null'));
  } catch {
    return null; // not readable: start with the default
  }
}

function saveTree(tree: DockNode): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(tree));
  } catch (error) {
    console.error('The layout could not be saved', error);
  }
}
