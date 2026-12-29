import {
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  type CameraComponent,
  type Entity,
} from 'playcanvas';
import type { Vec3 } from '../core/math';
import { startPointerDrag } from '../ui/pointer-drag';
import { CLICK_MS, CLICK_TOLERANCE_PX, FLY_KEYS } from './right-click';
import {
  alignTo,
  cameraPosition,
  clampSpeed,
  defaultOrbit,
  fly,
  frame,
  look,
  lookingFrom,
  orbit,
  pan,
  unitsPerPixel,
  zoom,
  zoomAt,
  type OrbitState,
  type ViewAngle,
  wrapDegrees,
} from './camera-math';

type DragMode = 'orbit' | 'look' | 'pan' | 'slide';
type Direction = Pick<OrbitState, 'yaw' | 'pitch'>;

const ROTATE_SPEED = 0.3; // degrees per pixel
const TURN_SECONDS = 0.25; // how long a turn to a fixed angle takes
const FLY_SPEED = 6; // units per second, scaled by distance
// Dragging this many pixels pans as far as the keys fly in one second.
const PAN_PIXELS_PER_FLY_SECOND = 1000;
const SHIFT_SPEED_MULTIPLIER = 3;
const SCROLL_STEP_FACTOR = 1.15;
const KEYBOARD_ZOOM_STEPS_PER_SECOND = 8;
// In Iso, the camera stands back at least this many view half-heights from the pivot.
const ORTHO_DEPTH_HEIGHTS = 2;
// Flatter than this the ground is edge on and not drawn, so it needs no room.
const EDGE_ON_SINE = 0.01;
// Limits how far the camera stands back at grazing angles.
const MIN_GROUND_SINE = 0.05;
// A flat view stands back at least this far, so that nothing in it that is tilted or in front is cut off.
const FLAT_EYE_DISTANCE = 100;

/**
 * Unity-style scene-view navigation:
 * - Right drag: look around, or orbit after framing. Use W/A/S/D/Q/E to fly (Shift for faster).
 * - Middle drag: pan at the keyboard movement speed (Shift for faster). Alt + left drag: orbit.
 * - Wheel: adjust keyboard movement speed, or zoom after framing.
 *
 * In a flat view (see {@link showFlat}), each of these drags moves what is seen along with the mouse, and
 * the wheel zooms to it.
 */
export class EditorCamera {
  /** How far a move of the mouse turns the camera, as a multiple of the normal rate. */
  lookSensitivity = 1;
  private state: OrbitState = defaultOrbit();
  private orbitFramedSelection = false;
  private drag: DragMode | null = null;
  private readonly keys = new Set<string>();
  private shift = false;
  private speedMultiplier = 1;
  private _orthographic = false;
  /** Iso zoom changes the view size while holding the camera back from the pivot. */
  private orthographicDistance = this.state.distance;
  /** The 3D view while a flat one is shown instead. */
  private behind: OrbitState | null = null;
  /** A turn to a fixed angle that is under way. */
  private turn: { from: Direction; to: Direction; time: number } | null = null;
  private readonly abort = new AbortController();

  /**
   * @param onDragChange Called when a camera drag (look, pan or orbit) starts or ends.
   * @param onMove Called when the user moves the camera, not when {@link show} does.
   * @param onSpeedScroll Reports the current movement multiplier when scrolling to adjust it.
   */
  constructor(
    private readonly entity: Entity,
    private readonly element: HTMLElement,
    private readonly onDragChange: () => void = () => undefined,
    private readonly onMove: () => void = () => undefined,
    private readonly onSpeedScroll: (multiplier: number) => void = () => undefined,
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

  /** The point that the camera orbits in 3D. */
  get pivot(): Vec3 {
    return [...this.view.pivot];
  }

  /** What the camera looks at in 3D, and from where, also while a flat view is shown. */
  get view(): OrbitState {
    return this.behind ?? this.state;
  }

  /** The flat view that is shown, see {@link showFlat}. */
  get flatView(): OrbitState | null {
    return this.behind && this.state;
  }

  /** How fast the keys fly, as a multiple of the normal rate. The wheel changes it. */
  get speed(): number {
    return this.speedMultiplier;
  }

  set speed(multiplier: number) {
    this.speedMultiplier = clampSpeed(multiplier);
  }

  /**
   * Looks at something flat from the front, without perspective. It cannot be turned then, only moved and
   * zoomed. The 3D view waits meanwhile: what shows or moves that one has no effect until it is back.
   * @param view Null goes back to 3D.
   */
  showFlat(view: OrbitState | null): void {
    this.turn = null;
    if (view) this.behind ??= this.state;
    this.state = view ?? this.view;
    if (!view) this.behind = null;
    this.apply();
  }

  /** Shows a 3D view, or keeps it for when the flat one is gone. */
  show(view: OrbitState): void {
    if (this.behind) {
      this.behind = view;
      this.orthographicDistance = view.distance;
      return;
    }
    this.turn = null;
    this.orbitFramedSelection = false;
    this.state = view;
    this.orthographicDistance = view.distance;
    this.apply();
  }

  frame(center: Vec3, radius: number): void {
    this.orbitFramedSelection = true;
    const view = frame(this.state, center, radius, this.camera.fov);
    this.orthographicDistance = view.distance;
    this.move(view);
  }

  reset(): void {
    this.show(defaultOrbit());
  }

  /** Puts the camera at `position`, looking along `forward`. It is a move by the user. */
  lookFrom(position: Vec3, forward: Vec3, up: Vec3): void {
    const view = lookingFrom(this.view, position, forward, up);
    this.show(view);
    this.onMove();
  }

  /** Whether the view is orthographic: no perspective, so parallel lines stay parallel. */
  get orthographic(): boolean {
    return this._orthographic;
  }

  /** Whether what is shown now has no perspective. */
  private get isFlattened(): boolean {
    return this._orthographic || this.behind !== null;
  }

  /**
   * Switches the projection of the view as it is, without matching the scale or counting as a move
   * by the user. For bringing back how the view was left.
   */
  showOrthographic(value: boolean): void {
    this._orthographic = value;
    this.orthographicDistance = this.view.distance;
    this.apply();
  }

  /** Match the scale at the centered mesh depth, or at the pivot if the view is empty there. */
  setOrthographic(value: boolean, centerDepth?: number): void {
    if (value === this._orthographic) return;
    let view = this.state;
    if (centerDepth !== undefined) {
      if (value) view = zoom(view, centerDepth / view.distance);
      const pivotDepth = value ? view.distance : centerDepth;
      view = fly(view, { forward: pivotDepth - this.eyeDistance, right: 0, up: 0 });
    }
    this.orthographicDistance = view.distance;
    this._orthographic = value;
    this.move(view);
  }

  private get renderDistance(): number {
    return this.orthographic ? this.orthographicDistance : this.view.distance;
  }

  /** Half of the height an orthographic view shows: as much as perspective does at the pivot. */
  private get orthoHeight(): number {
    return this.state.distance * Math.tan((this.camera.fov * Math.PI) / 360);
  }

  /**
   * How far behind the pivot the camera entity is. An orthographic view looks the same from any
   * depth, but its near plane cuts off what is behind it, so a large view has to stand further
   * back than {@link renderDistance}: far enough that the bottom of the screen starts above the
   * ground, or the top of the screen below it when looking up.
   */
  get eyeDistance(): number {
    const halfHeight = this.orthoHeight;
    if (this.behind) return Math.max(FLAT_EYE_DISTANCE, ORTHO_DEPTH_HEIGHTS * halfHeight);
    if (!this.orthographic) return this.state.distance;
    const distance = Math.max(this.orthographicDistance, ORTHO_DEPTH_HEIGHTS * halfHeight);
    const pitch = (this.state.pitch * Math.PI) / 180;
    const sine = Math.abs(Math.sin(pitch));
    if (sine < EDGE_ON_SINE) return distance;
    // How far the pivot is from the ground, towards the side the camera is on.
    const height = pitch < 0 ? this.state.pivot[1] : -this.state.pivot[1];
    const reach = halfHeight * Math.cos(pitch) * 1.1 - height;
    return Math.max(distance, reach / Math.max(sine, MIN_GROUND_SINE));
  }

  /** Where the camera is as far as the user can tell: in Iso, without the room made for clipping. */
  get position(): Vec3 {
    return cameraPosition(this.view, this.renderDistance);
  }

  /** Turns, over a moment, to look along a fixed angle from the same pivot and distance. */
  align(angle: ViewAngle): void {
    this.turnTo(alignTo(this.state, angle));
  }

  /** Turns back to the angle a new scene starts with, in perspective, keeping pivot and distance. */
  resetAngle(): void {
    this.setOrthographic(false);
    const { yaw, pitch } = defaultOrbit();
    this.turnTo({ ...this.state, yaw, pitch });
  }

  /** Orbits around the pivot by a drag of this many pixels, like `Alt` + left drag. */
  orbitBy(dx: number, dy: number): void {
    this.turn = null;
    this.move(orbit(this.state, -dx * this.rotateSpeed, -dy * this.rotateSpeed));
  }

  /** Degrees the camera turns for each pixel the mouse moves. */
  private get rotateSpeed(): number {
    return ROTATE_SPEED * this.lookSensitivity;
  }

  /** Units per second the keys fly at the normal rate, faster when far from the pivot. */
  private get flySpeed(): number {
    return FLY_SPEED * Math.max(1, this.state.distance / 10);
  }

  /** Units that one pixel of the view covers at the pivot. */
  private get pixelSize(): number {
    return unitsPerPixel(this.state.distance, this.element.clientHeight, this.camera.fov);
  }

  /** Units the view slides for each pixel of a middle drag. */
  private get panRate(): number {
    // Close to the pivot the fly speed is large for what is in view, so follow the cursor there.
    const rate = Math.min(this.flySpeed / PAN_PIXELS_PER_FLY_SECOND, this.pixelSize);
    return rate * this.speedMultiplier;
  }

  /** Call once per frame. */
  update(dt: number): void {
    this.updateTurn(dt);
    if (!this.isFlying || this.keys.size === 0) return;
    const axis = (plus: string, minus: string): number =>
      (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
    const boost = this.shift ? SHIFT_SPEED_MULTIPLIER : 1;
    const rate = this.speedMultiplier * boost;
    const speed = this.flySpeed * rate * dt;
    const forward = axis('KeyW', 'KeyS');
    const movement = {
      forward: this.orthographic ? 0 : forward * speed,
      right: axis('KeyD', 'KeyA') * speed,
      up: axis('KeyE', 'KeyQ') * speed,
    };
    if (movement.forward || movement.right || movement.up) this.orbitFramedSelection = false;
    const view = fly(this.state, movement);
    const zoomSteps = this.orthographic ? -forward * KEYBOARD_ZOOM_STEPS_PER_SECOND * rate * dt : 0;
    this.move(zoomSteps ? zoom(view, Math.pow(SCROLL_STEP_FACTOR, zoomSteps)) : view);
  }

  dispose(): void {
    this.abort.abort();
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.drag) return;
    let mode: DragMode | null = null;
    if (this.behind) mode = e.button > 0 || e.altKey ? 'slide' : null;
    else if (e.button === 2) mode = 'look';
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
      // A right click opens a menu instead.
      startAfter: e.button === 2 ? { distance: CLICK_TOLERANCE_PX, time: CLICK_MS } : undefined,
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
        const yaw = -dx * this.rotateSpeed;
        const pitch = -dy * this.rotateSpeed;
        const orbits = mode === 'orbit' || this.orbitFramedSelection;
        this.move(
          orbits
            ? orbit(this.state, yaw, pitch)
            : look(this.state, yaw, pitch, this.renderDistance),
        );
        break;
      }
      case 'pan': {
        if (dx || dy) this.orbitFramedSelection = false;
        const boost = shift ? SHIFT_SPEED_MULTIPLIER : 1;
        this.move(pan(this.state, dx, dy, this.panRate * boost));
        break;
      }
      case 'slide':
        this.move(pan(this.state, dx, dy, this.pixelSize));
        break;
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const steps = e.deltaY / (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 100);
    const factor = Math.pow(SCROLL_STEP_FACTOR, steps);
    if (this.behind) {
      const { left, top, width, height } = this.element.getBoundingClientRect();
      const [x, y] = [e.clientX - left - width / 2, e.clientY - top - height / 2];
      this.move(zoomAt(this.state, factor, x, y, this.pixelSize));
    } else if (this.orbitFramedSelection) {
      this.move(zoom(this.state, factor));
    } else if (steps !== 0) {
      this.speed = this.speedMultiplier / factor;
      this.onSpeedScroll(this.speedMultiplier);
    }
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
    const distance = this.eyeDistance;
    const [x, y, z] = cameraPosition(this.state, distance);
    this.entity.setPosition(x, y, z);
    this.entity.setEulerAngles(this.state.pitch, this.state.yaw, 0);
    // Keep the near plane useful when zoomed far in or out.
    const camera = this.camera;
    camera.projection = this.isFlattened ? PROJECTION_ORTHOGRAPHIC : PROJECTION_PERSPECTIVE;
    // Shows as much as a perspective view does at the pivot, so switching keeps the scale.
    camera.orthoHeight = this.orthoHeight;
    camera.nearClip = Math.max(0.01, distance / 1000);
    camera.farClip = Math.max(1000, distance * 100);
  }
}
