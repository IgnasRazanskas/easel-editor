/**
 * Whether a press has to close an open popup: with any mouse button, anywhere outside of it.
 * A left press on the button that opened it does not, as the click that follows closes it.
 */
export function isPressOutside(
  { target, button }: PointerEvent,
  popup: Element,
  opener: Element | null,
): boolean {
  if (!(target instanceof Node) || popup.contains(target)) return false;
  return button !== 0 || !opener?.contains(target);
}

/**
 * Closes open popovers as soon as a mouse button is pressed outside of them. The browser itself
 * waits until the left button is let go, and ignores the others. A popover inside of another one
 * can close alone.
 */
export function closePopoversOnPress(): void {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const button = e.target instanceof Element ? e.target.closest('button') : null;
      const popovers = document.querySelectorAll<HTMLElement>('[popover="auto"]:popover-open');
      for (const popover of popovers) {
        const opener = button?.popoverTargetElement === popover ? button : null;
        if (isPressOutside(e, popover, opener)) popover.hidePopover();
      }
    },
    // Before the pressed control takes focus or stops the event, as gizmos do.
    { capture: true },
  );
}
