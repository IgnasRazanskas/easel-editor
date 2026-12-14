import type { CameraComponent, Entity } from 'playcanvas';
import type { Vec3 } from '../core/math';
import {
  cameraPosition,
  defaultOrbit,
  fly,
  frame,
  look,
  orbit,
  pan,
  zoom,
  type OrbitState,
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
  private drag: { mode: DragMode; pointerId: number; x: number; y: number } | null = null;
  private readonly keys = new Set<string>();
  private shift = false;
  private readonly abort = new AbortController();

  constructor(
    private readonly entity: Entity,
    private readonly element: HTMLElement,
  ) {
    const options = { signal: this.abort.signal };
    element.addEventListener('pointerdown', (e) => this.onPointerDown(e), options);
    element.addEventListener('pointermove', (e) => this.onPointerMove(e), options);
    element.addEventListener('pointerup', (e) => this.onPointerUp(e), options);
    element.addEventListener('pointercancel', (e) => this.onPointerUp(e), options);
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
    return this.drag?.mode === 'look';
  }

  /** Distance from the camera to the point it orbits. */
  get distance(): number {
    return this.state.distance;
  }

  get pivot(): Vec3 {
    return [...this.state.pivot];
  }

  frame(center: Vec3, radius: number): void {
    this.state = frame(this.state, center, radius, this.camera.fov);
    this.apply();
  }

  reset(): void {
    this.state = defaultOrbit();
    this.apply();
  }

  /** Call once per frame. */
  update(dt: number): void {
    if (!this.isFlying || this.keys.size === 0) return;
    const axis = (plus: string, minus: string): number =>
      (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
    const speed = FLY_SPEED * Math.max(1, this.state.distance / 10) * (this.shift ? 3 : 1) * dt;
    this.state = fly(this.state, {
      forward: axis('KeyW', 'KeyS') * speed,
      right: axis('KeyD', 'KeyA') * speed,
      up: axis('KeyE', 'KeyQ') * speed,
    });
    this.apply();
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
    (e.target as Element).setPointerCapture?.(e.pointerId);
    this.drag = { mode, pointerId: e.pointerId, x: e.clientX, y: e.clientY };
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
    switch (this.drag.mode) {
      case 'orbit':
        this.state = orbit(this.state, -dx * ROTATE_SPEED, -dy * ROTATE_SPEED);
        break;
      case 'look':
        this.state = look(this.state, -dx * ROTATE_SPEED, -dy * ROTATE_SPEED);
        break;
      case 'pan':
        this.state = pan(this.state, dx, dy, this.element.clientHeight, this.camera.fov);
        break;
    }
    this.apply();
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    this.drag = null;
    this.keys.clear();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const steps = e.deltaY / (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 100);
    this.state = zoom(this.state, Math.pow(1.15, steps));
    this.apply();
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

  private apply(): void {
    const [x, y, z] = cameraPosition(this.state);
    this.entity.setPosition(x, y, z);
    this.entity.setEulerAngles(this.state.pitch, this.state.yaw, 0);
    // Keep the near plane useful when zoomed far in or out.
    this.camera.nearClip = Math.max(0.01, this.state.distance / 1000);
    this.camera.farClip = Math.max(1000, this.state.distance * 100);
  }
}
