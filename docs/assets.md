# Models, textures, sprites, materials, animation and splats

These files are below `public/`, in any folder. Scenes and other files name them by their path below
`public/`, such as `models/Robot/Metal.material.json`.

- `Name.mesh.glb`: one mesh, drawn by a [Mesh Renderer](scene-format.md#mesh-renderer)
- `Name.material.json`: how a surface looks ([Materials](#materials))
- `Name.postprocessing.json`: the effects on the picture of a camera ([Post-processing](post-processing.md))
- `Name.sprite.json` marks frames in one texture ([Sprites and texture atlases](#sprites-and-texture-atlases))
- `.ttf` files are the [fonts](#fonts) of text Elements. Their spacing, weight and fallbacks are in
  `public/font-settings.json` ([Font settings](#font-settings))
- `.png`, `.jpg`, `.webp`, `.avif` and other images: the textures of materials. How they are drawn is
  in `public/texture-settings.json` ([Texture settings](#texture-settings))
- `Name.anim.glb`: one animation clip, played by an [Anim](scene-format.md#anim) component. What scripts
  hear about while it plays is in `public/anim-events.json` ([Events in clips](#events-in-clips))
- `Name.animgraph.json`: decides which clip plays ([Animation graphs](#animation-graphs))
- `Name.ply` and `Name.sog`: scans drawn by a [GSplat](scene-format.md#gsplat) component

## Importing files

In the editor, files and folders are dragged from the desktop or the file manager onto a folder of
the [Project panel](editor.md#project-panel), in its tree or among its tiles, or onto the empty space
of the open folder. Easel copies them there and selects them. Putting files in `public/` by hand does
the same, except that models are not split.

- Nothing is replaced: if the name is taken, the copy is called `wood 1.png`, `wood 2.png`…
- Characters that are not allowed in names on Windows (`< > : " / \ | ? *`) become `_`.
- Folders are copied with everything in them, apart from hidden files, `node_modules` and the files
  that Windows and macOS add.
- Only code can go into the scripts folder, and code dropped elsewhere is not built.
- `.fbx`, `.obj`, `.dae`, `.blend`, `.stl`, `.3ds`, `.max` and `.usd` files are refused: export them as
  `.glb` from the program they were made with.

### Models

A dropped `.glb` or `.gltf` (glTF 2.0) is not copied but split, into a folder with its name:

```
models/Robot/
  Robot.prefab.json      The objects of the model, with its meshes, materials and a clip
  Body.mesh.glb          One for each mesh
  Metal.material.json    One for each material that a mesh uses
  scratches.png          One for each image of those materials
  Idle.anim.glb          One for each animation clip
  Walk.anim.glb
```

- The prefab has an object for each node of the model, with the same names, hierarchy and transforms.
  Names that are used twice get a number, because clips and skinned meshes find objects by name. All
  of it is below one object that is named after the model, unless the model is a single object that is
  neither moved nor animated itself.
- Each object with a mesh gets a [Mesh Renderer](scene-format.md#mesh-renderer) with the materials in
  its `materials`, and for a skinned mesh the `rootBone`.
- If the model has clips, the first object gets an [Anim](scene-format.md#anim) component that plays
  the one whose name starts with `Idle`, or else the first one.
- The filter, wrapping and mipmaps of the images are put in the
  [texture settings](#texture-settings).
- A `.gltf` needs its `.bin` and images in the same folder, or in folders inside of it. Easel reads
  them from there, also when only the `.gltf` is dropped.

These are ordinary files: they can be renamed, moved, edited and used on their own. Drag the prefab
into the scene to use the model. Easel remembers which model they came from, to
[update them](#updating-a-model). Dropping the same file again makes another, separate copy (`Robot 1`).

A `.glb` that is in the project already, such as one put there by hand, stays as it is, and scripts
can use it as a `container` asset. **Split Into Assets** in its right-click menu splits it into a
folder next to it.

Easel says in a message what a model has that it cannot keep: clear coat, sheen, transmission and
other special properties of materials, rotated images, and tiling that differs between the images of
a material. Lights and cameras of a model are left out without a message; their objects stay.

Not possible yet: settings for the scale or the axes of a model, morph targets that a clip or the
Inspector controls (a mesh does keep them, for scripts), and models with Draco, Meshopt or Basis
compression.

### Updating a model

Export the model again over the same `.glb` or `.gltf` file, for example from Blender, and go back to
Easel. It looks for changed models when its window gets focus and when the project opens, brings the
files that the model was split into up to date where they are now, and shows "Updated Robot". There is
nothing to import, move or set up again:

| Part                    | What happens when the model has another version of it                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meshes and clips        | Their files are replaced, so every object and animation graph that uses them has the new one                                                                                                                   |
| Materials               | A `.material.json` that was not changed in Easel is replaced. One that was changed stays exactly as it is                                                                                                      |
| Images                  | Replaced, unless the image file was changed in the project; a message says so. [Texture settings](#texture-settings) that were changed stay                                                                    |
| The prefab              | Gets what is new in the model: moved objects, new objects, other meshes. What was changed or added in the prefab stays: scripts, components, objects, names, transforms, chosen materials                      |
| Placed instances        | Follow the prefab and keep their overrides, in all scenes and prefabs, also ones that are not open                                                                                                             |
| New parts               | Get new files in the folder of the model                                                                                                                                                                       |
| Parts that are gone     | Their objects leave the prefab, unless something was added to them. Their files stay, as something else can use them; delete them if not                                                                       |
| Files that were deleted | Clips stay deleted. A mesh, material or image comes back only if the prefab or a material still uses it. An object that was deleted from the prefab stays away. With all files deleted, the model is forgotten |

- Parts are recognized by their names in the model: of meshes, materials, images, clips and objects. A
  part that is renamed there counts as a new one, except an image or material that is otherwise the
  same, and an object that has the same mesh or the same objects in it. Keep names in the 3D program.
- The files can be renamed and moved in Easel, and so can a model that is inside of the project. When
  they are moved or renamed outside of Easel, or the model file is, the connection is lost.
- A model that cannot be read, for example as it now uses Draco compression, changes nothing: the
  message "Robot.glb was saved again, but Robot could not be updated." says why. If the prefab file is
  not valid JSON, nothing is updated until it is.
- Files that were made by copying the split files, and those of models that were imported before Easel
  could do this, have no connection. Import such a model once more.
- Windows that play the game show the new version after they are started again. Baked
  [lightmaps](scene-format.md) have to be baked again.

What a model was split into is kept in `.easel/models/`, in a file for each model. Commit that folder with
the project, and do not edit it. For a model file outside of the project, only the computer that
imported it knows where it is (in `.easel/model-files/`, which is not in version control), so only there is
it updated; others get the updated files. To have it updated for everyone, put the model file into the
project, for example in `public/source/`, and use **Split Into Assets**: then `source` in its file in
`.easel/models/` has its path. A model on a network address such as `\\server\models` is not updated
unless it is inside of the project; one on a drive with a letter is.

### Gaussian splats

Import a binary little-endian Gaussian splat `.ply` or a bundled `.sog` the same way as other
files. A splat PLY contains Gaussian properties such as opacity, scale, and rotation.
Export ordinary point-cloud PLY files as Gaussian splats before using them here. A bundled SOG
contains its metadata and textures in a single file. The editor keeps these files as imported.
Assign one in the **Splat** field of a [GSplat](scene-format.md#gsplat) component.

## Fonts

Import a TrueType file into the Project panel or put it under `public/`, for example
`public/fonts/Title.ttf`. Select it in a **font** asset field or add `fonts/Title.ttf`
to **Game Settings** preloads. Easel makes a PlayCanvas `font` asset from it when the game loads it, once
for all texts with that font. Keep the TTF in the project. There is nothing to convert and no other file.
What all texts with it have in common is in the [font settings](#font-settings).

Text stays sharp at every size, also when it is large, close to the camera or turned: the font keeps how far
each point is from the outline of the letter instead of a picture of it (a distance field, as in Unity's
TextMeshPro). So one font does for all sizes, and texts can have an
[outline and a shadow](world-ui.md#outline-and-shadow). Very sharp corners get slightly round when a letter
is several hundred pixels high.

Letters are made while the game runs, the first time that a text needs them, also those that a script or
a translation brings. Nothing has to be listed before. Those that the font does not have come from its
[fallback fonts](#font-settings), and without them from a font of the device, which can look different on
each. Those of ASCII, which are the English
letters, numbers and common signs, are also made ahead, one in each frame. A letter takes about a
millisecond on a computer and more on a phone, so make a text with hundreds of new ones, as in Chinese, while
the game loads:

```js
import { projectAssets } from './easel/load-assets.js';
const font = await projectAssets(app).load('fonts/Title.ttf');
font.resource.updateTextures('你好，世界');
```

A font has a texture of 1024 × 1024 pixels, with room for about 200 letters (about 120 if a text with it has a
[soft shadow](world-ui.md#outline-and-shadow)), and gets another one when it
is full. Color emoji are drawn in one color, as only their outline is kept: use an image for them. Only
`.ttf` files are fonts for Elements.

### Font settings

They count for every text with the font, in the world and over the window, and cost no draw call. They are in
`public/font-settings.json`, for the fonts that differ from the defaults:

```json
{
  "format": "easel-font-settings",
  "version": 1,
  "fonts": {
    "fonts/Title.ttf": { "letterSpacing": 0.05, "weight": 0.3, "fallbacks": ["fonts/Chinese.ttf"] },
    "fonts/Pixel.ttf": { "verticalOffset": -0.08, "kerning": false }
  }
}
```

| Field           | JSON             | Default | Meaning                                                                                                               |
| --------------- | ---------------- | ------- | --------------------------------------------------------------------------------------------------------------------- |
| Letter Spacing  | `letterSpacing`  | `0`     | Added between letters, from -0.5 to 2. 0.1 is a tenth of the font size.                                               |
| Line Spacing    | `lineSpacing`    | `1`     | From 0.1 to 5. The **Line Height** of every text is multiplied with it.                                               |
| Vertical Offset | `verticalOffset` | `0`     | Moves the letters up, from -1 to 1 as a part of the font size, for a font that is not in the middle of buttons.       |
| Weight          | `weight`         | `0`     | From -1 for thin to 1 for bold. The letters stay as far apart, so bold text often needs a little Letter Spacing.      |
| Kerning         | `kerning`        | `true`  | Pairs such as "AV" are closer together, as the font says. Many fonts have nothing about it, and then it does nothing. |
| Fallback Font   | `fallbacks`      | `[]`    | Paths of other `.ttf` files, for the letters that this font does not have. The first one that has a letter counts.    |

A text can have a [Letter Spacing](world-ui.md#text) of its own, which is added to that of the font. Its size,
color, outline and shadow are its own too.

Fallback fonts are for languages, for example a Latin font with one for Chinese. They load together with the
font, so only choose what the game needs. [Builds](projects.md#building-the-game) bring them along. A letter
keeps the size that its own font gives it. The fallbacks of a fallback do not count, and neither do its other
settings.

In the editor, selecting one or more `.ttf` files in the Project panel shows these under **Font Settings** in
the Inspector, and a [preview](editor.md#asset-previews) of one font. There is always one more **Fallback Font** field
than fonts that are chosen, up to 8. Texts in the Scene view change at once. They are
[saved](editor.md#saving-files) and undone like materials. A game that runs needs `F5` or a new Play.

A setting that is not valid is ignored. Moving or renaming a font in the Project panel moves its settings
along, also where it is a fallback, and deleting it takes them away. The size of the texture, the room around
letters and lists of letters cannot be set, because Easel makes the letters by itself. There is no italic.

## Sprites and texture atlases

A [Sprite component](scene-format.md#sprite) shows or animates frames from one image, the atlas.
Several sprites can share the same image to use different animations or slicing modes. The Project
panel lists a **Sprite** with its extension hidden and shows the texture path and frame count
in the Inspector. Moving the texture in the panel updates the reference.

Right-click a PNG, JPEG, WebP or AVIF in **Project** and choose **Create Sprite** to use it
directly. For `run.png` this creates `run.sprite.json` with one frame covering the image.
To combine small images, select several with Ctrl or Shift and right-click one for
**Pack Texture Atlas**. This creates `Atlas.png` and `Atlas.sprite.json` beside the clicked
file and selects the sprite. A taken name gets a number like `Atlas (1)`.

The packer places images in rows, tallest first, without scaling or rotation. It copies one
pixel of edge color around each image to limit bleeding. The whole sheet including padding
must fit in 4096 × 4096 pixels. Frames follow path order with numeric sorting (`run2` before
`run10`), named after files without the extension, with numbered duplicates. The original
images remain unchanged. Packing is a snapshot, so repack after changing a source image.
For pixel art or bleeding at small sizes, disable mipmaps in the atlas PNG's
[texture settings](#texture-settings) and try nearest filtering.

### Using single pieces of an atlas

Everything that shows a piece of an atlas uses the same texture. The game loads `Atlas.png` once,
does not switch textures between the pieces, and does not load the images that were packed. An image
that something still uses by its own path is loaded in addition to the atlas, so use the pieces.
[Build Game](projects.md#which-assets-are-in-a-build) leaves the packed images out of the build if
only their pieces are used.

- The target button of **Sprite** (Sprite component) and **Image** (Element) opens a window that lists
  the pieces after their atlas, with a picture of each. Choosing `coin` sets the atlas and the frame.
  On a Sprite component it also turns **Animated** off.
- Choosing or dropping an image that was packed, such as `ui/coin.png`, on **Image** uses its piece of
  the atlas instead, and so does dropping one on **Sprite**. If it is in several atlases, the first one
  by path is used. To show the image by itself anyway, write its path into the scene file, or
  remove the `source` of that frame from the `.sprite.json`.
- This needs the `source` of the frames, which atlases packed by older versions of Easel do not
  have. Pack those again, or add it by hand. Their pieces can still be chosen in the window.
- Packing does not change what already uses the images. Right-click the atlas in **Project** and choose
  **Use for Images in Scene** (**Use for Images in Prefab** in prefab mode) to change the image
  Elements of the open scene or prefab from the packed images to their pieces, in one undo step.
  Elements that are part of a prefab instance stay as they are: open the prefab and do it there. The
  entry is there only for sprites whose frames have a `source`. It does not change other scenes,
  Sprite components or scripts.
- Materials, lights, particles and script attributes cannot use a piece. They need a whole texture.

In a scene or prefab file, name the atlas and the frame:

```json
{ "type": "element", "image": "ui/Atlas.sprite.json", "spriteFrame": "coin", "width": 32 }
```

```json
{ "type": "sprite", "asset": "ui/Atlas.sprite.json", "frame": "coin" }
```

### Editing sprites

Double-click a sprite to open **Sprite Editor**. Use **Mode** (Simple, 9-sliced or 9-tiled)
and **Pixels per unit** for the whole sprite. The picture shows frame outlines, a blue
selection, a gold pivot and green dashed slice guides.

- Set **Columns** and **Rows** (both start at 1) and click **Replace frames** to slice
  an evenly divisible sheet into up to 4096 cells. This resets names, borders and pivots.
  Cells run left to right from the top row down, starting at **Frame 0**.
- Click a frame or choose it under **Animation order**. Drag across the image to redraw
  that rectangle. Shift-drag adds a frame. Edit **Name**, **X**, **Y**, **Width** and
  **Height** for precise placement. Alt-click inside the selection or set **Pivot X**
  and **Pivot Y**. Set **Left**, **Bottom**, **Right**, **Top** for the slice borders.
- Use **Earlier**, **Later** or **Remove** to edit the sequence. Reordering also changes
  which frame a saved numeric index selects. Keep at least one frame.
- **Apply** validates the frames and changes the sprite in one undo step. `Ctrl+S` then
  [saves its file](editor.md#saving-files). The **X** or Esc
  closes the editor. If the draft has changes, it first asks **Save the changes to
  _path_?**: **Save changes** does the same as **Apply** (the editor stays open and says why
  if the draft is not valid), **Discard** drops the draft, and **Keep editing** or Esc goes
  back. These edits leave the texture pixels alone.

For example, save this as `public/ui/buttons.sprite.json` with a 64 × 16 PNG.

```json
{
  "format": "easel-sprite",
  "version": 1,
  "texture": "ui/buttons.png",
  "pixelsPerUnit": 100,
  "mode": "sliced",
  "frames": [
    { "name": "up", "rect": [0, 0, 32, 16], "pivot": [0.5, 0.5], "border": [4, 3, 4, 3] },
    { "name": "down", "rect": [32, 0, 32, 16], "border": [4, 3, 4, 3] }
  ]
}
```

A packed atlas also has the `source` of each frame:

```json
{ "name": "coin", "rect": [1, 1, 32, 32], "source": "ui/coin.png" }
```

- `format`, `version`, `texture` (PNG, JPEG, WebP or AVIF path below `public/`) and at least
  one frame are required. Frame names are unique, nonblank strings. Frame indices start at 0.
- `rect` gives left, bottom, width and height in whole pixels from the image's **bottom left**.
  Keep the entire rectangle inside the texture with positive width and height.
- `pivot` locates the object's origin within the frame, from `[0, 0]` at bottom left to
  `[1, 1]` at top right. Defaults to the center `[0.5, 0.5]`.
- `pixelsPerUnit` defaults to 100 and must be positive. In the default `"simple"` mode, a
  32-pixel frame at 100 pixels per unit is 0.32 world units wide.
- `border` gives left, bottom, right and top thicknesses in whole pixels, each at least 0.
  Defaults to `[0, 0, 0, 0]`. Leave at least one pixel of center on each axis. Set `mode` to
  `"sliced"` to stretch the edges and center while preserving the corners, or `"tiled"`
  to repeat those areas. Keep the target large enough to hold both borders on each axis.
- `source` is optional: the PNG, JPEG, WebP or AVIF below `public/` that was packed into this frame.
  **Pack Texture Atlas** writes it, and moving the image in the Project panel updates it. The game
  does not read or load the source image, which may be deleted.

Components use one frame of a sprite by its index or by its name: `frame` of a
[Sprite component](scene-format.md#sprite) and `spriteFrame` of an [image Element](world-ui.md#image)
are `0`, `1`… or a text such as `"coin"`. The dropdowns in the Inspector save the name for frames with
a `source`, so that they stay the same if the atlas gets more pieces, and the index for others.
Renaming a frame does not change the components that use its name. A name that the sprite does not
have shows the first frame and logs `There is no sprite frame named "coin".`

The loader registers a PlayCanvas `sprite` asset with a `Sprite` resource. Its `atlas` is a
`TextureAtlas`. A script with an image Element can use it directly, for example in a game module
inside `src/`.

```js
import { projectAssets } from './easel/load-assets.js';
const buttons = await projectAssets(app).load('ui/buttons.sprite.json');
entity.element.spriteAsset = buttons.id;
entity.element.spriteFrame = buttons.resource.frameKeys.indexOf('down');
```

In scripts, `spriteFrame` of an Element and `frame` of a Sprite component are only an index. The
names of the frames are in `frameKeys`, in their order.

For older projects update `src/easel/sprites.js`, `sprites.d.ts`, `load-assets.js`,
`load-assets.d.ts`, `load-scene.js`, `world-ui.js`, `world-ui.d.ts` and `types.d.ts` from a new
project for standalone builds. Without them, frames cannot be used by name there.
Play uses Easel's bundled loader.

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
in the Hierarchy breaks the mesh. Without any of its bones, a skinned mesh is drawn in the pose it was
modelled in.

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

In the editor, **New Material** in the right-click menu of the Project panel makes one. Selecting it
shows its fields in the Inspector, and with several materials selected a field changes all of them:

- **Color**: **Color**, **Color Map**, **Unlit**
- **Surface** (hidden while unlit): **Metalness**, **Metalness Map**, **Gloss**, **Gloss Map**,
  **Gloss Is Roughness** (`glossInvert`), **Normal Map**, **Normal Strength**, **Occlusion Map**
- **Emissive** (hidden while unlit): **Emissive**, **Emissive Map**, **Emissive Intensity**
- **Transparency**: **Blending**, **Alpha Test**, **Two Sided**, and, once the blending is not Opaque or
  the alpha test is above 0, **Opacity** and **Opacity Map**
- **Images**: **Tiling**, **Offset**, and a checkbox such as **Occlusion Map Uses UV 2** (`secondUv`)
  for each map that has an image

A map is chosen from a list of the project's images, or dragged there from the Project panel. Its
**Channel** field is shown once it has an image. Choosing a first metalness map while the metalness is 0
also sets that to 1, and a first emissive map while the emissive color is black makes that white, because
the maps would not be seen otherwise. The Scene view shows a change at once, and the file changes when
you [save it](editor.md#saving-files) with `Ctrl+S` or **Save** in the Inspector.

The [scene settings](scene-format.md#scene-settings) hold the skybox and baked lightmaps.
Material files do not take individual lightmaps or cube maps. Custom shaders, clear coat,
sheen, transmission, detail maps and height maps are unavailable. A script can change a loaded material, which is an ordinary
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

In the editor, selecting one or more images in the Project panel shows these under **Texture
Settings** in the Inspector: **Holds Colors (sRGB)** (Automatic, Yes or No), **Filter**, **Wrap U**,
**Wrap V**, **Mipmaps** and **Anisotropy**. They are [saved](editor.md#saving-files) and undone like
materials.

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
  `clip` is a path, or `null` to leave the objects where they are. A state with a [`blend`](#blend-trees)
  plays a mix of clips instead. `speed` (`1`) is multiplied by that
  of the Anim component; `loop` (`true`). `position`, two numbers, is only where the editor shows it.
- `transitions`: `from` a state, or `"Any"` for all of them, `to` a state. `duration` (`0`) is how long
  the clips are blended, in seconds. All `conditions` have to be met at the same time. If several
  transitions are possible, the first in the list is taken, and those from `"Any"` only after the ones
  from the state itself. A transition that has begun is not interrupted by another, and one to the
  state that plays already is never taken.
- `exitTime` of a transition waits until that much of the clip has played: `1` is its end, `0.5` its
  middle; `null`, `0` or none does not wait. The conditions are only looked at in that moment. If they
  are not met then, a looping state with an `exitTime` below `1` looks again each time the clip gets
  there, and at `1` or more the transition is not taken any more.
- `anyPosition` (`[0, -100]`): where the editor shows the node of `"Any"`.
- `layers` (`[]`): [layers](#layers) that play at the same time as these states.
- A condition has a `parameter`, `is` (`"=="`, `"!="`, and for numbers also `">"`, `">="`, `"<"`, `"<="`) and
  a `value` of the parameter's type. For a trigger, the parameter is enough.

A transition with neither conditions nor an exit time is taken at once.

In the editor, **New Animation Graph** in the right-click menu of the Project panel makes one without
states, and double-clicking it opens the [Animation Graph tab](editor.md#animation-graph-panel), which
also edits blend trees and layers. To use it, choose it as the **Graph** of the [Anim](scene-format.md#anim) component of a model.

A script on the object with the Anim component, or with a reference to it, sets the parameters:

```js
this.entity.anim.setBoolean('moving', speed > 0.1);
this.entity.anim.setFloat('speed', speed); // a "number"
this.entity.anim.setInteger('weapon', 2);
this.entity.anim.setTrigger('jump');
const name = this.entity.anim.baseLayer.activeState; // 'Walk'
```

### Blend trees

A state can mix clips by the value of a parameter instead of playing one. This one goes from standing
to walking to running, as fast as the character moves:

```json
{
  "name": "Move",
  "blend": {
    "x": "speed",
    "clips": [
      { "clip": "models/Robot/Idle.anim.glb", "x": 0 },
      { "clip": "models/Robot/Walk.anim.glb", "x": 1.5 },
      { "clip": "models/Robot/Run.anim.glb", "x": 5 }
    ]
  }
}
```

- `x`: the name of a `"number"` or `"integer"` parameter in `parameters`, or `null`, which counts as 0.
- `y` (`null`): a second one, to mix by two values, such as the speed forward and to the side.
- `clips`: each has a `clip` (a path, or `null` for one that moves nothing), and `x` and `y` (`0`): the
  values of the parameters at which only that clip plays. `y` counts only if the tree has a `y`.
  `speed` (`1`, above 0) makes that clip faster.

Between the values of two clips, both play. With a speed of 3.25, which is in the middle of 1.5 and 5,
the robot half walks and half runs. Below the first value and above the last one, the closest clip plays
alone. With two parameters, put one clip in the middle and others around it:

```json
{
  "name": "Move",
  "blend": {
    "x": "side",
    "y": "forward",
    "clips": [
      { "clip": "models/Robot/Idle.anim.glb", "x": 0, "y": 0 },
      { "clip": "models/Robot/Walk.anim.glb", "x": 0, "y": 1 },
      { "clip": "models/Robot/Back.anim.glb", "x": 0, "y": -1 },
      { "clip": "models/Robot/Left.anim.glb", "x": -1, "y": 0 },
      { "clip": "models/Robot/Right.anim.glb", "x": 1, "y": 0 }
    ]
  }
}
```

The clips of a tree are always at the same part of their way, and take the same time: a mix of how long
they are. So feet stay in step, if every clip begins with the same foot. The parameters count at
once. For a smooth change, a script changes them bit by bit:

```js
this.speed = pc.math.lerp(this.speed, wanted, 1 - Math.exp(-10 * dt));
this.entity.anim.setFloat('speed', this.speed);
```

The `speed` and `loop` of the state count for the whole tree, and an `exitTime` for its first clip. A
state has either a `clip` or a `blend`; with both, the `clip` is not used. A tree without clips is like a
state with a `null` clip. A tree cannot be in another tree.

### Layers

The states of the graph itself are its first layer, which is named `Base`. `layers` has more, which play
at the same time, each on top of the ones before it. With a mask, a layer moves only some objects, so
this robot can run and shoot at the same time:

```json
{
  "format": "easel-anim-graph",
  "version": 1,
  "parameters": {
    "speed": { "type": "number" },
    "shooting": { "type": "boolean" }
  },
  "states": [
    {
      "name": "Move",
      "blend": {
        "x": "speed",
        "clips": [
          { "clip": "models/Robot/Idle.anim.glb", "x": 0 },
          { "clip": "models/Robot/Run.anim.glb", "x": 5 }
        ]
      }
    }
  ],
  "layers": [
    {
      "name": "Arms",
      "mask": ["Spine"],
      "states": [
        { "name": "Nothing", "clip": null },
        { "name": "Shoot", "clip": "models/Robot/Shoot.anim.glb" }
      ],
      "transitions": [
        {
          "from": "Nothing",
          "to": "Shoot",
          "duration": 0.1,
          "conditions": [{ "parameter": "shooting", "is": "==", "value": true }]
        },
        {
          "from": "Shoot",
          "to": "Nothing",
          "duration": 0.2,
          "conditions": [{ "parameter": "shooting", "is": "==", "value": false }]
        }
      ]
    }
  ]
}
```

- `name`: unique, and not `Base`.
- `weight` (`1`): how much of the layer is seen, from `0` to `1`.
- `mode` (`"override"`): `"override"` replaces what the layers before it do. `"additive"` adds to it how
  far the clip moves each object from where that was before any animation, such as breathing or leaning.
- `mask` (`[]`): the objects that the layer moves, each with everything in it. An object is named as in
  the clips: by its name (`"Spine"`), or by its path if several have that name
  (`"Armature/Hip/Spine"`). Without any, the layer moves everything that its clips move.
- `start`, `states`, `transitions` and `anyPosition` are like those of the graph. The names of states only
  have to be unique in their layer. All layers use the `parameters` of the graph.

**A state without a clip lets the layers below through**, and a transition to or from it fades between them.
So begin a layer for shooting, waving or a hit with such a state. A trigger is used up by the first
transition that takes it, so give each layer a trigger of its own.

A script can read the state of a layer and change its weight:

```js
const arms = this.entity.anim.findLayer('Arms');
arms.activeState; // 'Shoot'
arms.weight = 0.5; // from 0 to 1
arms.blendToWeight(0, 0.3); // over 0.3 seconds
```

The names are those of the clips, so rename an object of a model and neither its clips nor a mask find it
any more. Copies that a script makes with `entity.clone()` play their graph from its start.

Layers and blend trees need files in `src/easel/` with `"api": 8` or more in `src/easel/api.json`. Play
always has them. A build offers to update older files if a scene or prefab uses such a graph.

Not possible yet: blend trees in blend trees, layers that follow the time of another layer, and
transitions that can be interrupted.

### Events in clips

An event marks a moment in a clip, such as when a foot touches the ground or a sword hits. Scripts can
do something at that moment. The events of all clips are in `public/anim-events.json`:

```json
{
  "format": "easel-anim-events",
  "version": 1,
  "clips": {
    "models/Robot/Walk.anim.glb": [
      { "time": 0.2667, "name": "footstep" },
      { "time": 0.8, "name": "footstep" }
    ],
    "models/Robot/Strike.anim.glb": [{ "time": 0.4, "name": "hit" }]
  }
}
```

- The keys of `clips` are the paths of clips below `public/`.
- `time`: seconds from the start of the clip, `0` or more, at normal speed. For frame 8 of a clip with 30
  frames per second it is 8 / 30. A time after the end counts as the end.
- `name`: any text, also the same one several times. Not `set`, `remove`, `beforeremove` or a name that
  begins with `set_`, which the engine uses itself.

A script on the object with the Anim component listens to them by their name:

```js
import { Script } from 'playcanvas';

export class RobotSounds extends Script {
  static scriptName = 'robotSounds';

  initialize() {
    this.entity.anim.on('footstep', () => this.entity.sound.play('step'), this);
    this.entity.anim.on('hit', (event) => console.log(event.state, event.time), this);
  }
}
```

The function gets the `name` and `time` of the event, the names of the `layer` (`'Base'` for the first
one) and the `state` that play the clip, and the `track`, which is the clip. In a TypeScript script its
type is `EaselAnimEvent` of `src/easel/types.d.ts`.

- An event happens each time the clip gets to it: once in every round of a clip that loops. At a low frame
  rate it can come up to a frame late, but it is not skipped, unless a whole round fits in one frame.
- In a clip that loops, the end is the start of the next round. Put an event at `0` or at the end, not both.
- In a [blend tree](#blend-trees), only the events of the clip that counts most happen. So give both the
  walk and the run their footsteps, and each step is heard once.
- [Layers](#layers) have their own events, also if a layer above covers them. A layer with a `weight` of
  `0` has none. During a transition, the clips of both states have theirs.
- Events happen when the pose of the frame is set, so a script can read where a foot or a hand is.
- Clips that belong to a package can have events in the `anim-events.json` of the project, by their path
  in the game. A package cannot bring events for its clips yet.

In the editor, select a clip in the Project panel to add and move its events on a
[timeline in the Inspector](editor.md#events-of-a-clip), which shows the pose of each frame.

Events belong to a path: the editor moves them along when a clip is moved or renamed, copies them with
it and deletes them with it. They stay when a [model is exported again](#updating-a-model). They need
files in `src/easel/` with `"api": 8` or more, like layers.

Not possible yet: events with values of their own. Use different names, or a table by name in the script.
Animations, and so their events, play only in the game, not in the Scene view.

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
(an `AnimTrack`), `animstategraph` (an `AnimStateGraph`), `sprite` (a `Sprite`) and `gsplat` (a Gaussian splat resource),
so asset attributes of scripts with these
types accept them.

A file that is missing or broken is reported in the console, and the rest of the scene still loads:
a missing material is the engine's default one, an object without its mesh is not drawn.
