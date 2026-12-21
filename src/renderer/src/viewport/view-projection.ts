import {
  PROJECTION_ORTHOGRAPHIC,
  Ray,
  Vec3 as PcVec3,
  type BoundingBox,
  type CameraComponent,
} from 'playcanvas';
import type { Vec3 } from '../core/math';
import type { ScreenPoint } from './vertex-snap';

/** Goes between points of the world and points of the scene view, in CSS pixels over the canvas. */
export class ViewProjection {
  private readonly world = new PcVec3();
  private readonly screen = new PcVec3();

  constructor(private readonly camera: CameraComponent) {}

  /** The nearest depth that is seen, above 0. */
  get near(): number {
    return Math.max(this.camera.nearClip, 1e-4);
  }

  get isOrthographic(): boolean {
    return this.camera.projection === PROJECTION_ORTHOGRAPHIC;
  }

  /** Where a point of the world is in the view. Runs for every vertex, so it reuses its vectors. */
  project(position: Readonly<Vec3>): ScreenPoint {
    const { camera } = this;
    const world = this.world.set(position[0], position[1], position[2]);
    const { x, y } = camera.worldToScreen(world, this.screen);
    const depth = world.sub(camera.entity.getPosition()).dot(camera.entity.forward);
    return { x, y, depth };
  }

  /** The ray from the camera through a point of the view. */
  ray(x: number, y: number): Ray {
    const { camera } = this;
    const near = camera.screenToWorld(x, y, camera.nearClip);
    const far = camera.screenToWorld(x, y, camera.farClip);
    return new Ray(near, new PcVec3().sub2(far, near).normalize());
  }

  /** Where a point of the view is on the plane facing the camera through `through`. */
  pointOnViewPlane(x: number, y: number, through: Readonly<Vec3>): Vec3 | null {
    const ray = this.ray(x, y);
    const normal = this.camera.entity.forward;
    const facing = ray.direction.dot(normal);
    if (Math.abs(facing) < 1e-6) return null;
    const point = new PcVec3(through[0], through[1], through[2]);
    const t = new PcVec3().sub2(point, ray.origin).dot(normal) / facing;
    if (t <= 0) return null;
    const hit = ray.direction.clone().mulScalar(t).add(ray.origin);
    return [hit.x, hit.y, hit.z];
  }

  /**
   * Whether something inside these bounds can be within `distance` pixels of (x, y). It may say so
   * when nothing is, but never the other way round.
   */
  isNear(bounds: BoundingBox, x: number, y: number, distance: number): boolean {
    const { center: c, halfExtents: h } = bounds;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let behind = 0;
    for (let i = 0; i < 8; i++) {
      const point = this.project([
        c.x + (i & 1 ? h.x : -h.x),
        c.y + (i & 2 ? h.y : -h.y),
        c.z + (i & 4 ? h.z : -h.z),
      ]);
      if (point.depth <= this.near) behind++;
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
    // Partly behind the camera, the corners do not say where the rest is seen.
    if (behind > 0) return behind < 8;
    return (
      x >= left - distance && x <= right + distance && y >= top - distance && y <= bottom + distance
    );
  }
}
