export interface PointerDragOptions {
  /**
   * Hide the cursor and keep it where the drag started, reporting raw movement instead
   * (pointer lock). Used for scrubbing values and for looking around in the scene view.
   */
  lockPointer?: boolean;
  /**
   * Leaves the pointer alone until it moved more than `distance` pixels or the button was down for
   * `time` milliseconds, so that a click can be told from a drag.
   */
  startAfter?: { distance: number; time: number };
  /** Called with the movement since the last call, in CSS pixels. */
  move(dx: number, dy: number, event: PointerEvent): void;
  end?(): void;
}

/**
 * Tracks a drag that started with `event` on `element` until the button is released.
 * With `lockPointer`, the cursor is hidden and stays put; it reappears where it was.
 */
export function startPointerDrag(
  element: HTMLElement,
  event: PointerEvent,
  options: PointerDragOptions,
): void {
  const button = event.button;
  let lastX = event.clientX;
  let lastY = event.clientY;
  const abort = new AbortController();
  const signal = abort.signal;

  let locked = false;
  let started = false;
  const start = (): void => {
    if (started || signal.aborted) return;
    started = true;
    if (!options.lockPointer) return;
    requestLock(element).then(
      () => {
        // The button may already be up if the lock took a moment.
        if (signal.aborted) {
          if (document.pointerLockElement === element) document.exitPointerLock();
        } else {
          locked = document.pointerLockElement === element;
        }
      },
      () => undefined, // Lock refused: fall back to normal dragging.
    );
  };
  const { startAfter } = options;
  if (startAfter) window.setTimeout(start, startAfter.time);
  else start();
  try {
    element.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is a convenience; dragging still works without it.
  }

  const finish = (): void => {
    if (signal.aborted) return;
    abort.abort();
    if (document.pointerLockElement === element) document.exitPointerLock();
    options.end?.();
  };

  const onMove = (e: PointerEvent): void => {
    if (!started && startAfter) {
      const moved = Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY);
      if (moved <= startAfter.distance) return;
      start(); // and report the whole movement so far
    }
    let dx: number;
    let dy: number;
    if (locked || document.pointerLockElement === element) {
      dx = e.movementX;
      dy = e.movementY;
    } else {
      dx = e.clientX - lastX;
      dy = e.clientY - lastY;
    }
    lastX = e.clientX;
    lastY = e.clientY;
    options.move(dx, dy, e);
  };

  // While locked, events go to the locked element rather than the captured one, so listen on
  // the document to catch both.
  document.addEventListener('pointermove', onMove, { signal });
  document.addEventListener(
    'pointerup',
    (e) => {
      if (e.button === button) finish();
    },
    { signal },
  );
  document.addEventListener('pointercancel', finish, { signal });
  window.addEventListener('blur', finish, { signal });
  document.addEventListener(
    'pointerlockchange',
    () => {
      // Esc or the OS released the lock: end the drag rather than leave it stuck.
      if (locked && document.pointerLockElement !== element) finish();
    },
    { signal },
  );
}

/**
 * On Windows, a lock usually moves the hidden cursor back to the middle of the window whenever it comes
 * near the edge, which can count as movement and make the view jump. It does not if the movement comes
 * from the mouse itself. The start code of games does the same, see `steadyPointerLock` in `startup.js`.
 */
async function requestLock(element: HTMLElement): Promise<void> {
  if (navigator.userAgent.includes('Windows')) {
    try {
      await element.requestPointerLock({ unadjustedMovement: true });
      return;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotSupportedError')) throw error;
    }
  }
  await element.requestPointerLock();
}
