/** How far the mouse may move during a right click, in pixels. More is a drag that flies the camera. */
export const CLICK_TOLERANCE_PX = 4;
/** How long the button may be down for a right click. Holding it longer is for flying the camera. */
export const CLICK_MS = 400;
/** These fly the camera while the right button is down, however short that is. */
export const FLY_KEYS: ReadonlySet<string> = new Set([
  ...['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'],
]);
/** How long after letting go of the button the browser may take to ask for a context menu. */
const MENU_REQUEST_MS = 300;

/**
 * Tells when the right mouse button is pressed and soon released on an element without moving the
 * mouse. Holding it, moving, or pressing one of the {@link FLY_KEYS} flies the camera instead, which
 * is not a click.
 *
 * It goes by the button only. The browser asks for a context menu at another time on each system,
 * and not at all while the pointer is locked. Its request is stopped, because it would close the
 * menu that the click has opened.
 * @param onClick Gets where the button was pressed, in viewport coordinates.
 * @returns A function that stops listening.
 */
export function listenForRightClick(
  element: HTMLElement,
  onClick: (x: number, y: number) => void,
): () => void {
  const abort = new AbortController();
  const capture = { signal: abort.signal, capture: true };
  let press: { pointerId: number; x: number; y: number; time: number } | null = null;
  let isFlight = false;
  /** Until when a context menu request belongs to the last press. */
  let ignoreUntil = 0;

  // Before the listener below, which sees the same press if it is on the element.
  window.addEventListener(
    'pointerdown',
    () => {
      press = null;
      ignoreUntil = 0;
    },
    capture,
  );
  element.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 2) return;
      press = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, time: performance.now() };
      isFlight = false;
    },
    { signal: abort.signal },
  );
  // The camera captures the pointer, so the window sees the rest of the press.
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_TOLERANCE_PX)
        isFlight = true;
    },
    capture,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (press && FLY_KEYS.has(e.code)) isFlight = true;
    },
    capture,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (!press || e.button !== 2 || e.pointerId !== press.pointerId) return;
      const { x, y, time } = press;
      const now = performance.now();
      press = null;
      ignoreUntil = now + MENU_REQUEST_MS;
      if (!isFlight && now - time < CLICK_MS) onClick(x, y);
    },
    capture,
  );
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!press && performance.now() >= ignoreUntil) return;
      e.preventDefault();
      e.stopPropagation();
    },
    capture,
  );
  const forget = (): void => {
    press = null;
  };
  window.addEventListener('pointercancel', forget, { signal: abort.signal });
  window.addEventListener('blur', forget, { signal: abort.signal });
  return () => abort.abort();
}
