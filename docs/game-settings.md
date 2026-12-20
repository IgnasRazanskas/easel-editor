# Game settings

Use **Game Settings** at the right of the editor toolbar. **Save** writes
`public/game-settings.json` for the whole project. **Cancel** or Escape discards the draft.
The file is versioned with the game and hidden in Assets. Launch Play again to use changes.
New projects also read it from `src/easel/startup.js` in the browser. Easel leaves existing
project code alone. To adopt these settings outside Play, port the startup code and supporting
files from a new project. The editor's own start scene stays in `.easel/project.json`.

## Display & Input

A missing file or omitted fields use these defaults.

```json
{
  "width": 1280,
  "height": 720,
  "resolution": "auto",
  "fillMode": "fill-window",
  "antialias": true,
  "maxPixelRatio": 2,
  "graphics": "webgl2",
  "input": {
    "keyboard": true,
    "mouse": true,
    "touch": true,
    "gamepads": true,
    "elementInput": true
  }
}
```

- **Width** and **Height** are integers from 1 to 16384. **Resolution** `auto` renders at
  the displayed canvas size. `fixed` uses width and height independently of window size.
  Both multiply the drawing dimensions by the device pixel ratio capped at **Max pixel ratio**
  (0.1–8). Use 1 for one render pixel per logical pixel on high-density screens. Hardware
  limits still apply.
- **Fill mode** `fill-window` stretches to the window, `keep-aspect` fits the requested aspect
  ratio inside it and `none` keeps the supplied CSS size. The canvas is centered.
- **Anti-aliasing** requests multisampling when creating the graphics device.
  **Graphics** selects `webgl2` or `webgpu`. PlayCanvas falls back to WebGL2 if WebGPU fails.
- Clear individual checkboxes to omit devices from the PlayCanvas Application. Touch also
  requires device support. Element input routes events to PlayCanvas UI elements and respects
  the mouse and touch switches.
