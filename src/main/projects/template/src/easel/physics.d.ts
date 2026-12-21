import type RAPIER from '@dimforge/rapier3d-compat';
import type { AppBase, Entity, Vec3 } from 'playcanvas';

export interface PhysicsBody {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider | null;
  readonly joint: RAPIER.ImpulseJoint | null;
  applyForce(force: RAPIER.Vector): void;
  applyImpulse(impulse: RAPIER.Vector): void;
}

export interface Physics {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  raycast(
    origin: RAPIER.Vector,
    direction: RAPIER.Vector,
    distance?: number,
    exclude?: Entity,
  ): {
    entity: Entity | null;
    collider: RAPIER.Collider;
    distance: number;
    point: Vec3;
    normal: Vec3;
  } | null;
}

export function initPhysics(app: AppBase): Promise<Physics>;

declare module 'playcanvas' {
  interface Entity {
    physics?: PhysicsBody;
  }
  interface AppBase {
    physics: Physics;
  }
}
