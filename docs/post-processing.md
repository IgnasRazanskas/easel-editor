# Post-processing

Effects on the finished picture of a camera: bloom, color grading, a vignette, film grain, depth of
field and ambient occlusion. Their settings are in a **post-processing profile**, a file of the
project. A [Camera](scene-format.md#camera) that names a profile shows its effects. Several cameras
can share one, and a camera without a profile is drawn as always and costs nothing more.

## In the editor

1. Right-click a folder in the Project panel and choose **New Post-Processing Profile**. It writes
   `New Post-Processing Profile.postprocessing.json` and its name is typed in place. All effects are
   off at first.
2. Select it. The Inspector has a group for each effect with **Enabled**. While that is on, the group
   shows the settings of the effect. With several profiles selected, a field changes all of them.
3. Select a camera and drag the profile onto the field **Post-Processing** of its Camera component, or
   click the field to choose one. **None** takes it away.

Open Play windows show a change at once, so you can try things out. The file changes when you
[save it](editor.md#saving-files) with `Ctrl+S` or **Save** in the Inspector; **Revert** goes back to
what is saved.

The Scene view shows the profile of the selected camera, or without a selected camera that of the first
one in the scene that is enabled and has any. It does so only in the [draw mode](editor.md#draw-modes)
**Rendered**, so switch to that to see changes of a profile there; the default, **Material Preview**,
shows none. It never shows depth of field, which depends on where the camera of the game is. The grid
gets the effects; gizmos, icons and outlines do not. To see **Rendered** without effects, turn off
**Post-Processing** in the menu of the arrow (**▾**) next to the draw modes. That is a choice for the
view only, not for the game. The [camera preview](editor.md#camera-preview) shows all effects of its
camera in every draw mode, and so does the [Game tab without a game](editor.md#the-game-tab-without-a-game)
for every camera.

## The file

`Name.postprocessing.json`, in any folder below `public/`:

```json
{
  "format": "easel-post-processing",
  "version": 1,
  "bloom": { "enabled": true, "intensity": 0.5 },
  "vignette": { "enabled": true, "end": 1.4 },
  "colorGrading": { "enabled": true, "saturation": 0.8, "tint": [1, 0.95, 0.88] }
}
```

`format` and `version` are required. An effect that is left out is off, and a setting that is left out
has its default, which is how the editor writes the file. Every effect has `enabled` (`false`). A
number outside of its limits, or a value of the wrong type, makes the whole file invalid: the editor
lists it in the [Console](editor.md#status-line-and-console) and shows no effects for it.

| Effect             | Setting         | Default     | Limits        | What it is                                                                                          |
| ------------------ | --------------- | ----------- | ------------- | --------------------------------------------------------------------------------------------------- |
| `bloom`            | `intensity`     | `0.3`       | 0 to 1        | How strong the glow around bright things is                                                         |
|                    | `threshold`     | `1`         | 0 to 10       | How bright something has to be to glow. 1 is white, so only what is brighter than white glows       |
|                    | `size`          | `7`         | 1 to 10       | How far the glow reaches. Each step doubles it, until it fills the picture                          |
| `colorGrading`     | `brightness`    | `1`         | 0 to 3        | Multiplies all colors                                                                               |
|                    | `contrast`      | `1`         | 0.5 to 1.5    | Difference between dark and bright                                                                  |
|                    | `saturation`    | `1`         | 0 to 2        | 0 is black and white, above 1 is more colorful                                                      |
|                    | `tint`          | `[1, 1, 1]` | each 0 to 1   | The picture is multiplied by this color                                                             |
| `vignette`         | `intensity`     | `0.5`       | 0 to 1        | How much of `color` the edges get                                                                   |
|                    | `start`         | `0.5`       | 0 to 2        | Where it starts: 0 is the middle of the picture, 1 the middle of an edge                            |
|                    | `end`           | `1.2`       | 0 to 2        | Where it is strongest. Above `start`                                                                |
|                    | `roundness`     | `0.5`       | 0.1 to 1      | 0.1 follows the edges of the picture, 1 is an oval                                                  |
|                    | `color`         | `[0, 0, 0]` | each 0 to 1   | The color of the edges                                                                              |
| `filmGrain`        | `intensity`     | `0.2`       | 0 to 1        | How strong the noise is. Dark parts get more of it than bright ones                                 |
|                    | `size`          | `1.5`       | 1 to 8        | Of one grain, in pixels of a picture that is 1080 high, so it looks alike on all screens            |
| `depthOfField`     | `focusDistance` | `10`        | 0 to 10000    | How far from the camera things are sharp, in units                                                  |
|                    | `focusRange`    | `5`         | 0.01 to 10000 | How deep the sharp part around that distance is, in units. The blur grows over the same length      |
|                    | `blur`          | `4`         | 0 to 10       | How blurred the rest gets                                                                           |
|                    | `nearBlur`      | `true`      |               | Whether what is nearer than the sharp part is blurred too                                           |
|                    | `highQuality`   | `false`     |               | A smoother blur that costs more                                                                     |
| `ambientOcclusion` | `intensity`     | `0.5`       | 0 to 1        | How dark corners and creases get                                                                    |
|                    | `radius`        | `1`         | 0.1 to 20     | How far from other surfaces it gets darker, in units. Use less in a small room, more in a landscape |
|                    | `highQuality`   | `false`     |               | Drawn at full size instead of half, which costs more                                                |

The Inspector shows them in this order, with names such as **Focus Distance** for `focusDistance`.
Numbers have a slider, apart from the two distances of depth of field.

A camera names the profile by its path below `public/`:

```json
{
  "type": "camera",
  "fov": 60,
  "near": 0.1,
  "far": 1000,
  "postProcessing": "effects/Night.postprocessing.json"
}
```

**To make something glow**, it has to be brighter than white: give its
[material](assets.md#materials) an `emissive` color and an `emissiveIntensity` of 2 or more. A lower
`threshold` makes ordinary bright surfaces glow too.

## In scripts

Every camera component has `postProcessing`, also one without a profile, and so has the app. Do not
import them; they are there once a scene was loaded.

- `camera.postProcessing.set(change)` changes some settings of this camera only, never the file. It takes
  the same fields as a file. Numbers outside of their limits stop at the limit.
- `camera.postProcessing.use()` goes back to the profile, without what `set` changed.
- `camera.postProcessing.use(profile)` shows another profile: the `resource` of a loaded
  `.postprocessing.json` asset, whose type is `json`. `use(null)` takes the effects away.
- `camera.postProcessing.settings` is a copy of all settings as they are now.
- `camera.postProcessing.enabled = false` hides the effects of this camera.
- `app.postProcessing.enabled = false` hides those of all cameras, for a quality setting of the player.
  Their settings are kept for when it is `true` again.

Red edges for a moment when the player is hit, on the object of the camera:

```js
import { Script } from 'playcanvas';

export class HitEffect extends Script {
  static scriptName = 'hitEffect';
  strength = 0;

  hit() {
    this.strength = 1;
  }

  update(dt) {
    if (this.strength === 0) return;
    this.strength = Math.max(0, this.strength - dt * 2);
    const effects = this.entity.camera.postProcessing;
    if (this.strength === 0)
      effects.use(); // as in the profile again
    else effects.set({ vignette: { enabled: true, color: [0.6, 0, 0], intensity: this.strength } });
  }
}
```

A script that keeps what the player looks at in focus calls
`set({ depthOfField: { focusDistance } })` in `update`. Another profile comes from an attribute:

```js
/**
 * @attribute
 * @type {Asset}
 * @resource json
 */
underwater;

dive() {
  this.entity.camera.postProcessing.use(this.underwater.resource);
}
```

## What it costs

Effects are work for the graphics card, and the more pixels a picture has, the more they cost.

- **Color grading, vignette and film grain** are done in one step together and cost the least. **Bloom**
  adds a few small steps.
- **Depth of field** and **ambient occlusion** cost clearly more. Their **High Quality** about doubles
  that, so leave it off unless the difference can be seen.
- An effect that is off costs nothing. A camera only takes memory of the graphics card for effects while
  it draws.
- With depth of field or ambient occlusion, edges are smoothed by a filter on the finished picture instead
  of multisampling. Otherwise all meshes would have to be drawn twice.

For games that also run on phones and laptops, use the cheap effects, and let the player turn off all
with `app.postProcessing.enabled`.

## What to know

- **Clear Color has to be on.** The effects need the whole picture, so a camera with
  `"clearColorBuffer": false`, which draws over another one, shows none, and the game prints a warning.
  Give the profile to the camera below it. A camera with its own part of the window (`rect`) can have
  effects, also with several side by side; each has a vignette of its own.
- [World UI](world-ui.md) is part of the picture and gets the effects. [Overlay UI](world-ui.md#overlay) and
  the [Vue interface](ui.md) are above it and stay as they are.
- [**Tone Mapping** and **Exposure**](scene-format.md#scene-settings) of the scene still apply. Without
  effects, tone mapping leaves the background color of a camera as it is, but with them the color changes
  a little unless it is `linear`. **Gamma** is always `srgb` with effects.
- See-through materials look a little different with effects, because they are blended before the colors
  are made ready for the screen.
- A game made with an older Easel has files in `src/easel/` that ignore `postProcessing`. Play shows the
  effects anyway. **Build Game** offers to [update the files](packages.md#what-a-package-needs), and
  so does importing a package that needs version 6 of them. `npm run dev` and `npm run build` ignore the
  effects until then.
- Not possible yet: effects of your own in a profile, color lookup tables (LUT), motion blur, reflections of
  the screen, lens distortion, and effects for only a part of the world that the camera enters. A script can
  blend settings with `set` for the last one.
