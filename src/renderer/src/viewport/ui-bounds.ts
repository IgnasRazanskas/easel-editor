/**
 * The rectangles of UI Elements in the world, as they are drawn. UI is not in the pick pass of the
 * meshes: a click or a dragged box is tested against these rectangles instead, which needs no rendering.
 */

import { Vec3 as PcVec3, type ElementComponent, type Entity, type Ray } from 'playcanvas';
import type { GameObject } from '../core/game-object';
import { screenOf } from '../core/ui-screens';
import type { Rect } from './marquee';
import type { ViewProjection } from './view-projection';

/** A rectangle in the world: bottom left, bottom right, top right, top left. */
export type Corners = readonly [PcVec3, PcVec3, PcVec3, PcVec3];

/** A rectangle in the units of an entity, moved and turned as the entity is. */
function cornersIn(entity: Entity, x: number, y: number, width: number, height: number): Corners {
  const world = entity.getWorldTransform();
  const at = (u: number, v: number): PcVec3 =>
    world.transformPoint(new PcVec3(x + u * width, y + v * height, 0));
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
}

/** The rectangle of an entity's Element, or null if it has none. */
export function elementCorners(entity: Entity): Corners | null {
  const element = entity.element;
  if (!element) return null;
  const { calculatedWidth: width, calculatedHeight: height, pivot } = element;
  return cornersIn(entity, -pivot.x * width, -pivot.y * height, width, height);
}

/** The rectangle of an entity's Screen, centred on it, or null if it has none. */
export function screenCorners(entity: Entity): Corners | null {
  const screen = entity.screen;
  if (!screen) return null;
  const { x: width, y: height } = screen.resolution;
  return cornersIn(entity, -width / 2, -height / 2, width, height);
}

/** The rectangle that the anchor of an entity's Element counts from. Null for one that is in no Screen. */
export function cornersAround(entity: Entity): Corners | null {
  const screen = entity.element?.screen;
  if (!screen) return null;
  const parent = entity.parent as Entity | null;
  return parent?.element ? elementCorners(parent) : screenCorners(screen);
}

/**
 * The corners of the UI that framing these entities takes into the view: their Screens and their
 * Elements. What is inside of a mask that is framed too adds nothing, as the mask cuts it off.
 *
 * The bounds the engine gives an Element are not used: those of a text stay where they were first
 * asked for however it moves, and are at the origin without a font.
 */
export function framedCorners(entities: ReadonlySet<Entity>): PcVec3[] {
  const isMasked = (entity: Entity): boolean => {
    for (let node = entity.parent as Entity | null; node; node = node.parent as Entity | null) {
      if (node.element?.mask && entities.has(node)) return true;
    }
    return false;
  };
  return [...entities].flatMap((entity) => [
    ...(screenCorners(entity) ?? []),
    ...((!isMasked(entity) && elementCorners(entity)) || []),
  ]);
}

/**
 * The Screens whose bounds are shown for a selection: true for one that is selected, false for one
 * that is only around selected objects. Of nested Screens, the nearest counts.
 */
export function screensOf(selection: readonly GameObject[]): Map<GameObject, boolean> {
  const screens = new Map<GameObject, boolean>();
  for (const object of selection) {
    const screen = screenOf(object);
    if (screen) screens.set(screen, screen === object || screens.get(screen) === true);
  }
  return screens;
}

/** Whether there is something to see of an Element, which can also be only its border. */
function isSeen(element: ElementComponent): boolean {
  if (element.type === 'group') return false;
  if (element.opacity > 0) return true;
  if (element.mask) return false;
  const { borderWidth, borderColor, gradient, gradientColor } = element;
  return (borderWidth > 0 && borderColor.a > 0) || (gradient !== 'none' && gradientColor.a > 0);
}

/**
 * The part of an Element that shows something and so can be clicked: the rectangle of an image, or
 * the block of its text, placed in the rectangle by the alignment. Null for a group, which draws
 * nothing, for what is fully transparent and for text without any, such as without a font.
 */
export function graphicCorners(entity: Entity): Corners | null {
  const element = entity.element;
  if (!element || !isSeen(element)) return null;
  if (element.type !== 'text') return elementCorners(entity);
  const { textWidth, textHeight, calculatedWidth, calculatedHeight, pivot, alignment } = element;
  if (!(textWidth > 0 && textHeight > 0)) return null;
  const x = -pivot.x * calculatedWidth + alignment.x * (calculatedWidth - textWidth);
  const y = -pivot.y * calculatedHeight + alignment.y * (calculatedHeight - textHeight);
  return cornersIn(entity, x, y, textWidth, textHeight);
}

/** Where a ray meets the plane of a rectangle, and how far along it. Null if it runs along the plane. */
export function hitPlane(
  ray: Ray,
  [origin, right, , top]: Corners,
): { point: PcVec3; distance: number } | null {
  const a = new PcVec3().sub2(right, origin);
  const b = new PcVec3().sub2(top, origin);
  const normal = new PcVec3().cross(a, b);
  const facing = ray.direction.dot(normal);
  if (Math.abs(facing) < 1e-12) return null; // Seen edge on, or without any area.
  const distance = new PcVec3().sub2(origin, ray.origin).dot(normal) / facing;
  return { point: ray.direction.clone().mulScalar(distance).add(ray.origin), distance };
}

/** Where a point of its plane is in a rectangle: 0 to 1 from the left and from the bottom. */
export function shareIn([origin, right, , top]: Corners, at: PcVec3): [u: number, v: number] {
  const a = new PcVec3().sub2(right, origin);
  const b = new PcVec3().sub2(top, origin);
  const point = new PcVec3().sub2(at, origin);
  // Along the two edges, which a sheared rectangle does not have square.
  const aa = a.dot(a);
  const ab = a.dot(b);
  const bb = b.dot(b);
  const det = aa * bb - ab * ab;
  const u = (bb * point.dot(a) - ab * point.dot(b)) / det;
  const v = (aa * point.dot(b) - ab * point.dot(a)) / det;
  return [u, v];
}

/** How far along a ray it goes through a rectangle, or null if it misses it. */
export function hitCorners(ray: Ray, corners: Corners): number | null {
  const hit = hitPlane(ray, corners);
  if (!hit || hit.distance < 0) return null;
  const [u, v] = shareIn(corners, hit.point);
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? hit.distance : null;
}

/** The rectangles of the masks that cut an Element off. */
function* masksOf(entity: Entity): Generator<Corners> {
  for (let node = entity.parent as Entity | null; node; node = node.parent as Entity | null) {
    if (!node.element?.mask || !node.element.enabled) continue;
    const corners = elementCorners(node);
    if (corners) yield corners;
  }
}

/** Whether a ray goes through every mask that cuts an Element off. */
function isInsideMasks(ray: Ray, entity: Entity): boolean {
  for (const corners of masksOf(entity)) if (hitCorners(ray, corners) === null) return false;
  return true;
}

/**
 * The Element that is seen where a ray goes: the one drawn last among those it hits, and how far
 * along the ray that one is.
 */
export function pickElement(
  ray: Ray,
  elements: Iterable<readonly [GameObject, Entity]>,
): { object: GameObject; distance: number } | null {
  let best: { object: GameObject; distance: number; order: number } | null = null;
  for (const [object, entity] of elements) {
    const corners = graphicCorners(entity);
    if (!corners) continue;
    const distance = hitCorners(ray, corners);
    if (distance === null || !isInsideMasks(ray, entity)) continue;
    const order = entity.element!.drawOrder;
    if (!best || order > best.order || (order === best.order && distance < best.distance)) {
      best = { object, distance, order };
    }
  }
  return best && { object: best.object, distance: best.distance };
}

/** A point of the view, in CSS pixels. */
export interface ViewPoint {
  x: number;
  y: number;
}

/** An Element that a box dragged over the view touches. */
export interface TouchedElement {
  object: GameObject;
  corners: Corners;
  /** The part of it in the box: the corners of a polygon. */
  area: ViewPoint[];
  /** It goes around the whole box, such as a panel behind what is being selected. */
  isAround: boolean;
  order: number;
}

/** The Elements of which something is seen in a box of the view. */
export function elementsIn(
  rect: Rect,
  elements: Iterable<readonly [GameObject, Entity]>,
  view: Pick<ViewProjection, 'project' | 'near'>,
): TouchedElement[] {
  // A straight line is a box too.
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const { x, y } = rect;
  const box = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  const touched: TouchedElement[] = [];
  for (const [object, entity] of elements) {
    const corners = graphicCorners(entity);
    if (!corners) continue;
    let area = cut(inView(corners, view), box);
    if (area.length > 0) for (const mask of masksOf(entity)) area = cut(area, inView(mask, view));
    const size = Math.abs(sizeOf(area));
    if (size < MIN_AREA_PX) continue;
    const isAround = size > width * height * (1 - MIN_AREA_PX);
    touched.push({ object, corners, area, isAround, order: entity.element!.drawOrder });
  }
  return touched;
}

/**
 * What a box selects of the Elements that it touches. What is around the whole box is behind what the
 * user means, so it only counts if there is nothing else, and then only the one on top. What is inside of
 * another one that is selected comes along with it.
 * @param isAlone Whether the box touches nothing but these.
 */
export function selectedBy(touched: readonly TouchedElement[], isAlone: boolean): GameObject[] {
  const inside = touched.filter(({ isAround }) => !isAround);
  if (inside.length === 0) {
    const front = touched.reduce<TouchedElement | null>(
      (best, next) => (best && best.order > next.order ? best : next),
      null,
    );
    return front && isAlone ? [front.object] : [];
  }
  const found = new Set(inside.map(({ object }) => object));
  const isIn = ({ parent }: GameObject): boolean =>
    parent !== null && (found.has(parent) || isIn(parent));
  return [...found].filter((object) => !isIn(object));
}

/** Less than this much of an Element, in square pixels, is nothing to see. */
const MIN_AREA_PX = 1e-3;

/** A rectangle of the world as it is seen, without what is behind the camera. */
function inView(corners: Corners, view: Pick<ViewProjection, 'project' | 'near'>): ViewPoint[] {
  const { near } = view;
  return corners.flatMap((from, i) => {
    const to = corners[(i + 1) % 4]!;
    const start = view.project([from.x, from.y, from.z]);
    const end = view.project([to.x, to.y, to.z]);
    const points = start.depth > near ? [start] : [];
    if (start.depth > near !== end.depth > near) {
      const share = (near - start.depth) / (end.depth - start.depth);
      const { x, y, z } = new PcVec3().lerp(from, to, share);
      points.push(view.project([x, y, z]));
    }
    return points;
  });
}

/** Twice the area of a triangle, which is negative if its corners go round the other way. */
const turn = (a: ViewPoint, b: ViewPoint, c: ViewPoint): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** The area of a polygon, which is negative if its corners go round the other way. */
function sizeOf(points: readonly ViewPoint[]): number {
  let size = 0;
  for (let i = 2; i < points.length; i++) size += turn(points[0]!, points[i - 1]!, points[i]!) / 2;
  return size;
}

/** The part of a polygon that is inside of another one, which has no dents. */
function cut(points: readonly ViewPoint[], shape: readonly ViewPoint[]): ViewPoint[] {
  const direction = Math.sign(sizeOf(shape));
  if (direction === 0) return [];
  let left = [...points];
  shape.forEach((from, i) => {
    const to = shape[(i + 1) % shape.length]!;
    const depth = (point: ViewPoint): number => turn(from, to, point) * direction;
    left = left.flatMap((point, j) => {
      const next = left[(j + 1) % left.length]!;
      const [here, there] = [depth(point), depth(next)];
      const kept = here >= 0 ? [point] : [];
      if (here >= 0 !== there >= 0) {
        const share = here / (here - there);
        kept.push({
          x: point.x + (next.x - point.x) * share,
          y: point.y + (next.y - point.y) * share,
        });
      }
      return kept;
    });
  });
  return left;
}
