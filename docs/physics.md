# Physics

Each game has its own Rapier 3D world. Set **Scene Settings ▸ Physics ▸ Gravity X, Y, Z**
on the toolbar and click **Apply**. The scene file holds the acceleration in metres per
second squared, for example `"settings": { "gravity": [0, -9.81, 0] }` (the default).
Loading another scene changes gravity for the whole world. Prefabs share that world.

## Scripts

Play, `npm run dev` and builds initialize `@dimforge/rapier3d-compat` before loading scripts.
Use `this.app.physics` in a PlayCanvas script or `pc.app.physics` in a classic script.
The standalone scene and prefab loaders also initialize physics if needed.

```js
// In initialize()
const { world, rapier } = this.app.physics;
const ball = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(0, 5, 0));
world.createCollider(rapier.ColliderDesc.ball(0.5), ball);
this.on('destroy', () => world.removeRigidBody(ball));
```

Easel calls `world.step()` at 60 Hz after script updates, with up to eight steps per
frame. It drops excess time after a stall. Listen for `this.app.on('physics:step', callback)`
to run before each step. The argument is the fixed duration in seconds (1/60).
Easel frees the world when the app is destroyed.

`this.app.physics.raycast(origin, direction, distance)` takes world-space vectors
with `x`, `y`, `z` and an optional maximum distance in metres (default unlimited).
It normalizes the direction and returns the nearest hit, including sensors, or `null`.
The hit has a Rapier `collider`, `distance` in metres and PlayCanvas `Vec3` values
`point` and `normal`. Queries see colliders after a physics step.

```js
const hit = this.app.physics.raycast(this.entity.getPosition(), { x: 0, y: -1, z: 0 }, 3);
if (hit) console.log(hit.distance, hit.point);
```
