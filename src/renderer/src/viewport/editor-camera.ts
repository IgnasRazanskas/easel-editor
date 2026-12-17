import {
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  type CameraComponent,
  type Entity,
} from 'playcanvas';
import type { Vec3 } from '../core/math';
import { startPointerDrag } from '../ui/pointer-drag';
import {
  alignTo,
  cameraPosition,
  defaultOrbit,
  fly,
  frame,
  look,
  orbit,
  pan,
  zoom,
  type OrbitState,
  type ViewAngle,
} from './camera-math';

type DragMode = 'orbit' | 'look' | 'pan';

const ROTATE_SPEED = 0.3; // degrees per pixel
const FLY_SPEED = 6; // units per second, scaled by distance
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);

/**
 * Unity-style scene-view navigation:
 * - Right drag: look around; hold it and use W/A/S/D/Q/E to fly (Shift for faster).
 * - Middle drag: pan. Alt + left drag: orbit. Wheel: zoom.
 */
export class EditorCamera {
  private state: OrbitState = defaultOrbit();
  private drag: DragMode | null = null;
  private readonly keys = new Set<string>();
  private shift = false;
  private _orthographic = false;
  private readonly abort = new AbortController();

  /**
   * @param onDragChange Called when a camera drag (look, pan or orbit) starts or ends.
   * @param onMove Called when the user moves the camera, not when {@link show} does.
   */
  constructor(
    private readonly entity: Entity,
    private readonly element: HTMLElement,
    private readonly onDragChange: () => void = () => undefined,
    private readonly onMove: () => void = () => undefined,
  ) {
    const options = { signal: this.abort.signal };
    element.addEventListener('pointerdown', (e) => this.onPointerDown(e), options);
    element.addEventListener('wheel', (e) => this.onWheel(e), { ...options, passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault(), options);
    window.addEventListener('keydown', (e) => this.onKey(e, true), options);
    window.addEventListener('keyup', (e) => this.onKey(e, false), options);
    window.addEventListener('blur', () => this.keys.clear(), options);
    this.apply();
  }

  get camera(): CameraComponent {
    const camera = this.entity.camera;
    if (!camera) throw new Error('Editor camera entity has no camera component');
    return camera;
  }

  /** True while the right mouse button is held, so other shortcuts (W/E/R) stand aside. */
  get isFlying(): boolean {
    return this.drag === 'look';
  }

  /** True during any camera drag: look, pan or orbit. */
  get isDragging(): boolean {
    return this.drag !== null;
  }

  /** Distance from the camera to the point it orbits. */
  get distance(): number {
    return this.state.distance;
  }

  get pivot(): Vec3 {
    return [...this.state.pivot];
  }

  /** What the camera looks at, and from where. */
  get view(): OrbitState {
    return this.state;
  }

  show(view: OrbitState): void {
    this.state = view;
    this.apply();
  }

  frame(center: Vec3, radius: number): void {
    this.move(frame(this.state, center, radius, this.camera.fov));
  }

  reset(): void {
    this.show(defaultOrbit());
  }

  /** Whether the view is orthographic: no perspective, so parallel lines stay parallel. */
  get orthographic(): boolean {
    return this._orthographic;
  }

  set orthographic(value: boolean) {
    this._orthographic = value;
    this.apply();
  }

  /** Looks along a fixed angle from the same pivot and distance. */
  align(angle: ViewAngle): void {
    this.move(alignTo(this.state, angle));
  }

  /** Call once per frame. */
  update(dt: number): void {
    if (!this.isFlying || this.keys.size === 0) return;
    const axis = (plus: string, minus: string): number =>
      (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
    const speed = FLY_SPEED * Math.max(1, this.state.distance / 10) * (this.shift ? 3 : 1) * dt;
    this.move(
      fly(this.state, {
        forward: axis('KeyW', 'KeyS') * speed,
        right: axis('KeyD', 'KeyA') * speed,
        up: axis('KeyE', 'KeyQ') * speed,
      }),
    );
  }

  dispose(): void {
    this.abort.abort();
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.drag) return;
    let mode: DragMode | null = null;
    if (e.button === 2) mode = 'look';
    else if (e.button === 1) mode = 'pan';
    else if (e.button === 0 && e.altKey) mode = 'orbit';
    if (!mode) return;
    e.preventDefault();
    this.drag = mode;
    this.onDragChange();
    startPointerDrag(this.element, e, {
      // Looking around and panning hide the cursor and keep it in place, like Unity.
      lockPointer: mode === 'look' || mode === 'pan',
      move: (dx, dy) => this.onDrag(mode, dx, dy),
      end: () => {
        this.drag = null;
        this.keys.clear();
        this.onDragChange();
      },
    });
  }

  private onDrag(mode: DragMode, dx: number, dy: number): void {
    switch (mode) {
      case 'orbit':
        this.move(orbit(this.state, -dx * ROTATE_SPEED, -dy * ROTATE_SPEED));
        break;
      case 'look':
        this.move(look(this.state, -dx * ROTATE_SPEED, -dy * ROTATE_SPEED));
        break;
      case 'pan':
        this.move(pan(this.state, dx, dy, this.element.clientHeight, this.camera.fov));
        break;
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const steps = e.deltaY / (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 100);
    this.move(zoom(this.state, Math.pow(1.15, steps)));
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    this.shift = e.shiftKey;
    if (!FLY_KEYS.has(e.code)) return;
    if (down && !this.isFlying) return;
    if (down) {
      this.keys.add(e.code);
      e.preventDefault();
    } else {
      this.keys.delete(e.code);
    }
  }

  private move(state: OrbitState): void {
    this.show(state);
    this.onMove();
  }

  private apply(): void {
    const [x, y, z] = cameraPosition(this.state);
    this.entity.setPosition(x, y, z);
    this.entity.setEulerAngles(this.state.pitch, this.state.yaw, 0);
    // Keep the near plane useful when zoomed far in or out.
    const camera = this.camera;
    camera.projection = this._orthographic ? PROJECTION_ORTHOGRAPHIC : PROJECTION_PERSPECTIVE;
    // Shows as much as a perspective view does at the pivot, so switching keeps the scale.
    camera.orthoHeight = this.state.distance * Math.tan((camera.fov * Math.PI) / 360);
    this.camera.nearClip = Math.max(0.01, this.state.distance / 1000);
    this.camera.farClip = Math.max(1000, this.state.distance * 100);
  }
}
