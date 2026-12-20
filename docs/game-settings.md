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

## Scripts

On **Scripts**, use ↑ and ↓ to choose the load order. Type an HTTP(S) address or a project
path like `public/vendor/math.js` in **External script URL**, click **Add** and move it into
place. **Remove** forgets an added entry. Only add code you trust. **Import map** takes the JSON
object inside `imports`. For example, add these fields to `public/game-settings.json`.

```json
{
  "scriptOrder": [
    "https://example.org/lib.js",
    "public/scripts/globals.js",
    "src/scripts/start.ts"
  ],
  "importMap": { "imports": { "math": "/lib/math.mjs", "extras/": "https://example.org/extras/" } }
}
```

- Defaults are `[]` and `{"imports":{}}`. The game runs each entry once, waits for it, then
  loads unlisted files in project path order. Imports within a module still run before that
  module. A broken entry is reported to the console and the next one runs.
- Automatic entries include helpers with no Script class in `src/scripts/` (Vite modules
  ending in js, mjs, cjs, ts, mts, cts, jsx or tsx, excluding declarations) and
  `public/scripts/` (js and mjs). Use `globalThis.score = 0` to share state. Public and
  external scripts ending in `.mjs` are modules. Others are classic scripts with access to
  `window.pc` and `pc.app`. Play also includes script components found elsewhere in the project.
- Use `import { sum } from 'math'` to load `public/lib/math.mjs` in this example. Map names
  to root-relative URLs or HTTP(S) URLs. Prefix keys and targets both end in `/`.
  `playcanvas` is reserved for the running engine. Only the global imports table is supported.
  The template's `vite.config.js` handles imports in source modules and lists public scripts
  for the game. Keep this configuration when customizing Vite.
