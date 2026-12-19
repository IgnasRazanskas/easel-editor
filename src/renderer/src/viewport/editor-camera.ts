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
  wrapDegrees,
} from './camera-math';

type DragMode = 'orbit' | 'look' | 'pan';
type Direction = Pick<OrbitState, 'yaw' | 'pitch'>;

const ROTATE_SPEED = 0.3; // degrees per pixel
const TURN_SECONDS = 0.25; // how long a turn to a fixed angle takes
const FLY_SPEED = 6; // units per second, scaled by distance
const SHIFT_SPEED_MULTIPLIER = 3;
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);

/**
 * Unity-style scene-view navigation:
 * - Right drag: look around, or orbit after framing. Use W/A/S/D/Q/E to fly (Shift for faster).
 * - Middle drag: pan (Shift for faster). Alt + left drag: orbit. Wheel: zoom.
 */
export class EditorCamera {
  private state: OrbitState = defaultOrbit();
  private orbitFramedSelection = false;
  private drag: DragMode | null = null;
  private readonly keys = new Set<string>();
  private shift = false;
  private _orthographic = false;
  /** A turn to a fixed angle that is under way. */
  private turn: { from: Direction; to: Direction; time: number } | null = null;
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
    this.turn = null;
    this.orbitFramedSelection = false;
    this.state = view;
    this.apply();
  }

  frame(center: Vec3, radius: number): void {
    this.orbitFramedSelection = true;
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

  /** Turns, over a moment, to look along a fixed angle from the same pivot and distance. */
  align(angle: ViewAngle): void {
    this.turnTo(alignTo(this.state, angle));
  }

  /** Turns back to the angle a new scene starts with, in perspective, keeping pivot and distance. */
  resetAngle(): void {
    this.orthographic = false;
    const { yaw, pitch } = defaultOrbit();
    this.turnTo({ ...this.state, yaw, pitch });
  }

  /** Orbits around the pivot by a drag of this many pixels, like `Alt` + left drag. */
  orbitBy(dx: number, dy: number): void {
    this.turn = null;
    this.move(orbit(this.state, -dx * ROTATE_SPEED, -dy * ROTATE_SPEED));
  }

  /** Call once per frame. */
  update(dt: number): void {
    this.updateTurn(dt);
    if (!this.isFlying || this.keys.size === 0) return;
    const axis = (plus: string, minus: string): number =>
      (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
    const boost = this.shift ? SHIFT_SPEED_MULTIPLIER : 1;
    const speed = FLY_SPEED * Math.max(1, this.state.distance / 10) * boost * dt;
    const movement = {
      forward: axis('KeyW', 'KeyS') * speed,
      right: axis('KeyD', 'KeyA') * speed,
      up: axis('KeyE', 'KeyQ') * speed,
    };
    if (movement.forward || movement.right || movement.up) this.orbitFramedSelection = false;
    this.move(fly(this.state, movement));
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
    // Turning by hand stops a turn to a fixed angle.
    if (mode !== 'pan') this.turn = null;
    this.drag = mode;
    this.onDragChange();
    startPointerDrag(this.element, e, {
      // Looking around and panning hide the cursor and keep it in place, like Unity.
      lockPointer: mode === 'look' || mode === 'pan',
      move: (dx, dy, event) => this.onDrag(mode, dx, dy, event.shiftKey),
      end: () => {
        this.drag = null;
        this.keys.clear();
        this.onDragChange();
      },
    });
  }

  private onDrag(mode: DragMode, dx: number, dy: number, shift: boolean): void {
    switch (mode) {
      case 'orbit':
      case 'look': {
        const rotate = mode === 'orbit' || this.orbitFramedSelection ? orbit : look;
        this.move(rotate(this.state, -dx * ROTATE_SPEED, -dy * ROTATE_SPEED));
        break;
      }
      case 'pan': {
        if (dx || dy) this.orbitFramedSelection = false;
        const boost = shift ? SHIFT_SPEED_MULTIPLIER : 1;
        this.move(
          pan(this.state, dx * boost, dy * boost, this.element.clientHeight, this.camera.fov),
        );
        break;
      }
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

  /** A move by the user. A turn under way goes on: zooming and panning do not change direction. */
  private move(state: OrbitState): void {
    this.state = state;
    this.apply();
    this.onMove();
  }

  /** Starts turning to the direction of `target`, the shorter way round. */
  private turnTo(target: OrbitState): void {
    const from = { yaw: this.state.yaw, pitch: this.state.pitch };
    const yaw = from.yaw + wrapDegrees(target.yaw - from.yaw);
    this.turn = { from, to: { yaw, pitch: target.pitch }, time: 0 };
  }

  private updateTurn(dt: number): void {
    const turn = this.turn;
    if (!turn) return;
    turn.time = Math.min(TURN_SECONDS, turn.time + dt);
    const t = turn.time / TURN_SECONDS;
    const eased = 1 - Math.pow(1 - t, 3);
    const lerp = (a: number, b: number): number => a + (b - a) * eased;
    // Only the direction is animated, so zooming and panning meanwhile still count.
    this.state = {
      ...this.state,
      yaw: lerp(turn.from.yaw, turn.to.yaw),
      pitch: lerp(turn.from.pitch, turn.to.pitch),
    };
    if (t >= 1) this.turn = null;
    this.apply();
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
