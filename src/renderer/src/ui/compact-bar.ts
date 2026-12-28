/**
 * Gives a bar the class `compact` while its parts do not fit next to each other in one row, so that
 * they can leave out text before they go on in a second one.
 * @param panel What the bar is in. Its size must not depend on that of the bar.
 */
export function compactWhenNarrow(bar: HTMLElement, panel: HTMLElement): void {
  const fit = (): void => {
    bar.classList.remove('compact');
    bar.classList.toggle('compact', isWrapped(bar));
  };
  new ResizeObserver(fit).observe(panel);
  // Such as another gizmo space, whose name has another width, or the bar of prefab mode.
  new MutationObserver(fit).observe(bar, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: ['hidden'],
  });
}

/** Whether the last part of the bar is below the first one. */
function isWrapped(bar: HTMLElement): boolean {
  const parts = ([...bar.children] as HTMLElement[]).filter((part) => !part.hidden);
  const first = parts[0];
  const last = parts.at(-1);
  // Parts of one row are in its middle, so those of different heights do not start at the same place.
  return !!first && !!last && last.offsetTop > first.offsetTop + first.offsetHeight / 2;
}
