/**
 * Dragging components by their headers. It follows the mouse itself instead of using HTML drag and
 * drop, during which the browser tells nothing about keys, such as `C` being held to copy.
 */
import type { GameObject } from '../core/game-object';
import { skipClick } from './box-select';
import { h } from './dom';
import { showNotification } from './notifications';

export interface DraggedComponent {
  type: string;
  /** The objects whose component is dragged, the active one last. */
  sources: readonly GameObject[];
}

/** What releasing the mouse somewhere does with a dragged component. */
export type ComponentDropSpot =
  | {
      /** Gets `markClass` while the mouse is here, to show where the component would go. */
      mark: Element;
      markClass: string;
      /** Holding `C` makes a difference here. */
      canCopy?: boolean;
      drop: (isCopy: boolean) => void;
    }
  /** It cannot be dropped here, and this is why. */
  | { refusal: string };

/** @param under What is under the mouse, at the height `y` of the window. */
export type ComponentDropTarget = (
  component: DraggedComponent,
  under: Element,
  y: number,
) => ComponentDropSpot | null;

const dropTargets = new WeakMap<Element, ComponentDropTarget>();

/** Lets components be dropped on an element and on what is in it. */
export function acceptComponentDrops(element: Element, target: ComponentDropTarget): void {
  dropTargets.set(element, target);
}

/** How far the mouse has to move before it is not a click anymore. */
const CLICK_TOLERANCE_PX = 4;

/** This close to the top or bottom of something that scrolls, it does. */
const SCROLL_EDGE_PX = 20;
const SCROLL_STEP_PX = 6;

/** The ghost with the component's name is this far from the mouse. */
const GHOST_OFFSET_PX = 12;

let isCopyKeyHeld = false;

function onCopyKey(e: KeyboardEvent): void {
  if (e.code === 'KeyC') isCopyKeyHeld = e.type === 'keydown';
}

function onBlur(e: Event): void {
  if (e.target === window) isCopyKeyHeld = false; // its release would be missed
}

/** `C` may be held before the drag starts, so it is followed all the time. */
export function watchCopyKey(): void {
  // Adding the same function again does nothing.
  window.addEventListener('keydown', onCopyKey, true);
  window.addEventListener('keyup', onCopyKey, true);
  window.addEventListener('blur', onBlur, true);
}

export interface ComponentDragOptions {
  component: DraggedComponent;
  /** The name shown next to the mouse. */
  title: string;
  /** Dimmed while its component is dragged. */
  section: Element;
}

/** Follows a component header that was pressed until it is dropped. Escape puts it back. */
export function startComponentDrag(start: PointerEvent, options: ComponentDragOptions): void {
  const { component, section } = options;
  const ghost = h('div', { class: 'component-drag-ghost' });
  const abort = new AbortController();
  const listen = { signal: abort.signal, capture: true };
  let state: 'pressed' | 'dragging' | 'cancelled' = 'pressed';
  let mouse = { x: start.clientX, y: start.clientY };
  let spot: ComponentDropSpot | null = null;
  let marked: { element: Element; className: string } | null = null;

  const mark = (next: typeof marked): void => {
    marked?.element.classList.remove(marked.className);
    marked = next;
    marked?.element.classList.add(marked.className);
  };

  const update = (): void => {
    const under = document.elementFromPoint(mouse.x, mouse.y);
    spot = under && spotAt(component, under, mouse.y);
    const drop = spot && 'drop' in spot ? spot : null;
    mark(drop && { element: drop.mark, className: drop.markClass });
    const isCopy = isCopyKeyHeld && drop?.canCopy === true;
    document.body.dataset['componentDrag'] = !drop ? 'none' : isCopy ? 'copy' : 'move';
    ghost.textContent = isCopy ? `Copy ${options.title}` : options.title;
    ghost.style.left = `${mouse.x + GHOST_OFFSET_PX}px`;
    ghost.style.top = `${mouse.y + GHOST_OFFSET_PX}px`;
  };

  const scroll = (): void => {
    if (state !== 'dragging') return;
    const scroller = scrollerOf(document.elementFromPoint(mouse.x, mouse.y));
    if (scroller) {
      const { top, bottom } = scroller.getBoundingClientRect();
      const before = scroller.scrollTop;
      if (mouse.y < top + SCROLL_EDGE_PX) scroller.scrollTop -= SCROLL_STEP_PX;
      else if (mouse.y > bottom - SCROLL_EDGE_PX) scroller.scrollTop += SCROLL_STEP_PX;
      if (scroller.scrollTop !== before) update();
    }
    requestAnimationFrame(scroll);
  };

  /** Removes what the drag shows. */
  const clear = (): void => {
    mark(null);
    ghost.remove();
    section.classList.remove('dragging');
    delete document.body.dataset['componentDrag'];
  };

  const finish = (): void => {
    if (state !== 'pressed') skipClick();
    state = 'cancelled';
    abort.abort();
    clear();
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== start.pointerId || state === 'cancelled') return;
      mouse = { x: e.clientX, y: e.clientY };
      if (state === 'pressed') {
        const distance = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
        if (distance <= CLICK_TOLERANCE_PX) return;
        state = 'dragging';
        section.classList.add('dragging');
        document.body.append(ghost);
        capturePointer(e.pointerId);
        requestAnimationFrame(scroll);
      }
      update();
    },
    listen,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== start.pointerId || e.button !== 0) return;
      const isDrop = state === 'dragging';
      if (isDrop) {
        mouse = { x: e.clientX, y: e.clientY };
        update(); // what is there now, which may have changed since the mouse moved
      }
      finish();
      if (!isDrop || !spot) return;
      if ('refusal' in spot) showNotification(spot.refusal);
      else spot.drop(isCopyKeyHeld);
    },
    listen,
  );
  window.addEventListener('pointercancel', finish, listen);
  window.addEventListener('blur', (e) => e.target === window && finish(), listen);
  window.addEventListener(
    'keydown',
    (e) => {
      if (state !== 'dragging') return;
      // No shortcuts meanwhile. Escape would clear the selection, for example.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        state = 'cancelled'; // until the mouse is released, so that is not a click
        clear();
      } else {
        update();
      }
    },
    listen,
  );
  window.addEventListener('keyup', () => state === 'dragging' && update(), listen);
}

function spotAt(component: DraggedComponent, under: Element, y: number): ComponentDropSpot | null {
  for (let node: Element | null = under; node; node = node.parentElement) {
    const target = dropTargets.get(node);
    if (target) return target(component, under, y);
  }
  return null;
}

/** What scrolls the element, or itself, if anything does. */
function scrollerOf(element: Element | null): Element | null {
  for (let node = element; node; node = node.parentElement) {
    if (node.scrollHeight <= node.clientHeight) continue;
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

/** Keeps the cursor and hover effects of other elements away while dragging. */
function capturePointer(pointerId: number): void {
  try {
    document.body.setPointerCapture(pointerId);
  } catch {
    // Only a convenience; the window sees the mouse as well.
  }
}
