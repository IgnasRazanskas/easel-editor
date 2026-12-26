/** How long every frame is still drawn after Easel was last in use. */
export const KEEP_UP_MS = 2000;
/** The time between two pictures while Easel is not in use. */
export const BACKGROUND_INTERVAL_MS = 250;

/**
 * Decides which frames the scene view draws. While the user is in another window, such as the game,
 * a few pictures per second are enough, which leaves the graphics card and the processor to that
 * window. They are not left out altogether, so what changes meanwhile, such as an image that is
 * loaded, still appears.
 */
export class DrawPace {
  /** Whether frames may be left out at all, which the user can turn off. */
  drawsLessInBackground = true;
  private lastUse = -Infinity;
  private lastDrawn = -Infinity;

  constructor(private readonly isInUse: () => boolean = isWindowInUse) {}

  /** Draws every frame for a while, whether Easel is in use or not. */
  keepUp(now = performance.now()): void {
    this.lastUse = now;
  }

  /**
   * Call once for each frame that could be drawn.
   * @param isMoving Something moves by itself, which has to look smooth.
   * @returns Whether to draw it.
   */
  next(isMoving: boolean, now = performance.now()): boolean {
    if (!this.drawsLessInBackground || isMoving || this.isInUse()) this.keepUp(now);
    const isIdle = now - this.lastUse >= KEEP_UP_MS;
    if (isIdle && now - this.lastDrawn < BACKGROUND_INTERVAL_MS) return false;
    this.lastDrawn = now;
    return true;
  }
}

/** The window has the focus, or the pointer is over it, even if it does not move. */
function isWindowInUse(): boolean {
  return document.hasFocus() || document.documentElement.matches(':hover');
}
