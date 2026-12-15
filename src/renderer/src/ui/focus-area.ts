/** The parts of the editor that keyboard commands such as Select All act on. */
export type FocusArea = 'hierarchy' | 'scene' | 'inspector' | 'project';

const AREAS: readonly FocusArea[] = ['hierarchy', 'scene', 'inspector', 'project'];

/** The area an element is in, or null if it is outside the four panels (toolbar, menus). */
export function areaOf(target: EventTarget | null): FocusArea | null {
  if (!(target instanceof Element)) return null;
  const panel = target.closest('.panel');
  if (!panel) return null;
  return AREAS.find((area) => panel.classList.contains(`area-${area}`)) ?? null;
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
}
