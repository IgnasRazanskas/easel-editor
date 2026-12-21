/** Finding and showing what differs from what is saved, in the settings dialogs. */

/** Whether two settings would be written the same way. */
export const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Sets an element in bold with a `*` if its value is changed. Returns how many changes that is. */
export function markChanged(element: Element | null | undefined, isChanged: boolean): number {
  element?.classList.toggle('changed', isChanged);
  return isChanged ? 1 : 0;
}

/** Collects the fields of a tab, to mark and count the changed ones. */
export function changeTracker(): {
  /** A field made of a label and a control; its label gets marked. */
  field(element: HTMLElement, isChanged: () => boolean): HTMLElement;
  count(): number;
} {
  const fields: (() => number)[] = [];
  return {
    field(element, isChanged) {
      fields.push(() => markChanged(element.firstElementChild, isChanged()));
      return element;
    },
    count: () => fields.reduce((sum, field) => sum + field(), 0),
  };
}

/** Says below a list what was removed from it, since that has no row to mark. */
export function showRemoved(element: HTMLElement, names: readonly string[]): number {
  element.hidden = names.length === 0;
  element.textContent = names.length ? `Removed: ${names.join(', ')}` : '';
  markChanged(element, names.length > 0);
  return names.length;
}

/**
 * What has to move for the order `before` to become the order `after`, with as much as possible
 * staying where it is. Only looks at what is in both.
 * @param dragged What the user moved, which is picked over others that could have moved instead.
 */
export function movedItems<T>(
  before: readonly T[],
  after: readonly T[],
  dragged: ReadonlySet<T> = new Set(),
): Set<T> {
  const old = before.filter((item) => after.includes(item));
  const now = after.filter((item) => old.includes(item));
  // The heaviest common subsequence. Staying put counts a little less for what was dragged.
  const weight = (item: T): number => (dragged.has(item) ? 999 : 1000);
  const best = Array.from({ length: old.length + 1 }, () =>
    new Array<number>(now.length + 1).fill(0),
  );
  const at = (i: number, j: number): number => best[i]![j]!;
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) {
      const together = old[i] === now[j] ? at(i + 1, j + 1) + weight(old[i]!) : 0;
      best[i]![j] = Math.max(together, at(i + 1, j), at(i, j + 1));
    }
  }
  const moved = new Set(now);
  for (let i = 0, j = 0; i < old.length && j < now.length; ) {
    if (old[i] === now[j] && at(i, j) === at(i + 1, j + 1) + weight(old[i]!)) {
      moved.delete(old[i]!);
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return moved;
}
