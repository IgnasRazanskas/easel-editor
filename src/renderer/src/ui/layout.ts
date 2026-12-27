import { Dock, PANEL_CLOSED, PANEL_SHOWN, type DockPanel } from './dock';
import {
  defaultTree,
  parseTree,
  type DockNode,
  type EaselPanelId,
  type PackagePanelId,
  type PanelId,
} from './dock-tree';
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
  /** Hosts the problems and the messages of games, like {@link animGraphView}. */
  consoleView: HTMLElement;
  /** Hosts what the Game panel shows while no game runs in it. */
  gameView: HTMLElement;
  /** Along the bottom of the window, below the panels. */
  statusBar: HTMLElement;
  /** Calls back each time a panel is opened, or comes to the front. */
  onShow(panel: EaselPanelId, listener: () => void): void;
  /** Calls back each time the tab of a panel is closed. */
  onClose(panel: EaselPanelId, listener: () => void): void;
  /** All panels, also closed ones and those of packages. */
  panels(): { id: PanelId; title: string }[];
  /** The element of a panel of Easel, which stays the same wherever it is moved. */
  panelElement(panel: EaselPanelId): HTMLElement;
  /**
   * Adds a panel of a package where it was the last time, unless it was closed then.
   * @returns The empty body of the panel.
   */
  addPackagePanel(id: PackagePanelId, panel: PackagePanel): HTMLElement;
  removePackagePanel(id: PackagePanelId): void;
  mount(panels: LayoutPanels): void;
  /** Makes sure a panel can be seen, also if it is behind another one. */
  show(panel: PanelId): void;
  /** Like {@link show}. Returns what goes back to the panel that was in front of it, if any. */
  showForNow(panel: PanelId): () => void;
  isActive(panel: PanelId): boolean;
  close(panel: PanelId): void;
  /** The panel that fills the window, if one does. */
  readonly fullscreen: PanelId | null;
  /**
   * Called when Space is pressed for it: fills the window with the panel under the mouse, or shows
   * all panels again. If Space is held, the panels also come back when it is released.
   * @param game Given when the keys are in the running game, where the editor cannot follow the
   *   mouse: where it is. Away from all panels, the Game panel fills the window then.
   * @returns False if the mouse is not over a panel, so nothing changed.
   */
  toggleFullscreen(game?: { x: number; y: number }): boolean;
  /** Puts all panels back to where they are at first. */
  reset(): void;
}

export interface PackagePanel {
  title: string;
  /** The panel that it opens beside. */
  beside: EaselPanelId;
  /** Whether it opens by itself when it is added for the first time ever. */
  opens: boolean;
  /** Called each time it is opened, or comes to the front. */
  onShow?: () => void;
}

/** Where the arrangement of the panels is remembered. It is the same for all projects. */
export const LAYOUT_KEY = 'easel.layout';

/** The panels of packages that were there before, so that those the user closed stay closed. */
const KNOWN_PANELS_KEY = 'easel.layout.packages';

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
  const consoleView = h('div', { class: 'panel-body' });
  const gameView = h('div', { class: 'panel-body game-view' });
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
    console: panel('console', 'Console', consoleView),
    game: panel('game', 'Game', gameView),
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
    consoleView,
    gameView,
    statusBar,
    onShow: (id, listener) => panels[id].element.addEventListener(PANEL_SHOWN, listener),
    onClose: (id, listener) => panels[id].element.addEventListener(PANEL_CLOSED, listener),
    panels: () => dock.list(),
    panelElement: (id) => panels[id].element,
    addPackagePanel(id, { title, beside, opens, onShow }) {
      const body = h('div', { class: 'panel-body package-panel' });
      const added = panel(id, title, body);
      if (onShow) added.element.addEventListener(PANEL_SHOWN, onShow);
      dock.add(id, { ...added, beside });
      const known = readKnownPanels();
      if (!known.includes(id)) {
        save(KNOWN_PANELS_KEY, [...known, id]);
        if (opens && !dock.hasPlaceFor(id)) {
          const focused = document.activeElement;
          dock.open(id);
          // Nobody asked for the panel just now, so they can go on with what they were doing.
          if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
        }
      }
      return body;
    },
    removePackagePanel: (id) => dock.remove(id),
    mount(contents) {
      toolbarSlot.replaceChildren(contents.toolbar);
      hierarchyBody.replaceChildren(contents.hierarchy);
      inspectorBody.replaceChildren(contents.inspector);
      projectBody.replaceChildren(contents.project);
    },
    show: (id) => dock.open(id),
    showForNow: (id) => dock.openForNow(id),
    isActive: (id) => dock.isActive(id),
    close: (id) => dock.close(id),
    get fullscreen() {
      return dock.fullscreen;
    },
    toggleFullscreen(game) {
      if (dock.fullscreen) {
        dock.setFullscreen(null);
        return true;
      }
      const panel = game ? (panelAt(game) ?? 'game') : panelUnderMouse();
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
  return () => mouse && panelAt(mouse);
}

/** The panel at a point of the window, or null outside of them. */
function panelAt({ x, y }: { x: number; y: number }): PanelId | null {
  return areaOf(document.elementFromPoint(x, y));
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
  save(LAYOUT_KEY, tree);
}

function readKnownPanels(): string[] {
  try {
    const known: unknown = JSON.parse(localStorage.getItem(KNOWN_PANELS_KEY) ?? '[]');
    return Array.isArray(known) ? known.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error('The layout could not be saved', error);
  }
}
