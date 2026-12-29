/**
 * The rectangles of UI Elements in the world, as they are drawn. UI is not in the pick pass of the
 * meshes: a click is tested against these rectangles instead, which needs no rendering.
 */

import { Vec3 as PcVec3, type ElementComponent, type Entity, type Ray } from 'playcanvas';
import type { GameObject } from '../core/game-object';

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

/** The object with the Screen that an object is in, which can be itself. Of nested ones, the nearest. */
function screenOf(object: GameObject): GameObject | null {
  let node: GameObject | null = object;
  while (node && !node.hasComponent('screen')) node = node.parent;
  return node;
}

/** Whether an object is part of UI that covers the window in the game. */
export function isInOverlay(object: GameObject): boolean {
  return screenOf(object)?.getComponentByType('screen')?.getProperty('space') === 'overlay';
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

/** How far along a ray it goes through a rectangle, or null if it misses it. */
export function hitCorners(ray: Ray, [origin, right, , top]: Corners): number | null {
  const a = new PcVec3().sub2(right, origin);
  const b = new PcVec3().sub2(top, origin);
  const normal = new PcVec3().cross(a, b);
  const facing = ray.direction.dot(normal);
  if (Math.abs(facing) < 1e-12) return null; // Seen edge on, or without any area.
  const distance = new PcVec3().sub2(origin, ray.origin).dot(normal) / facing;
  if (distance < 0) return null;
  const point = ray.direction.clone().mulScalar(distance).add(ray.origin).sub(origin);
  // Where the point is along the two edges, which a sheared rectangle does not have square.
  const aa = a.dot(a);
  const ab = a.dot(b);
  const bb = b.dot(b);
  const det = aa * bb - ab * ab;
  const u = (bb * point.dot(a) - ab * point.dot(b)) / det;
  const v = (aa * point.dot(b) - ab * point.dot(a)) / det;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? distance : null;
}

/** Whether a ray goes through every mask that cuts an Element off. */
function isInsideMasks(ray: Ray, entity: Entity): boolean {
  for (let node = entity.parent as Entity | null; node; node = node.parent as Entity | null) {
    if (!node.element?.mask || !node.element.enabled) continue;
    const corners = elementCorners(node);
    if (corners && hitCorners(ray, corners) === null) return false;
  }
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
