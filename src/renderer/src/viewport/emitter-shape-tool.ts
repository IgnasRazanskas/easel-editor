import { Vec3 as PcVec3 } from 'playcanvas';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import {
  closestOnLine,
  EMITTER_HANDLES,
  emitterMatrix,
  handlePoint,
  resizeEmitter,
  type EmitterHandle,
  type EmitterShape,
} from './emitter-shape';
import type { SceneSync } from './scene-sync';
import type { ViewProjection } from './view-projection';

/** What the handles of an emitter's shape need of the scene view. */
export interface EmitterShapeHost {
  readonly editor: Editor;
  readonly sync: SceneSync;
  readonly view: ViewProjection;
  readonly canvas: HTMLCanvasElement;
  /** Where the handles are drawn, over the canvas. */
  readonly container: HTMLElement;
  /** Changes made with this source resize the running effect instead of restarting it. */
  readonly source: unknown;
  /** Whether drags go in whole steps of the move amount: snapping is on or `Ctrl` is held. */
  snaps(): boolean;
}

/** A handle this close to the middle of the shape, in pixels, is not shown. */
const MIN_HANDLE_DISTANCE_PX = 8;

interface Drag {
  pointerId: number;
  handle: EmitterHandle;
  object: GameObject;
  start: EmitterShape;
  /** The handle's axis in the world, per unit of the shape's own space. */
  centre: PcVec3;
  axis: PcVec3;
  /** Where on the axis the pointer was pressed. */
  from: number;
  /** Set once the pointer moved, which opens the undo step. */
  started: boolean;
}

/**
 * The handles on the shape of a single selected particle system: a square at both ends of each
 * axis of its sphere or box. Dragging one changes the radius, or that width of the box.
 */
export class EmitterShapeTool {
  private readonly layer: HTMLElement;
  private readonly handles: HTMLElement[];
  private readonly abort = new AbortController();
  private target: GameObject | null = null;
  private drag: Drag | null = null;

  constructor(private readonly host: EmitterShapeHost) {
    this.layer = document.createElement('div');
    this.layer.className = 'emitter-gizmo';
    this.layer.hidden = true;
    const options = { signal: this.abort.signal };
    this.handles = EMITTER_HANDLES.map((handle) => {
      const element = document.createElement('div');
      element.className = 'emitter-handle';
      element.dataset['handle'] = `${handle.sign > 0 ? '+' : '-'}${'xyz'[handle.axis]}`;
      element.addEventListener('pointerdown', (e) => this.onPointerDown(e, handle), options);
      element.addEventListener('pointermove', (e) => this.onPointerMove(e), options);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        element.addEventListener(type, () => this.endDrag(), options);
      }
      return element;
    });
    this.layer.append(...this.handles);
    host.container.appendChild(this.layer);
    window.addEventListener('blur', () => this.endDrag(), options);
  }

  /** The object whose shape has handles, or null for none. */
  attach(object: GameObject | null): void {
    if (object === this.target) return;
    this.endDrag();
    this.target = object;
    if (!object) this.layer.hidden = true;
  }

  /** Places the handles where the shape is seen now. Call before each frame is drawn. */
  update(): void {
    const emitter = this.target && this.host.sync.emitterOf(this.target);
    this.layer.hidden = !emitter;
    if (!emitter) return;
    const { view } = this.host;
    const { shape, localSpace, entity } = emitter;
    const matrix = emitterMatrix(entity, shape.shape, localSpace);
    const centre = view.project(toTuple(matrix.getTranslation()));
    const point = new PcVec3();
    EMITTER_HANDLES.forEach((handle, i) => {
      const [x, y, z] = handlePoint(shape, handle);
      const seen = view.project(toTuple(matrix.transformPoint(point.set(x, y, z), point)));
      const element = this.handles[i]!;
      // In the middle it would cover the Move gizmo; this also hides an axis seen end on.
      element.hidden =
        seen.depth <= view.near ||
        Math.hypot(seen.x - centre.x, seen.y - centre.y) < MIN_HANDLE_DISTANCE_PX;
      element.style.transform = `translate(${seen.x}px, ${seen.y}px)`;
    });
  }

  dispose(): void {
    this.endDrag();
    this.abort.abort();
    this.layer.remove();
  }

  private onPointerDown(e: PointerEvent, handle: EmitterHandle): void {
    // Alt and the other buttons move the camera, as they do elsewhere in the view.
    if (this.drag || e.button !== 0 || e.altKey || !this.target) return;
    const emitter = this.host.sync.emitterOf(this.target);
    if (!emitter) return;
    e.preventDefault();
    e.stopPropagation();
    this.host.canvas.focus();

    const { shape, localSpace, entity } = emitter;
    const matrix = emitterMatrix(entity, shape.shape, localSpace);
    const centre = matrix.getTranslation();
    const unit = new PcVec3();
    unit.x = handle.axis === 0 ? handle.sign : 0;
    unit.y = handle.axis === 1 ? handle.sign : 0;
    unit.z = handle.axis === 2 ? handle.sign : 0;
    const axis = matrix.transformVector(unit);
    const from = this.along(e, centre, axis);
    if (from === null) return;
    this.drag = {
      pointerId: e.pointerId,
      handle,
      object: this.target,
      start: { ...shape, extents: [...shape.extents] },
      centre,
      axis,
      from,
      started: false,
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  private onPointerMove(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const to = this.along(e, drag.centre, drag.axis);
    const source = drag.object.getComponentByType('particle-system');
    if (to === null || !source) return;
    if (!drag.started) {
      drag.started = true;
      // A whole drag is one undo step.
      this.host.editor.history.begin('Resize Emitter');
    }
    const step = this.host.snaps() ? this.host.editor.snap.move : 0;
    source.setProperties(
      resizeEmitter(drag.start, drag.handle, to - drag.from, step),
      this.host.source,
    );
  }

  private endDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag?.started) this.host.editor.history.end();
  }

  /** Where on an axis the pointer is, or null if the axis is seen end on. */
  private along(e: PointerEvent, centre: PcVec3, axis: PcVec3): number | null {
    const rect = this.host.canvas.getBoundingClientRect();
    const ray = this.host.view.ray(e.clientX - rect.left, e.clientY - rect.top);
    return closestOnLine(centre, axis, ray.origin, ray.direction);
  }
}

function toTuple({ x, y, z }: PcVec3): [number, number, number] {
  return [x, y, z];
}
