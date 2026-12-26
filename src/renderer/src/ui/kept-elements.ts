/** One element of a list: what it is for, what it shows and how it is made. */
export interface ListItem<Key> {
  key: Key;
  /** Everything it shows that can change. It is only made again when this is not the same as before. */
  look: object;
  build: () => HTMLElement;
}

/**
 * The elements of a list that can be long, such as the rows of a tree. Drawing the list again keeps
 * the elements that show the same as before: making thousands of them, and letting the browser work
 * out where they go, takes so long that every edit would hang for a moment.
 */
export class KeptElements<Key> {
  private elements = new Map<Key, HTMLElement>();
  private readonly looks = new WeakMap<HTMLElement, string>();

  constructor(private readonly parent: Element) {}

  /** The elements as they were drawn last, in their order. */
  get drawn(): ReadonlyMap<Key, HTMLElement> {
    return this.elements;
  }

  /** Makes these the only children of the parent. */
  draw(items: Iterable<ListItem<Key>>): void {
    const before = this.elements;
    this.elements = new Map();
    const children: HTMLElement[] = [];
    for (const { key, look, build } of items) {
      const text = JSON.stringify(look);
      let element = before.get(key);
      if (!element || this.looks.get(element) !== text || this.elements.has(key)) {
        element = build();
        this.looks.set(element, text);
      }
      this.elements.set(key, element);
      children.push(element);
    }
    setChildren(this.parent, children);
  }

  /** Makes an element again the next time, because something else than its look was changed. */
  remake(element: HTMLElement): void {
    this.looks.delete(element);
  }
}

/** Gives an element these children, in this order. Those that it has already are moved if needed. */
export function setChildren(parent: Element, children: readonly Element[]): void {
  const wanted = new Set<Node>(children);
  const kept = [...parent.childNodes].filter((child) => wanted.has(child));
  if (kept.length === 0) {
    // Faster than one by one.
    const all = document.createDocumentFragment();
    for (const child of children) all.append(child);
    parent.replaceChildren(all);
    return;
  }
  for (const child of [...parent.childNodes]) if (!wanted.has(child)) child.remove();
  const places = new Map(kept.map((child, place) => [child, place]));
  const staying = inOrder(
    children.filter((child) => places.has(child)),
    (child) => places.get(child)!,
  );
  let next: Element | null = null;
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i]!;
    if (!staying.has(child)) parent.insertBefore(child, next);
    next = child;
  }
}

/** As many of the items as possible whose places go up already, so that few have to be moved. */
function inOrder<T>(items: readonly T[], placeOf: (item: T) => number): Set<T> {
  const places = items.map(placeOf);
  /** For each length, the item at the end of the row of that length that ends at the lowest place. */
  const ends: number[] = [];
  const previous: number[] = [];
  places.forEach((place, item) => {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (places[ends[middle]!]! < place) low = middle + 1;
      else high = middle;
    }
    previous.push(ends[low - 1] ?? -1);
    ends[low] = item;
  });
  const staying = new Set<T>();
  for (let item = ends.at(-1) ?? -1; item >= 0; item = previous[item]!) staying.add(items[item]!);
  return staying;
}
