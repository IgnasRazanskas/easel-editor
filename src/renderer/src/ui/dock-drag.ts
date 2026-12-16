import type { Rect } from '../viewport/marquee';
import { axisOf, sizeAfterSplit, type DockTarget, type PanelId, type Side } from './dock-tree';
import { h } from './dom';

/** Where an area with tabs is on screen. */
export interface GroupBox {
  tabs: readonly { panel: PanelId; rect: Rect }[];
  /** The bar with the tabs. */
  bar: Rect;
  /** Below the bar. */
  content: Rect;
}

/** What dropping a tab at some point does, and what to highlight while it is held there. */
export interface DropZone {
  target: DockTarget;
  preview: Rect;
}

/** How far the mouse has to move before it is not a click anymore. */
const CLICK_TOLERANCE_PX = 4;

/** At the sides of the window, a panel goes along the whole side. Less at the top: tabs are there. */
const WINDOW_EDGE_PX = 10;
const WINDOW_TOP_EDGE_PX = 4;

/** This close to a side of an area, as part of its size, a panel goes next to what is in it. */
const SIDE_SHARE = 0.25;

const INSERT_MARK_PX = 2;

/** Finds what dropping the tab of `panel` at a point does. Null if that changes nothing. */
export function dropZoneAt(
  panel: PanelId,
  x: number,
  y: number,
  dock: Rect,
  groups: readonly GroupBox[],
): DropZone | null {
  if (!contains(dock, x, y)) return null;
  const edge = nearestSide(dock, x, y);
  if (edge.distance < (edge.side === 'top' ? WINDOW_TOP_EDGE_PX : WINDOW_EDGE_PX)) {
    return splitZone(null, edge.side, dock);
  }

  const box = groups.find((g) => contains(g.bar, x, y) || contains(g.content, x, y));
  if (!box) return null;
  const others = box.tabs.filter((tab) => tab.panel !== panel);
  const last = others.at(-1);
  if (!last) return null; // it is there already, on its own

  if (contains(box.bar, x, y)) {
    const index = others.filter(({ rect }) => rect.x + rect.width / 2 < x).length;
    const next = others[index];
    const at = next ? next.rect.x : last.rect.x + last.rect.width;
    return {
      target: { kind: 'tab', beside: last.panel, index },
      preview: { ...box.bar, x: at - INSERT_MARK_PX / 2, width: INSERT_MARK_PX },
    };
  }

  const { side, share } = nearestSide(box.content, x, y);
  if (share < SIDE_SHARE) return splitZone(last.panel, side, box.content);
  if (others.length < box.tabs.length) return null; // it is a tab of this area already
  return {
    target: { kind: 'tab', beside: last.panel, index: others.length },
    preview: box.content,
  };
}

function splitZone(beside: PanelId | null, side: Side, area: Rect): DropZone {
  const isRow = axisOf(side) === 'x';
  const extent = isRow ? area.width : area.height;
  const size = sizeAfterSplit(beside, extent);
  const preview = { ...area, ...(isRow ? { width: size } : { height: size }) };
  if (side === 'right') preview.x += extent - size;
  if (side === 'bottom') preview.y += extent - size;
  return { target: { kind: 'split', beside, side, extent }, preview };
}

function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

/** The side of an area that is closest, relative to its size, so corners are divided evenly. */
function nearestSide(
  area: Rect,
  x: number,
  y: number,
): { side: Side; distance: number; share: number } {
  const left = x - area.x;
  const top = y - area.y;
  const sides = [
    { side: 'left' as const, distance: left, share: left / area.width },
    { side: 'right' as const, distance: area.width - left, share: 1 - left / area.width },
    { side: 'top' as const, distance: top, share: top / area.height },
    { side: 'bottom' as const, distance: area.height - top, share: 1 - top / area.height },
  ];
  return sides.reduce((a, b) => (b.share < a.share ? b : a));
}

export interface TabDragOptions {
  /** The highlight of where the tab would go is put in here. */
  dock: HTMLElement;
  zoneAt: (x: number, y: number) => DropZone | null;
  drop: (target: DockTarget) => void;
}

/** Follows a tab that was pressed until it is dropped. Escape puts it back. */
export function startTabDrag(tab: HTMLElement, start: PointerEvent, options: TabDragOptions): void {
  const { dock } = options;
  const preview = h('div', { class: 'dock-preview' });
  const abort = new AbortController();
  const listen = { signal: abort.signal, capture: true };
  let isDragging = false;
  let zone: DropZone | null = null;

  const finish = (): void => {
    abort.abort();
    preview.remove();
    tab.classList.remove('dragging');
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== start.pointerId) return;
      if (!isDragging) {
        const distance = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
        if (distance <= CLICK_TOLERANCE_PX) return;
        isDragging = true;
        tab.classList.add('dragging');
        capturePointer(tab, e.pointerId);
      }
      zone = options.zoneAt(e.clientX, e.clientY);
      if (!zone) {
        preview.remove();
        return;
      }
      const origin = dock.getBoundingClientRect();
      const { x, y, width, height } = zone.preview;
      Object.assign(preview.style, {
        left: `${x - origin.left}px`,
        top: `${y - origin.top}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      if (!preview.isConnected) dock.append(preview);
    },
    listen,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== start.pointerId || e.button !== 0) return;
      finish();
      if (zone) options.drop(zone.target);
    },
    listen,
  );
  window.addEventListener('pointercancel', finish, listen);
  window.addEventListener('blur', (e) => e.target === window && finish(), listen);
  window.addEventListener(
    'keydown',
    (e) => {
      if (!isDragging) return;
      // No shortcuts meanwhile. Escape would clear the selection, for example.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') finish();
    },
    listen,
  );
}

/** Keeps the cursor and hover effects of other elements away while dragging. */
function capturePointer(element: HTMLElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Only a convenience; the window sees the mouse as well.
  }
}
