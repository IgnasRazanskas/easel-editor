import type RAPIER from '@dimforge/rapier3d-compat';
import type { AppBase, Entity, Vec3 } from 'playcanvas';

export interface Character {
  readonly controller: RAPIER.KinematicCharacterController;
  readonly grounded: boolean;
  /** Queue a world-space displacement, in metres, for the next fixed step. */
  move(delta: RAPIER.Vector): void;
  /** Jump if grounded, in metres per second. */
  jump(speed: number): void;
}

export interface PhysicsBody {
  readonly character: Character | null;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider | null;
  readonly joint: RAPIER.ImpulseJoint | null;
  /** Metres per second. A copy: set it as a whole, `physics.velocity = new Vec3(0, 5, 0)`. */
  get velocity(): Vec3;
  set velocity(velocity: RAPIER.Vector);
  applyForce(force: RAPIER.Vector): void;
  /**
   * Pushes it once, in newton seconds.
   * @param point Where in the world. Beside its center of mass, this turns it too. Default: the center.
   */
  applyImpulse(impulse: RAPIER.Vector, point?: RAPIER.Vector): void;
  /** True while physics does not move the entity, and the body follows it instead. */
  readonly remote: boolean;
  /** Puts the body where its entity is now, at rest. */
  teleport(): void;
  /** For an entity that something else moves, such as another computer. It still pushes others. */
  setRemote(remote: boolean): void;
}

export interface Physics {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  /**
   * Steps per second: the Tick rate in Game Settings, or that of the server while the package Multiplayer is
   * connected to one, which sets it. Each step takes `1 / tickRate` seconds.
   */
  tickRate: number;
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

/** @param tickRate Default: 60. Changes nothing if the app has physics already. */
export function initPhysics(app: AppBase, tickRate?: number): Promise<Physics>;

declare module 'playcanvas' {
  interface Entity {
    physics?: PhysicsBody;
  }
  interface AppBase {
    physics: Physics;
  }
}
