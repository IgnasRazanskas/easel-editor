import { Vec3 as PcVec3, type Entity } from 'playcanvas';
import type { GameObject } from '../core/game-object';
import { moveAnchor, type AnchoredElement, type Quad, type UiPlace } from '../core/ui-anchors';
import { ANCHOR_ARROWS, ANCHOR_DOTS, anchorPoint, dragAnchor, hasDot } from './anchor-gizmo';
import type { RectHandle } from './rect-gizmo';
import type { RectGizmoHost } from './rect-gizmo-tool';
import { cornersAround, hitPlane, shareIn, type Corners } from './ui-bounds';

const SVG = 'http://www.w3.org/2000/svg';
/** An arrow that points to the left, at the place of the anchor. The dot goes in front of its tip. */
const ARROW = 'M6 0 L20 -6.5 L20 6.5 Z';
/** How close a dragged anchor has to be to an edge or a middle to jump there. */
const REACH_PX = 7;

interface Drag {
  pointerId: number;
  handle: RectHandle;
  started: boolean;
  object: GameObject;
  /** The Element, and the rectangle its anchor counts from, as they were at the start. */
  element: AnchoredElement;
  place: UiPlace;
  around: Corners;
  /** Where the press was in that rectangle, from 0 to 1. */
  from: [number, number];
}

/**
 * The anchor of a selected UI Element: four arrows around it, and a dot where they meet. Dragging one
 * moves the anchor, and the Element stays where it is. It is a part of the rect gizmo.
 */
export class AnchorTool {
  /** The outline of what the Element is in, shown during a drag. */
  private readonly around: SVGPolygonElement;
  private readonly arrows: SVGElement[];
  private readonly dots: SVGElement[];
  private readonly group: SVGGElement;
  private readonly abort = new AbortController();
  private target: GameObject | null = null;
  private drag: Drag | null = null;

  /** @param svg Drawn into this, below the squares of the rect gizmo. */
  constructor(
    private readonly host: RectGizmoHost,
    svg: SVGSVGElement,
  ) {
    this.group = document.createElementNS(SVG, 'g');
    this.group.classList.add('anchor-gizmo');
    this.around = document.createElementNS(SVG, 'polygon');
    this.around.classList.add('anchor-gizmo-around');
    this.arrows = ANCHOR_ARROWS.map((handle) => {
      const arrow = document.createElementNS(SVG, 'path');
      arrow.setAttribute('d', ARROW);
      return this.handle(arrow, handle, 'Drag to move this corner of the anchor');
    });
    this.dots = ANCHOR_DOTS.map((handle) => {
      const dot = document.createElementNS(SVG, 'circle');
      dot.setAttribute('r', '4.5');
      return this.handle(dot, handle, 'Drag to move the anchor. The Element stays where it is');
    });
    this.group.append(this.around, ...this.arrows, ...this.dots);
    svg.append(this.group);
    window.addEventListener('blur', () => this.endDrag(), { signal: this.abort.signal });
  }

  /** The object with the Element whose anchor is shown, or null for none. */
  attach(object: GameObject | null): void {
    if (object === this.target) return;
    this.endDrag();
    this.target = object;
  }

  /** Places the arrows where the anchor is seen now. Call before each frame is drawn. */
  update(entity: Entity): void {
    const { view, sync } = this.host;
    const anchor = this.target?.getComponentByType('element')?.getProperty('anchor') as
      Quad | undefined;
    // In a Layout Group the anchor does nothing.
    const place = this.target && sync.placeOf(this.target);
    const around = place && cornersAround(entity);
    const seen = around?.map(({ x, y, z }) => view.project([x, y, z]));
    const isShown = !!anchor && !!seen && seen.every(({ depth }) => depth > view.near);
    this.group.style.display = isShown ? '' : 'none';
    if (!isShown || !around) return;

    this.around.setAttribute('points', seen.map(({ x, y }) => `${x},${y}`).join(' '));
    const [right, up] = directions(seen);
    const put = (element: SVGElement, handle: RectHandle): void => {
      const { x, y } = anchorPoint(anchor, handle);
      const at = pointIn(around, x, y);
      const point = view.project([at.x, at.y, at.z]);
      const angle = Math.atan2(
        handle.x * right.y + handle.y * up.y,
        handle.x * right.x + handle.y * up.x,
      );
      element.style.transform = `translate(${point.x}px, ${point.y}px) rotate(${angle}rad)`;
    };
    ANCHOR_ARROWS.forEach((handle, i) => put(this.arrows[i]!, handle));
    ANCHOR_DOTS.forEach((handle, i) => {
      const dot = this.dots[i]!;
      const isMeeting = hasDot(anchor, handle);
      // One that is dragged stays, or the pointer would lose it.
      dot.style.display = isMeeting || this.drag?.handle === handle ? '' : 'none';
      put(dot, handle);
    });
  }

  dispose(): void {
    this.endDrag();
    this.abort.abort();
    this.group.remove();
  }

  private handle<T extends SVGElement>(element: T, handle: RectHandle, hint: string): T {
    const title = document.createElementNS(SVG, 'title');
    title.textContent = hint;
    element.append(title);
    const options = { signal: this.abort.signal };
    element.addEventListener('pointerdown', (e) => this.onPointerDown(e, handle), options);
    element.addEventListener('pointermove', (e) => this.onPointerMove(e), options);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      element.addEventListener(type, () => this.endDrag(), options);
    }
    return element;
  }

  // --- Dragging --------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent, handle: RectHandle): void {
    // Alt and the other buttons move the camera, as they do elsewhere in the view.
    if (this.drag || e.button !== 0 || e.altKey || !this.target) return;
    const { sync, canvas } = this.host;
    const entity = sync.entityFor(this.target);
    const around = entity && cornersAround(entity);
    const place = sync.placeOf(this.target);
    const source = this.target.getComponentByType('element');
    const from = around && this.shareAt(e, around);
    if (!around || !place || !source || !from) return;
    e.preventDefault();
    e.stopPropagation();
    canvas.focus();
    this.drag = {
      pointerId: e.pointerId,
      handle,
      started: false,
      object: this.target,
      element: {
        anchor: source.getProperty('anchor') as Quad,
        pivot: source.getProperty('pivot') as AnchoredElement['pivot'],
        margin: source.getProperty('margin') as Quad,
        position: [...this.target.transform.position],
      },
      place,
      around,
      from,
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  private onPointerMove(e: PointerEvent): void {
    const { drag } = this;
    const to = drag && e.pointerId === drag.pointerId && this.shareAt(e, drag.around);
    if (!to) return;
    if (!drag.started) {
      drag.started = true;
      this.group.classList.add('dragging');
      // A whole drag is one undo step.
      this.host.editor.history.begin('Move Anchor');
    }
    this.apply(drag, [to[0] - drag.from[0], to[1] - drag.from[1]]);
  }

  private apply(drag: Drag, delta: [number, number]): void {
    const { sync, source: self } = this.host;
    const source = drag.object.getComponentByType('element');
    const entity = sync.entityFor(drag.object);
    if (!source || !entity) return;
    const anchor = dragAnchor(drag.element.anchor, drag.handle, delta, {
      magnets: magnetsOf(drag),
      reach: this.reachIn(drag.around),
      steps: this.host.snaps(),
    });
    const { properties, position } = moveAnchor(drag.element, drag.place, anchor);
    source.setProperties(properties, self);
    // On a stretched axis the margins, just set, place the entity.
    const placed = entity.getLocalPosition();
    entity.setLocalPosition(
      anchor[0] === anchor[2] ? position[0] : placed.x,
      anchor[1] === anchor[3] ? position[1] : placed.y,
      position[2],
    );
    drag.object.transform.setPosition(position, self);
  }

  private endDrag(): void {
    const { drag } = this;
    this.drag = null;
    if (!drag?.started) return;
    this.group.classList.remove('dragging');
    this.host.editor.history.end();
  }

  /** Where in a rectangle the pointer is, from 0 to 1. Null if it is seen edge on or has no size. */
  private shareAt(e: PointerEvent, around: Corners): [number, number] | null {
    const rect = this.host.canvas.getBoundingClientRect();
    const hit = hitPlane(this.host.view.ray(e.clientX - rect.left, e.clientY - rect.top), around);
    return hit && shareIn(around, hit.point);
  }

  /** {@link REACH_PX} as a part of the width and the height of a rectangle. */
  private reachIn(around: Corners): [number, number] {
    const [bl, br, , tl] = around.map(({ x, y, z }) => this.host.view.project([x, y, z]));
    const reach = (to: { x: number; y: number }): number =>
      REACH_PX / Math.max(1, Math.hypot(to.x - bl!.x, to.y - bl!.y));
    return [reach(br!), reach(tl!)];
  }
}

/** The edges and the middle of what the Element is in, and those of the Element itself. */
function magnetsOf({ element, place }: Drag): [number[], number[]] {
  // With an anchor at the bottom left, the position says where the pivot is.
  const { position } = moveAnchor(element, place, [0, 0, 0, 0]);
  const along = (axis: 0 | 1): number[] => {
    const size = place.size[axis];
    const low = position[axis] - size * element.pivot[axis];
    const own = [low, low + size / 2, low + size].map((edge) => edge / place.around[axis]);
    return [0, 0.5, 1, ...own.filter((share) => share >= 0 && share <= 1)];
  };
  return [along(0), along(1)];
}

/** A point of a rectangle, from 0 to 1 from its bottom left. */
function pointIn([bl, br, tr, tl]: Corners, u: number, v: number): PcVec3 {
  const bottom = new PcVec3().lerp(bl, br, u);
  return bottom.lerp(bottom, new PcVec3().lerp(tl, tr, u), v);
}

/** Where the right and the top of a rectangle are seen, both one pixel long. */
function directions(
  seen: readonly { x: number; y: number }[],
): [{ x: number; y: number }, { x: number; y: number }] {
  const [bl, br, tr, tl] = seen as [Point, Point, Point, Point];
  const unit = (x: number, y: number): Point => {
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length };
  };
  return [
    unit(br.x + tr.x - bl.x - tl.x, br.y + tr.y - bl.y - tl.y),
    unit(tl.x + tr.x - bl.x - br.x, tl.y + tr.y - bl.y - br.y),
  ];
}

interface Point {
  x: number;
  y: number;
}
