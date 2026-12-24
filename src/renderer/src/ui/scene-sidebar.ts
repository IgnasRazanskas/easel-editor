import { h } from './dom';
import { icon } from './icons';
import { startPointerDrag } from './pointer-drag';

/** How the user left the sidebar of the Scene view. */
export interface SidebarView {
  open: boolean;
  /** In pixels. */
  width: number;
  /** Whether a section is unfolded, for those that the user folded or unfolded. */
  sections: Record<string, boolean>;
}

export const DEFAULT_SIDEBAR: Readonly<SidebarView> = { open: true, width: 260, sections: {} };

const MIN_WIDTH = 160;
const MAX_WIDTH = 600;

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
}

export interface SidebarSection {
  /** Empty, for what is in the section. */
  readonly body: HTMLElement;
  /** Opens the sidebar and unfolds the section. */
  show(): void;
  remove(): void;
}

/**
 * The sidebar at the right of the Scene view, with the sections that packages add. It is not there
 * without any. The view gets narrower while it is open, so that nothing of the scene is behind it.
 */
export class SceneSidebar {
  private readonly body = h('div', { class: 'scene-sidebar-sections' });
  private readonly element: HTMLElement;
  private readonly handle = h('button', {
    class: 'scene-sidebar-handle',
    attrs: { type: 'button' },
  });
  private readonly sections = new Map<string, { element: HTMLElement; opens: boolean }>();
  private view: SidebarView = DEFAULT_SIDEBAR;

  /**
   * @param sceneView It is next to the sidebar, in an element that has room for both.
   * @param onChange The user changed the sidebar.
   */
  constructor(
    private readonly sceneView: HTMLElement,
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
    this.element = h(
      'aside',
      { class: 'scene-sidebar', attrs: { 'aria-label': 'Scene view sidebar' } },
      edge,
      this.body,
    );
    this.handle.append(icon('caret'));
    this.handle.addEventListener('click', () => this.toggle());
    sceneView.after(this.element, this.handle);
    this.update();
  }

  /** Shows it as it was left. */
  restore(view: SidebarView): void {
    this.view = view;
    for (const [key, section] of this.sections) this.fold(key, section);
    this.update();
  }

  /** @returns Whether there is a sidebar to open or close. */
  toggle(open = !this.view.open): boolean {
    if (this.sections.size === 0) return false;
    if (open !== this.view.open) this.change({ open });
    return true;
  }

  /** @param key Remembers whether the section is unfolded. */
  addSection(key: string, title: string, opens: boolean): SidebarSection {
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
    const section = { element, opens };
    const setOpen = (open: boolean): void =>
      this.change({ sections: { ...this.view.sections, [key]: open } });
    header.addEventListener('click', () => setOpen(element.classList.contains('collapsed')));
    this.sections.set(key, section);
    this.body.append(element);
    this.fold(key, section);
    this.update();
    return {
      body,
      show: () => {
        this.toggle(true);
        if (element.classList.contains('collapsed')) setOpen(true);
        element.scrollIntoView({ block: 'nearest' });
      },
      remove: () => {
        element.remove();
        if (this.sections.get(key) === section) this.sections.delete(key);
        this.update();
      },
    };
  }

  private change(changes: Partial<SidebarView>): void {
    this.view = { ...this.view, ...changes };
    for (const [key, section] of this.sections) this.fold(key, section);
    this.update();
    this.onChange(this.view);
  }

  private fold(key: string, { element, opens }: { element: HTMLElement; opens: boolean }): void {
    const isOpen = this.view.sections[key] ?? opens;
    element.classList.toggle('collapsed', !isOpen);
    element.querySelector('.component-header')?.setAttribute('aria-expanded', String(isOpen));
  }

  private update(): void {
    const isThere = this.sections.size > 0;
    const isOpen = isThere && this.view.open;
    const width = isOpen ? `${this.view.width}px` : '0px';
    this.element.hidden = !isOpen;
    this.element.style.width = width;
    // Both are placed by hand, because the Scene view fills its panel in every other case.
    this.sceneView.style.right = isOpen ? width : '';
    this.handle.style.right = width;
    this.handle.hidden = !isThere;
    this.handle.classList.toggle('open', isOpen);
    const label = isOpen ? 'Hide the sidebar (N)' : 'Show the sidebar (N)';
    this.handle.title = label;
    this.handle.setAttribute('aria-label', label);
    this.handle.setAttribute('aria-expanded', String(isOpen));
  }
}
