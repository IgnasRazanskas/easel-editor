# Physics

Each game has its own Rapier 3D world. Set **Scene Settings ▸ Physics ▸ Gravity X, Y, Z**
on the toolbar and click **Apply**. The scene file holds the acceleration in metres per
second squared, for example `"settings": { "gravity": [0, -9.81, 0] }` (the default).
Loading another scene changes gravity for the whole world. Prefabs share that world.

## Collider

Select an object, choose **Add Component ▸ Physics ▸ Collider** and pick **Shape**. The Inspector
shows only the applicable dimensions. **Collision Groups** and **Collision Mask** take
decimal integers. Check **Trigger** for a detection volume.

The Scene view outlines the enabled colliders of selected, visible objects in green
(solid) or amber (trigger). Select several objects to see all their outlines. Selecting a
parent also outlines the colliders of all objects inside it, however deep, in the same colors
but fainter. Moving, rotating, scaling or editing
the object updates the outline without running the simulation. Toggle
**Gizmos ▸ Colliders** to hide these lines, or drag **Child Collider Opacity** below it to change
only those inside the selected objects: 40% by default, and not drawn at all at 0%.
The choices are `sceneView.colliders`, which starts on, and `sceneView.childColliderOpacity` in
[`.easel/user.json`](projects.md#scene-view-settings).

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
disabled. The convex hull wraps the mesh and fills holes. It needs at least three
vertices that do not all lie on one line. Use a triangle mesh for concave fixed
scenery. Missing geometry, a collapsed hull or zero scale skips the shape with a warning.
Physics does not follow later scale changes, skinning or mesh animation.

## Rigidbody

Choose **Add Component ▸ Physics ▸ Rigidbody** and set **Body Type**. **Dynamic** shows **Mass (kg)**,
both damping fields, **Gravity Scale**, **Lock Position**, **Lock Rotation** and **Continuous
Detection (CCD)**. **Lock Position** and **Lock Rotation** are foldable groups, open at first, each
with one row of **X**, **Y** and **Z** checkboxes.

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

On one of two bodies, choose **Add Component ▸ Physics ▸ Joint**, set **Joint Type** and drag the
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

## Character Controller

Choose **Add Component ▸ Physics ▸ Character Controller** on a player. With no Collider this
creates a Y-axis capsule of radius 0.5 m and height 2 m. Start its center a little over
1 m above the floor. To customize the shape, add a solid convex Collider. A disabled
Collider, trigger, missing mesh or triangle mesh prevents the controller from running.
The controller drives a kinematic body even if a Rigidbody specifies a different type.

```json
[
  { "type": "character-controller", "stepHeight": 0.25, "maxSlope": 40 },
  { "type": "collider", "shape": "capsule", "radius": 0.4, "height": 1.8 }
]
```

| Control and field               | Default | Meaning                                                     |
| ------------------------------- | ------- | ----------------------------------------------------------- |
| Skin Width (`skinWidth`)        | 0.01    | Gap from obstacles in metres, at least 0.001                |
| Slide (`slide`)                 | true    | Continue along walls when blocked                           |
| Max Slope (`maxSlope`)          | 45      | Steepest climb in degrees, 0–90                             |
| Slide Slope (`slideSlope`)      | 45      | Start sliding downhill at this angle in degrees, 0–90       |
| Step Height (`stepHeight`)      | 0.3     | Maximum automatic step up in metres. Zero disables stepping |
| Step Width (`stepWidth`)        | 0.2     | Minimum room to land in metres, at least 0.001              |
| Snap to Ground (`snapToGround`) | 0.2     | Maximum downward snap in metres. Zero disables snapping     |
| Gravity Scale (`gravityScale`)  | 1       | Nonnegative multiplier of scene gravity                     |

Step height and ground snap cannot be negative. The direction opposite scene gravity
is up (positive Y in zero gravity). Movement ignores triggers, respects collision masks
and steps over static obstacles. Control it in a script. `move` accumulates world-space
**displacement** in metres until the next fixed step. `grounded` reports contact with
the ground. `jump(speed)` takes metres per second and only works while grounded.
Use `controller` for Rapier's underlying character controller.

```js
// src/scripts/walk.mjs, with keyboard input enabled
import { Script, KEY_W, KEY_SPACE } from 'playcanvas';

export class Walk extends Script {
  static scriptName = 'walk';

  update(dt) {
    const player = this.entity.physics.character;
    if (this.app.keyboard.isPressed(KEY_W)) player.move({ x: 0, y: 0, z: -4 * dt });
    if (this.app.keyboard.wasPressed(KEY_SPACE)) player.jump(5);
  }
}
```

## Tick rate

The tick rate is how many steps physics takes in a second. It is one setting for the whole game, **Tick rate**
on the tab **Physics** of [Game Settings](game-settings.md#physics), saved as `tickRate` in
`public/game-settings.json`:

```json
{ "tickRate": 30 }
```

| `tickRate` | Length of a step | Use it for                                                                            |
| ---------- | ---------------- | ------------------------------------------------------------------------------------- |
| `60`       | 1/60 s           | The default, also without the field. Fast or exact games: shooters, racing, platforms |
| `30`       | 1/30 s           | Many players on one server, many bodies, slow computers and phones                    |

- Only 30 and 60 work. Any other value counts as 60.
- With the package [Multiplayer](packages.md#multiplayer), the rules (`serverUpdate`), prediction
  (`predictedUpdate`) and the server run at the same rate. While a game is connected, it takes the rate of its
  server, so all players of a match have the same one.
- **It looks as smooth at 30 as at 60.** Physics draws its bodies between their last two steps, on screens of any
  speed, and `update` of scripts still runs in each frame. So what follows a body, such as a camera, belongs in
  `update` or `physics:frame` and not in `physics:step`, where it would be seen to jump. Turn a camera from
  the mouse in `update` too. Bodies are drawn up to one step late, which is 33 ms at 30.
- **Fast objects pass through thin walls more easily at a lower rate**, because they go further in each step: at
  20 m/s that is 0.33 m at 60 and 0.67 m at 30. Give fast bodies `"ccd": true` (**Continuous Detection**), make
  walls thicker than the way of one step, or use `raycast` for bullets. A character controller does not pass
  through walls, however far it moves in a step.
- Piles of boxes and joints are a little softer at 30, and jumps get a little less high: about 5 cm of a jump with
  6 m/s. Try the game again after you change the rate.
- A character that runs down a steep slope needs a **Snap to Ground** as large as it goes down in one step, or it
  leaves the ground for a moment: 0.2 m is enough for 6 m/s at 45° and a rate of 30.
- In scripts, multiply what happens in `physics:step` by its `dt`. Count seconds, not steps. A force from
  `applyForce` needs nothing: physics takes the length of the step into account.
  `this.app.physics.tickRate` tells the rate. Do not set it: that is for Multiplayer.
- Play has to be started again after a change.
- A project whose files in `src/easel/` are of an Easel from before this setting always takes 60 steps outside of
  Play. Build Game says so and stops if the setting is 30. Replace these files as described for
  [older projects](projects.md#the-game).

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
`velocity` is a copy of how fast a dynamic body moves, in metres per second. Set it as a whole.
`applyImpulse` takes the point of the world where it pushes as an optional second argument, such as the place
that a hand holds or a bullet hits. Without it, the push is at the center of mass and does not turn the body.

```js
const player = this.entity.physics;
player.applyImpulse({ x: 0, y: 4, z: 0 });
player.applyForce({ x: 2, y: 0, z: 0 });
player.velocity = { x: 0, y: 4, z: 0 };
// Beside the center of mass, so the body turns too: at its right side, half a metre from the middle.
const side = this.entity.getPosition().add(this.entity.right.mulScalar(0.5));
player.applyImpulse({ x: 0, y: 4, z: 0 }, side);
const enter = this.entity.on('triggerstart', (other) => console.log(other.name));
this.on('destroy', () => enter.off());
```

Both entities receive `collisionstart` and `collisionend` with the other entity as the
argument. If either collider is a trigger they receive `triggerstart` and `triggerend`
instead. Disabling an entity ends its contacts on the next step. Destroying it ends
them immediately. If a start handler destroys its own entity, the other entity still
receives the start event before the end event.

Easel calls `world.step()` after script updates, 60 times a second or as often as the
[tick rate](#tick-rate) says. A frame that took long catches up on at most 8/60 of a second (0.13 s), and
the time beyond that is dropped. Listen for `this.app.on('physics:step', callback)` to run before each step.
The argument is the fixed duration in seconds, such as 1/60.
Easel frees the world when the app is destroyed.

These events of `app` are for scripts and for the [`game/` code of packages](packages.md#code-that-runs-when-the-game-starts):

| Event           | Arguments        | When                                                                                    |
| --------------- | ---------------- | --------------------------------------------------------------------------------------- |
| `physics:body`  | `entity`, `body` | A body was made, as `entity.physics`. In Play also again when its components are edited |
| `physics:step`  | `dt`             | Before each step. `dt` is the length of a step, 1/60 or 1/30 of a second                |
| `physics:frame` | `alpha`, `dt`    | Once in each frame, after the steps, when physics has placed all entities               |

- A frame can have no step or several, so what has to happen in each step belongs in `physics:step`, and what
  is only shown in `physics:frame`. There is no event after each single step.
- `alpha` is how far the frame is from the last step to the next, from 0 to 1. Physics shows its bodies that
  far between their last two places. `dt` is the seconds since the last frame, like in `update`.

`entity.physics.setRemote(true)` is for an object that your code moves in every frame instead of physics, for
example with prediction. Physics no longer moves the entity: the body follows it, still pushes other bodies,
and a Character Controller no longer walks or falls. Move the entity in `physics:frame`.
`setRemote(false)` gives it back to physics, at rest where it is now, and `entity.physics.remote` tells which
it is. Do not use it on an object with a Network Object of the package [Multiplayer](packages.md#multiplayer), which does that itself.

```js
// Follows a point that other code calculates, and pushes what is in the way.
this.entity.physics.setRemote(true);
const frame = this.app.on('physics:frame', () => this.entity.setPosition(this.target));
this.on('destroy', () => frame.off());
```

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
