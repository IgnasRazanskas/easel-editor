# Scenes and prefabs

Scenes (`Name.scene.json`) and prefabs (`Name.prefab.json`) are JSON files below `public/`. The
editor writes them with two-space indentation and a newline at the end. The game reads the same
files with `src/easel/load-scene.js` ([Projects](projects.md#the-game)).

## A scene

```json
{
  "format": "easel-scene",
  "version": 1,
  "name": "Arena",
  "scripts": {
    "turret": {
      "attributes": {
        "fireRate": { "type": "number" },
        "target": { "type": "entity" }
      }
    }
  },
  "objects": [
    {
      "id": "6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a01",
      "name": "Camera",
      "parent": null,
      "components": [
        { "type": "transform", "position": [0, 3, 8], "rotation": [-15, 0, 0], "scale": [1, 1, 1] },
        { "type": "camera", "fov": 60, "near": 0.1, "far": 1000 }
      ]
    },
    {
      "id": "6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a02",
      "name": "Turret",
      "parent": null,
      "components": [
        { "type": "transform", "position": [0, 0.5, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
        { "type": "mesh-renderer", "mesh": "builtin:cylinder" },
        {
          "type": "script:turret",
          "enabled": true,
          "attributes": { "fireRate": 2, "target": "6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a03" }
        }
      ]
    },
    {
      "id": "6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a03",
      "name": "Barrel",
      "parent": "6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a02",
      "components": [
        {
          "type": "transform",
          "position": [0, 0.5, -0.5],
          "rotation": [90, 0, 0],
          "scale": [0.2, 1, 0.2]
        },
        { "type": "mesh-renderer", "mesh": "builtin:cylinder" }
      ]
    }
  ]
}
```

| Key        | What it is                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `format`   | Always `"easel-scene"`                                                                                                             |
| `version`  | `1`, the only version so far                                                                                                       |
| `name`     | The scene's name. When a file is opened, the editor names the scene after the file instead                                         |
| `settings` | Optional [scene settings](#scene-settings), stored separately in each scene file                                                   |
| `scripts`  | The attribute types of every script the scene uses, for the game ([below](#the-scripts-key)). Left out when no object has a script |
| `objects`  | Every object of the scene, parents before their children                                                                           |

## Scene settings

Open **File ▸ Scene Settings…**. Its tabs (**Lighting**, **Physics**, **Skybox**,
**Baking**, **Clustered Lighting** and **GSplat**) are each saved on their own, as in
[Game Settings](game-settings.md#saving):

- A setting that differs from the scene's has its name in bold with a `*` after it, such as
  **Exposure\***. Changing it back removes the mark.
- The button at the bottom says how much it saves, such as **Save 3 changes**, and is disabled
  as **Save** without changes. It applies the shown tab to the scene and leaves the dialog open.
  Enter in a field does the same. Each changed field counts as one change.
- Switching to another tab, the **X** or Escape with unsaved changes asks what to do with them:
  **Save 3 changes**, **Discard**, or **Keep editing** to stay. Without changes there is no
  question.
- An invalid value, such as 0 for **Cells X**, is pointed out and nothing is saved until it is
  fixed.

Saving updates the Scene view and Play as one undoable change (`Ctrl+Z`). Save the scene file
with `Ctrl+S`.

Each `*.scene.json` has its own top-level `settings`. The last scene loaded sets the environment
for the whole app. Prefabs use it too. Old scenes and omitted fields take these defaults.

```json
{
  "settings": {
    "gravity": [0, -9.81, 0],
    "ambientLight": [0.3, 0.3, 0.3],
    "exposure": 1,
    "toneMapping": "linear",
    "gamma": "srgb",
    "fog": "none",
    "fogColor": [0, 0, 0],
    "fogStart": 1,
    "fogEnd": 1000,
    "fogDensity": 0.01,
    "cells": [10, 3, 10],
    "maxLights": 255,
    "maxLightsPerCell": 255,
    "shadowType": "pcf3",
    "shadowAtlasResolution": 2048,
    "cookieAtlasResolution": 2048,
    "skybox": [null, null, null, null, null, null],
    "skyboxIntensity": 1,
    "skyboxRotation": 0,
    "lightmap": null,
    "lightmapSizeMultiplier": 16,
    "lightmapMaxResolution": 512,
    "ambientBakeNumSamples": 8,
    "gsplatRenderer": "auto",
    "gsplatMinPixelSize": 2,
    "gsplatMinContribution": 2,
    "gsplatAlphaClipForward": 0.00392156862745098
  }
}
```

- **Physics** sets **Gravity X**, **Gravity Y** and **Gravity Z** in m/s². Any finite
  values work. Use `[0, 0, 0]` for weightlessness. See [Physics](physics.md).
- **Lighting** sets **Ambient Light** and **Fog Color** as RGB triples in 0–1.
  Click a swatch for the [color picker](editor.md#inspector) that the Inspector has too. `Enter` and
  `Esc` in it close only the picker, and the color is saved with the tab.
  **Exposure** is a nonnegative multiplier. The cameras use **Tone Mapping** (`linear`,
  `filmic`, `hejl`, `aces`, `aces2`, `neutral`, `none`) and **Gamma** (`srgb` or `none`).
  **Fog** can be off (`none`), linear (`linear`) from **Linear Start** to **Linear End**
  in world units, or exponential (`exp`, `exp2` for squared) using **Density**.
  Start and density are nonnegative. End is at least 0.01 beyond start.
- **Clustered Lighting** divides the volume containing local lights into **Cells X**, **Y**,
  **Z** (1–32 each). **Max Lights** (1–65535) and **Lights per Cell** (1–255) limit how
  many local lights can contribute. Lower limits can leave lights out. **Shadow Atlas**
  and **Cookie Atlas** are square textures shared by point and spot lights, sized in pixels
  (powers of two from 256 to 8192). The GPU may cap these sizes and the light count.
  The shared **Shadow Type** is `pcf1`, `pcf3` or `pcf5`.
- **Skybox** assembles six equal-size square images into a cubemap. In order, use
  **+X**, **-X**, **+Y**, **-Y**, **+Z**, **-Z**, for example
  `"skybox": ["sky/px.png","sky/nx.png","sky/py.png","sky/ny.png","sky/pz.png","sky/nz.png"]`.
  Paths are relative to `public/`. Any missing face or mismatched size leaves the skybox off.
  **Intensity** is nonnegative. **Rotation** is in degrees around Y.
- **GSplat** sets quality and performance for every [GSplat](#gsplat) in the scene, including
  splats from prefabs. **Splat Sorting** (`gsplatRenderer`) offers **Auto** (`"auto"`, the
  default), **CPU** (`"cpu"`), and **GPU (WebGPU)** (`"gpu"`). Auto chooses GPU sorting on
  WebGPU and CPU sorting on WebGL. WebGL, including the Scene view, uses CPU sorting even when
  GPU is selected. **Min Pixel Size** (`gsplatMinPixelSize`, default 2) discards splats smaller
  than that many pixels. **Min Contribution (GPU)** (`gsplatMinContribution`, default 2)
  discards splats whose projected area multiplied by opacity falls below the threshold when
  GPU sorting is active. Both limits are nonnegative. Raising them can improve performance at
  the cost of detail. **Opacity Cutoff** (`gsplatAlphaClipForward`, default 1/255, range 0–1)
  discards visible fragments below that opacity.

### Baking static lighting

1. On lights that stay still check **Bake** (`"bake": true`, default false). Check
   **Cast Shadows** on a light for its shadows to appear in the bake. A light without
   **Bake** still lights both moving and baked meshes in real time.
2. On each stationary **Mesh Renderer** check **Lightmapped** (`"lightmapped": true`,
   default false). Use a static mesh with a second, non-overlapping UV set (UV1) for
   every part. The built-in cube and plane work. Skinned meshes cannot be baked.
   Lightmapped renderers stay out of batch groups. For example, put these components
   on a sun and a floor respectively.

   ```json
   [
     { "type": "light", "bake": true, "castShadows": true },
     { "type": "mesh-renderer", "mesh": "builtin:plane", "lightmapped": true }
   ]
   ```

3. Open **Scene Settings ▸ Baking**. **Texels per Unit** (`lightmapSizeMultiplier`, 1–128,
   default 16) controls the density. PlayCanvas estimates each texture size from surface
   area, rounded up to a power of two and capped at **Max Resolution**
   (`lightmapMaxResolution`, 64, 128, 256, 512 by default, or 1024). **AO Samples**
   (`ambientBakeNumSamples`, 2–64, default 8) trades bake time for smoother ambient occlusion.
   Click **Bake Lightmaps** to bake with what the tab shows. It also saves the tab's changes,
   and the dialog stays open. Save the scene with `Ctrl+S`.
4. The bake includes enabled, lightmapped meshes and lights on matching layers, independent
   of the Hierarchy eye and Scene view draw mode and its **Shadows** checkbox. **Cast Shadows** and **Receive Shadows**
   on the meshes control which surfaces occlude and receive light. Ambient occlusion darkens
   the scene's ambient color where nearby surfaces block the sky. No scripts run during baking.
   The game samples the resulting textures. A baked light still illuminates dynamic meshes.
5. Bake again after moving objects, changing geometry, layers, ambient color or baked lights.
   **Clear Lightmaps** then **Save 1 change** returns to real-time lighting. Undo restores the previous
   file reference. Each bake writes a new file, so clearing or replacing a bake leaves the old
   file available for undo and other scenes. Remove unused files in the Project panel.

The scene stores `settings.lightmap` as a path below `public/` or `null` for no bake. For example,
`"lightmap": "lightmaps/6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a01.lightmap.json"`.
The corresponding `public/lightmaps/<uuid>.lightmap.json` contains an entry per scene object
ID, with one texture per mesh part in material-slot order. Each square texture has `size` pixels
per side. Its `data` holds base64-encoded RGBA8 bytes in PlayCanvas RGBM format, four bytes per
pixel. `ambient` means the texture already includes ambient lighting. A one-pixel example follows.

```json
{
  "format": "easel-lightmaps",
  "version": 1,
  "maps": {
    "floor-id": {
      "mesh": "builtin:plane",
      "ambient": true,
      "parts": [{ "size": 1, "data": "/////w==" }]
    }
  }
}
```

Objects with missing textures or a changed mesh path or part count use real-time light.
New instances made by scripts have new IDs and therefore no baked textures.

## Objects

An object is what the editor calls a GameObject and PlayCanvas an entity.

| Key              | What it is                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | A unique string. The editor makes UUIDs. Script attributes refer to objects by it, and the game uses it as `entity.guid`                |
| `name`           | Shown in the Hierarchy. Names do not have to be unique; the editor makes new ones unique among siblings: `Cube`, `Cube (1)`, `Cube (2)` |
| `parent`         | The `id` of the parent, or `null` for an object at the top of the scene                                                                 |
| `enabled`        | `false` if the object is switched off, which also turns off all of its children. Left out when it is on                                 |
| `tags`           | A list of text labels, such as `["enemy", "boss"]`. Left out when there are none. The game adds them to `entity.tags`                   |
| `static`         | `true` if the object never moves, with everything in it; `false` leaves an object out ([below](#static-objects)). Left out otherwise    |
| `sceneIcon`      | Marks the object in the Scene view of the editor ([below](#scene-icons)). Left out when there is none. Not in the game                  |
| `hierarchyColor` | Colors the row of the object in the Hierarchy ([below](#hierarchy-colors)). Left out when there is none. Not in the game                |
| `prefab`         | Only on objects of a prefab instance ([below](#prefab-instances))                                                                       |
| `components`     | The components, in the order the Inspector shows them, the transform first                                                              |

Tags are case sensitive. The editor drops spaces around them, and empty and repeated tags. In the
game, `entity.findByTag('enemy')` on any entity (such as `app.root`) finds the objects with that
tag. Tags of assets are kept in [`public/asset-tags.json`](projects.md#asset-tags).

The order of the objects is their order in the Hierarchy: the children of an object, and the
objects at the top, come in the order they appear in the list.

### Static objects

`"static": true` says that an object **never moves, rotates or scales while the game runs**, and neither
does anything in it. It is the **Static** checkbox of the [Inspector](editor.md#inspector). Use it for
the map: ground, walls, houses, rocks, furniture that stays where it is.

```json
[
  {
    "id": "house",
    "name": "House",
    "parent": null,
    "static": true,
    "components": [{ "type": "transform" }]
  },
  { "id": "wall", "name": "Wall", "parent": "house", "components": [{ "type": "transform" }] },
  {
    "id": "door",
    "name": "Door",
    "parent": "house",
    "static": false,
    "components": [{ "type": "transform" }]
  }
]
```

- Objects are like the one that they are in: `Wall` is static because `House` is, and needs no key.
- `"static": false` leaves out one object in a static one, with everything in it, such as a door that
  opens.
- Without the key anywhere above it, an object is not static. That is how every object starts.
- Static is only about moving. The object keeps its scripts, its collider and its name, and does not
  become a static [rigidbody](physics.md).

**In Play and in the finished game**, static meshes that are near each other and look alike are merged when
their scene or prefab loads, and drawn in one go. A map of hundreds of pieces is then drawn about as fast as
one of a few, and looks the same. It needs no other setting, and no [Batch Group](game-settings.md#batch-groups).
The objects themselves stay: scripts find them by name, tag and id, their colliders work, and
`entity.enabled = false` and `entity.destroy()` make them disappear. In the editor nothing is merged.

Meshes are merged if they have the same materials, [layers](#components) and shadow settings and are in the
same square of 32 × 32 units, seen from above. A mesh is drawn by itself, as without Static, if

- the object or one that it is in has a [Rigidbody](physics.md#rigidbody) with a `bodyType` other than
  `"static"`, a [Character Controller](physics.md#character-controller) or an `anim` component. These move
  what is in them, so none of it is static, also not with `"static": true`.
- it has a `batchGroup`. That wins, and it is merged with that group only.
- it is `lightmapped` or has `bounds`, it is a skinned or morph mesh, or one of its materials is
  transparent.
- it is detailed: more than 5,000 vertices, or larger than the square.
- there are too many copies. Merging copies the vertices of every object into memory. If the copies of one
  mesh have more than 200,000 vertices together in a scene or prefab, such as a forest of 500 detailed trees,
  that mesh is not merged. This does not count for meshes of up to 100 vertices, such as cubes. To merge
  them anyway, use a Batch Group.

What scripts have to know:

- **Do not move, rotate or scale a static object**, or anything that it is in, after its first frame. Its mesh
  would stay where it was. Setting its place in `initialize` is fine. Play tells
  it in the [Console](editor.md#status-line-and-console): `"Door" is Static, but it moved.` Untick Static on such an object.
- [Play in Editor](editor.md#play-in-editor) draws each static object by itself, so one that moves looks right there. The
  Console has the same warning, as it goes wrong in the finished game, but not when the user moves it in the
  Scene view or the Inspector while playing.
- Enabling, disabling or destroying a static object merges its group again, of up to 128 meshes, in that
  frame. Leave what comes and goes all the time without Static.
- Changing a material changes it on merged meshes too. Giving one object another material, or changing its
  `castShadows`, is not seen: do that only with objects that are not static.
- A copy made with `entity.clone()` counts as static too. Set `copy.render.batchGroupId = -1` before moving it.
- A prefab that a script adds with `addPrefab` or `instantiate` is merged by itself, if its own objects are
  static. It is not static because of the entity that it is added to. A prefab for things that move, such
  as a bullet, must not be static.

Changes in the editor while the game runs are followed, but what becomes static then is only merged after
starting Play again. A project made by an older Easel has older game files, which ignore `static`:
[Build Game](editor.md#build-game) asks to update them. `npm run dev` and `npm run build` do not ask, and
draw the objects one by one until then.

### Scene icons

`sceneIcon` marks an object in the [Scene view](editor.md#scene-icons-and-labels), which helps with
objects that draw nothing, such as spawn points:

```json
{
  "id": "start",
  "name": "Player Start",
  "parent": null,
  "sceneIcon": { "icon": "flag", "color": "green" },
  "components": [{ "type": "transform", "position": [0, 0, 4] }]
}
```

- `icon` is `"label"`, which shows the name of the object, or one of the pictures `"circle"`,
  `"diamond"`, `"star"`, `"heart"`, `"flag"`, `"pin"`, `"target"`, `"person"`, `"door"`, `"key"`,
  `"shield"`, `"sparkle"`, `"warning"`, `"question"` and `"info"`.
- `color` is `"red"`, `"orange"`, `"yellow"`, `"green"`, `"teal"`, `"blue"`, `"purple"` or `"gray"`.

Both are needed. Other icons and colors, and images of your own, are not possible: the editor opens
the file, but ignores such a `sceneIcon` and leaves it out of the next save. The game never gets it:
[Play](projects.md#play-in-the-editor) and Build Game take it out of scenes and prefabs, and
`load-scene.js` ignores it.

### Hierarchy colors

`hierarchyColor` colors the background of the object's row in the
[Hierarchy](editor.md#hierarchy), to tell the parts of a large scene apart:

```json
{
  "id": "enemies",
  "name": "Enemies",
  "parent": null,
  "hierarchyColor": "red",
  "components": [{ "type": "transform" }]
}
```

It is one of the color names of a [scene icon](#scene-icons). Objects inside take on the color
without being given one, so set it on the parent only; one with a `hierarchyColor` of its own uses
that for itself and what is inside it. It changes nothing else, and Play and Build Game take it out
like scene icons. The editor ignores names that it does not know, and leaves them out of the next
save. It is never in the `overrides` of a [prefab instance](#prefab-instances): instances made from a
prefab start with its colors, and keep what they have when the prefab changes.

## Components

Every object has exactly one `transform`. The other components can each be on an object once.

Every component but the `transform` has a boolean `enabled`. It is `true` when left out, and the
editor leaves it out of built-in components when it is `true` (a script always has it).
A component that is not enabled stays in the file and in the Inspector but does nothing: a Mesh
Renderer is not drawn, a Camera does not render, a script does not run. The `transform` is
switched off with its object (see `enabled` of [objects](#objects)).

Camera, Mesh Renderer, Light, Particle System, Sprite and GSplat have a **Layers** group in the Inspector.
Their `layers` key is an array of non-empty [render layer names](game-settings.md#render-layers).
For example, set `"layers": ["World", "Effects"]` on a camera and `"layers": ["Effects"]`
on a mesh to draw it in the Effects pass. The default `["World"]` is omitted. An empty list
selects no game layers. A missing layer stays in the file but is skipped during rendering.

### Physics components

Add a [Collider](physics.md#collider) for a stationary obstacle, then a
[Rigidbody](physics.md#rigidbody) if it moves. The same components work in prefabs.
For example, `[{ "type": "collider" }, { "type": "rigidbody" }]` makes a dynamic unit box.
Use a [Joint](physics.md#joint) to attach two bodies by object id.
A [Character Controller](physics.md#character-controller) moves a player with a script.
Its minimal form is `{ "type": "character-controller" }`.
See [Physics](physics.md) for all fields, defaults, limits and script controls.

### `network-object`

The component of the package [Multiplayer](packages.md#multiplayer), whose page `multiplayer` has its
fields. It is the only component of a package without the name of the package in front. In a project
without the package it stays as it is and does nothing, like
[every component of a missing package](packages.md#component-types).

### `light`

```json
{
  "type": "light",
  "lightType": "spot",
  "color": [1, 0.75, 0.3],
  "range": 15,
  "innerConeAngle": 20,
  "outerConeAngle": 32,
  "cookie": "images/window.png",
  "castShadows": true,
  "shadowResolution": 2048,
  "layers": ["Effects"]
}
```

**Add Component ▸ Rendering ▸ Light** creates a white directional light. Rotate the object to aim its
local negative Y axis. Its **Layers** choose which meshes receive its light. Use the component
checkbox to switch it off. A scene can have any number of lights, including zero.

- **Type** sets `lightType` to `"directional"` (default, parallel rays), `"point"` (all
  directions) or `"spot"` (cone). **Color** is `color`, RGB from 0 to 1, default `[1,1,1]`.
  **Intensity** sets `intensity`, at least 0, default 1.
- **Shape** sets `shape` to `"punctual"` (default), `"rect"`, `"disk"` or `"sphere"`.
  Scale the light in X and Z to size an area emitter.
- Point and spot lights have **Range** (`range`, at least 0.01, default 10 world units)
  and **Falloff** (`falloff`, `"linear"` or `"inverseSquared"`, default linear).
- A spot's **Inner Cone** and **Outer Cone** are half angles in degrees from the axis.
  `innerConeAngle` defaults to 40 and `outerConeAngle` to 45. Both range from 0 to 90,
  inner at most outer. The light fades between the two. **Cookie** projects an RGB image
  (`cookie`, path below `public`, default `null`) from a spot. **Cookie Intensity**
  (`cookieIntensity`, 0–1, default 1) controls the strength of the pattern.
- A point light's **Cookie** uses six square images of the same size, with **Cookie Intensity**
  as for spots. `cookieFaces` has the same face order and path rules as the skybox. For
  example, set `"lightType": "point"` and
  `"cookieFaces": ["px.png","nx.png","py.png","ny.png","pz.png","nz.png"]`.
  It defaults to six nulls. Leaving a face empty turns off the cookie.
- Check **Cast Shadows** (`castShadows`, default false) to reveal **Shadow Type**
  (`shadowType`, `"pcf1"`, `"pcf3"` by default, or `"pcf5"` for softer edges),
  **Resolution** (`shadowResolution`, powers of two from 128 to 4096, default 1024),
  **Bias** (`shadowBias`, default 0.2) and **Normal Bias** (`normalOffsetBias`, default 0.05).
  Biases range from 0 to 1. Raise them slightly if lit surfaces show stripes of their own
  shadow (shadow acne), which is worst on surfaces steeply tilted to the light. Lower them if
  shadows start away from the objects that cast them.
  Clustered point and spot shadows use a shared atlas and filter.
- Directional shadows also have **Distance** (`shadowDistance`, at least 0.01, default 40),
  **Cascades** (`numCascades`, integer 1–4, default 1) and **Distribution**
  (`cascadeDistribution`, 0–1, default 0.5). More cascades split the view into more
  shadow maps. Larger distribution puts more detail near the camera.

### `transform`

```json
{ "type": "transform", "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] }
```

| Field      | Default     | What it is                                      |
| ---------- | ----------- | ----------------------------------------------- |
| `position` | `[0, 0, 0]` | Relative to the parent, in metres               |
| `rotation` | `[0, 0, 0]` | Euler angles in degrees, relative to the parent |
| `scale`    | `[1, 1, 1]` | Relative to the parent                          |

Each is a list of three numbers. A field that is left out gets its default, and an object without a
`transform` gets one with all defaults. The axes are those of PlayCanvas: `+Y` is up, and cameras
look along their `-Z`. A camera at `[0, 3, 8]` with rotation `[-15, 0, 0]` looks down at the origin
from the front.

Inspector: **Transform** with **Position**, **Rotation** and **Scale**, each X / Y / Z. It cannot be
removed.

### `mesh-renderer`

```json
{ "type": "mesh-renderer", "mesh": "builtin:cube" }
```

```json
{
  "type": "mesh-renderer",
  "mesh": "models/Robot/Body.mesh.glb",
  "materials": ["models/Robot/Metal.material.json", null],
  "rootBone": "6f1c9a52-0d3e-4f0a-9a43-3c2b1e7d5a02",
  "bounds": { "center": [0, 1, 0], "halfExtents": [1, 1, 1] }
}
```

- `mesh` is one of the built-in meshes below, or the path of a
  [`.mesh.glb` file](assets.md#meshes) below `public/`.
- **Cast Shadows** (`castShadows`) and **Receive Shadows** (`receiveShadows`) both
  default to true. For example, use `{"type":"mesh-renderer","mesh":"builtin:plane","castShadows":false}`
  for ground that receives shadows without casting any.
- **Batch Group** sets `batchGroup` to a non-empty [group name](game-settings.md#batch-groups)
  such as `"Trees"`. The default **None** (`null`) keeps the mesh separate.
- `materials` (default `[]`) has the path of a [material](assets.md#materials) for each slot of the
  mesh, in the order of the mesh's parts. `null`, or a list that ends before the slot, is the
  engine's default material: grey, not shiny. Built-in meshes have one slot.
- `rootBone` (default `null`) is for skinned meshes, which bones deform. It is the `id` of an object
  of the same scene or prefab; the bones are found by their names in it and below it. `null` looks
  in the closest object around the mesh that has them all. Meshes without bones ignore it.
- `bounds` (default `null`) is the box that decides whether the mesh is in view, in the space of the
  object: its `center` and the `halfExtents` from there to its sides. `null` is the box around the
  mesh. Set a larger one for a mesh that disappears at the edge of the window, as happens when a
  shader or script moves it.
- `"enabled": false` (default `true`) stops it from being drawn.

The editor leaves out every field but `mesh` while it has its default. The built-in meshes are
centred on the object's position:

| `mesh`             | Name     | Size at scale 1                                         |
| ------------------ | -------- | ------------------------------------------------------- |
| `builtin:cube`     | Cube     | 1 × 1 × 1                                               |
| `builtin:sphere`   | Sphere   | radius 0.5                                              |
| `builtin:capsule`  | Capsule  | radius 0.5, height 2, along Y                           |
| `builtin:cylinder` | Cylinder | radius 0.5, height 1, along Y                           |
| `builtin:cone`     | Cone     | base radius 0.5, height 1, point up                     |
| `builtin:plane`    | Plane    | 1 × 1 in X and Z, facing up; seen only from above       |
| `builtin:torus`    | Torus    | ring radius 0.3, tube radius 0.2, lying flat in X and Z |

The mesh is also what is clicked to select the object in the Scene view.

Inspector: **Mesh Renderer** with a checkbox for `enabled` and these fields:

- **Mesh**: a list of the seven names, followed by the meshes of the project by their path.
- **Materials**: a list for each slot of the mesh, under the slot's name, with **Default** (`null`) and
  the materials of the project. The button next to it shows the chosen one in the Project panel,
  where it can be [edited](assets.md#materials). If `materials` has more entries than the mesh has
  slots, they are shown as **Slot 3** and so on.
- **Root Bone**, only for skinned meshes: drop an object from the Hierarchy on it, or click it to
  choose one.
- **Bounds**: with the checkbox **Custom Bounds** on, **Center** and **Half Extents**. They start as
  the box around the mesh (a cube of 1 unit for built-in meshes).

A mesh or material can also be dragged from the Project panel onto its field. To choose a material
by sight, drag a valid `.material.json` file from **Project** over a mesh in **Scene**. Only the
part under the pointer previews the material. Moving to another part, moving off the mesh or
pressing `Esc` restores its original appearance. Previewing leaves the scene and undo/redo history
unchanged.

Release over a mesh to set that one **Materials** slot in a single undo step, even if several
objects are selected. For example, dropping `public/paint/Red.material.json` on the second part of
a mesh with default materials saves `"materials": [null, "paint/Red.material.json"]`. The usual
prefab override rules apply. Dropping on empty space or a Hierarchy row has no effect.

### `anim`

Plays animation clips on the objects below its own:

```json
{ "type": "anim", "clip": "models/Robot/Idle.anim.glb" }
```

- `clip` (default `null`): path of the `.anim.glb` file to play.
- `graph` (default `null`): path of an [animation graph](assets.md#animation-graphs) that decides
  which clips play, also several at once with [blend trees](assets.md#blend-trees) and
  [layers](assets.md#layers). The `clip` is not used then.
- `speed` (default `1`): how fast everything plays. `0` stands still.
- `loop` (default `true`): whether the clip starts again at its end. States of a graph have their own.
- `autoplay` (default `true`): `false` waits until a script sets `entity.anim.playing = true`.
- `enabled` (default `true`): `false` holds the animation still.

Fields that have their default are left out. A clip finds the objects it moves by their names and
place below the object with the component, such as `Armature/Hip/Leg`, so it belongs on the root of a
model. Objects that are not found are skipped.

In the game it is the engine's `anim` component. With a `clip`, it has one state named after the file
(`Idle`, with dots replaced by spaces), and a script can add others:

```js
const run = await projectAssets(this.app).load('models/Robot/Run.anim.glb');
this.entity.anim.assignAnimation('Run', run.resource);
this.entity.anim.baseLayer.transition('Run', 0.2); // blends for 0.2 seconds
```

Scripts can also do something at a moment in a clip, such as playing the sound of a step:
[Events in clips](assets.md#events-in-clips).

Inspector: **Anim** with a checkbox for `enabled`, **Graph** and **Clip** (lists of the project's
files, which can also be dragged there from the Project panel), **Speed** (0 or more), **Loop** and
**Autoplay**. While a graph is chosen, **Clip** and **Loop** are hidden, and **Edit Graph** opens
[the Animation Graph tab](editor.md#animation-graph-panel). Animations play only in the game.

### `sound`

In the Inspector, choose **Add Component ▸ Audio ▸ Sound** on the object that emits the sound. Use
**Slots ▸ Add Slot** to create a silent slot named `Slot`, `Slot (1)`, and so on. Open a slot,
use **Rename Slot** to name it, and search for an **Audio** file in its field or drag one from
the Project panel onto it. The minus button removes the slot. With multiple objects selected, the
Inspector shows the slots whose names they share. **Add Slot** adds the same new name to each.

```json
{
  "type": "sound",
  "positional": true,
  "slots": {
    "Motor": {
      "audio": "sounds/motor.ogg",
      "volume": 0.6,
      "pitch": 0.9,
      "loop": true,
      "autoplay": true,
      "refDistance": 2,
      "maxDistance": 30
    },
    "Start": { "audio": "sounds/start.wav" }
  }
}
```

The same format works in scenes and prefabs. An empty `slots` object is the default.
Each key is a case-sensitive name without leading or trailing whitespace. Use a unique non-empty
name and avoid names inherited from JavaScript's `Object.prototype`, such as `constructor`,
`toString`, and `__proto__`. The Inspector trims typed names.

| Inspector              | JSON            | Default | Meaning                                                                                                                           |
| ---------------------- | --------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Audio**              | `audio`         | `null`  | File path below `public/` with extension `.aac`, `.m4a`, `.mp3`, `.ogg`, or `.wav`. Empty or missing files leave the slot silent. |
| **Volume**             | `volume`        | `1`     | Gain from 0 to 1.                                                                                                                 |
| **Pitch**              | `pitch`         | `1`     | Playback rate, at least 0.01.                                                                                                     |
| **Loop**               | `loop`          | `false` | Repeats the file.                                                                                                                 |
| **Autoplay**           | `autoplay`      | `false` | Starts automatically when enabled.                                                                                                |
| **Reference Distance** | `refDistance`   | `1`     | Distance in metres where attenuation begins, at least 0.01.                                                                       |
| **Max Distance**       | `maxDistance`   | `10000` | Distance in metres beyond which attenuation no longer changes, at least the reference distance.                                   |
| **Rolloff Factor**     | `rollOffFactor` | `1`     | Strength of linear attenuation from 0 to 1.                                                                                       |

**3D Sound** sets `positional`, which defaults to `false`. When checked, each slot pans and
attenuates based on the object's position relative to the Audio Listener. Its distance settings
appear under **Distance**. To mix 2D and 3D audio, use separate objects. The editor omits default
values. Sound plays in Play and in the built game. The browser may wait for a click or tap in
the game before making audio audible.

Scripts use PlayCanvas's Sound component and the exact slot name:

```js
this.entity.sound.play('Start');
this.entity.sound.stop('Motor');
```

### `audio-listener`

Select the player camera and choose **Add Component ▸ Audio ▸ Audio Listener**. The object's world
position and orientation determine where the player hears 3D Sound from. A listener can also
go on any other object. Keep one listener enabled at a time. When switching listener objects,
disable the old listener and enable the new one. The component header checkbox controls
`enabled`, which defaults to `true`. There are no additional fields.

```json
{ "type": "audio-listener" }
```

The game exposes it as `entity.audiolistener`. A disabled listener can be saved as
`{ "type": "audio-listener", "enabled": false }`.

### `particle-system`

Choose **Particle System** from **+** in the Hierarchy, or
**Add Component ▸ Rendering ▸ Particle System** on an existing object. A small flame starts at its
Transform. The Scene view previews the
enabled systems of the selected objects, even with **Autoplay** off or no camera; other effects
are not simulated and draw nothing there. Selecting an effect starts it from the beginning.
Selecting only its parent does not play it. Hiding an object or its parent hides its
effect. Changes to the component restart the preview. Moving the object keeps the simulation
running. **Restart Preview** replays it without editing the file, useful with **Loop** off.
While a particle prefab is dragged into the view, its effect plays in the placement preview.

**Fire** restores the defaults below. **Smoke** makes a larger, slower grey plume.
Each button replaces the effect settings including the texture in one undo step, keeping
**Layers**, the enabled checkbox and the Transform. These are presets, so no preset name or
preview state is saved. In `*.scene.json` or `*.prefab.json`, `{ "type": "particle-system" }`
is Fire. In Play and the [standalone loader](projects.md#the-game) use `entity.particlesystem`.

| Inspector     | Field             | Default         | Meaning and limits                                                                                               |
| ------------- | ----------------- | --------------- | ---------------------------------------------------------------------------------------------------------------- |
| Max Particles | `numParticles`    | 64              | Count per cycle, integer 1–4096                                                                                  |
| Lifetime (s)  | `lifetime`        | 1.2             | Seconds per particle, 0.05–60                                                                                    |
| Interval (s)  | `rate`            | 0.02            | Seconds between births, 0–60. Zero emits the batch together                                                      |
| Loop          | `loop`            | true            | Repeat the effect                                                                                                |
| Autoplay      | `autoplay`        | true            | Start in the game. If false, call `entity.particlesystem.play()`                                                 |
| Prewarm       | `preWarm`         | false           | Simulate a lifetime before drawing a looping effect                                                              |
| Local Space   | `localSpace`      | false           | Emitted particles follow the object when on                                                                      |
| Shape         | `emitterShape`    | `"sphere"`      | Sphere or Box (`"box"`)                                                                                          |
| Radius        | `emitterRadius`   | 0.2             | Sphere radius, 0–1000                                                                                            |
| Box Size      | `emitterExtents`  | `[0.4,0.1,0.4]` | Box widths along X, Y, Z, each 0–1000                                                                            |
| Initial Speed | `initialVelocity` | 0.1             | From −1000 to 1000, outward from a sphere or along local −Z for a box                                            |
| Blend         | `blend`           | `"additive"`    | Additive for light or Alpha (`"alpha"`) for smoke                                                                |
| Intensity     | `intensity`       | 1               | Brightness multiplier, 0–100                                                                                     |
| Texture       | `colorMap`        | `null`          | Choose or drag a texture below `public/`, e.g. `"effects/spark.png"`. None or missing uses the built-in soft dot |

Click the following graphs to edit [curves](scripts.md#curves). Time 0 is birth and 1 is
death. Each track needs at least one key. The defaults are shown in full here.

| Inspector | Field                | Default                                                    | Value                                                                       |
| --------- | -------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| Velocity  | `velocityGraph`      | `{"type":0,"keys":[[0,0],[0,1,1,1.8],[0,0]]}`              | World velocity in units per second, **Channel** X, Y or Z                   |
| Spin      | `rotationSpeedGraph` | `{"type":0,"keys":[0,0]}`                                  | Degrees per second                                                          |
| Size      | `scaleGraph`         | `{"type":1,"keys":[0,0.18,0.2,0.35,1,0]}`                  | Nonnegative scale                                                           |
| Color     | `colorGraph`         | `{"type":0,"keys":[[0,1,1,1],[0,0.8,1,0.05],[0,0.2,1,0]]}` | Gradient with red, green and blue tracks, each 0–1, all with the same times |
| Opacity   | `alphaGraph`         | `{"type":1,"keys":[0,0,0.1,0.8,1,0]}`                      | 0 transparent to 1 opaque                                                   |

Click **Color** to open the gradient. **Add Stop** samples the middle of the widest gap.
Double-click the strip to add a stop there. Drag a stop horizontally or type **Time**.
Click **Stop Color** for the [color picker](editor.md#inspector). **Remove** keeps at least
one stop. **Interpolation** controls all three color tracks together. Opacity has its own
curve and can fade independently.

The Smoke preset saves these differences from Fire.

```json
{
  "type": "particle-system",
  "lifetime": 3,
  "rate": 0.06,
  "blend": "alpha",
  "velocityGraph": {
    "type": 0,
    "keys": [
      [0, 0, 1, 0.3],
      [0, 1, 1, 0.5],
      [0, 0]
    ]
  },
  "rotationSpeedGraph": { "type": 0, "keys": [0, 30] },
  "scaleGraph": { "type": 0, "keys": [0, 0.2, 1, 1] },
  "colorGraph": {
    "type": 0,
    "keys": [
      [0, 0.3, 1, 0.8],
      [0, 0.3, 1, 0.8],
      [0, 0.3, 1, 0.8]
    ]
  },
  "alphaGraph": { "type": 1, "keys": [0, 0, 0.15, 0.35, 1, 0] }
}
```

### `screen`, `element`, `button`, `layout-group` and `scroll-view`

Attach a Screen to a parent and Elements to its children. The Screen is in the 3D world, or covers the
window with `"space": "overlay"`. Add Button, Layout Group and Scroll View to objects with Elements. See
[World UI and overlay UI](world-ui.md) for all fields and examples in scenes and prefabs.

### `sprite`

A **Sprite** displays a frame from a [sprite atlas](assets.md#sprites-and-texture-atlases)
or plays the frames in order. It lies in the object's local XY plane. Right-click a sprite
in **Project** and choose **Add to Scene** (**Add to Prefab** in prefab mode) to create
an object at the origin. On an existing object use **Add Component ▸ Rendering ▸ Sprite**.
Choose or drop the file in **Sprite**. Its target button also offers
[single pieces of an atlas](assets.md#using-single-pieces-of-an-atlas). **Edit Sprite** opens the
shared asset for editing.

These are two examples for different objects, one holding a single frame and one playing a loop.

```json
{ "type": "sprite", "asset": "ui/buttons.sprite.json", "frame": 1, "width": 3, "height": 0.6 }
```

```json
{
  "type": "sprite",
  "asset": "hero/run.sprite.json",
  "animated": true,
  "fps": 8,
  "flipX": true,
  "color": [1, 0.8, 0.8, 1]
}
```

Only `type` is required. Easel leaves out values equal to these defaults.

- **Sprite** (`asset`) is a `.sprite.json` path below `public/` or `null` (default).
  An unassigned, missing or broken sprite or texture draws nothing.
- **Animated** (`animated`, false) switches between a still and a single animation.
  For a still, choose **Frame** (`frame`, default 0): the index of a frame, a nonnegative integer,
  or its name, such as `"frame": "coin"`. Changing the asset resets the frame. If the file loses
  frames, an index past the end displays the last frame, and a name that is gone the first one.
- Animation starts at frame 0, ignoring `frame`. **Frames per Second** (`fps`) defaults
  to 12. **Loop** (`loop`) and **Autoplay** (`autoplay`) both default to true. Turn off
  Loop to hold the last frame at the end. With Autoplay off the first frame shows until
  a script calls `this.entity.sprite.play('default')`. The native PlayCanvas component
  also supports `pause()`, `resume()` and `stop()`.
- For 9-sliced and 9-tiled sprites, **Width** and **Height** (`width`, `height`) each
  default to 1 local unit. Change these dimensions to preserve corners. Scaling the
  Transform also scales the corners. Simple sprites use the frame size divided by the
  asset's pixels per unit. Width, height and fps must be positive finite numbers
  (Inspector minimum 0.001).
- **Tint** (`color`) multiplies the image by RGBA, four numbers from 0 to 1, default
  `[1, 1, 1, 1]`. **Flip X** and **Flip Y** (`flipX`, `flipY`) mirror the sprite
  horizontally or vertically. Both default to false.
- `enabled` defaults to true. `layers` defaults to `["World"]` for game cameras.
  Scene view previews the sprite and its autoplay settings on World.
  Changing a Sprite field restarts its preview.

### `gsplat`

A **GSplat** draws a Gaussian splat scan at the object's Transform. Put a Gaussian splat
`.ply` or bundled `.sog` below `public/`. Select an object, choose
**Add Component ▸ Rendering ▸ GSplat**, and choose the file in **Splat** or drag it from the
Project panel onto that field. Use the
checkbox in the header to control `enabled`.

```json
{
  "type": "gsplat",
  "asset": "scans/Room.sog",
  "castShadows": true,
  "layers": ["World", "Reflections"]
}
```

- `asset` is the path below `public/`, or `null` for **None**. The default is `null`.
  An empty or missing asset leaves the object without a visible scan. Easel follows asset renames
  and moves made in the Project panel.
- **Cast Shadows** sets the boolean `castShadows` (default `false`). A splat can cast shadows
  from lights that cast shadows. In the Scene view, use **Rendered** mode with **Shadows**
  on to preview them.
- **Layers** sets `layers`, which defaults to `["World"]` and works like the other
  [render layers](game-settings.md#render-layers). The Scene view shows splats from all layers.
- `enabled` defaults to `true`. Easel omits the default values of all four fields.

The same component works in scenes and prefabs. In the game it is available as
`entity.gsplat` when the asset loads. Set sorting and quality under **Scene Settings ▸ GSplat**.
Easel displays single-file splats and has no controls for authoring splats or streaming levels
of detail.

### `camera`

```json
{ "type": "camera", "fov": 60, "near": 0.1, "far": 1000 }
```

| Field                | Default                 | What it is                                                                                         | Limits                                                                                 |
| -------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `fov`                | `60`                    | Vertical field of view, in degrees (perspective only)                                              | above 0 and below 180                                                                  |
| `near`               | `0.1`                   | Nearest distance that is drawn                                                                     | above 0                                                                                |
| `far`                | `1000`                  | Farthest distance that is drawn                                                                    | above 0                                                                                |
| `projection`         | `"perspective"`         | How depth is drawn                                                                                 | `"perspective"` or `"orthographic"`                                                    |
| `orthoHeight`        | `5`                     | Half of the height seen, in units (orthographic only; the width follows the window)                | above 0                                                                                |
| `clearColor`         | `[0.75, 0.75, 0.75, 1]` | Background color `[r, g, b, a]`                                                                    | each from 0 to 1                                                                       |
| `clearColorBuffer`   | `true`                  | Whether the color is cleared to `clearColor` before drawing                                        | `true` or `false`                                                                      |
| `clearDepthBuffer`   | `true`                  | Whether the depth is cleared before drawing                                                        | `true` or `false`                                                                      |
| `clearStencilBuffer` | `true`                  | Whether the stencil is cleared before drawing                                                      | `true` or `false`                                                                      |
| `rect`               | `[0, 0, 1, 1]`          | `[x, y, width, height]` of the part of the window the camera draws in; `[0, 0]` is the bottom left | `x`, `y` at least 0; `width`, `height` above 0; `x + width` and `y + height` at most 1 |
| `priority`           | `0`                     | Cameras draw in order of priority, the lowest first, so a higher one is drawn over a lower one     | an integer                                                                             |
| `frustumCulling`     | `true`                  | Whether objects outside of what the camera sees are skipped; `false` draws them all                | `true` or `false`                                                                      |
| `postProcessing`     | `null`                  | Path of a [post-processing profile](post-processing.md) with its effects, or `null` for none       | a `.postprocessing.json` file                                                          |
| `enabled`            | `true`                  | Whether the camera renders                                                                         | `true` or `false`                                                                      |

The editor leaves a field out of the file while it has its default (and `enabled` while it is
`true`), so the example above stays short. A split screen or minimap is a second camera with a
`rect` that is smaller than the window, a higher `priority` and `"clearColorBuffer": false` if it
should be drawn over the first one. A camera that does not clear the color cannot have
[post-processing](post-processing.md#what-to-know):

```json
{
  "type": "camera",
  "priority": 1,
  "rect": [0.7, 0.7, 0.3, 0.3],
  "projection": "orthographic",
  "orthoHeight": 20,
  "clearDepthBuffer": true
}
```

The game is seen through every enabled camera of an enabled object in the scene. Without one,
nothing is drawn. Choose which layers a camera sees in **Layers**. Render targets are unavailable.

Inspector: **Camera** with a checkbox for `enabled`, **Field of View** (1 to 179), **Near**,
**Far**, **Projection** (Perspective or Orthographic), **Ortho Height**, **Background** (a color
picker and alpha), the checkboxes **Clear Color**, **Clear Depth** and **Clear Stencil**,
**Viewport Rect** (four numbers X, Y, Z, W for x, y, width and height; they are kept inside the
window), **Priority** (a whole number from -1000 to 1000), **Frustum Culling** and **Post-Processing**,
onto which a profile can be dragged from the Project panel. In the Scene view,
a selected camera draws its outline as a box when it is orthographic, and with the shape of its
`rect` (the game aspect times rect width over height, assuming 16:9 for Auto with Fill window).

### Scripts: `script:<name>`

```json
{ "type": "script:turret", "enabled": true, "attributes": { "fireRate": 2 } }
```

`<name>` is the name the script is registered under, such as `turret` for a class with
`static scriptName = 'turret'` ([Scripts](scripts.md)).

| Field        | Default | What it is                                                                                                                                                              |
| ------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`    | `true`  | Whether the script runs                                                                                                                                                 |
| `attributes` | `{}`    | Values of the script's attributes, by name                                                                                                                              |
| `manual`     | `[]`    | Names of attributes with [`@from`](scripts.md#values-from-other-components) that are set by hand, such as `["size"]`. Easel sets the others. Left out while it is empty |

An attribute that is left out has the default the script gives it. Values are stored the way
PlayCanvas stores them:

| Attribute type         | Stored as                                                   | Example                       |
| ---------------------- | ----------------------------------------------------------- | ----------------------------- |
| `boolean`              | `true` or `false`                                           | `true`                        |
| `number`               | a number                                                    | `2.5`                         |
| `string`               | a string                                                    | `"Player 1"`                  |
| `vec2`, `vec3`, `vec4` | a list of 2, 3 or 4 numbers                                 | `[0, 1, 0]`                   |
| `rgb`, `rgba`          | a list of 3 or 4 numbers from 0 to 1                        | `[1, 0.5, 0, 1]`              |
| `entity`               | an object's `id` in the same file, a prefab path, or `null` | `"6f1c…5a03"`                 |
| `asset`                | a path below `public/`, or `null`                           | `"textures/wood.png"`         |
| `json`                 | an object with a value for each field of the group          | `{ "damage": 10 }`            |
| enum                   | one of the values of the enum                               | `"bow"`                       |
| list (`array`)         | a list of values of the type                                | `[[0, 0, 0], [1, 0, 0]]`      |
| `curve`                | interpolation and keys, as in [Curves](scripts.md#curves)   | `{"type":0,"keys":[0,1,1,0]}` |

The editor keeps the values of a script it cannot find, such as one that was renamed or has an
error, and shows them again when the script is back.

Inspector: the title is the script's name as words (`playerController` → **Player Controller**),
with a checkbox for `enabled` and a field for each attribute ([Scripts](scripts.md#in-the-inspector)).

### Components of packages: `<package>:<name>`

```json
{ "type": "inventory:container", "slots": 20, "items": ["key"] }
```

A [linked package](packages.md#component-types) can add types of components. `inventory:container` is the type
`container` of the package `inventory`. Its fields are next to `type`, not in `attributes`, and are
stored like the attributes of scripts above. A field that has its default is left out, and so is
`enabled` while it is `true`. Types without a package in front are only those of Easel.

**Without its package**, or with one that is turned off or needs a newer Easel, the scene opens all
the same. The component is then a placeholder:

- It is saved exactly as it was, with the same keys in the same order. Its object can be moved, copied,
  deleted and put in a prefab, and the component can be removed. Its values cannot be changed in the
  [Inspector](editor.md#inspector), which says why and shows them.
- In an instance of a prefab it is not brought up to date, and the entries in `overrides` that start
  with its type stay as they are. Easel catches up on that when the package is back.
- A value of another kind than its field, such as `"slots": "many"`, makes only that component a
  placeholder. Correct the value in the file, or remove the component.

A field that the type does not have, for example because it is from a newer version of the package, is
kept in the file. It is not shown.

## The `scripts` key

The game needs to know the type of each attribute to turn `[0, 1, 0]` into a `Vec3`, an id into an
entity and a path into a loaded asset. `scripts` has that, for every script used in the file:

```json
"scripts": {
  "spawner": {
    "attributes": {
      "speed": { "type": "number" },
      "points": { "type": "vec3", "array": true },
      "enemy": { "type": "asset" },
      "wave": {
        "type": "json",
        "schema": [
          { "name": "count", "default": 5, "type": "number" },
          { "name": "tint", "default": [1, 0, 0, 1], "type": "rgba" }
        ]
      }
    }
  }
}
```

Each attribute has its `type`, `"array": true` for lists, and for `json` groups a `schema` with the
`name`, `default` and type of each field. Enums have the type of their values. An attribute the
script marks [`@required`](scripts.md#required-attributes) also has `"required": true`, such as
`"bullet": { "type": "asset", "required": true }`, unless it has a `@visibleif` or `@enabledif`.
The editor writes this from the scripts it found each time it saves; it does not read it. When writing a scene by
hand, include every attribute that is a vector, color, entity, asset or group, or the game gets the
plain JSON value.

## Prefabs

A prefab is an object with its children, saved to be placed in scenes many times. Its file looks
like a scene with the format `easel-prefab`, without `name` (the prefab's name is its file name:
`Enemy.prefab.json` is **Enemy**) and with exactly one object whose `parent` is null, first:

```json
{
  "format": "easel-prefab",
  "version": 1,
  "scripts": { "enemy": { "attributes": { "speed": { "type": "number" } } } },
  "objects": [
    {
      "id": "a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d01",
      "name": "Enemy",
      "parent": null,
      "components": [
        { "type": "transform", "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
        { "type": "mesh-renderer", "mesh": "builtin:capsule" },
        { "type": "script:enemy", "enabled": true, "attributes": { "speed": 3 } }
      ]
    },
    {
      "id": "a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d02",
      "name": "Hat",
      "parent": "a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d01",
      "components": [
        {
          "type": "transform",
          "position": [0, 1.1, 0],
          "rotation": [0, 0, 0],
          "scale": [0.6, 0.4, 0.6]
        },
        { "type": "mesh-renderer", "mesh": "builtin:cone" }
      ]
    }
  ]
}
```

The `id` of the root is the id of the prefab. It stays the same when the file is renamed or moved,
which is how scenes find their prefabs, so give every prefab a root id of its own. Entity
attributes in a prefab can point to objects of the same prefab.

Make ids long, such as a UUID. When a game adds a prefab, every object gets a new id, and so does each text in its components
that is equal to an id of the prefab. If an object of it has the id `key`, then an attribute with the text `"key"` changes too.

### Prefab instances

An instance of a prefab in a scene (or in another prefab) is saved in full, with ids of its own, so
the game can load it without the prefab. Each of its objects also says where it comes from:

```json
{
  "id": "0d9b7e61-2c4a-4f3b-9e8d-7a6b5c4d3e01",
  "name": "Enemy",
  "parent": null,
  "prefab": {
    "id": "a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d01",
    "object": "a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d01",
    "overrides": ["script:enemy.attributes.speed"],
    "removed": ["a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d02"]
  },
  "components": [
    { "type": "transform", "position": [4, 0, -2], "rotation": [0, 90, 0], "scale": [1, 1, 1] },
    { "type": "mesh-renderer", "mesh": "builtin:capsule" },
    { "type": "script:enemy", "enabled": true, "attributes": { "speed": 5 } }
  ]
}
```

| Key         | What it is                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `id`        | The id of the prefab (the id of its root)                                                       |
| `object`    | The id of the object in the prefab that this one is. On the root of the instance it equals `id` |
| `overrides` | What differs from the prefab, and is kept when the prefab changes                               |
| `removed`   | Only on the root: ids of the prefab's objects that were deleted from this instance              |

Overrides are written as:

| Override                        | Meaning                                                            |
| ------------------------------- | ------------------------------------------------------------------ |
| `name`                          | The object's name differs                                          |
| `enabled`                       | Whether the object is enabled differs                              |
| `tags`                          | The object's tags differ                                           |
| `static`                        | What the object says about being [static](#static-objects) differs |
| `sceneIcon`                     | The object's [scene icon](#scene-icons) differs                    |
| `camera.fov`                    | One field of a component differs                                   |
| `mesh-renderer.materials`       | The list of materials differs, as a whole                          |
| `camera.enabled`                | Whether a component is enabled differs                             |
| `script:enemy.enabled`          | Whether a script is enabled differs                                |
| `script:enemy.attributes.speed` | One attribute of a script differs                                  |
| `script:enemy.manual`           | Which attributes are set by hand differs                           |
| `inventory:container.slots`     | One field of a component of a package differs                      |
| `camera`, `script:enemy`        | Only one of the two has that component (added or removed)          |

The name, whether it is enabled, position and rotation of the root of an instance are never
overrides: they are where and how this instance is placed. Its tags, its scene icon and whether it is
static are overrides like those of any other object. Objects added to an instance have no `prefab` key, unless they are an
instance themselves.

When the editor opens a scene, it brings each instance up to date with its prefab: everything that
is not an override is taken from the prefab, objects added to the prefab appear, and objects listed
in `removed` stay away. An object that the prefab no longer has is removed too, unless an object or a
component, such as a script, was added to it: then it stays as an ordinary object, without a
`prefab` key. If `overrides` is left out, everything counts as an override and the object
is kept as it is. While the prefab is missing, for example with its package, the instance stays as it is.
Easel keeps `overrides` and `removed` then, and adds what is changed or deleted in the meantime. When a prefab changes in the editor, Easel updates every scene and prefab of the
project that has instances of it, and writes those files right away.
For [linked packages](packages.md), Vite also refreshes instances in the game it
serves or builds, so changes from other projects reach previously saved scenes.

To place a prefab by hand, copy its objects into the scene with new ids, give each a `prefab` key
with `id`, its `object` id and `"overrides": []`, change the root's `parent` to where it goes and
set its position, and change entity attributes that point inside the prefab to the new ids.

### Variants

A variant is a prefab whose root is an instance of another prefab: its root has a `prefab` key.
It follows the other prefab in everything that is not one of its overrides. Variants can have
variants too.

## Rules the editor checks

Opening a file fails with a message if any of these is broken:

- The file is JSON with the right `format`, and `version` is a number from 1 to 1.
- `objects` is a list. Each object has a non-empty string `id` used by no other object, a string
  `name`, a `parent` that is null or the id of an object earlier in the list, a list of
  `components`, if it has `enabled` a boolean, if it has `tags` a list of strings, if it has `static` a boolean, and if it has
  `prefab`, string `id` and `object` and lists of strings for `overrides` and `removed`.
- Each component has a string `type` that is `transform`, `mesh-renderer`, `anim`, `camera`, `light`,
  `sound`, `audio-listener`, `particle-system`, `sprite`, `gsplat`, `collider`, `rigidbody`, `joint`,
  `character-controller`, `network-object`, starts
  with `script:`, or is one of a package such as `inventory:container`, whether the project has that
  package or not. No type is on an object twice.
- Transform fields are lists of three numbers. `mesh-renderer.mesh` is a non-empty string,
  `materials` a list of strings and nulls, `rootBone` a string or null, and `bounds` null or an
  object with `center` and `halfExtents`, lists of three numbers, the latter not negative. `clip` and
  `graph` of `anim` are non-empty strings or null, `speed` a number, `loop` and `autoplay` booleans.
  Camera `fov`, `near`, `far` and `orthoHeight` are positive numbers and `fov` is below 180;
  `projection` is `"perspective"` or `"orthographic"`, `clearColor` four numbers from 0 to 1,
  `rect` four numbers inside the window, `priority` an integer, and the clear and culling flags
  booleans. Sound `positional` is a boolean and `slots` is an object of named slot objects.
  Slot `audio` is a non-empty path or null, `loop` and `autoplay` are booleans, and the numeric
  settings are finite and follow the limits above. GSplat `asset` is a path ending in `.ply` or
  `.sog` or null, `castShadows` a boolean, and `layers` a list of non-empty names.
  Physics components follow the [physics limits](physics.md), with finite numbers.
  Sprite fields follow the [limits above](#sprite).
  Particle settings follow the [limits above](#particle-system). Graph values must be finite,
  with strictly increasing times in 0–1. Component `enabled` is a boolean and a
  script's `attributes` is an object.
- A prefab has exactly one object with a null `parent`, and it is the first.

Attribute values are not checked when a file is read: a value that does not fit the attribute's
type (after the script changed, say) is kept in the file, and the Inspector shows the attribute's default instead.
