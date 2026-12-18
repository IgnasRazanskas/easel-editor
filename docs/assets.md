# Models, textures, materials and animation

These files are below `public/`, in any folder. Scenes and other files name them by their path below
`public/`, such as `models/Robot/Metal.material.json`.

- `Name.mesh.glb`: one mesh, drawn by a [Mesh Renderer](scene-format.md#mesh-renderer)
- `Name.material.json`: how a surface looks ([Materials](#materials))
- `.png`, `.jpg`, `.webp`, `.avif` and other images: the textures of materials. How they are drawn is
  in `public/texture-settings.json` ([Texture settings](#texture-settings))
- `Name.anim.glb`: one animation clip, played by an [Anim](scene-format.md#anim) component
- `Name.animgraph.json`: decides which clip plays ([Animation graphs](#animation-graphs))

## Meshes

A `.mesh.glb` is a binary glTF file with one mesh in it. Each primitive of the mesh is a slot that
gets a material of its own; the names of the `materials` in the file are the names of the slots, and
nothing else of them is used. A skinned mesh also has its `skin`, whose joints are nodes with the
names of the bones.

A `.mesh.glb` can be made by any tool that writes glTF, as long as it has exactly one mesh, no
images, and no Draco, Meshopt or Basis compression.

The bones of a skinned mesh are ordinary objects of the scene. The mesh finds them by name, below
the object that `rootBone` of its Mesh Renderer names, or else below the closest object around it
that has them all. So bones of one model need names that differ from each other, and renaming a bone
in the Hierarchy breaks the mesh.

## Materials

```json
{
  "format": "easel-material",
  "version": 1,
  "color": [0.8, 0.7, 0.6],
  "colorMap": "textures/wood.png",
  "normalMap": "textures/wood-normal.png",
  "gloss": 0.3,
  "tiling": [4, 4]
}
```

Every field but `format` and `version` can be left out, and the editor leaves it out while it has
its default:

- `color` (`[1, 1, 1]`): red, green and blue from 0 to 1, as in a color picker (sRGB). The color map
  and the vertex colors of the mesh are multiplied by it.
- `colorMap` (`null`): path of an image.
- `opacity` (`1`): 0 to 1. Only used if `blend` is not `"opaque"`, or with `alphaTest`.
- `opacityMap` (`null`), `opacityChannel` (`"a"`): an image to multiply the opacity by, and the
  channel of it that counts: `"r"`, `"g"`, `"b"` or `"a"`. To use the transparent parts of the color
  map, name the same image here too.
- `normalMap` (`null`), `normalStrength` (`1`): bumps, with green pointing up as in glTF and OpenGL,
  and how strong they are (0 or more).
- `metalness` (`0`), `metalnessMap` (`null`), `metalnessChannel` (`"r"`): 0 for anything but metal,
  1 for metal. The map is multiplied by it, so it has to be above 0 for the map to be seen.
- `gloss` (`0.5`), `glossMap` (`null`), `glossChannel` (`"r"`): 0 is rough, 1 is a mirror. The map is
  multiplied by it.
- `glossInvert` (`false`): `true` if the gloss and its map are a roughness, where 0 is the mirror.
- `occlusionMap` (`null`), `occlusionChannel` (`"r"`): darkens creases that light does not reach.
- `emissive` (`[0, 0, 0]`), `emissiveMap` (`null`), `emissiveIntensity` (`1`): light the surface gives
  off. The map is multiplied by the color, so with black it is not seen.
- `blend` (`"opaque"`): `"alpha"` for see-through surfaces such as glass, `"additive"` for fire and
  light, `"multiply"` to darken what is behind.
- `alphaTest` (`0`): 0 to 1. Pixels with a lower opacity are not drawn, which cuts out leaves and
  fences without blending.
- `twoSided` (`false`): whether the back of each triangle is drawn too.
- `unlit` (`false`): shows the color and the color map as they are, without light. The emissive
  fields are not used then.
- `tiling` (`[1, 1]`), `offset` (`[0, 0]`): how often all images repeat across the mesh, and where they
  start.
- `secondUv` (`[]`): names of the map fields, such as `["occlusionMap"]`, that use the second set of
  texture coordinates of the mesh.

A metal surface needs something to reflect, so it looks dark in a scene with only lights and no
skybox.

Not possible yet: shaders of your own, clear coat, sheen, transmission, detail maps, height maps,
lightmaps and cube maps. A script can change a loaded material, which is an ordinary
`StandardMaterial`; all objects that use the file change with it:

```js
const material = this.app.assets.find('materials/Wood.material.json').resource;
material.emissive.set(1, 0, 0);
material.update();
```

## Texture settings

Images are used as they are. How the game draws them is in `public/texture-settings.json`, for the
images that differ from the defaults:

```json
{
  "format": "easel-texture-settings",
  "version": 1,
  "textures": {
    "textures/pixel-art.png": { "filter": "nearest", "mipmaps": false },
    "textures/floor.png": { "anisotropy": 8 }
  }
}
```

- `filter` (`"trilinear"`): `"nearest"` keeps pixels sharp, `"bilinear"` blends them, `"trilinear"`
  also blends between mipmaps.
- `wrapU`, `wrapV` (`"repeat"`): what is beyond the left and right, and the top and bottom edge:
  `"repeat"`, `"clamp"` (the color of the edge) or `"mirror"`.
- `mipmaps` (`true`): whether the game makes smaller copies, so that the image does not flicker when
  it is far away.
- `anisotropy` (`1`): a whole number from 1 to 16. Higher keeps floors and walls sharper that are
  seen at a flat angle.
- `srgb` (`"auto"`): `true` if the image holds colors, `false` if it holds data. `"auto"` is right for
  nearly all images: one that a material uses as color or emissive map holds colors, and any other
  holds data.

A setting that is not valid is ignored. Moving or renaming an image in the Project panel moves its
settings along, and deleting it takes them away. The settings count for every image that the game loads
through a material or an asset attribute of a script, and not for images that a script loads by
itself with `app.assets.loadFromUrl`.

## Animation graphs

A graph has states, each with a clip, and transitions that say when to go from one to another.
Scripts set its parameters:

```json
{
  "format": "easel-anim-graph",
  "version": 1,
  "parameters": {
    "moving": { "type": "boolean", "value": false },
    "jump": { "type": "trigger", "value": false }
  },
  "start": "Idle",
  "states": [
    { "name": "Idle", "clip": "models/Robot/Idle.anim.glb" },
    { "name": "Walk", "clip": "models/Robot/Walk.anim.glb", "speed": 1.5 },
    { "name": "Jump", "clip": "models/Robot/Jump.anim.glb", "loop": false }
  ],
  "transitions": [
    {
      "from": "Idle",
      "to": "Walk",
      "duration": 0.2,
      "conditions": [{ "parameter": "moving", "is": "==", "value": true }]
    },
    {
      "from": "Walk",
      "to": "Idle",
      "duration": 0.2,
      "conditions": [{ "parameter": "moving", "is": "==", "value": false }]
    },
    { "from": "Any", "to": "Jump", "duration": 0.1, "conditions": [{ "parameter": "jump" }] },
    { "from": "Jump", "to": "Idle", "duration": 0.2, "exitTime": 1 }
  ]
}
```

- `parameters`: by name, the `type` (`"boolean"`, `"number"`, `"integer"` or `"trigger"`) and the `value`
  at the start (`false` or `0` if left out). A trigger is on from when a script sets it until a
  transition uses it.
- `start`: the name of the first state. The first one in the list if it is left out.
- `states`: each has a unique `name` without a dot, which cannot be `Any`, `ANY`, `START` or `END`. The
  `clip` is a path, or `null` to leave the objects where they are; `speed` (`1`) is multiplied by that
  of the Anim component; `loop` (`true`). `position`, two numbers, is only where the editor shows it.
- `transitions`: `from` a state, or `"Any"` for all of them, `to` a state. `duration` (`0`) is how long
  the clips are blended, in seconds. With an `exitTime` the transition waits until that much of the
  clip has played: `1` is its end, `0.5` its middle; `null`, `0` or none does not wait. All
  `conditions` have to be met at the same time. If several transitions are possible, the first in the
  list is taken. A transition that has begun is not interrupted by another.
- A condition has a `parameter`, `is` (`"=="`, `"!="`, and for numbers also `">"`, `">="`, `"<"`, `"<="`) and
  a `value` of the parameter's type. For a trigger, the parameter is enough.

A transition with neither conditions nor an exit time is taken at once.

A script on the object with the Anim component, or with a reference to it, sets the parameters:

```js
this.entity.anim.setBoolean('moving', speed > 0.1);
this.entity.anim.setFloat('speed', speed); // a "number"
this.entity.anim.setInteger('weapon', 2);
this.entity.anim.setTrigger('jump');
const name = this.entity.anim.baseLayer.activeState; // 'Walk'
```

Not possible yet: blend trees, several layers, masks, events in clips, and transitions that can be
interrupted. Scripts can do most of these with the engine's `anim` component.

## Compression

Easel cannot compress textures with Basis or meshes with Draco yet, and it cannot read models that
need Draco, Meshopt or Basis. To make a game smaller, save images as `.webp` or `.avif`, and no
larger than they are seen. Both take as much memory of the graphics card as a `.png`.

## In the game

`src/easel/load-assets.js` loads these files, and `load-scene.js` needs it next to it. Once a scene is
loaded (or `await projectAssets(app).prepare()`), `app.assets` can load them too:

```js
import { projectAssets } from './easel/load-assets.js';

const assets = projectAssets(app);
const gold = await assets.load('materials/Gold.material.json'); // an Asset with a StandardMaterial
entity.render.meshInstances[0].material = gold.resource;
```

Their asset types are `material` (a `StandardMaterial`), `render` for meshes (a `Render`), `animation`
(an `AnimTrack`) and `animstategraph` (an `AnimStateGraph`), so asset attributes of scripts with these
types accept them.

A file that is missing or broken is reported in the console, and the rest of the scene still loads:
a missing material is the engine's default one, an object without its mesh is not drawn.
