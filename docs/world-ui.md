# World UI and overlay UI

Native PlayCanvas UI is made of objects in the scene, with a **Screen** at the top. Its **Space** says
where it is:

- **World** (default): in the 3D scene, for a health bar on an enemy, a sign or a menu on a wall.
  The camera sees it from the front (local +Z), at the size and angle set by the Transform.
- **Overlay**: over the whole window, for a HUD, touch controls or a menu. See [Overlay](#overlay).

The [Vue interface](ui.md) is the other way to make what covers the window. A game can use either or
[both](#overlay-and-vue).

Select an object in the Hierarchy and use **Inspector ▸ Add Component ▸ UI ▸ Screen**.
Create children and use **Add Component ▸ UI ▸ Element** on each. Edit these components
in scenes or prefab mode. The Scene view previews them. Use Play to test input and translations.

For a sign, include these entries in the `objects` of a [scene or prefab](scene-format.md).
Provide `public/fonts/Sign.ttf`. The Screen's 320 by 180 local units cover 3.2 by 1.8
world units at this scale. Its centered children draw in hierarchy order.

```json
[
  {
    "id": "sign",
    "name": "Sign",
    "parent": null,
    "components": [
      { "type": "transform", "position": [0, 2, 0], "scale": [0.01, 0.01, 0.01] },
      { "type": "screen" }
    ]
  },
  {
    "id": "panel",
    "name": "Panel",
    "parent": "sign",
    "components": [{ "type": "transform" }, { "type": "element", "color": [0.05, 0.1, 0.15, 1] }]
  },
  {
    "id": "title",
    "name": "Title",
    "parent": "panel",
    "components": [
      { "type": "transform" },
      { "type": "element", "kind": "text", "font": "fonts/Sign.ttf", "key": "title" }
    ]
  }
]
```

All components here default to `"enabled": true`. Default fields can be omitted. Disable
the parent **object** to turn off its entire hierarchy. New projects and Play use
`src/easel/world-ui.js`. For standalone games from older projects, copy the new
`src/easel/` modules and [set up the UI entry point](ui.md#editing-the-interface) for translations.

## UI templates

The **+** button of the Hierarchy and its right-click menu have a **UI** group (with the UI icon) of
ready-made objects, so a menu does not have to be built component by component. Right-clicking an
object creates the template as its child; each template is one undo step and is selected after.
They are written to the `objects` of the scene like any others (see the example above).

| Entry          | Creates                                                                                                                                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Screen         | `Screen`: a Screen component of 320 by 180 and a Transform scale of `[0.01, 0.01, 0.01]` (3.2 by 1.8 world units)                                                                                                                             |
| Overlay Screen | `Overlay Screen`: a Screen component with **Space** `overlay` and a **Resolution** of 1280 by 720, for UI that [covers the window](#overlay). Its Transform scale of `[0.01, 0.01, 0.01]` only counts if **Space** is changed to **World**    |
| Panel          | `Panel`: an image Element of 200 by 120, color `[0.12, 0.15, 0.2, 1]`                                                                                                                                                                         |
| Image          | `Image`: an image Element of 100 by 100, white, with no image yet                                                                                                                                                                             |
| Text           | `Text`: a text Element of 160 by 32 showing `Text`                                                                                                                                                                                            |
| Button         | `Button`: an image Element of 160 by 48, color `[0.25, 0.45, 0.85, 1]`, with a Button component, and a child `Label`, a text Element stretched over it, showing `Button`                                                                      |
| Group          | `Group`: an invisible group Element of 200 by 200                                                                                                                                                                                             |
| Layout Group   | `Layout Group`: a group Element of 200 by 200 with a Layout Group component, `spacing` `[8, 8]`                                                                                                                                               |
| Scroll View    | `Scroll View`: an image Element of 200 by 150 with **Mask** on and a Scroll View component whose **Content** is its child `Content`, a group Element of 200 by 300 anchored at the top left with a vertical Layout Group (`spacing` `[0, 8]`) |

Everything but the two Screens has to be inside of one. When the parent (or an object it is inside of)
is not a Screen, the editor creates a `Screen` in the world there first and puts the template in it, in
the same undo step. For a HUD, create the **Overlay Screen** first and right-click it. A template made inside a Screen or inside any of its Elements is not wrapped. Text and
labels use the first TrueType font of the project (by path), or no font if there is none, in which
case nothing is drawn until **Font** is set in the Inspector. The sizes, colors and spacing above
are only starting values; edit them in the Inspector.

## Screen

`{ "type": "screen", "resolution": [320, 180], "priority": 0 }` creates a world-space
Screen. **Resolution** holds positive integers for width and height in local units.
**Priority** is an integer from 0 to 127. Higher values draw later. Use Transform scale
to size the interface and rotate the parent to face the camera. It does not automatically
follow the camera. Put Elements below the Screen on separate objects.

| Field        | Default      | Meaning                                                                                        | Values                   |
| ------------ | ------------ | ---------------------------------------------------------------------------------------------- | ------------------------ |
| `space`      | `"world"`    | Whether it is in the 3D scene or covers the window                                             | `"world"`, `"overlay"`   |
| `resolution` | `[320, 180]` | Its size in local units. For an overlay, the size of the window that it is made for            | integers of at least 1   |
| `scaleBlend` | `0.5`        | Only for an overlay: whether it grows with the width of the window (0), its height (1) or both | 0 to 1                   |
| `priority`   | `0`          | Higher values draw later, over lower ones of the same space                                    | an integer from 0 to 127 |

### Overlay

Set **Space** to **Overlay**, or create **UI ▸ Overlay Screen**, for UI that covers the window. All
Elements, Buttons, Layout Groups, Scroll Views, anchors and translations work as in the world, and a
prefab such as a button can be put into both kinds of Screen.

This is a HUD with a score at the top left and a jump button at the bottom right:

```json
[
  {
    "id": "hud",
    "name": "Hud",
    "parent": null,
    "components": [
      { "type": "transform", "scale": [0.01, 0.01, 0.01] },
      { "type": "screen", "space": "overlay", "resolution": [1280, 720] }
    ]
  },
  {
    "id": "score",
    "name": "Score",
    "parent": "hud",
    "components": [
      { "type": "transform", "position": [32, -24, 0] },
      {
        "type": "element",
        "kind": "text",
        "font": "fonts/Label.ttf",
        "text": "Score 0",
        "width": 300,
        "anchor": [0, 1, 0, 1],
        "pivot": [0, 1],
        "alignment": [0, 1]
      }
    ]
  },
  {
    "id": "jump",
    "name": "Jump",
    "parent": "hud",
    "components": [
      { "type": "transform", "position": [-40, 40, 0] },
      { "type": "element", "width": 160, "height": 160, "anchor": [1, 0, 1, 0], "pivot": [1, 0] },
      { "type": "button" }
    ]
  }
]
```

- **Anchor every Element** to the corner, edge or middle where it belongs. Windows have other shapes
  than the **Resolution**, and only the anchors keep an Element in its place then. Without them,
  everything is measured from the middle.
- **Size.** In a window of the size of **Resolution**, one local unit is one pixel of the canvas. In others, the UI
  grows and shrinks with the window. **Scale Blend** says with what: `0` only with its width, `1` only
  with its height, and `0.5` with both evenly. In the Inspector it is a slider in steps of 0.01, from **Width**
  on the left to **Height** on the right, with the number beside it. In a window of 2560 by 1440, everything of a 1280 by 720
  Screen is twice as large. Use `1` for a HUD of a game in landscape and `0` for one in portrait, so
  that nothing is cut off on that axis.
- **It covers the whole window** and is drawn once, after all cameras. It is not in the part of one camera
  with a [split screen](scene-format.md#camera), needs no camera, and gets no
  [post-processing](post-processing.md) and no tone mapping. All overlays are above all world UI, also
  above one with a higher **Priority**.
- **The Transform of the Screen has no meaning in the game**, nor that of its parents. Only what is
  not UI, such as a mesh in the Screen, is in the world and follows it.
- **It is flat**, so the Z of the `position` of what is in it does nothing: leave it at 0. What is lower in the
  Hierarchy is drawn on top, and all of a Screen with a higher **Priority** is above one with a lower. The
  Inspector greys out Z for the Screen and its Elements.
- **Input** is as for [Elements](#element) in the world. An overlay gets a click before the world UI behind
  it, and a click on empty space goes to the game. Nothing in it can be clicked while a script
  [locks the mouse](ui.md#looking-around-with-a-locked-mouse), so unlock it for a menu.
- **Show and hide it** with `entity.enabled` of the Screen or of an object in it, from a script on another
  object: scripts of an object that is off do not run.

The **UI** button above the Scene view shows all overlays flat, on top of each other and without the 3D scene.
Edit them in this [UI view](editor.md#ui-view), with the same [handles](#rect-gizmo) as a sign: the 3D view does
not show them. The button beside it shows them for [other aspect ratios and
resolutions](editor.md#preview-size-of-the-ui), such as a phone, without changing the Screen. A Screen that is changed from **World** to **Overlay** goes away there. The
[Game tab](editor.md#the-game-tab-without-a-game) shows it over the picture of the cameras as in the game,
with the size of that panel. While a game runs in the editor, only the Game tab shows overlays. The preview of a selected camera and the picture of the project never have
them.

To change what an overlay shows, a script on one of its objects sets the Element:

```js
import { Script } from 'playcanvas';

export class ScoreText extends Script {
  static scriptName = 'scoreText';

  initialize() {
    this.app.on('score', this.show, this);
    this.once('destroy', () => this.app.off('score', this.show, this));
  }

  show(score) {
    this.entity.element.text = `Score ${score}`;
  }
}
```

There is no joystick, text field, or way to go through buttons with the keyboard or a gamepad. An overlay
does not keep clear of the notch of a phone, so leave room at the edges. It is not shown only on phones by
itself: check `pc.platform.touch` in a script (`import { platform } from 'playcanvas'`).

A game made with an older Easel has files in `src/easel/` that do not know `space`, and would show the UI in
the world. Play shows it right anyway. **Build Game** offers to
[update the files](packages.md#what-a-package-needs), which `npm run dev` and `npm run build` need too.

### Speed of an overlay

An overlay draws its images, 9-patches and texts together, by itself and without a setting: usually the
whole HUD with one draw call. Colors, sizes, turned Elements and the order in which they cover each other
make no difference to that. While nothing changes, nothing is calculated again, and a health bar that
changes only sends its own corners to the graphics card. World UI is not drawn together: each of its images
and texts is a draw call.

These start another draw call:

- **A ninth texture.** One draw call has up to eight. Each image file, each atlas and each font is one, or
  more for a font with over about 200 letters in use, and Elements without an image need none. If a UI has
  more images, put them into [one atlas](assets.md#sprites-and-texture-atlases), which counts as one.
- **A seventeenth look of texts.** One draw call has up to 16 different settings of
  [outline and shadow](#outline-and-shadow). The color and the size of texts do not count.
- **A mask with an image**, such as a star: one draw call each for its start, its content and its end.
  A mask without an image, as in the **Scroll View** template, costs nothing, also with a
  [Corner Radius](#round-corners-border-and-gradient), and what is outside of it is not drawn at all. With
  opacity below 1, it hides all of its content and is as slow as one with an image.
- **A sprite with the mode 9-tiled**, a `material` that a script gives to an Element, and text with
  `enableMarkup`. The engine draws each of them by itself, at its place between the others.

[Round corners, borders and gradients](#round-corners-border-and-gradient) start none, need no image, and cost
nothing for Elements that do not have them. A round Element has about 35 small rectangles instead of one, and
with a border about 100, which no game notices until hundreds of them move at once.

**Draw calls** in the [frame rate of Play](projects.md#play-in-the-editor) shows the result. Large
transparent images cost time on phones even in one draw call, because each of their pixels is drawn again
over what is behind them. Turn off a menu that is not to be seen with `enabled` instead of putting an image
over it.

### Overlay and Vue

The [Vue interface](ui.md) is part of the page and always above the canvas, so above every overlay. Where it
has nothing, or only text without `data-ui`, clicks and touches go through to the overlay. A game can have
its HUD in Vue and its touch controls in an overlay. Do not put a Vue button over them, and turn the overlay
off while a Vue menu is open, for example with `hud.enabled = game.playing` in the `update` of a
script on another object.

|                    | Overlay                                                     | Vue                                                       |
| ------------------ | ----------------------------------------------------------- | --------------------------------------------------------- |
| Made with          | Objects in the editor, and prefabs                          | Files in `src/ui/`, with HTML and CSS                     |
| Good for           | HUDs, touch controls, simple menus                          | Forms, settings, long or styled text, CSS animations      |
| Changed by scripts | Directly, such as `entity.element.text`                     | Through the state in [`game.js`](ui.md#state-and-actions) |
| Sharpness          | That of the canvas, see [Max Pixel Ratio](game-settings.md) | That of the display                                       |

### Screen bounds

A Screen draws nothing itself, so the Scene view outlines its rectangle while it is in use. This is about
Screens in the world. The [UI view](editor.md#ui-view) always outlines overlays, and the squares of a selected
one only change the [size it is previewed in](editor.md#preview-size-of-the-ui), not its **Resolution**. The
rectangle is **Resolution** in the object's local units, centred on its position, turned and sized
by its Transform and those of its parents.

- With the Screen selected, the outline is blue. With the **Move** (`W`) or **Scale** (`R`) tool,
  and only that object selected, a white square is on each corner and in the middle of each edge.
  The arrows or scale handles of the tool stay, to move and scale the Screen.
- With an object inside a Screen selected (an Element or any other child, at any depth), the outline
  of that Screen is grey and has no squares: the Screen cannot be resized from there. Of nested
  Screens, only the nearest is outlined.
- Drag a square to change **Resolution**, in whole units, at least 1. The opposite side stays
  where it is; the Transform's position moves to keep it there. Elements stay where their anchors
  put them, and stretched ones follow the size. Each drag is one undo step, named **Resize**.
- The **Gizmos** switch hides the outline, and
  [**Transform Handles**](editor.md#gizmo-visibility) hides the squares.

For example, dragging the right edge of a default Screen with a scale of `[0.01, 0.01, 0.01]` one
world unit to the right gives:

```json
[
  { "type": "transform", "position": [0.5, 0, 0], "scale": [0.01, 0.01, 0.01] },
  { "type": "screen", "resolution": [420, 180] }
]
```

A click inside the outline does not select the Screen; select it in the Hierarchy.

## Element

**Kind** (`kind`) selects `image` (default), `text` or `group`. A group is an invisible
rectangle for positioning other Elements. Use the UI layer, which cameras include by
default. The following fields control all three kinds.

- **Width** and **Height** (`width`, `height`) default to 160 and 48. Both are nonnegative.
- **Anchor** (`anchor`) is left, bottom, right, top relative to the parent Element or
  Screen, default `[0.5, 0.5, 0.5, 0.5]`. **Pivot** (`pivot`) defaults to `[0.5, 0.5]`.
  Values range from 0 to 1 from bottom left. The Transform's position offsets the pivot
  from the anchor. Different anchors along an axis stretch that axis, replacing its size
  and offset with **Margin** (`margin`, default `[0, 0, 0, 0]`, same edge order in local
  units). The Transform's position does nothing on that axis. For example
  `"anchor": [0, 0, 1, 1], "margin": [4, 4, 4, 4]` fills the parent with a four-unit inset.
- **Use Input** (`useInput`, default `false`) enables Element input in Play. Enable
  **Element input** and the relevant devices in [Game Settings](game-settings.md).
  [Vue controls](ui.md#input) above the canvas consume their own clicks. On the canvas,
  interactive Elements get presses, releases, touches and wheel events before gameplay
  devices. The events still bubble through parent Elements. A mouse press that began
  in the game can finish over an Element. Use PlayCanvas input devices for gameplay,
  since DOM capture handlers run before this routing.
- **Color** (`color`, images and text) defaults to `[1, 1, 1, 1]` for white. The four
  channels are red, green, blue and opacity from 0 to 1.

### Anchor presets

The **Anchor Preset** row in the Inspector, above **Anchor**, is a grid of 16 buttons that place
an Element in its parent Element or Screen in one click. The four columns are left, center, right
and stretch width; the four rows are top, middle, bottom and stretch height. Hover a button to see
its name, such as **Top Left**, **Top, Stretch Width** (the whole width at the top), **Left,
Stretch Height** or **Stretch All** (fill the parent).

A click writes these values, and is one undo step, named **Anchor Preset**:

| Axis choice      | Anchor on that axis (low, high) | Pivot on that axis |
| ---------------- | ------------------------------- | ------------------ |
| Left or bottom   | 0, 0                            | 0                  |
| Center or middle | 0.5, 0.5                        | 0.5                |
| Right or top     | 1, 1                            | 1                  |
| Stretch          | 0, 1                            | 0.5                |

It also sets **Margin** to `[0, 0, 0, 0]` and the Transform's position X and Y to 0 (Z is kept), so
the Element sits flush against the chosen corner or edge. **Width** and **Height** are not changed;
a stretched axis ignores its size. Change the position or margin afterwards to add an inset. The
buttons whose anchor matches the current one are outlined. With several Elements selected, a click
applies to all of them.

**`Ctrl`+click** a button (`Cmd` on a Mac) to move only the anchor and leave the Element where it is on
the screen. The Transform's position or, on a stretched axis, **Margin** changes to make up for it.
**Pivot** stays, and an axis that is no longer stretched gets the **Width** or **Height** it has at that
moment. That is one undo step, named **Move Anchor**. It suits an Element that is already in its place and
only needs the right anchor, such as a button at the bottom right that is still anchored to the middle. The
[arrows in the Scene view](#anchor-arrows) do the same. In a Layout Group, and outside of a Screen, only
**Anchor** changes.

There is no preset field in files; write the values yourself:

```json
[
  { "type": "transform", "position": [0, 0, 0] },
  { "type": "element", "anchor": [0, 1, 1, 1], "pivot": [0.5, 1], "height": 48 }
]
```

This is **Top, Stretch Width**: a bar 48 units high across the top of the parent. **Top Left** is
`"anchor": [0, 1, 0, 1], "pivot": [0, 1]`, and **Stretch All** is `"anchor": [0, 0, 1, 1]`.

### Rect gizmo

Select exactly one object with an Element and choose the **Move** (`W`) or **Scale** (`R`) tool.
Instead of arrows or scale handles, the Scene view draws the Element's rectangle in blue, a white
square on each corner and in the middle of each edge, and a ring on the **Pivot**. With several
objects selected, or the **Rotate** tool, the usual gizmo shows.
[**Transform Handles**](editor.md#gizmo-visibility) in the **Gizmos** menu hides it with the other
handles.

- Drag a corner square to resize both axes, an edge square to resize one. The opposite corner or
  edge stays where it is, whatever the pivot; the Transform's position moves to keep it there.
  The size stops at 0.
- Drag inside the rectangle to move the Element in its own plane. A click inside that does not
  move selects what is under the pointer [as any click does](editor.md#clicking-ui), such as a
  child Element, and keeps the Element selected if nothing is there.
- On a stretched axis (different anchors, see above) a drag changes **Margin** instead of the size
  and position: the left edge changes the first value, the right edge the third, bottom the
  second and top the fourth. Moving changes both margins of the axis.
- While [snapping](editor.md#snapping) is on, or `Ctrl` is held, the drag goes in whole local
  units of the Element, whatever the snap mode is.
- Each drag is one undo step, named **Resize** or **Move**. The pointer shows a resize cursor
  that follows the direction of each square in the view.

A drag writes the same fields as the Inspector. For example, dragging the right edge of the
default Element 40 units to the right gives:

```json
[
  { "type": "transform", "position": [20, 0, 0] },
  { "type": "element", "width": 200 }
]
```

The rect gizmo does not keep the aspect ratio, resize from the middle or change the pivot; edit that in
the Inspector, or use an [anchor preset](#anchor-presets). Children of a
Layout Group can be resized, but the layout places them again.

### Anchor arrows

With the rect gizmo, four small white arrows point at the **Anchor** of the selected Element, one for each
of its corners. They are all around one point if the Element is not stretched, and at the ends of a line
or at the corners of a rectangle if it is. Dragging them moves the anchor and leaves the Element where it is:
the Transform's position, **Margin**, **Width** and **Height** change as with `Ctrl`+click on an
[anchor preset](#anchor-presets).

- Drag the **dot** where arrows meet to move those together. Without stretching, that is the whole anchor.
- Drag one **arrow** to move only its corner of the anchor. That pulls the anchor apart, so the Element
  stretches with its parent from then on. Drag it back to the others to join them again.
- The anchor stays inside of the parent Element or Screen, whose outline is dashed during a drag. It jumps
  to the edges and the middle of the parent and of the Element itself, to the other arrows, and otherwise
  goes in steps of 0.001. While [snapping](editor.md#snapping) is on, or `Ctrl` is held, it goes in steps of
  0.05 instead.
- Each drag is one undo step, named **Move Anchor**.

An Element in a Layout Group has no arrows, as its anchor does nothing. A white square of the rect gizmo is
above a dot in the same place, so use `Ctrl`+click on a preset if the anchor is exactly at a corner of the
Element.

For example, this Element has its middle 40 units from the right and the bottom of a Screen of 1280 by 720.
Moving its anchor from the middle to the bottom right changes only these fields:

```json
[
  { "type": "transform", "position": [600, -320, 0] },
  { "type": "element", "width": 60, "height": 60 }
]
```

```json
[
  { "type": "transform", "position": [-40, 40, 0] },
  { "type": "element", "width": 60, "height": 60, "anchor": [1, 0, 1, 0] }
]
```

### Image

Choose or drop a texture or [sprite](assets.md#sprites-and-texture-atlases) in **Image**
(`image`, path below `public/` or `null` for a solid color). For a sprite, choose the frame in
**Sprite Frame** (`spriteFrame`, default 0): its index, a nonnegative integer, or its name.
An image that is packed in an atlas is
[taken from there](assets.md#using-single-pieces-of-an-atlas) when it is chosen in the editor.
Oversized indices use the last frame, and a name that the sprite does not have the first one. A
sliced sprite uses its atlas borders when stretched. **Mask** (`mask`, default `false`) uses the
image to clip descendant Elements. The mask itself is not drawn. Without an image it cuts off what is
outside of its rectangle, and with one, what is where the image is not fully opaque.

```json
{ "type": "element", "image": "ui/buttons.sprite.json", "spriteFrame": 1, "width": 220 }
```

```json
{ "type": "element", "image": "ui/Atlas.sprite.json", "spriteFrame": "coin", "width": 32 }
```

### Round corners, border and gradient

Panels, buttons, bars and frames need no picture: an image Element can have round corners, a border and a
gradient of two colors, which are sharp at any size. A text can have the gradient. They look the same in the
world and over the window.

| Field         | JSON            | Default        | Meaning                                                                                                                                                  |
| ------------- | --------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corner Radius | `cornerRadius`  | `[0, 0, 0, 0]` | Images only. The radius of the top left, top right, bottom right and bottom left corner, in the units of the Element, at least 0. Always four in a file. |
| Border Width  | `borderWidth`   | `0`            | Images only. It goes inward from the edge, so the Element does not get larger. 0 is no border.                                                           |
| Border Color  | `borderColor`   | `[0, 0, 0, 1]` | Red, green, blue and opacity from 0 to 1. Only shown with a border.                                                                                      |
| Gradient      | `gradient`      | `"none"`       | `"none"`, `"vertical"` (**Top to Bottom**) or `"horizontal"` (**Left to Right**), from `color` to `gradientColor`.                                       |
| Colors        | `gradientColor` | `[0, 0, 0, 1]` | The color at the bottom or the right, with its opacity. **Colors** is for it and for `color`, see below.                                                 |

**Gradient** is right below **Color** in the Inspector. With a gradient, **Colors** takes the place of
**Color**. Its swatch shows the whole gradient, and the picker that it opens is for both colors: choose
**Top** or **Bottom** (**Left** or **Right**) in it, or click that end of the gradient, then pick the color
and its opacity. `color` is the one at the top or the left.

In the Inspector, **Corner Radius** sets all four corners to one number, and shows "—" if they differ.
**Each Corner** below it has the four numbers. Corners that need more room than there is get smaller together,
so a radius of 999 always makes a pill, and a circle if the Element is a square.

A button with a pill shape, for example:

```json
{
  "type": "element",
  "width": 200,
  "height": 56,
  "color": [1, 0.85, 0.3, 1],
  "gradient": "vertical",
  "gradientColor": [0.95, 0.45, 0.1, 1],
  "cornerRadius": [999, 999, 999, 999],
  "borderWidth": 3,
  "borderColor": [1, 1, 1, 1]
}
```

- **Only a frame**: a border on an Element whose **Color** has an opacity of 0. **Glass**: a low opacity, such
  as 0.2, with a brighter border. **Fade out**: the same color with an opacity of 0 as the gradient color.
- An **Image** gets the round corners too, for example a portrait in a circle, and is multiplied with the
  gradient like with **Color**. The border is on top of it.
- On a **Mask**, only **Corner Radius** counts: what is in it is cut off along the round corners, without an
  image and without draw calls. The other fields are hidden. For a border around it, put an image Element with
  the border on top.
- A sprite with the mode **9-sliced** or **9-tiled** ignores all of these fields, and so does an Element with a
  `material` from a script. The fields are hidden for such a sprite.
- For a **text**, **Top to Bottom** gives each line the whole gradient, from the top of its capitals to the
  bottom of letters such as "g". **Left to Right** goes over the whole text. The outline and the shadow keep
  their own colors.
- **Color** and its opacity still work as before: a [Button](#button) that tints the Element, or a script that
  sets `element.opacity`, darkens and fades the border and the gradient with it.
- Clicks and touches count in the whole rectangle, also just outside of a round corner.
- In the world, the edges are as smooth as those of meshes, so keep `antialias` on in the
  [Game Settings](game-settings.md).

Scripts change them on the Element. For all corners, one number is enough:

```js
import { Color } from 'playcanvas';

const { element } = this.entity;
element.cornerRadius = 12; // or [12, 12, 0, 0]
element.borderWidth = 2;
element.borderColor = new Color(1, 1, 1, 0.8); // to change it, set it again
element.gradient = 'horizontal';
element.gradientColor = new Color(0, 0.4, 1);
```

Not possible: more than two colors, other directions or round gradients, a soft shadow or glow of a panel, and
different borders on each side. Use an image for those. A game made with an older Easel ignores these fields
until its files in `src/easel/` are [updated](packages.md#what-a-package-needs), which **Build Game** offers.

### Text

Choose a [TrueType font](assets.md#fonts) in **Font** (`font`, path below `public/`,
default `null`). Text needs a font to render. **Text** (`text`) defaults to `"Text"`.
A nonempty **Translation Key** (`key`, default `""`) replaces it with the same
[localized message](ui.md#translations) as Vue. The Scene view shows the key. Play
and browser builds follow `app.i18n.locale`. Missing translations use the key after fallback.

**Font Size** (`fontSize`, 24) and **Line Height** (`lineHeight`, 28) have a minimum
of 1. **Wrap Lines** (`wrapLines`) defaults to true. **Alignment** (`alignment`) is
horizontal and vertical from 0 to 1, default `[0.5, 0.5]` for centered text. **Letter Spacing**
(`letterSpacing`, 0, from -0.5 to 2) is added between letters: 0.1 is a tenth of the font size. What all texts
with a font share, such as its weight, line spacing and kerning, is in the
[font settings](assets.md#font-settings).

#### Auto Size

**Auto Size** (`autoSize`, false) makes a text smaller until it fits into its Element, for translations,
player names and phones. **Font Size** is then the size with enough room, and the largest one.

- **Min Font Size** (`minFontSize`, 8, at least 1): it does not get smaller than that, and goes on beyond the
  Element if it still does not fit. Only there with Auto Size.
- **Max Lines** (`maxLines`, 0): the most lines that it can have, which makes it smaller instead of using
  another line. 0 is as many as fit. Only there with Auto Size and Wrap Lines. Without Auto Size there is no
  limit.

The line height shrinks along with the letters. The Element needs a size: its **Width** and **Height**, or
anchors that stretch it.

```json
{
  "type": "element",
  "kind": "text",
  "font": "fonts/Label.ttf",
  "key": "menu.play",
  "width": 180,
  "height": 50,
  "fontSize": 36,
  "autoSize": true,
  "minFontSize": 14,
  "wrapLines": false
}
```

In a script, `element.maxFontSize` is the largest size, and `element.fontSize` the one that fits now. A text is
arranged several times to find it, whenever it changes. That is little for a label or a score, but do not use
it for a long text that changes in every frame.

#### Outline and shadow

Both keep text readable over a bright or busy game, and cost no draw call and next to no time. They work the
same in the world and over the window.

| Field               | JSON               | Default        | Meaning                                                                                               |
| ------------------- | ------------------ | -------------- | ----------------------------------------------------------------------------------------------------- |
| Outline Color       | `outlineColor`     | `[0, 0, 0, 1]` | Red, green, blue and opacity from 0 to 1.                                                             |
| Outline Thickness   | `outlineThickness` | `0`            | From 0 for none to 1, which is a tenth of the font size. It goes outward from the letters.            |
| Shadow Color        | `shadowColor`      | `[0, 0, 0, 1]` | Like the outline.                                                                                     |
| Shadow Offset (X Y) | `shadowOffset`     | `[0, 0]`       | To the right and up, from -1 to 1, which is 8% of the font size. `[0, 0]` is none, unless it is soft. |
| Shadow Softness     | `shadowSoftness`   | `0`            | From 0 for a sharp edge to 1, which fades over 16% of the font size on both sides of the edge.        |

```json
{
  "type": "element",
  "kind": "text",
  "font": "fonts/Label.ttf",
  "text": "Level 3",
  "fontSize": 48,
  "lineHeight": 52,
  "outlineThickness": 0.3,
  "shadowOffset": [0.4, -0.4],
  "shadowSoftness": 0.5,
  "shadowColor": [0, 0, 0, 0.6]
}
```

The shadow is as thick as the outline. Its strength is its opacity, `shadowColor[3]`. `color[3]`, the opacity
of the text, fades both with it.

For a glow around the letters, set a **Shadow Softness** with a **Shadow Offset** of `[0, 0]` and a bright
**Shadow Color**. The outline makes it wider.

A soft shadow is behind all letters of its text. A sharp one, and an outline, can cover a part of the letter
before it, most of all if they are thick or go to the left. Then a little softness, or more **Letter Spacing**,
helps. A soft shadow costs no draw call either, but its text is drawn twice, and the letters of its font take
almost twice the [room in their texture](assets.md#font-settings). A font without any soft shadow has none of that.

Scripts change them on the Element:

```js
import { Color, Vec2 } from 'playcanvas';

const { element } = this.entity;
element.outlineColor = new Color(0.8, 0, 0, 1);
element.outlineThickness = 0.5;
element.shadowOffset = new Vec2(0.4, -0.4);
element.shadowSoftness = 0.5;
element.opacity = 0.5; // the text with its outline and shadow
```

A text can have a [gradient](#round-corners-border-and-gradient) too. Bold, italic and differently
colored words within a text are not possible yet. For bold texts, use another `.ttf` or the **Weight** of the
[font settings](assets.md#font-settings), and another `.ttf` for italic. A game made with an older Easel ignores these fields, Auto Size, Letter Spacing and font
settings, and draws large text blurred, until its files in `src/easel/` are
[updated](packages.md#what-a-package-needs), which **Build Game** offers if a text has one of them.

## Button

On an object with an Element, choose **Add Component ▸ UI ▸ Button**. Use an image
for the background and a child text Element for the label. An enabled Button turns
on its Element's **Use Input** in the game. Keep decorative labels' input off.
Test interaction in Play. Click **Image Entity** to choose a different object to tint
or drop it from the Hierarchy. **None** uses the button itself.

These are the defaults. **Active** controls whether the button responds to clicks.
**Hit Padding** adds nonnegative local units on the left, bottom, right and top.
The three tints are RGBA values from 0 to 1. **Fade Duration** is in milliseconds,
zero for immediate changes. `imageEntity` stores the object ID or `null`.

```json
{
  "type": "button",
  "active": true,
  "imageEntity": null,
  "hitPadding": [0, 0, 0, 0],
  "hoverTint": [0.75, 0.75, 0.75, 1],
  "pressedTint": [0.5, 0.5, 0.5, 1],
  "inactiveTint": [0.25, 0.25, 0.25, 1],
  "fadeDuration": 0
}
```

In a script under `src/scripts/`, listen to the native button's `click` event during
`initialize()`. For example, use the [same game action](ui.md#state-and-actions) as Vue.

```js
import { startGame } from '../ui/game.js';

// Inside initialize() on the button object
this.entity.button.on('click', startGame);
this.once('destroy', () => this.entity.button?.off('click', startGame));
```

## Layout Group

Choose **Add Component ▸ UI ▸ Layout Group** on an Element to arrange its enabled direct
child Elements. The Scene view previews layout without saving the computed child positions.
The component controls the children's anchors and positions. Give each child a size.
Scripts can access `entity.layoutgroup`.

```json
{
  "type": "layout-group",
  "orientation": "horizontal",
  "reverseX": false,
  "reverseY": true,
  "alignment": [0, 1],
  "padding": [0, 0, 0, 0],
  "spacing": [0, 0],
  "widthFitting": "none",
  "heightFitting": "none",
  "wrap": false
}
```

- **Orientation** is `horizontal` (default) or `vertical`. **Reverse X** and **Reverse Y**
  change the direction on each axis. The defaults run left to right and top to bottom.
- **Alignment** ranges from 0 to 1 per axis, default top left. **Padding** is left,
  bottom, right, top. **Spacing** is horizontal and vertical. Both default to zero in local units.
- **Width Fitting** and **Height Fitting** accept `none` (default), `stretch`, `shrink`
  or `both` to fit children to the space available. **Wrap** starts a new row or column
  when the next child would overflow. It defaults to off.

## Scroll View

1. Below a Screen, create an Image Element and enable **Mask** to clip its children.
   Add **UI ▸ Scroll View** on the same object. Leave **Viewport** at **None** to use
   this Element, or choose a separate child mask by clicking or dragging from the Hierarchy.
2. Under the mask, create a Group Element. Set its **Anchor** to `[0, 1, 0, 1]` and
   **Pivot** to `[0, 1]`. Make its height larger than the mask for vertical scrolling.
   Assign this object to **Content**. Put list items under it and add a vertical Layout
   Group to Content. The Scroll View positions Content when the game runs.
3. In Play, point at the list and scroll or drag. An enabled Scroll View enables input
   on its Element and the Content Element. Scripts can set `entity.scrollview.scroll`
   to a PlayCanvas `Vec2`. In clamp mode each axis ranges from 0 (start) to 1 (end).

For example these components on the mask use a child with ID `list`. Both references
are object IDs or `null`. **Content** defaults to **None**, which leaves nothing to move.
Prefab copies resolve these references within their own hierarchy.

```json
[
  { "type": "element", "mask": true, "height": 64 },
  {
    "type": "scroll-view",
    "viewport": null,
    "content": "list",
    "horizontal": false,
    "vertical": true,
    "scrollMode": "clamp",
    "bounceAmount": 0.1,
    "friction": 0.05,
    "dragThreshold": 10,
    "useMouseWheel": true,
    "mouseWheelSensitivity": [1, 1]
  }
]
```

The other values show the defaults. **Scroll Mode** accepts `clamp`, `bounce` or
`infinite`. **Bounce Amount** appears in bounce mode. It and **Drag Threshold**
(local units before a drag suppresses child input) must be nonnegative. **Friction**
ranges from 0 to 1, higher to stop faster. **Use Mouse Wheel** reveals the two
axis multipliers in **Mouse Wheel Sensitivity**. No scrollbar objects are generated.
