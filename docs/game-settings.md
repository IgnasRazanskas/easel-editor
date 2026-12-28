# Game settings

Use **Game Settings** at the right of the editor toolbar. It writes
`public/game-settings.json` for the whole project.
The file is versioned with the game and hidden in Assets. Launch Play again to use changes.
New projects also read it from `src/easel/startup.js` in the browser. Easel leaves existing
project code alone. To adopt these settings outside Play, port the startup code and supporting
files from a new project. The editor's own start scene stays in `.easel/project.json`.

## Saving

Each tab (**Display & Input**, **Physics**, **Scripts**, **Loading**, **Render Layers**, **Batch
Groups** and **App Icon**) is saved on its own.

- A setting that differs from what is saved has its name in bold with a `*` after it, such as
  **Width\***. Changing it back removes the mark. A removed script, group, layer or batch group
  is listed below its list as **Removed: …\***. A collapsed script group is marked when
  something in it changed.
- The button at the bottom says how much it saves, such as **Save 3 changes**, and is disabled
  as **Save** without changes. It writes the settings of the shown tab and leaves the dialog
  open. Enter in a field does the same.
- Each changed field, checkbox, added or removed item, rename and move counts as one change.
  Moving one row past several others is one change. A changed import map is one change.
  **Ungroup** is one change, not one for each script.
- Switching to another tab, the **X** or Escape with unsaved changes asks what to do with them:
  **Save 3 changes**, **Discard**, or **Keep editing** to stay. Without changes there is no
  question.
- An invalid value, such as a width of 0, is pointed out and nothing is saved until it is
  fixed.
- Saving is not part of undo (`Ctrl+Z`). Closing the editor window with the dialog open drops
  unsaved changes without asking.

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
  the mouse and touch switches. Interactive [world Elements](world-ui.md#element) handle
  presses, touch and wheel events before the game's mouse and touch devices.
  [Vue controls](ui.md#input) take browser input independently
  of these switches. Keep decorative overlays transparent to clicks so the game still receives them.

## Physics

**Tick rate** is how many steps [physics](physics.md#tick-rate) takes in a second: **60 steps per second** or
**30 steps per second**. In the file it is `tickRate`:

```json
{ "tickRate": 60 }
```

- The default is `60`. Only `60` and `30` work, as numbers. Anything else counts as 60.
- With the package Multiplayer, the rules, prediction and the server have the same rate, as the server reads
  this file too. How often the server sends is another setting, `sendRate` in `server/server.json`.
- Both look equally smooth. 30 is less work for computers and servers, but fast objects pass through thin walls
  more easily: see [Tick rate](physics.md#tick-rate) for what else changes.

## Scripts

On **Scripts**, scripts load from top to bottom. Drag a row by any part of it and drop it on
the upper or lower half of another row to put it above or below; a line shows where it goes.
↑ and ↓ move a row one step within the list or within its group. Type an HTTP(S) address or a
project path like `public/vendor/math.js` in **External script URL**, click **Add** and move it
into place. **Remove** forgets an added entry. Only add code you trust. **Import map** takes the
JSON object inside `imports`. For example, add these fields to `public/game-settings.json`.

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

### Script groups

Groups keep a long list short. Type a name in **Group name** and click **Add Group**; the new
group appears expanded at the top. A group shows as one row with its name, its number of
scripts, ↑, ↓, **Rename** and **Ungroup**. Click the name to expand or collapse it. Every group
starts collapsed when Game Settings opens.

- Drag a script onto the middle of a group's row to add it at the end of the group, also while
  it is collapsed. In an expanded group, drop it between the rows to choose its place. Drag it
  onto a row outside the group to take it out.
- Drag a group's row to move the whole group with its scripts. Groups cannot contain groups.
- **Rename** edits the name in place; Enter accepts it and Escape keeps the old one.
  **Ungroup** removes the group and leaves its scripts where they are.

Groups are saved as `scriptGroups` next to `scriptOrder`. They only organize the list and do
not change how the game loads. `scriptOrder` alone is the load order.

```json
{
  "scriptOrder": ["public/scripts/globals.js", "src/scripts/start.ts", "src/scripts/enemy.ts"],
  "scriptGroups": [
    { "name": "Setup", "scripts": ["public/scripts/globals.js", "src/scripts/start.ts"] },
    { "name": "Later", "scripts": [], "before": "src/scripts/enemy.ts" }
  ]
}
```

- The default is `[]`. Names are trimmed, non-empty, unique and case sensitive. A script
  belongs to one group at most. A later duplicate name or membership is ignored.
- List a group's scripts in `scriptOrder`, next to each other. If they are apart there, the
  editor shows them together where the first one is, and writes that order the next time the
  script list is changed and saved.
- A group is where its first script is. An empty group is in front of the script named in
  `before`, or at the end without one.
- Moving or deleting scripts in Project updates `scriptGroups` too.

## Loading

Select one or more recognized assets in Project and check **Preload** in the Inspector.
`Ctrl+S` then [saves it](editor.md#saving-files). Or use **Game Settings ▸ Loading**, filter the assets, check files
and save the tab. Scenes, code, folders and built-in meshes have no checkbox.

```json
{
  "preload": ["menu/theme.ogg", "items.json"],
  "loadingScreen": {
    "title": "Loading…",
    "image": "menu/logo.png",
    "background": "#111214",
    "accent": "#3b82f6"
  }
}
```

The tab starts with a note that new projects draw the loading screen in
`src/ui/screens/Loading.vue`, followed by **Title**, **Image**, **Background**, **Progress
color** and the **Preload** list. **Image** is chosen in the **Choose loading image** window,
which works like the one of the [App Icon](#app-icon).

All paths are relative to `public/`. The preload list defaults to empty. The **Image**
defaults to `""` (None). Choose a PNG, JPEG, WebP or AVIF logo. **Title**, **Background**
and **Progress color** (`accent`) default to the example values. Colors are six-digit hex.

The loading screen covers the game during startup. In projects made by New Project, the Vue
component `src/ui/screens/Loading.vue` draws it with these values
([Loading screen](ui.md#loading-screen)). Without one, Easel draws its own
([below](#loading-events)). The percentage counts one step per
marked file, one per script and one for the scene. The shared asset loader reads texture
settings and tags, then loads all marked assets in parallel before executing project scripts
or starting the app. A helper can immediately read `pc.app.assets.find('items.json').resource`.
A failed preload stops startup with an error. Fix the file or clear its flag.
Moves and deletions in Project update these paths, the script order and the script groups.
Check import URLs and code yourself after moving files.

### Loading events

`start` in `src/easel/startup.js` reports its progress with events on the PlayCanvas
Application. So does a package that takes a running game to [another scene](ui.md#a-new-scene). Listen to them before `start` runs, as `mountUi(app)` of the
[Vue interface](ui.md#loading-screen) does.

| Event              | Arguments          | When                                                                                                                                                  |
| ------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loading:start`    | `status`, `screen` | Before the first file loads. `screen` is a copy of `loadingScreen` above                                                                              |
| `loading:progress` | `status`           | When a stage begins, and after each marked file, each script and the scene                                                                            |
| `loading:end`      | `error`            | After `app.start()` with `undefined`, or with the error that stops startup. For another scene, when its scripts have started, always with `undefined` |

`status` is a new object each time:

| Field      | Value                                                                                                                                                          |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage`    | `"assets"` (physics and marked files), `"scripts"` or `"scene"`                                                                                                |
| `progress` | `done / total`, from `0` to `1`                                                                                                                                |
| `done`     | Steps finished                                                                                                                                                 |
| `total`    | One step per marked file, one per script and one for the scene. For another scene, one per file it needs, which grows as they are found, and one for the scene |
| `file`     | The marked file (below `public/`) or script (`src/scripts/rotate.mjs`) that finished last, or `""`                                                             |
| `scene`    | The scene that a running game goes to, below `public/`, or `""` while the game starts                                                                          |

Marked files load in parallel, so `file` follows the order in which they finish. A script that
fails to load still counts as a step. `loading:end` with an error comes before `start` rethrows
it. Scripts load during startup, so a helper script only sees the events after its own step.

```js
app.on('loading:progress', ({ stage, progress }) => {
  console.log(stage, Math.round(progress * 100) + '%');
});
```

When nothing listens to `loading:start` or `loading:progress` as loading begins, Easel draws a
simple screen: the image, then the title and the percentage (`Loading… 40%`) above a bar, on
the background color. It is a `<div id="loading-screen">` and is removed at `loading:end`.

## Render Layers

Use **Render Layers** to add names, move layers with ↑ and ↓ and choose a transparent sort
mode per layer. For example, put this in `public/game-settings.json` to draw distant scenery
before World and particles afterward.

```json
{
  "layers": [
    { "name": "Scenery", "transparentSort": "none" },
    { "name": "World", "transparentSort": "back-to-front" },
    { "name": "Effects", "transparentSort": "back-to-front" }
  ]
}
```

- The default is just World. World is required and is inserted first if absent. Names are
  trimmed, non-empty, unique and case sensitive. Depth, Skybox, Immediate and UI are reserved
  PlayCanvas passes. Cameras keep those passes automatically.
- Each layer draws its opaque pass then its transparent pass. World keeps Depth and Skybox
  between them. Depth testing still applies across layers. Transparent sort can be
  `back-to-front` (default), `front-to-back`, `manual` (set `meshInstance.drawOrder` in code)
  or `none`.
- Check [Layers](scene-format.md#components) on each Camera, Light, Mesh Renderer, GSplat
  and Particle System.
  A mesh draws once in each matching camera layer. Removing a layer leaves its assignments
  marked **(missing)**. Recreate it by name or uncheck it. The editor camera
  stays independent so you can select objects on any game layer.

## Batch Groups

For what never moves, tick [Static](scene-format.md#static-objects) on the objects instead: it merges their
meshes without a group. Use a Batch Group for things that move together (**Dynamic**), or to merge what Static
leaves out, such as many copies of a detailed mesh. A mesh with a Batch Group is merged with that group
only, also if it is static.

In **Batch Groups**, enter a unique name, click **Add** and save. On each Mesh Renderer choose
the same **Batch Group**. For example, put this in `public/game-settings.json` and use
`"batchGroup": "Trees"` on the meshes.

```json
{
  "batchGroups": [
    { "name": "Trees", "dynamic": false, "maxAabbSize": 100 },
    { "name": "Moving platforms", "dynamic": true, "maxAabbSize": 30 }
  ]
}
```

- The default list is empty. Names are trimmed, non-empty and case sensitive. **Remove**
  leaves affected components marked Missing. They draw individually until reassigned.
- **Dynamic** defaults to off. A static batch bakes transforms, so keep its objects still.
  Enable Dynamic for moving objects. **Max size** (`maxAabbSize`, positive number, default 100) limits the combined box along each axis in scene units. Smaller batches can be culled
  separately.
- Play and the game use PlayCanvas batching to merge compatible meshes into fewer draw
  calls. They must share a material, layer selection and compatible vertex formats and render
  state. The engine skips skinned and morph meshes. Transparent meshes in one batch cannot
  sort independently. Leave them on **None** if they need separate sorting. Scene and prefab
  files keep individual objects, and the Scene view still lets you select each one.

## App Icon

One image that stands for the game. On **App Icon**, click the **Image** field, choose an image and
save; a preview is below. The field opens the **Choose app icon** window, which shows the project's
folders and files as the Project panel does, with search and a list of types. Double-click an image,
or select it and click **Choose**. **None** removes the icon, and the **X** or Escape keeps it. In
the file it is a path below `public/`:

```json
{ "icon": "art/icon.png" }
```

- The default is `""` (**None**). The window offers the PNG and JPEG files in `public/`, not those of
  linked packages, so import the image in the Project panel first. WebP, AVIF and SVG do not work.
- Use a square image of 256 pixels or more, or at least 76. Any other shape is cropped to the
  square in its middle. There is no padding or rounding; transparency is kept.
- It shows on the project's card in the [list of projects](editor.md#the-list-of-projects).
- [Build Game](editor.md#build-game) makes `favicon.ico` of it (16, 32 and 48 pixels) at the top of
  the build, and `index.html` of the build links only that: `<link rel="icon">` tags of the project's
  `index.html` are replaced, and a `public/favicon.ico` is overwritten in the build. The project's
  files do not change. A build fails if `icon` names a file that is missing or cannot be read.
- The image itself is only in the build if something else uses it
  ([which assets](projects.md#which-assets-are-in-a-build)).
- A [desktop app](projects.md#desktop-apps) has it as the icon of its program and window, in sizes up to 256 pixels.
- Play, phones and `npm run build` do not show the icon. Nothing else uses it yet: there is no
  mobile app icon, and no `apple-touch-icon` or web app manifest.
- Moving or renaming the image in the Project panel updates `icon`; deleting it clears it.
