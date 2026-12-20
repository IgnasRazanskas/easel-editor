/** How far the mouse may move during a right click, in pixels. More is a drag that flies the camera. */
const CLICK_TOLERANCE_PX = 4;
/** How long after letting go of the button the browser may take to ask for a context menu. */
const MENU_REQUEST_MS = 300;

/**
 * Tells when the right mouse button is pressed and released on an element without moving the
 * mouse. Holding it and moving flies the camera instead, which is not a click.
 *
 * It reports the click when the browser asks for a context menu, not when the button is let go:
 * on Windows and Linux that request comes right after, and a menu opened earlier would be closed
 * by it.
 * @param onClick Gets where the button was pressed, in viewport coordinates.
 * @returns A function that stops listening.
 */
export function listenForRightClick(
  element: HTMLElement,
  onClick: (x: number, y: number) => void,
): () => void {
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const capture = { ...options, capture: true };
  let press: { pointerId: number; x: number; y: number; moved: number } | null = null;
  /** A click whose context menu request has not come yet. */
  let released: { x: number; y: number } | null = null;
  /** The request came while the button was down, as on macOS: report at the release. */
  let requested = false;
  let expire: number | undefined;

  const forget = (): void => {
    press = null;
    released = null;
    requested = false;
    window.clearTimeout(expire);
  };

  element.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 2) return;
      forget();
      press = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    },
    options,
  );
  // The camera captures the pointer and may lock it, so the window sees the rest of the press.
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      // A locked pointer does not move, so its movement is what counts.
      press.moved = document.pointerLockElement
        ? press.moved + Math.hypot(e.movementX, e.movementY)
        : Math.hypot(e.clientX - press.x, e.clientY - press.y);
    },
    capture,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (!press || e.button !== 2 || e.pointerId !== press.pointerId) return;
      const { x, y, moved } = press;
      const wasRequested = requested;
      forget();
      if (moved > CLICK_TOLERANCE_PX) return;
      if (wasRequested) {
        onClick(x, y);
        return;
      }
      released = { x, y };
      expire = window.setTimeout(forget, MENU_REQUEST_MS);
    },
    capture,
  );
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (released) {
        const { x, y } = released;
        e.preventDefault();
        forget();
        onClick(x, y);
      } else if (press) {
        e.preventDefault();
        requested = true;
      }
    },
    capture,
  );
  window.addEventListener('pointercancel', forget, options);
  window.addEventListener('blur', forget, options);
  return () => {
    abort.abort();
    forget();
  };
}
