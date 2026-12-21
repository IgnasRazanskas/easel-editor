/**
 * The math of the rect gizmo, which resizes and moves a UI Element by its rectangle. Kept apart
 * from the view so it can be tested without a graphics device.
 */

/** Which part of the rectangle is dragged: -1, 0 or 1 per axis. `{ x: 0, y: 0 }` is the inside. */
export interface RectHandle {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

/** The eight handles: corners and the middles of the edges, counterclockwise from bottom left. */
export const RECT_HANDLES: readonly RectHandle[] = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
];

/** An Element as the rect gizmo sees it when a drag starts. */
export interface RectState {
  /** The size it has now, in its own units. On a stretched axis that comes from the margins. */
  width: number;
  height: number;
  /** Left, bottom, right, top, from 0 to 1. Different values along an axis stretch that axis. */
  anchor: readonly [number, number, number, number];
  pivot: readonly [number, number];
  /** Left, bottom, right, top, used on stretched axes only. */
  margin: readonly [number, number, number, number];
}

/** What a drag changes. */
export interface RectEdit {
  /** The new size. Only saved on axes that are not stretched. */
  width: number;
  height: number;
  margin: [number, number, number, number];
  /**
   * How far the pivot moved, in the Element's own units along its own X and Y. Zero on stretched
   * axes, where the margins place the Element.
   */
  shift: [number, number];
}

export function isStretched(anchor: RectState['anchor'], axis: 0 | 1): boolean {
  return anchor[axis] !== anchor[axis + 2];
}

/**
 * The Element after dragging a handle by `delta`, in the Element's own units from where the drag
 * started. Edges and corners move only the edges they touch, keeping the others in place; the
 * inside moves the whole rectangle. The size never goes below zero.
 */
export function dragRect(
  state: RectState,
  handle: RectHandle,
  delta: readonly [number, number],
): RectEdit {
  const size: [number, number] = [state.width, state.height];
  const margin: RectEdit['margin'] = [...state.margin];
  const shift: [number, number] = [0, 0];
  const isMove = handle.x === 0 && handle.y === 0;
  for (const axis of [0, 1] as const) {
    const side = axis === 0 ? handle.x : handle.y;
    const d = delta[axis];
    const stretched = isStretched(state.anchor, axis);
    // Margins are insets: a larger left margin moves the left edge right, a larger right margin
    // moves the right edge left.
    const low = axis; // left or bottom
    const high = (axis + 2) as 2 | 3; // right or top
    if (isMove) {
      if (stretched) {
        margin[low] += d;
        margin[high] -= d;
      } else {
        shift[axis] = d;
      }
    } else if (side === 1) {
      const moved = Math.max(d, -size[axis]);
      if (stretched) margin[high] -= moved;
      else shift[axis] = state.pivot[axis] * moved;
      size[axis] += moved;
    } else if (side === -1) {
      const moved = Math.min(d, size[axis]);
      if (stretched) margin[low] += moved;
      else shift[axis] = (1 - state.pivot[axis]) * moved;
      size[axis] -= moved;
    }
  }
  return { width: size[0], height: size[1], margin, shift };
}

/**
 * A Screen after dragging one of its handles by `delta`, keeping the opposite side in place. A
 * Screen is centred on its position, and its resolution is whole units of at least 1.
 */
export function resizeScreen(
  size: { width: number; height: number },
  handle: RectHandle,
  delta: readonly [number, number],
): RectEdit {
  const whole = (side: RectHandle['x'], d: number, length: number): number =>
    side * Math.max(side * Math.round(d), 1 - length);
  const { width, height } = size;
  return dragRect(
    { width, height, anchor: [0.5, 0.5, 0.5, 0.5], pivot: [0.5, 0.5], margin: [0, 0, 0, 0] },
    handle,
    [whole(handle.x, delta[0], width), whole(handle.y, delta[1], height)],
  );
}

/**
 * The CSS resize cursor for a handle whose direction from the middle of the rectangle is
 * `(dx, dy)` on the screen, with y pointing down.
 */
export function resizeCursor(dx: number, dy: number): string {
  // Opposite directions share a cursor, so fold the angle into half a turn.
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 180) % 180;
  if (angle < 22.5 || angle >= 157.5) return 'ew-resize';
  if (angle < 67.5) return 'nwse-resize';
  if (angle < 112.5) return 'ns-resize';
  return 'nesw-resize';
}
