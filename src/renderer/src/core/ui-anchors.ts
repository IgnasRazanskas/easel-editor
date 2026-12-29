import type { Vec3 } from './math';

type Pair = readonly [number, number];
/** Left, bottom, right, top. */
export type Quad = readonly [number, number, number, number];

/** What the fields of a UI Element do not say: how large it and what it is in are now. */
export interface UiPlace {
  /** The size it is drawn with, in its own units. On a stretched axis that comes from the margins. */
  size: Pair;
  /** The size of the Element or Screen it is in, which its anchor counts from. */
  around: Pair;
}

/** The fields that put an Element in its place. */
export interface AnchoredElement {
  anchor: Quad;
  pivot: Pair;
  /** Used on stretched axes only. */
  margin: Quad;
  /** The position of its Transform, used on the other axes only. */
  position: Readonly<Vec3>;
}

export interface MovedAnchor {
  properties: { anchor: number[]; margin: number[]; width?: number; height?: number };
  position: Vec3;
}

/**
 * Another anchor for an Element that stays exactly where it is: its position, margin and size make up
 * for it.
 */
export function moveAnchor(element: AnchoredElement, place: UiPlace, anchor: Quad): MovedAnchor {
  const properties: MovedAnchor['properties'] = { anchor: [...anchor], margin: [0, 0, 0, 0] };
  const position: Vec3 = [...element.position];
  for (const axis of [0, 1] as const) {
    const [low, high] = axis === 0 ? ([0, 2] as const) : ([1, 3] as const);
    const size = place.size[axis];
    const around = place.around[axis];
    const pivot = size * element.pivot[axis];
    const wasStretched = element.anchor[low] !== element.anchor[high];
    // The left or bottom edge of the Element, from that of what it is in.
    const edge =
      element.anchor[low] * around +
      (wasStretched ? element.margin[low] : element.position[axis] - pivot);
    if (anchor[low] !== anchor[high]) {
      properties.margin[low] = tidy(edge - anchor[low] * around);
      properties.margin[high] = tidy(anchor[high] * around - edge - size);
      position[axis] = 0; // It does nothing there.
    } else {
      position[axis] = tidy(edge + pivot - anchor[low] * around);
      if (wasStretched) properties[axis === 0 ? 'width' : 'height'] = Math.max(0, tidy(size));
    }
  }
  return { properties, position };
}

/** Without the tiny errors of the calculation, which would be seen in the Inspector and in files. */
function tidy(value: number): number {
  return Number(value.toFixed(4)) || 0; // No -0.
}
