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
import { isOverlayScreen } from '../core/ui-screens';
import { dragUiSize, type UiSize } from '../core/ui-size';
import { AnchorTool } from './anchor-tool';
import {
  dragRect,
  isStretched,
  RECT_HANDLES,
  resizeCursor,
  resizeScreen,
  type RectEdit,
  type RectHandle,
  type RectState,
} from './rect-gizmo';
import type { SceneSync } from './scene-sync';
import { elementCorners, screenCorners } from './ui-bounds';
import type { ViewProjection } from './view-projection';

/** What the rect gizmo needs of the scene view. */
export interface RectGizmoHost {
  readonly editor: Editor;
  readonly sync: SceneSync;
  readonly camera: CameraComponent;
  readonly view: ViewProjection;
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
  /** For a Screen that covers the window: the one it is shown for, which is dragged instead of it. */
  window: UiSize | null;
  /** Turns world points into the entity's own units, as it was at the start. */
  toLocal: Mat4;
  /** The plane of the rectangle at the start. */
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
 * The gizmo of a single selected UI Element or Screen: its rectangle with a square on each corner
 * and edge. Dragging a square resizes it, keeping the opposite side in place.
 *
 * Dragging inside an Element moves it. On a stretched axis the margins change instead of the size
 * and position. Its anchor has {@link AnchorTool arrows of its own}. A Screen only has the squares, which change its resolution: it moves with the usual
 * gizmo, and what is inside its bounds stays free to click. Those of a Screen that covers the window
 * change only the size of the window that the UI view shows, and nothing in the scene.
 */
export class RectGizmoTool {
  private readonly layer: HTMLElement;
  private readonly outline: SVGPolygonElement;
  private readonly pivot: HTMLElement;
  private readonly handles: HTMLElement[];
  private readonly anchor: AnchorTool;
  private readonly abort = new AbortController();
  private target: GameObject | null = null;
  /** The target is a Screen rather than an Element. */
  private isScreen = false;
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
    this.anchor = new AnchorTool(host, svg);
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

  /** The object whose Element or Screen the gizmo shows, or null to hide it. */
  attach(object: GameObject | null): void {
    const isScreen = object !== null && !this.host.sync.entityFor(object)?.element;
    if (object === this.target && isScreen === this.isScreen) return;
    this.endDrag();
    this.target = object;
    this.isScreen = isScreen;
    this.layer.classList.toggle('screen', isScreen);
    this.anchor.attach(isScreen ? null : object);
    if (!object) this.layer.hidden = true;
  }

  /** Places the gizmo where its rectangle is seen now. Call before each frame is drawn. */
  update(): void {
    const entity = this.target && this.host.sync.entityFor(this.target);
    const corners = entity && (this.isScreen ? screenCorners(entity) : elementCorners(entity));
    if (!entity || !corners) {
      this.layer.hidden = true;
      return;
    }
    const points = corners.map((c) => this.project(c));
    // The outline of an Element cannot be drawn with a corner behind the camera. A Screen has its
    // outline drawn in the scene, so the squares that are in front stay.
    if (!this.isScreen && points.some((p) => p.depth <= 0)) {
      this.layer.hidden = true;
      return;
    }
    this.layer.hidden = false;
    this.outline.setAttribute('points', points.map((p) => `${p.x},${p.y}`).join(' '));
    const [bl, br, tr, tl] = corners;
    // Between the corners in the world, so the middles stay right in perspective.
    const at = (u: number, v: number): Point => {
      const bottom = new PcVec3().lerp(bl, br, u);
      return this.project(bottom.lerp(bottom, new PcVec3().lerp(tl, tr, u), v));
    };
    const middle = at(0.5, 0.5);
    RECT_HANDLES.forEach((handle, i) => {
      const point = at((handle.x + 1) / 2, (handle.y + 1) / 2);
      const square = this.handles[i]!;
      square.hidden = point.depth <= 0;
      square.style.transform = `translate(${point.x}px, ${point.y}px)`;
      square.style.cursor = resizeCursor(point.x - middle.x, point.y - middle.y);
    });
    this.anchor.update(entity);
    const element = entity.element;
    if (!element) return;
    const pivot = at(element.pivot.x, element.pivot.y);
    this.pivot.style.transform = `translate(${pivot.x}px, ${pivot.y}px)`;
  }

  dispose(): void {
    this.endDrag();
    this.anchor.dispose();
    this.abort.abort();
    this.layer.remove();
  }

  // --- Input -----------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent, handle: RectHandle): void {
    // Alt and the other buttons move the camera, as they do elsewhere in the view.
    if (this.drag || e.button !== 0 || e.altKey || !this.target) return;
    const entity = this.host.sync.entityFor(this.target);
    const state = entity && this.stateOf(this.target, entity);
    if (!entity || !state) return;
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
    this.drag = {
      pointerId: e.pointerId,
      handle,
      ...point,
      // A handle resizes at once; the inside waits to tell a click from a drag.
      started: false,
      object: this.target,
      entity,
      state,
      window: this.isScreen ? this.windowOf(this.target) : null,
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

  private windowOf(screen: GameObject): UiSize | null {
    if (!isOverlayScreen(screen)) return null;
    const { uiSize } = this.host.editor;
    if (uiSize) return uiSize;
    const resolution = screen.getComponentByType('screen')!.getProperty('resolution');
    const [width, height] = resolution as [number, number];
    return { width, height };
  }

  /** The rectangle as it is when a drag starts, or null if the object no longer has one. */
  private stateOf(object: GameObject, entity: Entity): RectState | null {
    if (this.isScreen) {
      if (!entity.screen) return null;
      const { x: width, y: height } = entity.screen.resolution;
      // A Screen is centred on its position.
      const centre = [0.5, 0.5] as const;
      return { width, height, anchor: [...centre, ...centre], pivot: centre, margin: [0, 0, 0, 0] };
    }
    const element = entity.element;
    const source = object.getComponentByType('element');
    if (!element || !source) return null;
    const data = source.allProperties() as Record<string, unknown>;
    return {
      width: element.calculatedWidth,
      height: element.calculatedHeight,
      anchor: data['anchor'] as RectState['anchor'],
      pivot: data['pivot'] as RectState['pivot'],
      margin: data['margin'] as RectState['margin'],
    };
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
    if (drag.window) return; // Nothing to undo.
    const isMove = drag.handle.x === 0 && drag.handle.y === 0;
    // A whole drag is one undo step.
    this.host.editor.history.begin(isMove ? 'Move' : 'Resize');
  }

  private endDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag?.started && !drag.window) this.host.editor.history.end();
  }

  /** Resizes or moves the rectangle for the pointer at (x, y), from where the drag started. */
  private apply(x: number, y: number): void {
    const drag = this.drag;
    if (!drag) return;
    const hit = this.hitPlane(x, y, drag.origin, drag.normal);
    if (!hit) return;
    const local = drag.toLocal.transformPoint(hit, new PcVec3()).sub(drag.from);
    if (drag.window) {
      const pixels = drag.window.width / drag.state.width; // of one unit
      const delta = [local.x * pixels, local.y * pixels] as const;
      this.host.editor.setUiSize(dragUiSize(drag.window, drag.handle, delta));
      return;
    }
    const edit = this.isScreen
      ? this.editScreen(drag, [local.x, local.y])
      : this.editElement(drag, [local.x, local.y]);
    if (!edit) return;

    // The pivot moves along the entity's own axes, which its rotation and scale turn and size.
    const offset = new PcVec3(edit.shift[0] * drag.scale.x, edit.shift[1] * drag.scale.y, 0);
    drag.rotation.transformVector(offset, offset);
    const moved = new PcVec3().add2(drag.entityPosition, offset);
    // On a stretched axis the margins, just set, place the entity.
    const current = drag.entity.getLocalPosition();
    if (isStretched(drag.state.anchor, 0)) moved.x = current.x;
    if (isStretched(drag.state.anchor, 1)) moved.y = current.y;
    drag.entity.setLocalPosition(moved);
    const [px, py, pz] = drag.position;
    drag.object.transform.setPosition(
      [px + offset.x, py + offset.y, pz + offset.z],
      this.host.source,
    );
  }

  /** Sets the resolution of a Screen, which the scene view applies to the entity. */
  private editScreen(drag: Drag, delta: [number, number]): RectEdit | null {
    const source = drag.object.getComponentByType('screen');
    if (!source) return null;
    const edit = resizeScreen(drag.state, drag.handle, delta);
    source.setProperties({ resolution: [edit.width, edit.height] });
    return edit;
  }

  private editElement(drag: Drag, delta: [number, number]): RectEdit | null {
    const source = drag.object.getComponentByType('element');
    if (!source) return null;
    const snap = (v: number): number => (this.host.snaps() ? Math.round(v) : v);
    const edit = dragRect(drag.state, drag.handle, [snap(delta[0]), snap(delta[1])]);
    source.setProperties(
      {
        margin: edit.margin,
        ...(isStretched(drag.state.anchor, 0) ? {} : { width: edit.width }),
        ...(isStretched(drag.state.anchor, 1) ? {} : { height: edit.height }),
      },
      this.host.source,
    );
    return edit;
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
