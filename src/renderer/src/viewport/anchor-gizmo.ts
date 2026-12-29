/**
 * The math of the arrows that show and move the anchor of a UI Element. Kept apart from the view so it
 * can be tested without a graphics device.
 */

import type { Quad } from '../core/ui-anchors';
import { RECT_HANDLES, type RectHandle } from './rect-gizmo';

/** One arrow for each corner of the anchor. They all point to the same place if nothing is stretched. */
export const ANCHOR_ARROWS = RECT_HANDLES.filter(({ x, y }) => x !== 0 && y !== 0);

/** Dots where arrows meet, which move those together: 0 is both sides of an axis. */
export const ANCHOR_DOTS: readonly RectHandle[] = [
  { x: 0, y: 0 },
  ...RECT_HANDLES.filter(({ x, y }) => (x === 0) !== (y === 0)),
];

/** Whether the arrows that a dot moves meet there now. */
export function hasDot([left, bottom, right, top]: Quad, { x, y }: RectHandle): boolean {
  return (x === 0) === (left === right) && (y === 0) === (bottom === top);
}

/** Where a handle is, from 0 to 1 along each axis of what the Element is in. */
export function anchorPoint([left, bottom, right, top]: Quad, { x, y }: RectHandle): Point {
  return { x: x === 1 ? right : left, y: y === 1 ? top : bottom };
}

interface Point {
  x: number;
  y: number;
}

/** Where a dragged anchor stops, all from 0 to 1 along an axis. */
export interface AnchorStops {
  /** Places that pull it in, and from how far, for each axis. */
  magnets: readonly [readonly number[], readonly number[]];
  reach: readonly [number, number];
  /** Go in whole steps of 5% instead. */
  steps: boolean;
}

/** The engine does not stretch an Element whose anchors are closer together. */
const MIN_STRETCH = 0.0015;

/** The anchor after dragging a handle by `delta`. It stays inside, and its sides never cross. */
export function dragAnchor(
  anchor: Quad,
  handle: RectHandle,
  delta: readonly [number, number],
  { magnets, reach, steps }: AnchorStops,
): Quad {
  const next: [number, number, number, number] = [...anchor];
  for (const axis of [0, 1] as const) {
    const [low, high] = axis === 0 ? ([0, 2] as const) : ([1, 3] as const);
    const side = axis === 0 ? handle.x : handle.y;
    const from = anchor[side === 1 ? high : low];
    /** The side that stays, if the drag moves only one. */
    const other = side === 0 ? null : anchor[side === 1 ? low : high];

    const wanted = Math.min(1, Math.max(0, from + delta[axis]));
    let value: number;
    if (steps) {
      value = Math.round(wanted * 20) / 20;
    } else {
      const places = other === null ? magnets[axis] : [...magnets[axis], other];
      const [nearest = Infinity] = places.toSorted(
        (a, b) => Math.abs(a - wanted) - Math.abs(b - wanted),
      );
      const isPulled = Math.abs(nearest - wanted) <= reach[axis];
      value = isPulled ? nearest : Math.round(wanted * 1000) / 1000;
    }
    if (other !== null) {
      value = side === 1 ? Math.max(value, other) : Math.min(value, other);
      if (Math.abs(value - other) < MIN_STRETCH) value = other;
    }
    if (side !== 1) next[low] = value;
    if (side !== -1) next[high] = value;
  }
  return next;
}
