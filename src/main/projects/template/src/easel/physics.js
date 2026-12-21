import RAPIER from '@dimforge/rapier3d-compat';
import { Vec3 } from 'playcanvas';
import { sceneSettings } from './lighting.js';

const STEP = 1 / 60;
const MAX_STEPS = 8;
let ready;

/** Startup and the standalone scene/prefab loaders all share one world per application. */
export async function initPhysics(app) {
  ready ??= RAPIER.init();
  await ready;
  return (app.physics ??= new Physics(app));
}

class Physics {
  rapier = RAPIER;
  world = new RAPIER.World(new Vec3(...sceneSettings().gravity));
  elapsed = 0;

  constructor(app) {
    this.app = app;
    this.world.timestep = STEP;
    app.on('update', this.update, this);
    app.once('destroy', () => {
      app.off('update', this.update, this);
      this.world.free();
      delete app.physics;
    });
  }

  update(dt) {
    // Drop excess time on a long stall instead of chasing an ever-growing backlog.
    this.elapsed += Math.min(dt, STEP * MAX_STEPS);
    while (this.elapsed >= STEP) {
      this.app.fire('physics:step', STEP);
      this.world.step();
      this.elapsed -= STEP;
    }
  }

  raycast(origin, direction, distance = Infinity) {
    const dir = new Vec3().copy(direction);
    if (!dir.lengthSq() || distance < 0) return null;
    const ray = new RAPIER.Ray(origin, dir.normalize());
    const hit = this.world.castRayAndGetNormal(ray, distance, true);
    if (!hit) return null;
    return {
      collider: hit.collider,
      distance: hit.timeOfImpact,
      point: new Vec3().copy(ray.pointAt(hit.timeOfImpact)),
      normal: new Vec3().copy(hit.normal),
    };
  }
}
