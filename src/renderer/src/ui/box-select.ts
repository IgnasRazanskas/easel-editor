import { rectFromCorners } from '../viewport/marquee';
import { h } from './dom';

export interface BoxSelectOptions {
  /** The scrolling element to drag in. It must be positioned, because the box is put in it. */
  area: HTMLElement;
  /** What can be selected. Asked for again while dragging, because it can be rendered again. */
  items: () => Iterable<HTMLElement>;
  /** Whether pressing the mouse here starts a box, rather than a click or drag of an item. */
  canStart: (target: Element) => boolean;
  /** The box appears; remember what is selected now. */
  begin: () => void;
  /**
   * Other items are in the box than before.
   * @param additive Ctrl, Cmd or Shift is held, to keep what was selected.
   */
  update: (inside: HTMLElement[], additive: boolean) => void;
  /** Escape was pressed; go back to what was selected before. */
  cancel: () => void;
}

/** How far the mouse has to move before it is not a click anymore. */
const CLICK_TOLERANCE_PX = 4;

/** How much of the distance to the edge of the area is scrolled per frame, and the most it can be. */
const SCROLL_RATE = 0.2;
const MAX_SCROLL_PX = 24;

/** Lets the user select items by dragging a box around them, like files in Explorer. */
export function attachBoxSelect(options: BoxSelectOptions): void {
  options.area.addEventListener('pointerdown', (e) => {
    const { area } = options;
    if (e.button !== 0 || !options.canStart(e.target as Element)) return;
    const { x, y } = toContent(area, e);
    const isOnScrollbar =
      x - area.scrollLeft >= area.clientWidth || y - area.scrollTop >= area.clientHeight;
    if (!isOnScrollbar) startBox(options, e, { x, y });
  });
}

function startBox(
  options: BoxSelectOptions,
  start: PointerEvent,
  corner: { x: number; y: number },
): void {
  const { area } = options;
  const box = h('div', { class: 'marquee active' });
  const abort = new AbortController();
  const listen = { signal: abort.signal, capture: true };
  let state: 'pressed' | 'dragging' | 'cancelled' = 'pressed';
  let last = start;
  /** The items in the box and how they are selected, to only tell about changes. */
  let shown: { items: HTMLElement[]; additive: boolean } | null = null;

  const update = (): void => {
    const rect = rectFromCorners(
      corner,
      toContent(area, last),
      area.scrollWidth,
      area.scrollHeight,
    );
    Object.assign(box.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    if (!box.isConnected) area.append(box); // also if the area was rendered again

    const origin = originOf(area);
    const left = origin.x + rect.x;
    const top = origin.y + rect.y;
    const items = [...options.items()].filter((item) => {
      const r = item.getBoundingClientRect();
      return (
        r.left < left + rect.width && r.right > left && r.top < top + rect.height && r.bottom > top
      );
    });
    const additive = last.ctrlKey || last.metaKey || last.shiftKey;
    const isSame =
      shown?.additive === additive &&
      shown.items.length === items.length &&
      shown.items.every((item, i) => item === items[i]);
    if (isSame) return;
    shown = { items, additive };
    options.update(items, additive);
  };

  /** Scrolls while the mouse is outside of the area, faster if it is further away. */
  const scroll = (): void => {
    if (state !== 'dragging') return;
    const r = area.getBoundingClientRect();
    const before = [area.scrollLeft, area.scrollTop];
    area.scrollLeft += scrollStep(last.clientX, r.left, r.right);
    area.scrollTop += scrollStep(last.clientY, r.top, r.bottom);
    if (before[0] !== area.scrollLeft || before[1] !== area.scrollTop) update();
    requestAnimationFrame(scroll);
  };

  const finish = (): void => {
    if (state !== 'pressed') skipClick();
    state = 'cancelled';
    abort.abort();
    box.remove();
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== start.pointerId || state === 'cancelled') return;
      last = e;
      if (state === 'pressed') {
        const distance = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
        if (distance <= CLICK_TOLERANCE_PX) return;
        state = 'dragging';
        capturePointer(area, e.pointerId);
        options.begin();
        requestAnimationFrame(scroll);
      }
      update();
    },
    listen,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId === start.pointerId && e.button === 0) finish();
    },
    listen,
  );
  window.addEventListener('pointercancel', finish, listen);
  window.addEventListener('blur', (e) => e.target === window && finish(), listen);
  // The mouse may have been pressed on something that can be dragged itself.
  window.addEventListener(
    'dragstart',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    listen,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || state !== 'dragging') return;
      // Not for the editor's shortcuts: there Escape would clear the selection.
      e.preventDefault();
      e.stopPropagation();
      state = 'cancelled'; // until the mouse is released, so that is not a click
      box.remove();
      options.cancel();
    },
    listen,
  );
}

/** Where the top left corner of the area's content is in the window. It moves when scrolling. */
function originOf(area: HTMLElement): { x: number; y: number } {
  const rect = area.getBoundingClientRect();
  return {
    x: rect.left + area.clientLeft - area.scrollLeft,
    y: rect.top + area.clientTop - area.scrollTop,
  };
}

function toContent(area: HTMLElement, e: PointerEvent): { x: number; y: number } {
  const origin = originOf(area);
  return { x: e.clientX - origin.x, y: e.clientY - origin.y };
}

function scrollStep(mouse: number, start: number, end: number): number {
  const outside = mouse < start ? mouse - start : mouse > end ? mouse - end : 0;
  const step = Math.ceil(Math.abs(outside) * SCROLL_RATE);
  return Math.sign(outside) * Math.min(MAX_SCROLL_PX, step);
}

/** Keeps the cursor and hover effects of other elements away while dragging. */
function capturePointer(element: HTMLElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Only a convenience; the window sees the mouse as well.
  }
}

/** Releasing the mouse after a drag counts as a click, which would change the selection again. */
export function skipClick(): void {
  const skip = (e: MouseEvent): void => e.stopPropagation();
  window.addEventListener('click', skip, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', skip, { capture: true }));
}
