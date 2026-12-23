import { Dock, PANEL_SHOWN, type DockPanel } from './dock';
import { defaultTree, parseTree, type DockNode, type PanelId } from './dock-tree';
import { h } from './dom';
import { areaOf } from './focus-area';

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
  /** Hosts the graph editor even when its tab is closed. */
  animGraphView: HTMLElement;
  /** Hosts the Version Control panel, like {@link animGraphView}. */
  versionControlView: HTMLElement;
  /** Hosts the AI Code panel, like {@link animGraphView}. */
  claudeView: HTMLElement;
  /** Hosts what the multiplayer server prints, like {@link animGraphView}. */
  serverConsoleView: HTMLElement;
  /** Hosts the problems and the messages of games, like {@link animGraphView}. */
  consoleView: HTMLElement;
  /** Along the bottom of the window, below the panels. */
  statusBar: HTMLElement;
  /** Calls back each time a panel is opened, or comes to the front. */
  onShow(panel: PanelId, listener: () => void): void;
  mount(panels: LayoutPanels): void;
  /** Makes sure a panel can be seen, also if it is behind another one. */
  show(panel: PanelId): void;
  isActive(panel: PanelId): boolean;
  close(panel: PanelId): void;
  /** The panel that fills the window, if one does. */
  readonly fullscreen: PanelId | null;
  /**
   * Called when Space is pressed for it: fills the window with the panel under the mouse, or shows
   * all panels again. If Space is held, the panels also come back when it is released.
   * @returns False if the mouse is not over a panel, so nothing changed.
   */
  toggleFullscreen(): boolean;
  /** Puts all panels back to where they are at first. */
  reset(): void;
}

/** Where the arrangement of the panels is remembered. It is the same for all projects. */
export const LAYOUT_KEY = 'easel.layout';

/** Space is held, rather than pressed, if it is down for this long. */
const HOLD_MS = 500;

/** The toolbar, below it the panels, which the user can arrange, and the status bar. */
export function createLayout(root: HTMLElement): Layout {
  const sceneView = h('div', { class: 'scene-view' });
  const sceneToolbar = h('div', { class: 'panel-toolbar scene-toolbar' });
  const toolbarSlot = h('div');
  const hierarchyBody = h('div', { class: 'panel-body' });
  const inspectorBody = h('div', { class: 'panel-body' });
  const projectBody = h('div', { class: 'panel-body' });
  const animGraphView = h('div', { class: 'panel-body' });
  const versionControlView = h('div', { class: 'panel-body' });
  const claudeView = h('div', { class: 'panel-body' });
  const serverConsoleView = h('div', { class: 'panel-body' });
  const consoleView = h('div', { class: 'panel-body' });
  const statusBar = h('div', { class: 'status-bar' });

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
    animGraph: panel('animGraph', 'Animation Graph', animGraphView),
    versionControl: panel('versionControl', 'Version Control', versionControlView),
    // Its id is from when it only had Claude. Saved arrangements have it.
    claude: panel('claude', 'AI Code', claudeView),
    serverConsole: panel('serverConsole', 'Server Console', serverConsoleView),
    console: panel('console', 'Console', consoleView),
  };
  const dock = new Dock(panels, loadTree() ?? defaultTree(), saveTree);

  root.classList.add('editor-layout');
  root.replaceChildren(toolbarSlot, dock.element, statusBar);
  const panelUnderMouse = trackMouse();

  return {
    sceneView,
    sceneToolbar,
    animGraphView,
    versionControlView,
    claudeView,
    serverConsoleView,
    consoleView,
    statusBar,
    onShow: (id, listener) => panels[id].element.addEventListener(PANEL_SHOWN, listener),
    mount(contents) {
      toolbarSlot.replaceChildren(contents.toolbar);
      hierarchyBody.replaceChildren(contents.hierarchy);
      inspectorBody.replaceChildren(contents.inspector);
      projectBody.replaceChildren(contents.project);
    },
    show: (id) => dock.open(id),
    isActive: (id) => dock.isActive(id),
    close: (id) => dock.close(id),
    get fullscreen() {
      return dock.fullscreen;
    },
    toggleFullscreen() {
      if (dock.fullscreen) {
        dock.setFullscreen(null);
        return true;
      }
      const panel = panelUnderMouse();
      if (!panel) return false;
      dock.setFullscreen(panel);
      onHoldReleased(() => {
        if (dock.fullscreen === panel) dock.setFullscreen(null);
      });
      return true;
    },
    reset: () => dock.arrange(defaultTree()),
  };
}

/** Follows the mouse. Returns what finds the panel it is over now, also if the panels moved. */
function trackMouse(): () => PanelId | null {
  let mouse: { x: number; y: number } | null = null;
  // The browser sends no pointer events while something is dragged and dropped.
  for (const type of ['pointermove', 'pointerdown', 'dragover'] as const) {
    window.addEventListener(type, (e) => (mouse = { x: e.clientX, y: e.clientY }), true);
  }
  document.documentElement.addEventListener('pointerleave', () => (mouse = null));
  return () => mouse && areaOf(document.elementFromPoint(mouse.x, mouse.y));
}

/** Calls back when Space, which was pressed just now, is released after holding it for a while. */
function onHoldReleased(callback: () => void): void {
  const pressed = performance.now();
  const release = (e: KeyboardEvent): void => {
    if (e.code !== 'Space') return;
    window.removeEventListener('keyup', release, true);
    if (performance.now() - pressed >= HOLD_MS) callback();
  };
  window.addEventListener('keyup', release, true);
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
