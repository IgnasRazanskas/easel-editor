import type { Editor } from '../core/editor';
import { h } from './dom';
import { startPointerDrag } from './pointer-drag';

/** How the user left the sidebar of the Scene view. */
export interface SidebarView {
  /** Whether the sections of a tab are shown. The tabs always are. */
  open: boolean;
  /** The title of the tab that was used last. Empty before that. */
  tab: string;
  /** In pixels, without the tabs. */
  width: number;
  /** Whether a section is unfolded, for those that the user folded or unfolded. */
  sections: Record<string, boolean>;
}

export const DEFAULT_SIDEBAR: Readonly<SidebarView> = {
  open: false,
  tab: '',
  width: 260,
  sections: {},
};

const MIN_WIDTH = 160;
const MAX_WIDTH = 600;
/** The width of the tabs with the space around them, as in extensions.css. */
const TABS_WIDTH = 28;

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
}

/** What the Scene view shows while a section is there: the scene, the UI view, or either. */
export type SectionView = 'scene' | 'ui' | 'both';

export interface SectionPlace {
  title: string;
  /** The title of its tab, which it shares with other sections that name the same. */
  tab: string;
  view: SectionView;
  /** Whether it is unfolded until the user changes that. */
  opens: boolean;
}

export interface SidebarSection {
  /** Empty, for what is in the section. */
  readonly body: HTMLElement;
  /** Opens the tab of the section and unfolds it, in the view that it is for. */
  show(): void;
  remove(): void;
}

interface Section extends Pick<SectionPlace, 'tab' | 'view' | 'opens'> {
  readonly element: HTMLElement;
}

interface Tab {
  readonly button: HTMLElement;
  readonly body: HTMLElement;
}

/**
 * The sidebar of the Scene view, with the sections that packages add: tabs along the right edge, and
 * the sections of one of them next to these. It floats over the view and is only as high as what is
 * in it, so that opening it does not move the scene. It is not there without any sections for what the
 * view shows: the scene or, in the UI view, only UI.
 */
export class SceneSidebar {
  private readonly tabStrip = h('div', { class: 'scene-sidebar-tabs' });
  private readonly bodies = h('div', { class: 'scene-sidebar-sections' });
  private readonly panel: HTMLElement;
  private readonly element: HTMLElement;
  private readonly tabs = new Map<string, Tab>();
  private readonly sections = new Map<string, Section>();
  private view: SidebarView = DEFAULT_SIDEBAR;

  /**
   * @param sceneView The sidebar is added after it, in an element of the same size.
   * @param onChange The user changed the sidebar.
   */
  constructor(
    private readonly sceneView: HTMLElement,
    private readonly editor: Pick<Editor, 'uiView' | 'setUiView' | 'events'>,
    private readonly onChange: (view: SidebarView) => void,
  ) {
    const edge = h('div', { class: 'scene-sidebar-edge' });
    edge.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const { width } = this.view;
      let moved = 0;
      startPointerDrag(edge, e, {
        move: (dx) => {
          moved += dx;
          this.view = { ...this.view, width: clampSidebarWidth(width - moved) };
          this.update();
        },
        end: () => this.onChange(this.view),
      });
    });
    this.panel = h('div', { class: 'scene-sidebar-panel' }, edge, this.bodies);
    this.element = h(
      'aside',
      { class: 'scene-sidebar', attrs: { 'aria-label': 'Scene view sidebar' } },
      this.panel,
      this.tabStrip,
    );
    sceneView.after(this.element);
    editor.events.on('ui-view-changed', () => this.update());
    this.update();
  }

  /** Shows it as it was left. */
  restore(view: SidebarView): void {
    this.view = view;
    this.update();
  }

  /** Opens the tab that was used last, or closes it. @returns Whether there is any tab now. */
  toggle(): boolean {
    const tabs = this.tabsInView();
    const [first] = tabs;
    if (first === undefined) return false;
    const tab = tabs.includes(this.view.tab) ? this.view.tab : first;
    this.change({ open: this.shownTab() === null, tab });
    return true;
  }

  /** @param key Remembers whether the section is unfolded. */
  addSection(key: string, { title, tab, view, opens }: SectionPlace): SidebarSection {
    const body = h('div', { class: 'component-body' });
    const header = h(
      'button',
      { class: 'component-header', attrs: { type: 'button' } },
      h('span', { class: 'foldout', text: '▾' }),
      h('span', { class: 'component-title', text: title }),
    );
    const element = h(
      'section',
      { class: 'component', attrs: { 'aria-label': title } },
      header,
      body,
    );
    const section: Section = { element, tab, view, opens };
    const unfold = (open: boolean): Partial<SidebarView> => ({
      sections: { ...this.view.sections, [key]: open },
    });
    header.addEventListener('click', () =>
      this.change(unfold(element.classList.contains('collapsed'))),
    );
    this.sections.set(key, section);
    const home = this.tabs.get(tab) ?? this.addTab(tab);
    home.body.append(element);
    this.update();
    return {
      body,
      show: () => {
        if (!this.isInView(section)) this.editor.setUiView(view === 'ui');
        const isFolded = element.classList.contains('collapsed');
        if (isFolded || this.shownTab() !== tab) {
          this.change({ open: true, tab, ...(isFolded ? unfold(true) : {}) });
        }
        element.scrollIntoView({ block: 'nearest' });
      },
      remove: () => {
        element.remove();
        if (this.sections.get(key) === section) this.sections.delete(key);
        if (home.body.childElementCount === 0 && this.tabs.get(tab) === home) {
          home.body.remove();
          home.button.remove();
          this.tabs.delete(tab);
        }
        this.update();
      },
    };
  }

  private addTab(title: string): Tab {
    const button = h('button', {
      class: 'scene-sidebar-tab',
      text: title,
      title: `${title} (N)`,
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () =>
      this.change({ open: this.shownTab() !== title, tab: title }),
    );
    const tab = { button, body: h('div') };
    this.tabs.set(title, tab);
    this.bodies.append(tab.body);
    // By name, so that a package that starts again gets its tab back where it was.
    const titles = [...this.tabs.keys()].sort((a, b) => a.localeCompare(b));
    this.tabStrip.append(...titles.map((name) => this.tabs.get(name)!.button));
    return tab;
  }

  /** Whether a section is for what the Scene view shows now. */
  private isInView({ view }: Section): boolean {
    return view === 'both' || (view === 'ui') === this.editor.uiView;
  }

  /** The tabs with a section for what the Scene view shows now. */
  private tabsInView(): string[] {
    const shown = new Set(
      [...this.sections.values()].filter((s) => this.isInView(s)).map(({ tab }) => tab),
    );
    return [...this.tabs.keys()].filter((title) => shown.has(title));
  }

  /** The tab of which the sections are shown. Null if the sidebar is closed. */
  private shownTab(tabs = this.tabsInView()): string | null {
    if (!this.view.open) return null;
    const [first = null] = tabs;
    // One that is not there may be of a package that is about to start again, or not for this view.
    const { tab } = this.view;
    if (tab === '') return first;
    return tabs.includes(tab) ? tab : null;
  }

  private change(changes: Partial<SidebarView>): void {
    this.view = { ...this.view, ...changes };
    this.update();
    this.onChange(this.view);
  }

  private update(): void {
    for (const [key, section] of this.sections) {
      const { element, opens } = section;
      element.hidden = !this.isInView(section);
      const isOpen = this.view.sections[key] ?? opens;
      element.classList.toggle('collapsed', !isOpen);
      element.querySelector('.component-header')?.setAttribute('aria-expanded', String(isOpen));
    }
    const tabs = this.tabsInView();
    const shown = this.shownTab(tabs);
    for (const [title, { button, body }] of this.tabs) {
      const isShown = title === shown;
      button.hidden = !tabs.includes(title);
      body.hidden = !isShown;
      button.classList.toggle('active', isShown);
      button.setAttribute('aria-expanded', String(isShown));
    }
    this.element.hidden = tabs.length === 0;
    this.panel.hidden = shown === null;
    this.panel.style.width = `${this.view.width}px`;
    // What else is at the right of the view moves aside, such as the gizmo in the corner.
    const covered = tabs.length === 0 ? 0 : TABS_WIDTH + (shown === null ? 0 : this.view.width + 4);
    this.sceneView.style.setProperty('--scene-sidebar', `${covered}px`);
  }
}
