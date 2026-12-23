import type { Rect } from '../viewport/marquee';
import { showContextMenu, type MenuEntry } from './context-menu';
import { dropZoneAt, startTabDrag, type GroupBox } from './dock-drag';
import {
  closePanel,
  flexOf,
  groupsOf,
  groupWith,
  movePanel,
  PANEL_IDS,
  type DockGroup,
  type DockNode,
  type DockSplit,
  type DockTarget,
  type PanelId,
} from './dock-tree';
import { h } from './dom';
import { areaOf } from './focus-area';

export interface DockPanel {
  title: string;
  /** Stays the same element wherever the panel is moved. */
  element: HTMLElement;
}

/** The event that the element of a panel gets when it was closed or behind another, and is not now. */
export const PANEL_SHOWN = 'panel-shown';

/** An area cannot be made smaller than this by dragging. The style sheet has the same limits. */
const MIN_SIZE_PX = { x: 120, y: 80 };

/** How long something has to be dragged over a tab to open it. */
const OPEN_TAB_DELAY_MS = 500;

/** The panels that reopen beside another one than the Scene. */
const OPENS_BESIDE: Partial<Record<PanelId, PanelId>> = {
  claude: 'inspector',
  serverConsole: 'project',
  console: 'project',
};

/**
 * Shows the panels the way a tree of splits and tabs describes. The user can drag tabs to move
 * panels, and the bars between areas to resize them.
 */
export class Dock {
  readonly element = h('div', { class: 'dock' });
  private tree: DockNode;
  private _fullscreen: PanelId | null = null;
  /** The element of every area and split that is shown. */
  private readonly elements = new Map<DockNode, HTMLElement>();

  /** @param onChange The user arranged things differently. */
  constructor(
    private readonly panels: Readonly<Record<PanelId, DockPanel>>,
    tree: DockNode,
    private readonly onChange: (tree: DockNode) => void,
  ) {
    this.tree = tree;
    this.render();
  }

  /** The panel that fills the window, if one does. */
  get fullscreen(): PanelId | null {
    return this._fullscreen;
  }

  /** Fills the window with a panel, or with null shows all of them again, as they were. */
  setFullscreen(panel: PanelId | null): void {
    if (panel) this.open(panel);
    this._fullscreen = panel;
    for (const [id, { element }] of Object.entries(this.panels)) {
      element.classList.toggle('fullscreen', id === panel);
    }
  }

  /** Arranges all panels anew. */
  arrange(tree: DockNode): void {
    this.setFullscreen(null);
    this.tree = tree;
    this.render();
    this.onChange(tree);
  }

  /**
   * Reopens a closed panel beside the Scene, or in the first area if the Scene is closed. AI Code
   * goes beside the Inspector and the consoles beside the Project panel, so that the scene stays in
   * sight.
   */
  open(panel: PanelId): void {
    if (this._fullscreen && this._fullscreen !== panel) this.setFullscreen(null);
    const group = groupWith(this.tree, panel);
    if (!group) {
      const neighbour = OPENS_BESIDE[panel];
      const beside = neighbour && groupWith(this.tree, neighbour);
      const scene = groupWith(this.tree, 'scene');
      this.addTab(beside ?? scene ?? groupsOf(this.tree)[0]!, panel);
      return;
    }
    if (group.active === panel) return;
    group.active = panel;
    this.showActive(group);
    this.onChange(this.tree);
  }

  private move(panel: PanelId, target: DockTarget): void {
    this.measure();
    this.arrange(movePanel(this.tree, panel, target));
  }

  private addTab(group: DockGroup, panel: PanelId): void {
    this.move(panel, { kind: 'tab', beside: group.active, index: group.tabs.length });
    this.element.querySelector<HTMLElement>(`.panel-tab[data-panel="${panel}"]`)?.focus();
  }

  isActive(panel: PanelId): boolean {
    if (this._fullscreen) return this._fullscreen === panel;
    return groupWith(this.tree, panel)?.active === panel;
  }

  close(panel: PanelId): void {
    const group = groupWith(this.tree, panel);
    if (!group) return;
    this.measure();
    const tree = closePanel(this.tree, panel);
    if (!tree) return;
    this.arrange(tree);
    // Keep keyboard commands in the same area if it still exists.
    const remaining = group.tabs.find((id) => id !== panel);
    const area = remaining && groupWith(tree, remaining);
    const root = (area && this.elements.get(area)) ?? this.element;
    root.querySelector<HTMLElement>('.panel-tab.active')?.focus();
  }

  private tabMenu(group: DockGroup, panel: PanelId | null): MenuEntry[] {
    const entries: MenuEntry[] = [];
    if (panel) {
      entries.push({
        label: 'Close Tab',
        disabled: group === this.tree && group.tabs.length === 1,
        action: () => this.close(panel),
      });
    }
    entries.push({
      label: 'Add Tab',
      submenu: PANEL_IDS.map((id) => ({
        label: this.panels[id].title,
        disabled: groupWith(this.tree, id) !== undefined, // one tab each, wherever it is
        action: () => this.addTab(group, id),
      })),
    });
    return entries;
  }

  // --- Showing the tree ------------------------------------------------------------------

  private render(): void {
    const restoreScroll = rememberScroll(this.element);
    this.elements.clear();
    this.element.replaceChildren(this.renderNode(this.tree));
    for (const panel of PANEL_IDS) {
      if (!groupWith(this.tree, panel)) this.panels[panel].element.classList.remove('active');
    }
    restoreScroll();
  }

  private renderNode(node: DockNode): HTMLElement {
    const element = node.kind === 'group' ? this.renderGroup(node) : this.renderSplit(node);
    this.elements.set(node, element);
    return element;
  }

  private renderSplit(split: DockSplit): HTMLElement {
    const element = h('div', { class: `dock-split dock-split-${split.axis}` });
    split.children.forEach((child, i) => {
      if (i > 0) element.append(this.splitter(split, i));
      element.append(this.renderNode(child));
    });
    this.applySizes(split);
    return element;
  }

  private renderGroup(group: DockGroup): HTMLElement {
    const bar = h('div', { class: 'panel-tabs', attrs: { role: 'tablist' } });
    bar.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const panel = e.target === bar ? null : areaOf(e.target);
      showContextMenu(e.clientX, e.clientY, this.tabMenu(group, panel));
    });
    const content = h('div', { class: 'dock-content' });
    for (const panel of group.tabs) {
      bar.append(this.tab(panel));
      content.append(this.panels[panel].element);
    }
    const element = h('div', { class: 'dock-group' }, bar, content);
    this.elements.set(group, element);
    this.showActive(group);
    return element;
  }

  private tab(panel: PanelId): HTMLElement {
    const tab = h('button', {
      class: 'panel-tab',
      text: this.panels[panel].title,
      dataset: { panel },
      attrs: { type: 'button', role: 'tab' },
    });
    tab.addEventListener('click', () => this.open(panel)); // also by keyboard
    tab.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.open(panel);
      startTabDrag(tab, e, {
        dock: this.element,
        zoneAt: (x, y) => dropZoneAt(panel, x, y, rectOf(this.element), this.groupBoxes()),
        drop: (target) => this.move(panel, target),
      });
    });

    // Something dragged from a panel can be dropped in one that is behind another, too.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = (): void => clearTimeout(timer);
    tab.addEventListener('dragenter', () => {
      stop();
      timer = setTimeout(() => this.open(panel), OPEN_TAB_DELAY_MS);
    });
    tab.addEventListener('dragleave', stop);
    tab.addEventListener('drop', stop);
    return tab;
  }

  private showActive(group: DockGroup): void {
    const bar = this.elements.get(group)?.querySelector<HTMLElement>('.panel-tabs');
    if (!bar) return;
    bar.dataset['panel'] = group.active;
    for (const tab of bar.querySelectorAll<HTMLElement>('.panel-tab')) {
      const isActive = tab.dataset['panel'] === group.active;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    }
    for (const panel of group.tabs) {
      const { element } = this.panels[panel];
      const wasActive = element.classList.contains('active');
      element.classList.toggle('active', panel === group.active);
      if (panel === group.active && !wasActive) element.dispatchEvent(new Event(PANEL_SHOWN));
    }
  }

  // --- Sizes -----------------------------------------------------------------------------

  private applySizes(split: DockSplit): void {
    const flex = flexOf(split.children);
    split.children.forEach((child, i) => {
      const element = this.elements.get(child);
      if (element) element.style.flex = flex[i]!;
    });
  }

  /** Writes down how large everything is now, which the size of the window changes too. */
  private measure(node: DockNode = this.tree): void {
    if (node.kind === 'group') return;
    for (const child of node.children) {
      const element = this.elements.get(child);
      const size = node.axis === 'x' ? element?.offsetWidth : element?.offsetHeight;
      if (size) child.size = size;
      this.measure(child);
    }
  }

  /** The bar before child `index` of a split. Dragging it resizes the areas on both sides. */
  private splitter(split: DockSplit, index: number): HTMLElement {
    const { axis } = split;
    const el = h('div', {
      class: `splitter splitter-${axis}`,
      attrs: { role: 'separator', 'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal' },
    });
    el.addEventListener('pointerdown', (e) => {
      const [before, after] = split.children.slice(index - 1, index + 1);
      if (e.button !== 0 || !before || !after) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      this.measure();
      const start = axis === 'x' ? e.clientX : e.clientY;
      const initial = before.size;
      const total = before.size + after.size;
      const min = Math.min(MIN_SIZE_PX[axis], total / 2);
      const move = (ev: PointerEvent): void => {
        const size = initial + (axis === 'x' ? ev.clientX : ev.clientY) - start;
        before.size = Math.round(Math.max(min, Math.min(total - min, size)));
        after.size = total - before.size;
        this.applySizes(split);
      };
      const stop = (): void => {
        el.classList.remove('dragging');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('lostpointercapture', stop);
        this.onChange(this.tree);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('lostpointercapture', stop);
    });
    return el;
  }

  private groupBoxes(): GroupBox[] {
    return [...this.elements].flatMap(([node, element]) => {
      const bar = element.querySelector('.panel-tabs');
      const content = element.querySelector('.dock-content');
      if (node.kind !== 'group' || !bar || !content) return [];
      const tabs = [...bar.children].map((tab, i) => ({ panel: node.tabs[i]!, rect: rectOf(tab) }));
      return [{ tabs, bar: rectOf(bar), content: rectOf(content) }];
    });
  }
}

function rectOf(element: Element): Rect {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

/** Elements lose how far they are scrolled when they are moved. Returns what puts that back. */
function rememberScroll(root: HTMLElement): () => void {
  const scrolled = [...root.querySelectorAll('*')].flatMap((element) => {
    const { scrollLeft: left, scrollTop: top } = element;
    return left !== 0 || top !== 0 ? [{ element, left, top }] : [];
  });
  return () => {
    for (const { element, left, top } of scrolled) {
      element.scrollLeft = left;
      element.scrollTop = top;
    }
  };
}
