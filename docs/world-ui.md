# World UI

Use native PlayCanvas UI for a health bar on an enemy, a sign or a menu in the 3D scene.
The camera sees it from the front (local +Z), at the size and angle set by the Transform.
For a browser overlay, see [Vue UI](ui.md).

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

## Screen

`{ "type": "screen", "resolution": [320, 180], "priority": 0 }` creates a world-space
Screen. **Resolution** holds positive integers for width and height in local units.
**Priority** is an integer from 0 to 127. Higher values draw later. Use Transform scale
to size the interface and rotate the parent to face the camera. It does not automatically
follow the camera. Put Elements below the Screen on separate objects.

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
  units). For example `"anchor": [0, 0, 1, 1], "margin": [4, 4, 4, 4]` fills the parent
  with a four-unit inset.
- **Use Input** (`useInput`, default `false`) enables Element input in Play. Enable
  **Element input** and the relevant devices in [Game Settings](game-settings.md).
  [Vue controls](ui.md#input) above the canvas consume their own clicks.
- **Color** (`color`, images and text) defaults to `[1, 1, 1, 1]` for white. The four
  channels are red, green, blue and opacity from 0 to 1.

### Image

Choose or drop a texture or [sprite](assets.md#sprites-and-texture-atlases) in **Image**
(`image`, path below `public/` or `null` for a solid color). **Sprite Frame** (`spriteFrame`)
is a nonnegative integer starting at 0. Oversized indices use the last frame. A sliced
sprite uses its atlas borders when stretched. **Mask** (`mask`, default `false`) uses the
image to clip descendant Elements.

```json
{ "type": "element", "image": "ui/buttons.sprite.json", "spriteFrame": 1, "width": 220 }
```

### Text

Choose a [TrueType font](assets.md#fonts) in **Font** (`font`, path below `public/`,
default `null`). Text needs a font to render. **Text** (`text`) defaults to `"Text"`.
A nonempty **Translation Key** (`key`, default `""`) replaces it with the same
[localized message](ui.md#translations) as Vue. The Scene view shows the key. Play
and browser builds follow `app.i18n.locale`. Missing translations use the key after fallback.

**Font Size** (`fontSize`, 24) and **Line Height** (`lineHeight`, 28) have a minimum
of 1. **Wrap Lines** (`wrapLines`) defaults to true. **Alignment** (`alignment`) is
horizontal and vertical from 0 to 1, default `[0.5, 0.5]` for centered text.
