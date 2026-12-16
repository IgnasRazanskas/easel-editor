import { PANEL_IDS, type PanelId } from './dock-tree';

/** The parts of the editor that keyboard commands such as Select All act on. */
export type FocusArea = PanelId;

/**
 * The panel an element is in, or null if it is outside the four panels (toolbar, menus). A tab
 * belongs to its panel, and the rest of the bar it is in to the panel that is open there.
 */
export function areaOf(target: EventTarget | null): FocusArea | null {
  if (!(target instanceof Element)) return null;
  const name = target.closest<HTMLElement>('[data-panel]')?.dataset['panel'];
  return PANEL_IDS.find((id) => id === name) ?? null;
}

/**
 * Remembers which panel the user last clicked or moved the keyboard focus into, like Unity's
 * "focused window". Clicking outside the panels (toolbar, menus) keeps the previous one.
 */
export class FocusTracker {
  private _area: FocusArea | null = null;

  constructor(root: Document | HTMLElement = document) {
    const update = (e: Event): void => {
      this._area = areaOf(e.target) ?? this._area;
    };
    // Capture, so panels that stop propagation (drags, the scene view) are still seen.
    root.addEventListener('pointerdown', update, true);
    root.addEventListener('focusin', update, true);
  }

  get area(): FocusArea | null {
    return this._area;
  }

  /** For when a panel becomes the one in use without a click, such as by filling the window. */
  moveTo(area: FocusArea): void {
    this._area = area;
  }
}
