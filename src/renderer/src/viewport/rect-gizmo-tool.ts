import {
  Vec3 as PcVec3,
  type CameraComponent,
  type Entity,
  type Mat4,
  type Quat,
} from 'playcanvas';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import {
  dragRect,
  isStretched,
  RECT_HANDLES,
  resizeCursor,
  type RectHandle,
  type RectState,
} from './rect-gizmo';
import type { SceneSync } from './scene-sync';

/** What the rect gizmo needs of the scene view. */
export interface RectGizmoHost {
  readonly editor: Editor;
  readonly sync: SceneSync;
  readonly camera: CameraComponent;
  readonly canvas: HTMLCanvasElement;
  /** Where the gizmo is drawn, over the canvas. */
  readonly container: HTMLElement;
  /** Changes made with this source are not applied back to the entities: they already have them. */
  readonly source: unknown;
  /** Whether drags go in whole local units: snapping is on or `Ctrl` is held. */
  snaps(): boolean;
  /** A click inside the rectangle that did not move: it selects as a click elsewhere does. */
  click(e: PointerEvent): void;
}

/** How far the pointer moves inside the rectangle before it drags rather than clicks. */
const CLICK_TOLERANCE_PX = 4;
const SVG = 'http://www.w3.org/2000/svg';

interface Drag {
  pointerId: number;
  handle: RectHandle;
  /** Where the press was, in CSS pixels over the canvas. */
  x: number;
  y: number;
  /** Becomes true once the pointer moved far enough; until then the inside may still be a click. */
  started: boolean;
  object: GameObject;
  entity: Entity;
  state: RectState;
  /** Turns world points into the Element's own units, as it was at the start. */
  toLocal: Mat4;
  /** The plane of the Element at the start. */
  origin: PcVec3;
  normal: PcVec3;
  /** The local point the drag started at, on that plane. */
  from: PcVec3;
  /** The Transform's position at the start. */
  position: Vec3;
  /** The entity's local position at the start, which differs on stretched axes. */
  entityPosition: PcVec3;
  rotation: Quat;
  scale: PcVec3;
}

/**
 * The gizmo of a single selected UI Element: its rectangle with a square on each corner and edge.
 * Dragging a square resizes the Element, keeping the opposite side in place; dragging inside the
 * rectangle moves it. On a stretched axis the margins change instead of the size and position.
 */
export class RectGizmoTool {
  private readonly layer: HTMLElement;
  private readonly outline: SVGPolygonElement;
  private readonly pivot: HTMLElement;
  private readonly handles: HTMLElement[];
  private readonly abort = new AbortController();
  private target: GameObject | null = null;
  private drag: Drag | null = null;
  private readonly screen = new PcVec3();

  constructor(private readonly host: RectGizmoHost) {
    this.layer = document.createElement('div');
    this.layer.className = 'rect-gizmo';
    this.layer.hidden = true;
    const svg = document.createElementNS(SVG, 'svg');
    this.outline = document.createElementNS(SVG, 'polygon');
    this.outline.classList.add('rect-gizmo-outline');
    svg.appendChild(this.outline);
    this.pivot = document.createElement('div');
    this.pivot.className = 'rect-gizmo-pivot';
    this.handles = RECT_HANDLES.map(() => {
      const handle = document.createElement('div');
      handle.className = 'rect-gizmo-handle';
      return handle;
    });
    this.layer.append(svg, this.pivot, ...this.handles);
    host.container.appendChild(this.layer);

    const options = { signal: this.abort.signal };
    const inside: RectHandle = { x: 0, y: 0 };
    this.outline.addEventListener('pointerdown', (e) => this.onPointerDown(e, inside), options);
    this.handles.forEach((element, i) =>
      element.addEventListener(
        'pointerdown',
        (e) => this.onPointerDown(e, RECT_HANDLES[i]!),
        options,
      ),
    );
    // The element that was pressed captures the pointer, so the drag goes on outside of it.
    const listen = (type: string, listener: (e: PointerEvent) => void): void => {
      for (const element of [this.outline, ...this.handles]) {
        element.addEventListener(type, (e) => listener(e as PointerEvent), options);
      }
    };
    listen('pointermove', (e) => this.onPointerMove(e));
    listen('pointerup', (e) => this.onPointerUp(e));
    listen('pointercancel', (e) => this.onPointerUp(e, true));
    listen('lostpointercapture', (e) => this.onPointerUp(e, true));
    window.addEventListener('blur', () => this.endDrag(), options);
  }

  /** The object whose Element the gizmo shows, or null to hide it. */
  attach(object: GameObject | null): void {
    if (object === this.target) return;
    this.endDrag();
    this.target = object;
    if (!object) this.layer.hidden = true;
  }

  /** Places the gizmo where the Element is seen now. Call before each frame is drawn. */
  update(): void {
    const element = this.target && this.host.sync.entityFor(this.target)?.element;
    const points = element ? element.worldCorners.map((c) => this.project(c)) : [];
    if (points.length !== 4 || points.some((p) => p.depth <= 0)) {
      this.layer.hidden = true;
      return;
    }
    this.layer.hidden = false;
    const [bl, br, tr, tl] = points as [Point, Point, Point, Point];
    this.outline.setAttribute('points', points.map((p) => `${p.x},${p.y}`).join(' '));
    // Bilinear in the projected corners: close enough for the middles of edges and the pivot.
    const at = (u: number, v: number): Point => ({
      x: (1 - v) * ((1 - u) * bl.x + u * br.x) + v * ((1 - u) * tl.x + u * tr.x),
      y: (1 - v) * ((1 - u) * bl.y + u * br.y) + v * ((1 - u) * tl.y + u * tr.y),
      depth: 1,
    });
    const middle = at(0.5, 0.5);
    RECT_HANDLES.forEach((handle, i) => {
      const point = at((handle.x + 1) / 2, (handle.y + 1) / 2);
      const style = this.handles[i]!.style;
      style.transform = `translate(${point.x}px, ${point.y}px)`;
      style.cursor = resizeCursor(point.x - middle.x, point.y - middle.y);
    });
    const pivot = at(element!.pivot.x, element!.pivot.y);
    this.pivot.style.transform = `translate(${pivot.x}px, ${pivot.y}px)`;
  }

  dispose(): void {
    this.endDrag();
    this.abort.abort();
    this.layer.remove();
  }

  // --- Input -----------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent, handle: RectHandle): void {
    // Alt and the other buttons move the camera, as they do elsewhere in the view.
    if (this.drag || e.button !== 0 || e.altKey || !this.target) return;
    const entity = this.host.sync.entityFor(this.target);
    const element = entity?.element;
    const source = this.target.getComponentByType('element');
    if (!entity || !element || !source) return;
    e.preventDefault();
    e.stopPropagation();
    this.host.canvas.focus();

    const world = entity.getWorldTransform();
    const origin = entity.getPosition().clone();
    const normal = world.getZ(new PcVec3()).normalize();
    const toLocal = world.clone().invert();
    const point = this.localPoint(e);
    const hit = this.hitPlane(point.x, point.y, origin, normal);
    if (!hit) return;
    const data = source.allProperties() as Record<string, unknown>;
    this.drag = {
      pointerId: e.pointerId,
      handle,
      ...point,
      // A handle resizes at once; the inside waits to tell a click from a drag.
      started: false,
      object: this.target,
      entity,
      state: {
        width: element.calculatedWidth,
        height: element.calculatedHeight,
        anchor: data['anchor'] as RectState['anchor'],
        pivot: data['pivot'] as RectState['pivot'],
        margin: data['margin'] as RectState['margin'],
      },
      toLocal,
      origin,
      normal,
      from: toLocal.transformPoint(hit, new PcVec3()),
      position: [...this.target.transform.position],
      entityPosition: entity.getLocalPosition().clone(),
      rotation: entity.getLocalRotation().clone(),
      scale: entity.getLocalScale().clone(),
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (handle.x !== 0 || handle.y !== 0) this.start();
  }

  private onPointerMove(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const point = this.localPoint(e);
    if (!drag.started) {
      if (Math.hypot(point.x - drag.x, point.y - drag.y) <= CLICK_TOLERANCE_PX) return;
      this.start();
    }
    this.apply(point.x, point.y);
  }

  private onPointerUp(e: PointerEvent, cancelled = false): void {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.started && !cancelled) {
      const point = this.localPoint(e);
      this.apply(point.x, point.y);
    }
    const wasClick = !drag.started && !cancelled;
    this.endDrag();
    if (wasClick) this.host.click(e);
  }

  private localPoint(e: PointerEvent): { x: number; y: number } {
    const rect = this.host.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  // --- Dragging --------------------------------------------------------------------------

  private start(): void {
    const drag = this.drag;
    if (!drag || drag.started) return;
    drag.started = true;
    const isMove = drag.handle.x === 0 && drag.handle.y === 0;
    // A whole drag is one undo step.
    this.host.editor.history.begin(isMove ? 'Move' : 'Resize');
  }

  private endDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag?.started) this.host.editor.history.end();
  }

  /** Resizes or moves the Element for the pointer at (x, y), from where the drag started. */
  private apply(x: number, y: number): void {
    const drag = this.drag;
    if (!drag) return;
    const hit = this.hitPlane(x, y, drag.origin, drag.normal);
    const source = drag.object.getComponentByType('element');
    if (!hit || !source) return;
    const local = drag.toLocal.transformPoint(hit, new PcVec3()).sub(drag.from);
    const snap = (v: number): number => (this.host.snaps() ? Math.round(v) : v);
    const edit = dragRect(drag.state, drag.handle, [snap(local.x), snap(local.y)]);
    const stretchedX = isStretched(drag.state.anchor, 0);
    const stretchedY = isStretched(drag.state.anchor, 1);
    source.setProperties(
      {
        margin: edit.margin,
        ...(stretchedX ? {} : { width: edit.width }),
        ...(stretchedY ? {} : { height: edit.height }),
      },
      this.host.source,
    );

    // The pivot moves along the Element's own axes, which its rotation and scale turn and size.
    const offset = new PcVec3(edit.shift[0] * drag.scale.x, edit.shift[1] * drag.scale.y, 0);
    drag.rotation.transformVector(offset, offset);
    const moved = new PcVec3().add2(drag.entityPosition, offset);
    // On a stretched axis the margins, just set, place the entity.
    const current = drag.entity.getLocalPosition();
    if (stretchedX) moved.x = current.x;
    if (stretchedY) moved.y = current.y;
    drag.entity.setLocalPosition(moved);
    const [px, py, pz] = drag.position;
    drag.object.transform.setPosition(
      [px + offset.x, py + offset.y, pz + offset.z],
      this.host.source,
    );
  }

  /** Where the ray through (x, y) on the canvas meets a plane, or null if it runs along it. */
  private hitPlane(x: number, y: number, origin: PcVec3, normal: PcVec3): PcVec3 | null {
    const camera = this.host.camera;
    const near = camera.screenToWorld(x, y, camera.nearClip);
    const far = camera.screenToWorld(x, y, camera.farClip);
    const direction = far.sub(near).normalize();
    const facing = direction.dot(normal);
    if (Math.abs(facing) < 1e-6) return null;
    const t = new PcVec3().sub2(origin, near).dot(normal) / facing;
    return near.add(direction.mulScalar(t));
  }

  private project(world: PcVec3): Point {
    const view = this.host.camera;
    const eye = view.entity.getPosition();
    const depth = new PcVec3().sub2(world, eye).dot(view.entity.forward);
    view.worldToScreen(world, this.screen);
    return { x: this.screen.x, y: this.screen.y, depth: depth - view.nearClip };
  }
}

interface Point {
  x: number;
  y: number;
  depth: number;
}
