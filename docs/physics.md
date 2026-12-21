# Physics

Each game has its own Rapier 3D world. Set **Scene Settings ▸ Physics ▸ Gravity X, Y, Z**
on the toolbar and click **Apply**. The scene file holds the acceleration in metres per
second squared, for example `"settings": { "gravity": [0, -9.81, 0] }` (the default).
Loading another scene changes gravity for the whole world. Prefabs share that world.

## Collider

Select an object, choose **Add Component ▸ Collider** and pick **Shape**. The Inspector
shows only the applicable dimensions. **Collision Groups** and **Collision Mask** take
decimal integers. Check **Trigger** for a detection volume.

In the `components` of an object in a scene or prefab, a `collider` gives it a solid
shape. A collider alone makes a stationary obstacle. For example, put this floor at
the origin to make its surface level with Y = 0.

```json
{ "type": "collider", "size": [12, 0.2, 12], "offset": [0, -0.1, 0] }
```

| Field            | Default      | Meaning                                                                                                          |
| ---------------- | ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `shape`          | `"box"`      | `box`, `sphere`, `capsule`, `cylinder`, `cone`, `convex-hull` or `triangle-mesh`                                 |
| `size`           | `[1, 1, 1]`  | Full box dimensions in metres, each at least 0.001                                                               |
| `radius`         | `0.5`        | Sphere, capsule, cylinder or cone radius, at least 0.001 m                                                       |
| `height`         | `2`          | Full height along Y, at least 0.001 m. Includes both ends of a capsule, which is always at least a diameter tall |
| `offset`         | `[0, 0, 0]`  | Center in local metres before scaling                                                                            |
| `friction`       | `0.5`        | Nonnegative coefficient                                                                                          |
| `bounciness`     | `0`          | Restitution from 0 to 1                                                                                          |
| `density`        | `1`          | Nonnegative kg/m³ for automatic mass                                                                             |
| `groups`, `mask` | `1`, `65535` | Integer bit masks from 0 to 65535 for membership and filtering                                                   |
| `trigger`        | `false`      | Detect overlaps without blocking movement                                                                        |

Both objects must accept each other. Each object's `mask` must have a bit in common
with the other's `groups`. For example `"groups": 2, "mask": 5` belongs to the second
group and accepts the first and third groups.

Shapes take the object's world scale when loaded. Use positive scales. The radius uses
the larger of X and Z, or the largest of all three axes for spheres. Both mesh shapes
use all triangle parts of the same object's Mesh Renderer, even when the renderer is
disabled. The convex hull wraps the mesh and fills holes. Use a triangle mesh for
concave fixed scenery. Missing geometry or zero scale skips the shape with a warning.
Physics does not follow later scale changes, skinning or mesh animation.

## Rigidbody

Choose **Add Component ▸ Rigidbody** and set **Body Type**. **Dynamic** shows **Mass (kg)**,
both damping fields, **Gravity Scale**, the X/Y/Z checkboxes in **Lock Position** and
**Lock Rotation**, and **Continuous Detection (CCD)**.

Put these components on an object above the floor to drop a one-kilogram ball.

```json
[
  { "type": "collider", "shape": "sphere", "bounciness": 0.7 },
  { "type": "rigidbody", "mass": 1, "ccd": true }
]
```

| Field                             | Default                 | Meaning                                                                                                                    |
| --------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `bodyType`                        | `"dynamic"`             | `static` stays at its starting pose, `dynamic` follows physics, `kinematic` follows the entity's world pose set by scripts |
| `mass`                            | `0`                     | Positive kilograms override density. Zero uses the collider's density and volume, or 1 kg without a shape                  |
| `linearDamping`, `angularDamping` | `0`                     | Nonnegative resistance to motion and rotation                                                                              |
| `gravityScale`                    | `1`                     | Gravity multiplier, including zero and negative values                                                                     |
| `lockPosition`, `lockRotation`    | `[false, false, false]` | Lock X, Y, Z translation or rotation on a dynamic body                                                                     |
| `ccd`                             | `false`                 | Continuous collision detection for fast-moving bodies                                                                      |

Each component accepts `"enabled": false` to skip it (default true). Disabling the
object or its parent suspends the body on the next step. Destroying the entity removes
it from the world. The engine interpolates dynamic positions and rotations between
the two latest fixed steps for rendering, including under a transformed parent.

## Joint

On one of two bodies, choose **Add Component ▸ Joint**, set **Joint Type** and drag the
other object from the Hierarchy onto **Connected Body** or click to pick it. Both need
an enabled Rigidbody or Collider. Joints resolve after all bodies in the file exist.
Use the other object's `id` in `connectedBody` (default null). An empty, missing or
self reference creates no joint. References within a prefab follow each copy.

```json
{
  "type": "joint",
  "jointType": "hinge",
  "connectedBody": "door-frame",
  "anchor": [-0.5, 0, 0],
  "axis": [0, 1, 0]
}
```

**Anchor** (`anchor`) and **Connected Anchor** (`connectedAnchor`) are points in the
respective objects' local coordinates before scale. Both default to `[0, 0, 0]`.
Align them in the scene to avoid an initial jump, except for springs. **Collide
Connected** (`collide`, false) allows contacts between the connected bodies.

- **Fixed** (`fixed`, default) holds the anchors together and preserves relative rotation.
- **Hinge** (`hinge`) allows rotation around **Axis**. **Slider** (`slider`) allows motion
  along it. Set `axis` in both bodies' local coordinates. It is normalized and defaults
  to `[0, 1, 0]`, also used for a zero vector.
- **Ball** (`ball`) holds the anchors together and allows rotation in every direction.
- **Spring** (`spring`) pulls or pushes the anchors toward **Rest Length** (`restLength`,
  1 m). **Stiffness** (`stiffness`, 100) and **Damping** (`damping`, 5) tune the force.
  All three numbers must be nonnegative.

`entity.physics.joint` on the owner gives the Rapier impulse joint, or null if absent
or either body was destroyed.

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

An entity with a body or collider has `entity.physics` by script initialization.
`body` and `collider` are the Rapier objects (`collider` can be null). Apply an impulse
once in N·s or add a persistent force in newtons until `body.resetForces(true)`.

```js
const player = this.entity.physics;
player.applyImpulse({ x: 0, y: 4, z: 0 });
player.applyForce({ x: 2, y: 0, z: 0 });
const enter = this.entity.on('triggerstart', (other) => console.log(other.name));
this.on('destroy', () => enter.off());
```

Both entities receive `collisionstart` and `collisionend` with the other entity as the
argument. If either collider is a trigger they receive `triggerstart` and `triggerend`
instead. An overlap also ends when an entity is destroyed.

Easel calls `world.step()` at 60 Hz after script updates, with up to eight steps per
frame. It drops excess time after a stall. Listen for `this.app.on('physics:step', callback)`
to run before each step. The argument is the fixed duration in seconds (1/60).
Easel frees the world when the app is destroyed.

`this.app.physics.raycast(origin, direction, distance, exclude)` takes world-space vectors
with `x`, `y`, `z` and an optional maximum distance in metres (default unlimited).
It normalizes the direction and returns the nearest hit, including sensors, or `null`.
Pass an entity as the optional fourth argument to ignore its collider. The hit has an
`entity` (null for raw Rapier colliders), a Rapier `collider`, `distance` in metres and PlayCanvas `Vec3` values
`point` and `normal`. Queries see colliders after a physics step.

```js
const hit = this.app.physics.raycast(
  this.entity.getPosition(),
  { x: 0, y: -1, z: 0 },
  3,
  this.entity,
);
if (hit) console.log(hit.distance, hit.point);
```
