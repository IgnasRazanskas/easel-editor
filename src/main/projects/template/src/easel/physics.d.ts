import type RAPIER from '@dimforge/rapier3d-compat';
import type { AppBase, Vec3 } from 'playcanvas';

export interface Physics {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  raycast(
    origin: RAPIER.Vector,
    direction: RAPIER.Vector,
    distance?: number,
  ): {
    collider: RAPIER.Collider;
    distance: number;
    point: Vec3;
    normal: Vec3;
  } | null;
}

export function initPhysics(app: AppBase): Promise<Physics>;

declare module 'playcanvas' {
  interface AppBase {
    physics: Physics;
  }
}
