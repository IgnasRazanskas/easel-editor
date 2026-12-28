import type { Rect } from '../viewport/marquee';
import { showContextMenu, type MenuEntry } from './context-menu';
import { dropZoneAt, startTabDrag, type GroupBox } from './dock-drag';
import {
  closePanel,
  defaultTree,
  flexOf,
  groupsOf,
  groupWith,
  movePanel,
  sizingOf,
  type AreaSizing,
  type Axis,
  type DockGroup,
  type DockNode,
  type DockSplit,
  type DockTarget,
  type EaselPanelId,
  type PanelId,
} from './dock-tree';
import { h } from './dom';
import { areaOf } from './focus-area';

export interface DockPanel {
  title: string;
  /** Stays the same element wherever the panel is moved. */
  element: HTMLElement;
  /** The panel that it opens beside, if that is open. */
  beside?: PanelId;
}

/** The event that the element of a panel gets when it was closed or behind another, and is not now. */
export const PANEL_SHOWN = 'panel-shown';
/** The event that the element of a panel gets when its tab was closed. */
export const PANEL_CLOSED = 'panel-closed';

/** An area cannot be made smaller than this by dragging. The style sheet has the same limits. */
const MIN_SIZE_PX = { x: 120, y: 80 };

/** How long something has to be dragged over a tab to open it. */
const OPEN_TAB_DELAY_MS = 500;

/** The panels that reopen beside another one than the Scene. */
const OPENS_BESIDE: Partial<Record<PanelId, PanelId>> = {
  claude: 'inspector',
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
  /** The panels there are, in the order of the Add Tab menu. Those of packages come and go. */
  private readonly panels: Map<PanelId, DockPanel>;
  /** What to ask before the tabs of panels close. */
  private readonly questions = new Map<PanelId, () => true | Promise<boolean>>();
  /** The panels for which such a question is open. */
  private readonly asking = new Set<PanelId>();

  /** @param onChange The user arranged things differently. */
  constructor(
    panels: Readonly<Record<EaselPanelId, DockPanel>>,
    tree: DockNode,
    private readonly onChange: (tree: DockNode) => void,
  ) {
    this.panels = new Map(Object.entries(panels) as [EaselPanelId, DockPanel][]);
    this.tree = tree;
    this.render();
  }

  /** Adds a panel. It is shown if the arrangement has a place for it, and otherwise closed. */
  add(id: PanelId, panel: DockPanel): void {
    this.measure();
    this.panels.set(id, panel);
    this.render();
  }

  /** Takes a panel away. The arrangement keeps its place, for when it is added again. */
  remove(id: PanelId): void {
    if (this._fullscreen === id) this.setFullscreen(null);
    this.measure();
    this.panels.get(id)?.element.classList.remove('active');
    this.panels.delete(id);
    this.render();
  }

  /** The panels there are, open or not. */
  list(): { id: PanelId; title: string }[] {
    return [...this.panels].map(([id, { title }]) => ({ id, title }));
  }

  /** Whether the panel has a place, also if it is not there now. */
  hasPlaceFor(id: PanelId): boolean {
    return groupWith(this.tree, id) !== undefined;
  }

  /** The panel that fills the window, if one does. */
  get fullscreen(): PanelId | null {
    return this._fullscreen;
  }

  /** Fills the window with a panel, or with null shows all of them again, as they were. */
  setFullscreen(panel: PanelId | null): void {
    if (panel) this.open(panel);
    this._fullscreen = panel;
    for (const [id, { element }] of this.panels) {
      element.classList.toggle('fullscreen', id === panel);
    }
  }

  /** Arranges all panels anew. */
  arrange(tree: DockNode): void {
    this.setFullscreen(null);
    const closed = [...this.panels].filter(([id]) => this.hasPlaceFor(id) && !groupWith(tree, id));
    this.tree = tree;
    this.render();
    this.onChange(tree);
    for (const [, { element }] of closed) element.dispatchEvent(new Event(PANEL_CLOSED));
  }

  /**
   * Reopens a closed panel beside the Scene, or in the first area if the Scene is closed. AI Code
   * goes beside the Inspector and the consoles beside the Project panel, so that the scene stays in
   * sight.
   */
  open(panel: PanelId): void {
    if (!this.panels.has(panel)) return;
    if (this._fullscreen && this._fullscreen !== panel) this.setFullscreen(null);
    const group = groupWith(this.tree, panel);
    if (!group) {
      this.addTab(this.groupBeside(panel), panel);
      return;
    }
    if (group.active === panel) return;
    group.active = panel;
    this.showActive(group);
    this.onChange(this.tree);
  }

  /** Where a closed panel opens. */
  private groupBeside(panel: PanelId): DockGroup {
    const neighbour = this.panels.get(panel)?.beside ?? OPENS_BESIDE[panel];
    // Where the neighbour would open, if that is closed too.
    const near = [neighbour, neighbour && OPENS_BESIDE[neighbour], 'scene'] as const;
    const [beside] = near.flatMap((id) => (id && groupWith(this.tree, id)) || []);
    return beside ?? this.shownGroups()[0]!;
  }

  /** Like {@link open}. Returns what brings back the panel that was in front there, if it still can. */
  openForNow(panel: PanelId): () => void {
    const covered = this.activeOf(groupWith(this.tree, panel) ?? this.groupBeside(panel));
    this.open(panel);
    return () => {
      const isBeside = covered && groupWith(this.tree, panel)?.tabs.includes(covered);
      if (isBeside && this.isActive(panel)) this.open(covered);
    };
  }

  private move(panel: PanelId, target: DockTarget): void {
    this.measure();
    this.arrange(movePanel(this.tree, panel, target));
  }

  /** Moves a panel to where a tab was dropped, which only knows the tabs that are shown. */
  private drop(panel: PanelId, target: DockTarget): void {
    if (target.kind === 'split') return this.move(panel, target);
    const tabs = groupWith(this.tree, target.beside)?.tabs.filter((id) => id !== panel) ?? [];
    const next = tabs.filter((id) => this.panels.has(id))[target.index];
    this.move(panel, { ...target, index: next ? tabs.indexOf(next) : tabs.length });
  }

  private addTab(group: DockGroup, panel: PanelId): void {
    this.move(panel, { kind: 'tab', beside: group.active, index: group.tabs.length });
    this.element.querySelector<HTMLElement>(`.panel-tab[data-panel="${panel}"]`)?.focus();
  }

  isActive(panel: PanelId): boolean {
    if (this._fullscreen) return this._fullscreen === panel;
    const group = groupWith(this.tree, panel);
    return group !== undefined && this.activeOf(group) === panel;
  }

  // --- What is shown: the arrangement without the panels that are not there ----------------

  private tabsOf(group: DockGroup): PanelId[] {
    return group.tabs.filter((id) => this.panels.has(id));
  }

  private activeOf(group: DockGroup): PanelId | undefined {
    return this.panels.has(group.active) ? group.active : this.tabsOf(group)[0];
  }

  private isShown(node: DockNode): boolean {
    return groupsOf(node).some((group) => this.tabsOf(group).length > 0);
  }

  private childrenOf(split: DockSplit): DockNode[] {
    return split.children.filter((child) => this.isShown(child));
  }

  private shownGroups(): DockGroup[] {
    return groupsOf(this.tree).filter((group) => this.isShown(group));
  }

  /** The window always keeps one panel. */
  private isLast(group: DockGroup): boolean {
    return this.shownGroups().length === 1 && this.tabsOf(group).length === 1;
  }

  /** Asks before the tab of a panel closes. The answer is whether it can. */
  askBeforeClose(panel: PanelId, ask: () => true | Promise<boolean>): void {
    this.questions.set(panel, ask);
  }

  /** Closes the tab of a panel, unless the user wants to keep it. */
  async requestClose(panel: PanelId): Promise<void> {
    if (this.asking.has(panel)) return;
    const answer = this.questions.get(panel)?.() ?? true;
    if (answer === true) return this.close(panel);
    this.asking.add(panel);
    try {
      if (await answer) this.close(panel);
    } finally {
      this.asking.delete(panel);
    }
  }

  close(panel: PanelId): void {
    const group = groupWith(this.tree, panel);
    if (!group || !this.panels.has(panel) || this.isLast(group)) return;
    this.measure();
    const tree = closePanel(this.tree, panel);
    if (!tree) return;
    this.arrange(tree);
    // Keep keyboard commands in the same area if it still exists.
    const remaining = this.tabsOf(group).find((id) => id !== panel);
    const area = remaining && groupWith(tree, remaining);
    const root = (area && this.elements.get(area)) ?? this.element;
    root.querySelector<HTMLElement>('.panel-tab.active')?.focus();
  }

  private tabMenu(group: DockGroup, panel: PanelId | null): MenuEntry[] {
    const entries: MenuEntry[] = [];
    if (panel) {
      entries.push({
        label: 'Close Tab',
        disabled: this.isLast(group),
        action: () => void this.requestClose(panel),
      });
    }
    entries.push({
      label: 'Add Tab',
      submenu: [...this.panels].map(([id, { title }]) => ({
        label: title,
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
    // The only open panels can be of a package that is not there.
    if (!this.isShown(this.tree)) this.tree = defaultTree();
    this.element.replaceChildren(this.renderNode(this.tree));
    this.applySizes();
    for (const [id, { element }] of this.panels) {
      if (!groupWith(this.tree, id)) element.classList.remove('active');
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
    const children = this.childrenOf(split);
    children.forEach((child, i) => {
      const before = children[i - 1];
      if (before) element.append(this.splitter(split, before, child));
      element.append(this.renderNode(child));
    });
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
    for (const id of group.tabs) {
      const panel = this.panels.get(id);
      if (!panel) continue;
      bar.append(this.tab(id, panel.title));
      content.append(panel.element);
    }
    const element = h('div', { class: 'dock-group' }, bar, content);
    this.elements.set(group, element);
    this.showActive(group);
    return element;
  }

  private tab(panel: PanelId, title: string): HTMLElement {
    const tab = h('button', {
      class: 'panel-tab',
      text: title,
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
        drop: (target) => this.drop(panel, target),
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
    const active = this.activeOf(group);
    if (!bar || !active) return;
    bar.dataset['panel'] = active;
    for (const tab of bar.querySelectorAll<HTMLElement>('.panel-tab')) {
      const isActive = tab.dataset['panel'] === active;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    }
    for (const panel of this.tabsOf(group)) {
      const { element } = this.panels.get(panel)!;
      const wasActive = element.classList.contains('active');
      element.classList.toggle('active', panel === active);
      if (panel === active && !wasActive) element.dispatchEvent(new Event(PANEL_SHOWN));
    }
  }

  // --- Sizes -----------------------------------------------------------------------------

  private sizing(): Map<DockNode, AreaSizing> {
    return sizingOf(this.tree, (split) => this.childrenOf(split));
  }

  private applySizes(): void {
    for (const [node, sizing] of this.sizing()) {
      const element = this.elements.get(node);
      if (element) element.style.flex = flexOf(node.size, sizing);
    }
  }

  /** The width or height of an area in pixels, or 0 if it is not shown. */
  private sizeOnScreen(node: DockNode, axis: Axis): number {
    const element = this.elements.get(node);
    return (axis === 'x' ? element?.offsetWidth : element?.offsetHeight) ?? 0;
  }

  /**
   * Writes down how large everything is now, which the size of the window changes too. What has
   * more room only because panels are not there keeps what was written for it, and those panels
   * keep their proportion to the areas that they share space with.
   */
  private measure(): void {
    const shown = this.sizing();
    const complete = sizingOf(this.tree);
    const visit = (node: DockNode): void => {
      if (node.kind === 'group') return;
      // What the areas that share had before and have now, without what is kept in them.
      let before = 0;
      let after = 0;
      for (const child of node.children) {
        const size = this.sizeOnScreen(child, node.axis);
        const sizing = shown.get(child);
        if (size && sizing && (complete.get(child)!.shares || !sizing.shares)) {
          if (sizing.shares) {
            before += child.size - sizing.kept;
            after += size - sizing.kept;
          }
          child.size = size;
        }
        visit(child);
      }
      if (before <= 0 || after <= 0) return;
      for (const child of node.children) {
        const { shares, kept } = complete.get(child)!;
        if (shares && !this.isShown(child)) {
          child.size = kept + Math.round(((child.size - kept) * after) / before);
        }
      }
    };
    visit(this.tree);
  }

  /** The bar between two children of a split. Dragging it resizes both. */
  private splitter(split: DockSplit, before: DockNode, after: DockNode): HTMLElement {
    const { axis } = split;
    const el = h('div', {
      class: `splitter splitter-${axis}`,
      attrs: { role: 'separator', 'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal' },
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      this.measure();
      // What shares space only for now has to be written down as large as it is, to be dragged.
      for (const child of this.childrenOf(split)) {
        child.size = this.sizeOnScreen(child, axis) || child.size;
      }
      const sizing = this.sizing();
      const start = axis === 'x' ? e.clientX : e.clientY;
      const initial = before.size;
      const total = before.size + after.size;
      // What is kept inside an area that shares cannot take from the rest of it.
      const least = (node: DockNode): number => {
        const { shares, kept } = sizing.get(node)!;
        return MIN_SIZE_PX[axis] + (shares ? kept : 0);
      };
      const low = Math.min(least(before), initial);
      const high = Math.max(total - least(after), initial);
      const move = (ev: PointerEvent): void => {
        const size = initial + (axis === 'x' ? ev.clientX : ev.clientY) - start;
        before.size = Math.round(Math.max(low, Math.min(high, size)));
        after.size = total - before.size;
        this.applySizes();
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
      const shown = this.tabsOf(node);
      const tabs = [...bar.children].map((tab, i) => ({ panel: shown[i]!, rect: rectOf(tab) }));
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
