# Projects

A project is the folder of a Vite app that uses PlayCanvas: the folder with `package.json` in it.
Easel does not need anything else in it; any such app can be opened.

## A new project

**New Project** (in the list of projects, or **File ▸ New Project…**) opens a screen over the window:

- **Template**: what the project starts with, chosen by its picture. **Basic** is chosen at first. See
  [the templates](#templates).
- **Name**: the name of the project, and of the folder that Easel makes for it. It cannot have any of
  `< > : " / \ | ? *`, start or end with a dot, or be longer than 100 characters. It is `My Game` at first, or
  `My Game 2` and so on if there is one already.
- **Location**: the folder to make that folder in, typed or chosen with **Browse…**. It has to exist. At first
  it is where the last new project was made, or else the folder that has the project opened last, or else
  Documents. It is remembered for the user in `new-project.json`, next to
  `projects.json` ([where that is](#code-editor)).
- Below that is the path of the new folder, or why it cannot be made. A folder of that name can be there
  already if it is empty.
- **Packages**: the [packages](packages.md) on the list of this computer, each with a checkbox. The checked ones
  are added like with the Package Manager, in their newest version. If one cannot be added, for example
  without internet, Easel says why and opens the project without it. Not there if the list is empty.
- At the bottom left are the versions of Easel and PlayCanvas that the project gets, which cannot be chosen,
  and a link to download a newer Easel if there is one.

**Create Project** makes the folder and opens the project. With the name `MyGame` and the template **Basic**, it
has:

```
MyGame/
  package.json              playcanvas, @dimforge/rapier3d-compat, vue, vite and @vitejs/plugin-vue
  vite.config.js            Vue components, import maps and public scripts
  easel-packages.mjs        Reads linked package names, folders and contents (with easel-packages.d.mts)
  tsconfig.json             For code editors: autocomplete for PlayCanvas ([below](#autocomplete))
  index.html                A full-window <canvas id="app"> and /src/main.js
  README.md
  .gitignore
  .vscode/extensions.json   Suggests the Vue and shader extensions of Visual Studio Code
  .vscode/easel.code-snippets  Completes the tags of script attributes ([below](#autocomplete))
  node_modules/@types/playcanvas/  PlayCanvas types for code editors, until `npm install`
  .easel/
    project.json            Its start scene, and the version of Easel ([below](#settings-in-easel))
    refresh-prefabs.mjs     Vite helper for instances of linked prefabs
  public/
    scenes/Main.scene.json  A Camera, a Ground plane and a Cube with the Rotate script
  src/
    main.js                 Shows the loading screen, then starts the app, scripts and Main
    ui/                     Vue screens, components, stores and a README (see Game UI)
    easel/startup.js        Configures the app from public/game-settings.json
    easel/game-settings.js  Shared defaults and readGameSettings(), with game-settings.d.ts
    style.css
    easel/lighting.js       Scene settings and lights, with lighting.d.ts for types
    easel/particles.js      Particle defaults and engine options, with particles.d.ts for types
    easel/sprites.js        Sprite file reader, with sprites.d.ts for types
    easel/post-processing.js Effects of cameras, with post-processing.d.ts for types
    easel/post-processing-settings.js Their defaults and limits, with post-processing-settings.d.ts
    easel/world-ui.js       PlayCanvas UI defaults and components, with world-ui.d.ts for types
    easel/physics.js        Rapier simulation and queries, with physics.d.ts for types
    easel/physics-settings.js Physics defaults and limits, with physics-settings.d.ts
    easel/physics-shapes.js Collider construction, with physics-shapes.d.ts
    easel/load-scene.js     Turns scene and prefab files into entities
    easel/package-runtime.js Starts linked packages and adds their components to entities
    easel/loading.js        Reports loading to the loading screen, and has one for games without
    easel/load-assets.js    Loads the meshes, materials, textures and animations they use
    easel/load-assets.d.ts  Types for code editors
    easel/animation.js      Mixes the clips of animation graphs, with animation.d.ts for types
    easel/api.json          The version for packages of these files
    easel/types.d.ts        Types of scene and prefab files (`EaselScene`, `EaselPrefab`…)
    easel/packages.d.ts     Linked packages, for code editors. Only while there are any
    easel/scripts.d.ts      The class of each script, for code editors ([below](#autocomplete))
    scripts/rotate.mjs      The sample script
```

Easel does not look for scripts in `server/target/`, which Rust fills when it builds the server of the package
[Multiplayer](packages.md#multiplayer), nor in any other folder with a file `CACHEDIR.TAG`, unless it is in
`public/`. Rust and other programs put that file in folders that they can fill again.

Play and `npm run dev` notice when a file of the project or of a linked package changes, so that running games get it.
They do not watch what is not part of the game, so do not load anything from there:

- `dist/`, `build/`, `out/` and `coverage/` next to `package.json`, and `node_modules/` and `server/target/` everywhere;
- folders outside of `public/` with a file `CACHEDIR.TAG`, or with `easel-build.json`, which builds of games have;
- folders outside of `public/` whose names start with a dot, such as `.git/`, and those in `.easel/`.

### Templates

All templates have the same files in `src/easel/`, `src/main.js` and the configuration. They differ in the scene,
the scripts and `src/ui/`. Nothing in the project says which one it was made from, and it can become any game.

- **Basic** has everything in the list above.
- **First person** has a player who walks, runs and jumps in a walled level of 40 by 40 metres, with steps, a
  platform and crates that fall. **Start game** in its menu locks the mouse, `WASD` walks, `Shift` runs,
  `Space` jumps, and `Esc` shows the menu again. It is for keyboard and mouse only, not for phones.
- **Empty** has a scene with only a Camera and a Sun, no scripts, and only the loading screen in `src/ui/`.

First person has `src/scripts/first-person.mjs` in place of `rotate.mjs`, and materials in `public/materials/`
(`Ground`, `Wall` and `Crate`). Its object **Player** has a
[Character Controller](physics.md#character-controller), a capsule Collider and the script, and the **Camera** is
in it at the height of the eyes. The script needs a camera somewhere below its object, and only acts while
`game.playing` of `src/ui/game.js` is true:

| Attribute     | Default | Meaning                                                     |
| ------------- | ------- | ----------------------------------------------------------- |
| `speed`       | `5`     | Metres per second                                           |
| `runSpeed`    | `8`     | Metres per second while `Shift` is held                     |
| `jumpSpeed`   | `5`     | How fast a jump starts, in metres per second. 0 for no jump |
| `sensitivity` | `0.1`   | Degrees to turn for each pixel that the mouse moves         |

The starter scene of Basic:

| Object | Transform                                    | Other components                       |
| ------ | -------------------------------------------- | -------------------------------------- |
| Camera | position `[0, 3, 8]`, rotation `[-15, 0, 0]` | Camera, fov 60, near 0.1, far 1000     |
| Ground | position `[0, 0, 0]`, scale `[10, 1, 10]`    | Mesh Renderer `builtin:plane`          |
| Cube   | position `[0, 1, 0]`                         | Mesh Renderer `builtin:cube`, `rotate` |

`rotate` has the attributes `speed` (number, degrees per second, 45) and `axis` (vec3, `[0, 1, 0]`).
Click **Start game** in the [Vue menu](ui.md) to start turning and show the turn counter.

## Where things go

| Path                         | What it is                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `public/`                    | **Assets** in the Project panel. The game loads these files as they are, at the URL of their path below `public/` |
| `public/scenes/*.scene.json` | Scenes, by convention. A scene can be anywhere below `public/`                                                    |
| `public/**/*.prefab.json`    | Prefabs, in any folder below `public/`                                                                            |
| `public/asset-tags.json`     | The tags of assets ([below](#asset-tags)). The Project panel does not list it                                     |
| `src/scripts/`               | The **scripts** folder in Assets. Code there is built by Vite                                                     |
| `src/ui/`                    | [Game UI](ui.md), opened in the project's code editor                                                             |
| `src/easel/load-scene.js`    | The scene loader the game uses                                                                                    |
| `src/easel/api.json`         | The [version for packages](packages.md#what-a-package-needs) of the files next to it. Do not edit it              |
| `src/main.js`                | The game's entry point. Easel does not run it                                                                     |
| `.easel/`                    | Editor settings and the optional list of [linked packages](packages.md) Vite reads                                |

Paths in scene files are relative to `public/`: `scenes/Main.scene.json`, `textures/wood.png`.
The scripts folder has the path `../src/scripts` in that form, which is how the editor tells it
apart from the rest of Assets.

Easel finds scripts in every `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.jsx` and `.tsx` file of
the project, except `.d.ts` and `.min.js` files and files over 1 MB. Scripts outside
`src/scripts/` can be added to objects but are shown as read-only. When it looks through the
folder, Easel skips `node_modules`, every folder whose name starts with a dot, and `dist`, `build`,
`out` and `coverage` at the top of the project, and every folder with a
[build](#building-the-game) in it (one with `easel-build.json`). It looks again each time its
window gets the focus.

Files below `public/` get a PlayCanvas asset type from their extension, which decides which asset
attributes accept them:

| Type             | Extensions                                             |
| ---------------- | ------------------------------------------------------ |
| `material`       | material.json                                          |
| `animstategraph` | animgraph.json                                         |
| `sprite`         | sprite.json                                            |
| `font`           | ttf                                                    |
| `render`         | mesh.glb                                               |
| `animation`      | anim.glb                                               |
| `texture`        | avif, basis, dds, hdr, jpeg, jpg, ktx, ktx2, png, webp |
| `container`      | glb, gltf                                              |
| `audio`          | aac, m4a, mp3, ogg, wav                                |
| `css`            | css                                                    |
| `html`           | html                                                   |
| `json`           | json                                                   |
| `text`           | txt                                                    |
| `shader`         | frag, glsl, vert, wgsl                                 |
| `gsplat`         | ply, sog                                               |

Anything else is `binary`. The first four are files of Easel ([Assets](assets.md)).
[Post-processing profiles](post-processing.md) (`.postprocessing.json`) are `json`.
`public/texture-settings.json`, with the [settings of images](assets.md#texture-settings), is not an
asset, and the Project panel does not list it. The same is true for `public/font-settings.json`, with the
[settings of fonts](assets.md#font-settings), and `public/anim-events.json`, with the
[events in animation clips](assets.md#events-in-clips).

## Asset tags

Files below `public/`, prefabs included, can have tags: text labels that scripts find them by with
`app.assets.findByTag('ui')`. Scenes and files in the scripts folder cannot have tags. They are
set in the Inspector after selecting the files in the Project panel, and [saving](editor.md#saving-files)
writes them to `public/asset-tags.json`:

```json
{
  "format": "easel-asset-tags",
  "version": 1,
  "tags": {
    "textures/ui/button.png": ["ui", "button"],
    "audio/click.ogg": ["ui"]
  }
}
```

Each key is the path of an asset below `public/`, and its value the list of its tags. Tags are case
sensitive; the editor drops spaces around them, and empty and repeated ones. The file can also be
written by hand. Moving or renaming an asset in the Project panel moves its tags along, and
deleting it takes them away. The editor never changes `asset-tags.json` in other ways.
Assets with a tag are always [in a build](#which-assets-are-in-a-build).

The loader (`src/easel/load-scene.js`) reads the file when it first loads a scene or prefab, and
adds an asset with those tags to `app.assets` for each path in it, without loading the file. After
that, `app.assets.findByTag('ui')` returns those assets, and `app.assets.load(asset)` loads one.
Other assets enter `app.assets` when requested by the loader, including those marked for
[preloading](game-settings.md#loading). Play windows
always use the current loader; a project made with an older Easel has an older copy of
`load-scene.js`, which ignores tags (of assets and objects), `enabled`, materials, meshes of the
project and animation, until the files in `src/easel/` are replaced by those in
`src/main/projects/template/src/easel/` of this repository.

## What Easel writes

Easel only writes the scenes you save, prefabs, scenes that contain a prefab that was changed, the
[files you save](editor.md#saving-files) (materials, post-processing profiles, animation graphs, sprites,
`public/asset-tags.json`, `public/texture-settings.json`, `public/font-settings.json` and
`public/anim-events.json`),
[`public/game-settings.json`](game-settings.md), what you
change in the Project panel (new and imported files and folders, moves, renames, deletes), and
`.easel/`. For code editors it also writes `tsconfig.json` and, before `npm install`,
`node_modules/@types/playcanvas/`, for the scripts `src/easel/scripts.d.ts`, and for linked packages a
folder in `node_modules/@types/` for each, one for their scripts and
`src/easel/packages.d.ts` ([Autocomplete](#autocomplete)). [Builds](#building-the-game) go where
you choose. The [Version Control panel](version-control.md) writes `.git/` and a missing
`.gitignore`, and replaces files when it switches or merges branches; the repository's Git hooks run.
In the [AI Code panel](claude-code.md), the AI changes files and runs commands, for which it asks
first unless that was allowed.
Easel runs code of the project (its scripts and Vite config) only for Play,
[phones](#testing-on-a-phone) and builds. When an asset is
moved or renamed in the Project panel, Easel updates its path in all scenes, prefabs, materials and
animation graphs that use it, in its tags, texture settings, font settings and animation events, but not in
code.

## Settings in `.easel/`

| File                         | Whose                                                                    | In version control |
| ---------------------------- | ------------------------------------------------------------------------ | ------------------ |
| `.easel/project.json`        | Shared by everyone on the project                                        | Yes                |
| `.easel/packages.json`       | [Linked packages](packages.md) and their versions, optional              | Yes                |
| `.easel/refresh-prefabs.mjs` | Generated helper for Vite when packages have prefabs or components       | Yes                |
| `.easel/installed.json`      | What [packages put into the project](editor-packages.md#template-files)  | Yes                |
| `.easel/models/`             | What each [model was split into](assets.md#updating-a-model)             | Yes                |
| `.easel/model-files/`        | Where the [models are](assets.md#updating-a-model) on one computer       | No                 |
| `.easel/user.json`           | How one user left the editor                                             | No                 |
| `.easel/chats/`              | One user's [chats in AI Code](claude-code.md#where-chats-are-saved)      | No                 |
| `.easel/tasks/`              | One user's [task list in AI Code](claude-code.md#tasks)                  | No                 |
| `.easel/snapshots/`          | One user's [history of the project](claude-code.md#history)              | No                 |
| `.easel/builds/`             | [Every build](#stored-builds) that was made on one computer              | No                 |
| `.easel/recovery/`           | One user's [unsaved changes](editor.md#recovering-unsaved-changes)       | No                 |
| `.easel/picture/`            | The picture in the [list of projects](editor.md#the-list-of-projects)    | No                 |
| `.easel/open/`               | A file for each Easel that has the project open, removed when it closes  | No                 |
| `.easel/.gitignore`          | `/user.json` and `*.tmp`; added the first time Easel writes in `.easel/` | Yes                |

`project.json` has these settings:

```json
{
  "easel": { "version": "0.1.0", "format": 1 },
  "startScene": "public/scenes/Main.scene.json",
  "build": {
    "excludedScenes": ["public/scenes/Test.scene.json"],
    "startScene": "public/scenes/Menu.scene.json",
    "format": "zip",
    "server": true,
    "minify": true,
    "version": "0.1.3",
    "steps": {
      "tree-baker/file-list": { "isOn": true, "options": { "format": "json", "smallest": 0 } }
    }
  }
}
```

`easel` is the Easel that had the project open last. `version` is its version, and `format` the number
of how it writes the files of projects, which only goes up when an older Easel could not read them. Easel
compares both with its own before it opens a project, and then writes its own there:

- A project of the same or an older Easel, or without `easel`, opens without a question. Nothing in it
  has to be converted yet. Its files in `src/easel/` stay as they are, until
  [a build](editor.md#build-game) or a [package](packages.md#what-a-package-needs) needs newer ones.
- For a newer `version`, Easel asks first: **Download Easel** opens the page with the installers, and
  **Open Anyway** opens the project and lowers `version` to that of the running Easel, so it does not ask
  again until a newer Easel has opened the project. An older Easel may not open scenes with components
  that it does not know, and loses fields that it does not know when it saves a scene or prefab.
- A newer `format` cannot be opened, only **Download Easel** and **Cancel** are there.

There is no way to turn a project back into one of an older Easel. Use a copy or a commit from before.
An Easel that runs from its source notes a version that ends in `-dev`: `0.1.0-dev` before 0.1.0 is
released, and `0.1.1-dev` after that. For the question, `0.1.0-dev` and `0.1.0` are the same. Do not edit `easel`. If `project.json` is not valid JSON, for
example because of a conflict in Git, Easel opens the project and does not note its version.

`build` holds the last choices of [Build Game](editor.md#build-game), written each time it builds:
the scenes left out, the scene the built game starts with, `"folder"`, `"zip"` or `"windows"`, and whether the
build is [minified](#minified-builds). It is left
out until the first build, and missing fields mean no scene is left out, the `startScene` of the
project, a folder, and minified. `version` is that of the last build that succeeded,
from which the next one counts on: without it, that is the newest [stored build](#stored-builds), or
`0.0.1` is next. To go on from another version, type it in Build Game. Easel updates its paths when a scene is moved in the Project panel.
`steps` has the choices for [steps of packages](editor-packages.md#build-game), by the name of the package, a
slash and the `id` of the step. Those of packages that are not there now stay.

`startScene` is relative to the project (not to `public/`) and is the scene that opens for someone
who has not had a scene of the project open before. Without it, that is
`public/scenes/Main.scene.json`. Set it in [File ▸ Settings…](editor.md#settings), which lists the
`*.scene.json` files of the project, or edit the file. Easel updates it when that scene is moved in
the Project panel, and keeps other keys in the file. Choosing **Default** in Settings takes
`startScene` out of the file.

`user.json` is written by Easel about a second after something changes. It holds the move, rotate
or scale tool (`tool`: `translate`, `rotate`, `scale`), the [gizmo space](editor.md#gizmo-space)
(`space`: `world` for Global, `local`, `normal`, `view`, `parent`; another value loads as `world`),
[snapping](editor.md#snapping) (`snap`, see [below](#snap-settings)), the
[Scene view options](#scene-view-settings), the zoom and folder width of the
Project panel, the Scene view camera's [fly speed](editor.md#scene-view) (`cameraSpeed`: `0.1` to
`10`), whether that camera is [orthographic](editor.md#view-gizmo) (`orthographic`: `true` for
Iso, `false` for Persp, default `false`), whether the Scene view is the [UI view](editor.md#ui-view)
(`uiView`: `true` or `false`, default `false`) and its [preview size](editor.md#preview-size-of-the-ui)
(`uiSize`: `{ "width": 1080, "height": 2400 }` from `50` to `10000`, or `null`, the default, for the
**Resolution** of each Screen), the Play [instance count](editor.md#play) (`playInstances`: `1` or `2`), whether Play
windows [pause while editing](#editing-while-the-game-runs) (`pausePlayWhileEditing`: `true` or
`false`, default `true`), the
[split of a Play window](editor.md#play) with two games (`playSplit`: `0.1` to `0.9`, default `0.5`),
the [sidebar for packages](editor.md#sidebar-and-tools-of-packages) (`sceneSidebar`:
`{ "open": false, "tab": "", "width": 260, "sections": {} }`, where `tab` is the title of the tab used last, `width` is `160` to `600` and `sections` says
whether a section that the user folded or unfolded is open, such as `"map-prototyper/blocks": false`), the AI,
model, effort and permissions of [new chats in AI Code](claude-code.md#model-effort-and-permissions) (`newChat`), the message there that was not
[sent yet](claude-code.md#the-panel) (`chatDraft`: a text, default `""`), what
[packages remember](editor-packages.md#remembering-values) (`packages`: an object of values for each
package, by its name), where
[Build Game](editor.md#build-game) builds to (`buildDestinations`:
`{ "folder": "", "zip": "", "windows": "" }`, relative to the project or full paths, empty for the default) and
steps of packages do (`buildStepDestinations`, such as `{ "tree-baker/file-list": "D:/lists" }`, only those that
were changed), and for each scene (by its path in the project) where the view camera was, which
objects are collapsed in the Hierarchy and which objects are hidden in the Scene view with their
eye. Objects are listed by their `id` in the scene file. An entry of `scenes` looks like this:

```json
{
  "scenes": {
    "public/scenes/Main.scene.json": {
      "camera": { "pivot": [0, 1, 0], "yaw": 30, "pitch": -20, "distance": 8 },
      "collapsed": ["3f2a9c1e"],
      "hidden": ["b81d77a0"]
    }
  }
}
```

`hidden` lists only objects hidden with their own eye, not the children that are hidden because of
them. Ids of objects that are no longer in the scene are dropped the next time it is written, and a
missing or invalid `hidden` means that nothing is hidden. Nothing in the file matters to the game:
the scene file does not say what is hidden. Delete the file while the project is closed to start
afresh.

How the panels are arranged is the same for all projects and is kept by the editor itself, not in
the project.

### The version of PlayCanvas

Each Easel comes with one exact version of PlayCanvas, and there is no way to choose another one for
the editor. The Scene view always uses it. Play and builds use the `playcanvas` that is installed in
`node_modules/` of the project or a folder above it, or else that of Easel, so without `npm install` a
game gets a new PlayCanvas with each Easel that has one. New projects name the exact version in
`package.json`, such as `"playcanvas": "2.24.4"`, without `^`. Keep it exact, and do not install
another version.

If another version is installed when a project opens, Easel asks first:

- **Update**, or **Use** and the version if the installed one is newer, runs
  `npm install --save-exact playcanvas@<version of Easel>` in the project, which changes `package.json`,
  the lock file and `node_modules/`. With the lock file of pnpm, Yarn or Bun it uses that instead. The
  project opens when it is done. If it fails, Easel says why and shows the command, and the project
  opens anyway.
- **Not Now** opens the project as it is, and Easel asks again next time. With **Do not ask again for
  PlayCanvas …** it asks only when Easel comes with another version. That is `skippedEngine` in
  `.easel/user.json`, such as `"2.24.4"`.

Easel does not ask if `package.json` has a folder, address or fork in place of a version, such as
`"file:../engine"`, and does not look at the version there while PlayCanvas is not installed.

### Snap settings

The `snap` object in `.easel/user.json` holds how [snapping](editor.md#snapping) is set, for every
scene of the project. Its defaults are:

```json
{
  "snap": {
    "enabled": false,
    "mode": "increment",
    "base": "closest",
    "move": 1,
    "rotate": 15,
    "scale": 0.1,
    "grid": 1,
    "distance": 24
  }
}
```

| Field      | Values                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`  | Whether the **Snap** button is on                                                                                                                 |
| `mode`     | `"increment"`, `"grid"`, `"vertex"`, `"edge"`, `"face"`, `"volume"`, `"edge-center"`, `"edge-perpendicular"` or `"face-center"`                   |
| `base`     | `"closest"`, `"center"`, `"median"` or `"active"`                                                                                                 |
| `move`     | Step of a move in units, for the mode `"increment"`: `0.001` to `1000`                                                                            |
| `rotate`   | Step of a rotation in degrees, in every mode: `0.1` to `180`                                                                                      |
| `scale`    | Step of the scale factor, in every mode: `0.001` to `100`                                                                                         |
| `grid`     | Units between the points of the grid, for the mode `"grid"`: `0.001` to `1000`                                                                    |
| `distance` | How near the pointer a vertex or an edge has to be, in pixels, for `"vertex"`, `"edge"`, `"edge-center"` and `"edge-perpendicular"`: `1` to `500` |

A field that is missing or not valid gets its default, and a number outside its limits the nearest
limit. Files from before there were snap modes have no `mode`, so they snap in steps as they did.

### Scene view settings

The `sceneView` object in `.easel/user.json` applies to every scene in the project. Its defaults
are:

```json
{
  "sceneView": {
    "drawMode": "material",
    "shadows": true,
    "postProcessing": true,
    "grid": true,
    "gizmos": true,
    "transformGizmos": true,
    "parentDots": true,
    "parentDotOpacity": 1,
    "objectIcons": true,
    "cameraIcons": true,
    "lightIcons": true,
    "particleIcons": true,
    "soundIcons": true,
    "audioListenerIcons": true,
    "cameraFrustums": true,
    "colliders": true,
    "childColliderOpacity": 0.4,
    "particleShapes": true,
    "viewGizmo": true
  }
}
```

`drawMode` accepts `"wireframe"`, `"solid"`, `"material"` (Material Preview) or `"rendered"`; see
[Draw modes](editor.md#draw-modes). `shadows` and `postProcessing` only matter in
`"rendered"`. Older files with
`"shaded"` read as `"rendered"` if `shadows` is `true` and as `"material"` otherwise.
`childColliderOpacity` is a number from 0 to 1 for the [colliders](physics.md#collider) inside selected
objects, which are not drawn at 0. `parentDotOpacity` is a number from 0 to 1 for the white dots on
the parents of selected objects. The other
fields are booleans. Missing or invalid
values use their defaults. Set `grid` to `false` to hide the ground grid and its colored axis
lines. Set `gizmos` to `false` to hide all twelve kinds of gizmos and keep their individual
choices for when it is turned back on. Set an individual field such as `cameraIcons` to `false`
to hide just that kind. See [Gizmo visibility](editor.md#gizmo-visibility) for the corresponding
checkboxes. The settings file is personal to the editor and does not change scene files or gameplay.

## Scene view controls

How the [Scene view](editor.md#scene-view) works for the user is their own choice for all
projects, not a part of any project. It is set in **File ▸ Settings… ▸ Scene View** and saved in
`preferences.json` (see [Code editor](#code-editor) for its folder):

```json
{ "lookSensitivity": 0.5, "drawLessInBackground": false }
```

`lookSensitivity` is a number from `0.1` to `3`, default `1`: how fast the mouse turns the camera.
A number outside the range is read as the nearest end, anything else as `1`, and Settings leaves
the key out of the file for `1`.

`drawLessInBackground` is `true` or `false`, default `true`: whether the Scene view draws only about 4
times per second [while another window is used](editor.md#while-you-use-another-window). Anything but
`false` is read as `true`, and Settings leaves the key out of the file for `true`.

A hand edit is used when the editor window next gets the focus.

## Code editor

Easel does not edit code itself. Scripts, Vue files, JSON, shaders, HTML and CSS open in an
external code editor, which is Visual Studio Code unless the user chose another. It is started
with the project's folder, so it is the workspace, and the file to show:
`code <project folder> <file>`. In the [Project panel](editor.md#project-panel), right-click a file
and choose **Open in Code Editor**, or double-click it (scripts too; a scene file opens in Easel
instead). **Open Project in Code Editor** on a folder or empty space opens only the project. Only
these files are offered: `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`, `.vue`, `.json` (also scenes
and prefabs), `.txt`, `.md`, `.yaml`, `.yml`, `.xml`, `.html`, `.htm`, `.css`, `.scss`, `.sass`,
`.less`, `.glsl`, `.vert`, `.frag`, `.wgsl` and `.hlsl`.

Choose the editor in **File ▸ Settings…** ([the Settings window](editor.md#settings)), or under
**Settings…** in the list of projects. The choice is for all projects and is saved in
`preferences.json` in the folder where Easel keeps its own data for the user, next to
`projects.json` (`%APPDATA%\easel-editor` on Windows, `~/Library/Application Support/easel-editor`
on macOS, `~/.config/easel-editor` on Linux). Easel reads it each time a file is opened, so a change
works right away, also when the file is edited by hand:

```json
{ "codeEditor": "cursor" }
```

`codeEditor` is one of these names (any case) or else the command or full path of a program, which
gets the project folder and the file as arguments. A missing or empty `codeEditor` means `vscode`;
choosing an editor in Settings writes its name, and Settings keeps the other keys of the file.

| Name               | In Settings                 | Command         |
| ------------------ | --------------------------- | --------------- |
| `vscode` (default) | Visual Studio Code          | `code`          |
| `vscode-insiders`  | Visual Studio Code Insiders | `code-insiders` |
| `vscodium`         | VSCodium                    | `codium`        |
| `cursor`           | Cursor                      | `cursor`        |
| `windsurf`         | Windsurf                    | `windsurf`      |
| `zed`              | Zed                         | `zed`           |
| `sublime`          | Sublime Text                | `subl`          |
| `webstorm`         | WebStorm                    | `webstorm`      |

The command has to be on the `PATH`, as the installer of Visual Studio Code does by default. The
Settings window says where it found the command, or that it did not. If it cannot be started (it
ended with an error, or does not exist), Easel shows a message with the name of the command, that
it can be changed in File ▸ Settings…, and the path of `preferences.json`, and nothing else
happens. A program that keeps running for 3 seconds counts as started. On macOS, choose the
command-line program of an editor (such as `/usr/local/bin/code`), not its `.app`, which cannot be
started this way.

Double-clicking a message in the [Console](editor.md#status-line-and-console), or clicking a place in
its stack there or in the [console of a game](#play-in-the-editor), opens the file at the line.
Visual Studio Code, its Insiders version, VSCodium, Cursor and Windsurf are started with
`--goto <file>:<line>:<column>`, Zed and Sublime Text with `<file>:<line>:<column>`, and WebStorm
with `--line` and `--column`. Any other program gets only the file.

### Checking the code

Easel checks the code when a project opens and each time a file in `src/` is saved or the project
changes, and lists what it finds in the [Console](editor.md#status-line-and-console). It needs no
setup and changes no files. It follows the project's `tsconfig.json` or `jsconfig.json`, or the one
[below](#autocomplete) if there is none:

- **TypeScript** files get the errors that Visual Studio Code shows, types included.
- **JavaScript** files get errors for code that cannot run, such as a missing bracket, and warnings
  for likely mistakes: names that do not exist, imports of files or exports that do not exist, a
  misspelled property (`Did you mean …`), something `pc` does not have, and assigning to a constant.
  With `checkJs: true` all type errors are reported.
- Both get a warning for `@requires` or `@require` on a script attribute, which does nothing: the tag
  is [`@required`](scripts.md#required-attributes). Fields of `json` groups are not checked for it.
- PlayCanvas scripts in `public/` are checked as well. Other libraries there are not.

`// @ts-ignore` above a line hides its problem, and `// @ts-nocheck` at the top those of a JavaScript
or TypeScript file, except the warning for `@requires`. At most 500 problems are listed. Not checked:
the contents of `.vue` files, shaders, HTML and CSS, linked packages, code outside of `src/` and `public/`, and ESLint
rules. Files in `src/easel/` only get errors, no warnings about likely mistakes.

### Bringing the editor to the front

On Windows, opening a file or the project also brings the code editor in front of Easel and gives it
the keyboard focus, also when the editor was already open behind Easel or minimized. There is
nothing to set up. Easel picks the window as follows:

- It looks for the windows of the editor's process: the name of the command or program without
  `.exe` or `.cmd` (`code` → `Code.exe`, `cursor` → `Cursor.exe`), and `Code - Insiders`,
  `VSCodium`, `sublime_text` and `webstorm64` for those editors.
- The window whose title has the name of the project's folder is chosen, preferably one that also
  names the file. If no title names the folder within 8 seconds, the editor's window used last is
  brought forward.
- Nothing happens if another program than Easel or the editor is in front by then.

A custom command whose window belongs to a process with another name (a script that starts some
other program) is not brought forward, and neither is an editor that runs in a terminal, or one that
runs as administrator while Easel does not. On macOS and Linux Easel leaves it to the editor and the
system whether its window comes to the front.

### Autocomplete

A code editor completes the whole PlayCanvas API (`Entity`, `Vec3`, `this.entity.rotate(…)`,
`this.app.keyboard`…) and shows its documentation on hover, in `.js`, `.mjs` and TypeScript files.
`npm install` is not needed for that. Easel supplies what the editor reads, both on New Project and
each time **Open in Code Editor** (or a double click on a file) is used.

**`node_modules/@types/playcanvas/`** holds the types of the engine Easel comes with: `index.d.ts`,
with the documentation, and a `package.json` with the engine's version and `"easel": true`. Easel
writes it only when `playcanvas` is not installed in the project's folder or a folder above it, and
replaces it when Easel comes with another engine version. A folder there without `"easel": true` is
left as it is. It holds no code, so Play and Vite ignore it. It is in `node_modules`, which Git
ignores, so it is not shared: someone who clones the project gets it the first time they open a file
of the project from Easel, or runs `npm install`, after which the editor reads the installed
package's own types. If an editor that was already open still has no suggestions, restart it (in
Visual Studio Code: **TypeScript: Restart TS Server** from the Command Palette).

**`node_modules/@types/<name>/`** does the same for each
[linked package](packages.md#autocomplete), also after `npm install`. `src/easel/packages.d.ts`
makes them known in every script.

**`src/easel/scripts.d.ts`** tells the code editor which class the name of a script stands for, so
`this.entity.script.get('chair')` is a `Chair`, or null, without a cast. It completes the functions of
`Chair`, Ctrl+click on one goes to its code, and a misspelled one is a type error in TypeScript. How to
use it is in [Scripts](scripts.md#using-another-script).

```ts
// Generated by Easel from the scripts of the project, for code editors only.

export {};

declare module 'playcanvas' {
  /** The class of each script, by its name. */
  interface EaselScripts {
    chair: import('../scripts/chair.js').Chair;
  }
  interface ScriptComponent extends Partial<EaselScripts> {
    /** The script with a name, or null if the entity does not have it. */
    get<K extends keyof EaselScripts>(name: K): EaselScripts[K] | null;
  }
}
```

- It has the exported classes that extend `Script` in `src/` and `public/`, by their
  [names](scripts.md#a-script). `chair.js` also stands for `chair.ts`.
- With the package [Multiplayer](packages.md#multiplayer), it also types
  `this.app.network.findScripts('chair')` as `Chair[]`, for scripts that extend `NetworkScript`.
- Scripts of linked packages are in `node_modules/@types/easel.scripts/index.d.ts`, because the folders of
  packages differ on each computer.
- Easel writes both when the project is opened, when Easel gets focus and after changes in the Project
  panel, and only if something changed. So after a new or renamed script in the code editor, go back
  to Easel once. While there are no scripts and no packages, there is no file.
- Commit `scripts.d.ts` with the game and do not edit it. It has only types, so it adds nothing to the game.
  A project without a `src/` folder does not get it, and a file there that Easel did not generate stays as it is.

Only PlayCanvas, scripts and linked packages are supplied this way. Until `npm install`, imports of other
packages (`vue`, `@dimforge/rapier3d-compat`) have no types, `import.meta.glob` is unknown, and the
editor reports that it cannot find `vite/client`, named in `tsconfig.json`.

**`tsconfig.json`** in the project's folder. New Project writes it, and Easel also writes it the
first time a project that has neither a `tsconfig.json` nor a `jsconfig.json` is opened in the code
editor; an existing one is never changed. It is for editors only: Vite does not need it and nothing
is checked or built from it.

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client"],
    "allowJs": true,
    "checkJs": false,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src"]
}
```

`allowJs` makes `.js` and `.mjs` scripts get the same completion as TypeScript. `vite/client` types
`import.meta.glob`, `import.meta.env` and imports such as `./water.frag?raw`. `checkJs` is `false`,
so JavaScript has no red squiggles; set it to `true` to have type errors reported. Easel's own
[check](#checking-the-code) warns about likely mistakes either way.

**`src/easel/types.d.ts`**, only in projects made by New Project, has the types of the files Easel
writes: `EaselScene`, `EaselPrefab`, `EaselObject`, the components (`EaselTransform`,
`EaselMeshRenderer`, `EaselAnim`, `EaselCamera`, `EaselSound`, `EaselAudioListener`, `EaselGSplat`,
`EaselScript`),
`EaselSoundSlot`, `EaselMesh`, `EaselScriptSchemas`,
`EaselMaterial`, `EaselPostProcessing`, `EaselAnimGraph`, `EaselAnimLayer`, `EaselAnimEvents`,
`EaselAnimEvent` (what a script gets for one) and `EaselTextureSettings`.
`load-scene.js` names them in its comments (`addScene(app, scene)` takes an `EaselScene`), and your
own code can too: `/** @type {import('./easel/types').EaselScene} */`.

**`.vscode/extensions.json`**, only in projects made by New Project, suggests the Vue (`Vue.volar`)
and shader (`slevesque.shader`) extensions, because Visual Studio Code cannot show `.vue` or shader
files well without them. Other editors ignore it.

**`.vscode/easel.code-snippets`** completes the [tags](scripts.md#tags) of script attributes in
Visual Studio Code and the editors built on it (VSCodium, Cursor, Windsurf). Type `@` in a comment of
a JavaScript or TypeScript file to choose `@attribute`, `@required`, `@title`, `@range`, `@step`,
`@precision`, `@placeholder`, `@resource` (with a list of the asset types), `@visibleif` or
`@enabledif`. The editor itself completes the others, such as `@type`, and also suggests
`@requires`, which is not `@required`. Typing `attribute` outside a comment offers a whole
attribute, with its comment.

New Project writes this file, and so does opening a project or a file of it in the code editor. Easel
replaces it when its own version differs, so put other snippets in another file. To change it or be
without it, delete its first line (`// Written by Easel, which replaces this file.`) or leave just
`{}` in it; if the file is deleted, it is written again. Easel changes no other file in `.vscode/`.

Zed, Sublime Text and WebStorm do not read these snippets and do not complete the tags. In every
editor the tags are ordinary comments: names in a condition of `@visibleif` are not completed, and a
wrong tag is not marked in the editor.

## The game

`src/main.js` first shows the [Vue loading screen](ui.md#loading-screen) and downloads the
engine meanwhile. It then creates an `Application` using [Game Settings](game-settings.md), initializes
[Rapier physics](physics.md), loads
[scripts and helpers in order](game-settings.md#scripts), applies the [scene settings](scene-format.md#scene-settings),
loads `scenes/Main.scene.json` and starts the app. New projects have an editable directional
**Sun** in Main, rotated by `(45, 30, 0)`. Delete it to use ambient light alone.

The scene to start with is set in `src/main.js`:

```js
const startScene = import.meta.env.VITE_EASEL_START_SCENE || 'scenes/Main.scene.json';
```

To start `npm run dev` and `npm run build` with another scene, change the path after `||`, or set
`VITE_EASEL_START_SCENE` to a path below `public/`, for example in a `.env` file.
When a scene uses [baked lighting](scene-format.md#baking-static-lighting), include its
`public/lightmaps/*.lightmap.json` file with the scene.

`src/easel/load-scene.js` exports:

```js
import { loadScene, addScene, loadPrefab, addPrefab } from './easel/load-scene.js';

// A scene file below public/. Returns its root entity; destroy it to unload the scene.
const root = await loadScene(app, 'scenes/Main.scene.json');

// A scene that was already parsed. The path is optional, and tells packages which file it is.
await addScene(app, sceneData, 'scenes/Level2.scene.json');

// A prefab, added as often as you like while the game runs.
const enemy = await loadPrefab('prefabs/Enemy.prefab.json');
const entity = await addPrefab(app, enemy, { parent: app.root, position: new Vec3(0, 0, 5) });
```

A package can have the scene already, and then `loadScene` returns that one instead of loading it again: in a
[multiplayer game](packages.md#multiplayer), the scene of the server. So compare the new root with the old one
before you destroy the old one.

How the loader builds a scene:

- It creates an entity named after the scene and adds every object below it as an entity, with
  `entity.guid` set to the object's `id`. Objects whose `parent` is null go directly below it.
- It loads the meshes, materials, post-processing profiles, clips, graphs, slot audio, particle textures and splats that the objects use before it creates them
  ([how](assets.md#in-the-game)), so nothing pops in later.
- `transform` sets the local position, Euler angles and scale. `mesh-renderer` adds a `render`
  component of the matching primitive type or with the mesh file as its `asset`, with
  `materialAssets`, `rootBone` and `customAabb`. `anim` adds an `anim` component. `camera` adds a `camera` component with `fov`,
  `nearClip`, `farClip`, `projection`, `orthoHeight`, `clearColor`, the three clear flags,
  `rect`, `priority` and `frustumCulling`, and gives it the effects of its
  [`postProcessing`](post-processing.md). An object with `"enabled": false` gets `entity.enabled = false`, which
  turns its children off too; a component with `"enabled": false` is added disabled. The object's
  `tags` are added with `entity.tags.add`, so `app.root.findByTag('enemy')` finds it.
- [`sound` and `audio-listener`](scene-format.md#sound) add PlayCanvas `sound` and
  `audiolistener` components.
- [`particle-system`](scene-format.md#particle-system) adds a PlayCanvas `particlesystem`
  with the chosen texture, curves, gradient and layers.
- [Physics components](physics.md) create Rapier bodies on `entity.physics` before scripts
  initialize. They do not use PlayCanvas's Ammo components.
- [`gsplat`](scene-format.md#gsplat) adds a PlayCanvas GSplat component with the loaded asset and
  the configured layers and shadow setting.
- It registers the attribute types in the file's `scripts` with `app.scripts.addSchema`, then adds
  each script with `entity.script.create(name, { enabled, attributes })`. Asset attributes are
  loaded first and passed as `Asset`s. A script that is not registered is skipped with a warning.
- The scene root stays disabled until every script is added, so scripts start when all entities
  exist and can find each other.
- `addPrefab` gives every entity a new guid, so the same prefab can be added many times. Entity
  attributes inside the prefab point to the new copies.

For a standalone game with an older loader or a project created outside Easel, run
`npm install @dimforge/rapier3d-compat@^0.21.0` and copy the contents of
`src/main/projects/template/src/easel/` in this repository into the project's `src/easel/`.
Merge any local changes to those files. Save scenes below `public/` and register the scripts
with `app.scripts.add(MyScript)` before loading a scene. Play uses Easel's own loader.

## Building the game

[**Build Game**](editor.md#build-game) in the editor runs `vite build` with the project's
`vite.config.js`, in production mode, into a folder or zip file, or into a [desktop app](#desktop-apps):

```
index.html
favicon.ico           Made of the app icon of Game Settings, if there is one
assets/               Code and styles, with a hash of their contents in the names
game-settings.json    What the game uses of public/, as it is, at the same paths
scenes/               Without the scenes that were left out
__packages/<name>/    Linked packages: the assets that the game uses, and index.js
easel-build.json      Only in a folder, so that Easel may build into it again
```

```json
{
  "format": "easel-build",
  "version": 1,
  "gameVersion": "0.1.4",
  "startScene": "scenes/Main.scene.json",
  "scenes": ["scenes/Main.scene.json"]
}
```

`version` is that of the file format, and `gameVersion` the version of the build. The folder of a
[step of a package](editor-packages.md#build-game) has the file too, with `"format": "easel-step-build"` and
`"step": "tree-baker/file-list"`.

- **It needs a web server.** Upload the folder or zip file to any static host. A browser does not
  run the game from `index.html` on disk. To try a folder, run `npx vite preview` in the project
  for `dist`, or any static server for another folder.
- **Addresses are relative** (`base: './'`), so the game works in any folder of a server. A `base`
  in the project's Vite config, other than `/`, is used instead. In code, load files with
  `import.meta.env.BASE_URL + 'textures/wood.png'`, not `'/textures/wood.png'`, which only works
  at the top of a server. The same goes for addresses in import maps of
  [Game Settings](game-settings.md).
- **The start scene** reaches the game as `import.meta.env.VITE_EASEL_START_SCENE`, a path below
  `public/` ([The game](#the-game)). A `src/main.js` (or `main.ts`) of an older project, with one
  call like `loadScene(app, 'scenes/Main.scene.json')`, gets the start scene in its place while
  building; the file does not change. Otherwise the build fails and says which line to add.
- **Scenes that are left out** are removed from the build. Scripts that load one by path, for
  example with `loadScene(app, 'scenes/Level2.scene.json')`, fail in the game, so include every
  scene the game can reach.
- **Unused assets** are left out too, also those that only scenes that are left out use. See
  [below](#which-assets-are-in-a-build).
- `npm install` is not needed: as for Play, Easel supplies Vite, PlayCanvas, Rapier, Vue 3 and the
  Vue plugin that are not installed. Other packages have to be installed.
- The page and its title are the project's `index.html`. Its favicon is the
  [app icon](game-settings.md#app-icon), if the game has one.

The choices are remembered in [`.easel/project.json`](#settings-in-easel). `npm run build` still
makes a build of its own in `dist`, with all scenes, everything in `public/` and `base` `/`.

### Desktop apps

With **Windows app**, [Build Game](editor.md#build-game) puts the web build into a program that players start. It
has the browser of Easel in it (Electron), so it runs on Windows 10 and newer (64 bit) without anything installed.
The folder is about 360 MB plus the game, a lot less in a zip file:

```
My Game.exe               Named after the project
*.dll, *.pak, locales/, … The browser. All of it is needed
resources/
  easel-build.json        So that Easel may build into the folder again
  app/
    game/                 The web build
    programs/             What packages add, in <package>/<id>/
    main.js, preload.js   The window, made by Easel
    package.json          The name and version of the game
```

- Give players the **whole folder**, for example as a zip file or as a depot on Steam. The `.exe` alone does not run.
- **Name**: that of the project, without characters that Windows does not allow in files. Windows also shows it in the
  Task Manager, with the version of the build.
- **Icon**: the [app icon](game-settings.md#app-icon) of Game Settings, or the plain one of Windows without it.
- **Window**: **Width** and **Height** of [Game Settings](game-settings.md#display--input) are its size at first. It is
  maximized if that does not fit on the screen. **F11** or **Alt+Enter** switches to full screen and back. In a game,
  `document.documentElement.requestFullscreen()` does that after a click or key, and `window.close()` quits.
- **Saved games** in `localStorage` or IndexedDB are in `%APPDATA%\<name>`, with the name that the `.exe` has, so they stay after updates. They are not
  those of a web build, and a project that gets another name starts without them.
- **`log.txt`** in that folder has the warnings and errors of the game and what its programs printed, since it was started
  last. Ask players for it when something does not work.
- Links to web pages open in the browser of the player. The page cannot leave the game.
- Several copies can run at once, but only the first one saves.
- Windows can warn about a program that it does not know (**More info**, **Run anyway**), as the app is not signed.
  Games that Steam installs start without that.

The game can ask whether it is a desktop app. In web builds and in Play, `easelApp` is `undefined`:

```js
const { easelApp } = globalThis;
if (easelApp) {
  easelApp.name; // 'My Game'
  easelApp.version; // '0.1.4', of the build
  easelApp.arguments; // what it was started with, such as ['--connect', 'steam://…']
  easelApp.programs; // of packages: { 'easel-net/hosting': { port: 51234 } }
}
```

Not possible: apps for macOS and Linux, building one on another system than Windows, an installer, signing, updates
by itself, and changing `main.js` (the next build writes it again). The overlay of Steam was not tried.

### Stored builds

Each build that succeeds is also kept in the project, to test it again later. The
[history in Build Game](editor.md#build-history) lists and deletes them:

```
.easel/builds/
  .gitignore            Keeps all of them out of version control
  0.1.4/
    build.json          What the history shows
    game/               The web build as a folder, also if a zip file or desktop app was built
    steps/              What steps of packages made, in <package>/<id>/, apart from what is in the web build
```

```json
{
  "format": "easel-stored-build",
  "formatVersion": 1,
  "version": "0.1.4",
  "minified": true,
  "scenes": ["scenes/Main.scene.json"],
  "startScene": "scenes/Main.scene.json",
  "game": { "files": 42, "bytes": 7400000 },
  "steps": [{ "key": "tree-baker/file-list", "title": "File List", "files": 1, "bytes": 2100 }],
  "date": "2026-01-31T12:00:00.000Z"
}
```

A folder without a readable `build.json`, or whose name is not a
version, is not listed. Deleting the folder of a build by hand is fine too. `npm run build` stores
nothing.

### Minified builds

With **Minify** on, which is the default, a build has no comments and no white space that it does not
need. What the game does and how fast it runs stay the same:

| Files                                                                          | What happens                                                                                                          |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Code that Vite bundles, and `.js`, `.mjs`, `.cjs` in `public/` and in packages | Minified, with short names for variables. Classes keep their names, which scripts without a `scriptName` are found by |
| `.css`, `.html`, `.htm`                                                        | Minified. White space in `<pre>` and `<textarea>` stays                                                               |
| `.json`, `.gltf`, `.webmanifest`, so also scenes, prefabs and materials        | White space is removed. Values stay as they are written                                                               |
| `.glsl`, `.vert`, `.frag`, `.wgsl`, `.svg`                                     | Comments are removed, and in shaders the white space around lines                                                     |

Everything else, such as images, models and `.txt` files, stays as it is, and so does a file that
cannot be read as what its name says, such as `.json` with comments. Texts in code stay too, also shaders with comments in them. Comments
with licenses are removed like all others: if a license wants its notice shown, show it in the game or
put it into a `.txt` file with a [tag](#asset-tags).

Easel has the MIT license, but a game does not have to credit it: the files that Easel puts into a game may be
part of it without the notice. That is only so for Easel's own files. PlayCanvas, Rapier, Vue, packages and
assets have licenses of their own.

It replaces `build.minify: false` of the project's Vite config; another minifier that is chosen there is
used. Source maps are only made if the config has `build.sourcemap`, and have the original code in them.

With **Minify** off, code and styles are bundled but stay readable, and files of `public/` are copied as
they are.

### Which assets are in a build

**Build Game** only puts the files of `public/` and of the `assets/` of linked packages into a build
that the game can load. The project itself does not change. A file is in the build if one of these
names it, or a file that is in the build for that reason:

- **A scene in the build**: the files in its components and script attributes, its skybox and its
  lightmap. Materials bring their images, animation graphs their clips, and prefabs what their objects
  use. What a component has but does not load is not counted, such as the clip of an Anim component
  with a graph.
- **A sprite** brings its `texture`. For a [packed atlas](assets.md#using-single-pieces-of-an-atlas)
  that is the whole atlas, whichever pieces are used. The images that were packed (the `source` of
  each frame) are left out, unless something also uses them by their own path.
- **[Game Settings](game-settings.md)**: preloaded assets, the image of the loading screen, scripts and
  the import map.
- **Code**: everything in `src/` that the game imports, linked packages, scripts in `public/`,
  `index.html`, CSS and Vue files. Text in comments does not count, except in HTML and CSS.
- **Data files** that are used, such as your own `.json`: any path in them, from `public/` or from the
  folder of the file.
- **Steps of packages**: what their [`prepare`](editor-packages.md#build-game) returns if they are on, and what
  their `needs` returns whether they are on or off.

These are always in the build: files with [tags](#asset-tags), all `.js`, `.mjs`, `.cjs` and `.wasm`
files, `game-settings.json`, `asset-tags.json`, `texture-settings.json`, `font-settings.json`,
`anim-events.json`, and what
hosts and browsers ask for at the top of `public/`: `*.html`, `favicon.*`, `apple-touch-icon*.png`, `robots.txt`, `ads.txt`,
`sitemap*.xml`, `CNAME`, `_headers`, `_redirects`, `.nojekyll`, `.htaccess`, `.well-known/` and the like.

A prefab that is only in scenes as an instance is left out, because the scene holds a copy. Scripts
have to name the prefabs that they add.

If code puts a path together, every file that it could be is kept:

| Code                                      | Kept                                                 |
| ----------------------------------------- | ---------------------------------------------------- |
| `load('textures/wood.png')`               | That file                                            |
| ``load(`levels/${n}.json`)``              | All `.json` files in `levels/` and folders inside it |
| `const DIR = 'sounds/'; load(DIR + name)` | Everything in `sounds/`                              |
| `['wood.png', 'stone.png']`               | All files with these names, in any folder            |
| `load(name + '.png')`                     | All `.png` files                                     |

So write as much of a path in one place as you can. A path of which no part is written like this,
such as `load([folder, name].join('/'))` or one that comes from a server, cannot be found. Give those
files a [tag](#asset-tags), any one, to keep them in the build:

```json
{
  "format": "easel-asset-tags",
  "version": 1,
  "tags": { "seasons/winter.png": ["build"] }
}
```

After a build, the [Build Game window](editor.md#build-game) lists the files that were left out. Not
possible: keeping all assets, leaving out one that is used, and leaving out scripts or pieces of an
atlas that are not used.

## Play in the editor

[**Play**](editor.md#play) opens the current scene with unsaved changes in a new window.
Choose **1 instance** (default) or **2 instances** beside Play. Two games run side by side
in the same window. Drag the center divider to adjust the split, which is 50/50 at first and
[remembered](editor.md#play) for the next window; right-click the divider to make it even again.
Both games keep their share of the available width as the window resizes, including in full screen.
Each has its own page, input and console.
Every click opens another window. The windows follow what you change in the scene, see
[Editing while the game runs](#editing-while-the-game-runs), and close with the project.

[**Play in Editor**](editor.md#play-in-editor) runs one game in the **Game** tab of the editor instead. That
game is served in the same way, so all below is true for it too, except that it keeps the scene that it
started with, and that its Static objects are not merged.

Easel gives each player the lowest free number in the project, starting at **1**. Closing player
1 while player 2 runs frees 1 for the next launch. Each number has its own browser profile for
all scenes of that project. Persistent cookies, local storage, IndexedDB and console filters
survive closing Easel. Session cookies still follow browser rules. Moving the project to a new
path gives it new profiles.

For example, launch twice with **1 instance** to sign in as players 1 and 2. Close both windows,
choose **2 instances** and launch once. The left game uses profile 1 and the right uses profile 2.
If both are still open, another pair gets 3 and 4.

Profiles live in Easel's user data under `Partitions/play-<id>-<number>/`, outside the project.
`<id>` is the first 16 hex digits of SHA-256 of the absolute project path (lowercase on Windows).
Play uses `127.0.0.1` and a stable port from 20000 to 39999 (20000 plus the first eight hex
digits as a number modulo 20000). If that port is busy, free it and press Play again. Changing
ports would change the storage origin.

A play window is not the game's own page:

- Play skips `index.html` and `src/main.js` so it can load the scene open in the editor.
  If the project has `src/ui/index.js`, Play imports it, calls its named export
  `showLoading(screen)` if there is one, and calls `mountUi(app)` with the PlayCanvas
  Application before scripts and the scene load ([Loading screen](ui.md#loading-screen)).
  Save a [Vue component](ui.md) to see Vite update it in each window.
  Projects without that entry run as before.
- Play uses the same render layers, ambient light and scene lights as `src/main.js`.
- [Game Settings](game-settings.md) controls display and input. `window.pc` is the engine, with
  `pc.app` the running app, for classic scripts.
- Every script file of the project is loaded through a Vite server like `npm run dev`, so
  TypeScript, packages and the project's Vite config work. A file that fails to load is reported
  and the others still run. `.mjs` files in `public/` are loaded as modules, other scripts there as
  classic scripts.
- Before `npm install` has been run, Easel supplies Vite, PlayCanvas, Rapier, Vue 3 and the Vue plugin for Vite. Scripts that import
  other packages need them installed.
- Editing a script reloads running games. They start over with the scene as it is in the editor by
  then, and so does `F5`.
- Without an enabled camera the window says "No camera is rendering. Add a Camera to the scene."
- Before its game starts, a window can wait for a [package that prepares something](editor-packages.md#play).
  It says for which, and **Start Without Waiting** starts all games that wait right away.

Click a game to focus it. `F5` starts just that game over. `F12` or `Ctrl+Shift+I`
(`Cmd+Option+I` on macOS) toggles its developer tools. The same shortcuts with `J` or `C`
also work. Right-click a game and choose **Inspect** to inspect the element under the pointer.
`F11` toggles full screen for the whole window. `Ctrl+R` (`Cmd+R` on macOS) puts the window back to its
[first size and place](editor.md#play), unless the game has locked the mouse. So a game that does not lock
it cannot use `Ctrl` with `R` in a Play window.

The **Console** along the bottom of each game counts what the game printed: grey logs, blue
info, yellow warnings, red errors. Clicking it shows the messages. Each kind can be shown or
hidden, text can be searched, and scripts can be chosen to show only (**Only**) or hide
(**Hide**). The message list scrolls with a thin dark scrollbar, as does what packages print. Clicking the script name next to a message shows only that script; `Alt`+click hides
it. Messages of the engine come from **engine**. The filters stay when the game starts over. The
console hides while that game's developer tools are open. The other game's console stays visible.
Errors, warnings and logs also go to the [Console of the editor](editor.md#status-line-and-console),
where a double click opens the script at the line.

Where a long script name leaves too little room beside a message, the name goes to a line of its
own below it, on the right.

Each message ends with the place in the project that printed it, such as `health.ts:24`. Click it to
open that line in the [code editor](#code-editor). The arrow before a message shows or hides its
stack: the calls that led to it, the innermost first, each with a link to its line. The places in the
text of an error are links themselves, so it has an arrow only if there are other calls. The same
message printed by other calls has a row of its own, so a function that is called from two places can
be told apart. [What a stack has](editor.md#status-line-and-console) is the same as in the editor. If
the code editor cannot be started, the console says why. A game on a
[phone](editor.md#test-on-a-phone) has no places, stacks or links.

Packages can [show what they print](editor-packages.md#consoles) on the right side of the open console. Each has a button in the toolbar
that hides and shows it, which is remembered for each player.

The **Time** button in the open console's toolbar shows or hides when each message was printed, as
local time of day before it, such as `14:03:07.042`. It is off at first and struck through while
off, and the choice is remembered. Messages printed while it was off have their time too. A
message repeated in a row shows the time of the last repeat. What packages print has no times.

The tilde key (`` ` `` / `~`, left of `1` on a US keyboard) cycles what the game window shows:

1. A game starts with the **Console** button only.
2. The first press adds the frame rate next to it, such as `FPS min 52 · avg 60 · max 61`. It
   covers the last 5 seconds and updates twice a second. **avg** is frames divided by time; **min**
   and **max** come from the slowest and fastest single frame.
3. The second press hides both, closing the console if it is open. New messages are still
   collected.
4. The third press brings back the **Console** button, and the cycle repeats.

Click the frame rate to expand it, and again to collapse it. Expanded, it also shows what a frame costs:

| Line           | What it is                                                                                                                                              | If it is high                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Draw calls** | How many times the graphics card was told to draw something in the last frame, with shadows and effects of all cameras. The Vue interface is not in it. | Make what never moves [Static](scene-format.md#static-objects), share materials, let fewer lights cast shadows. |
| **Triangles**  | How many triangles were drawn in the last frame. Those drawn again for shadows count again.                                                             | Use simpler models, let fewer objects cast shadows.                                                             |
| **Update**     | Processor time for scripts, physics and animations, in milliseconds per frame.                                                                          | Do less in `update` of scripts, use fewer or simpler colliders.                                                 |
| **Render**     | Processor time for preparing what is drawn, in milliseconds per frame. It is not the time that the graphics card needs, which is not shown.             | Mostly the same as for draw calls.                                                                              |
| **GPU memory** | An estimate of the memory that textures and meshes take on the graphics card.                                                                           | Use smaller textures.                                                                                           |

At 60 frames per second there are 16.7 ms for a frame. The numbers update twice a second; the times are
averages since the last update. Play uses the debug build of the engine, so **Update** and **Render** are
lower in the finished game, which does not have this display. The tilde key does not collapse it, and
whether it is expanded is remembered for each player. A game that has locked the mouse has to release it
first, for example with `Esc`. Scripts can read the same numbers from `this.app.stats`, such as
`drawCallCount`; `primitiveCount` is `undefined` in the finished game.

The tilde key works per game window, and starts over when the game does. While the console is open, the frame
rate sits above it. The key does nothing while a text field, `select` or other input has the focus,
or with `Ctrl`, `Alt` or `Cmd` held. It cannot be turned off or changed. The game still receives
the key, so avoid using it as a game control.

### Editing while the game runs

What you change in the scene appears in its open Play windows at once, without a restart and
without saving: moving, rotating or scaling with the gizmos, values in the Inspector, new,
duplicated, deleted, renamed and reordered objects, components, tags, Undo and Redo, the Scene
Settings with baked light, and objects that change because a prefab was saved. While something is
dragged, the windows get about 20 updates a second. The game of
[Play in Editor](editor.md#play-in-editor) does not follow changes and has a **Pause** button of its own.

**Pause while editing**, in the menu of the arrow next to Play, is on by default. The first edit
then holds all Play windows of the scene, so nothing falls while you move and add platforms. They
show **Paused while you edit. Click the game to continue.** at the top. The games go on, all at
once, when any Play window gets the focus, for example with a click in it, and wait again at the next
edit. While they wait, the edits still appear. Turn the setting off to edit while the games run; it
also lets games go on that are waiting. It is saved for you and the project, as
`pausePlayWhileEditing` (`true` or `false`) in [`.easel/user.json`](#settings-in-easel).

A paused game is still drawn, but `update` and `postUpdate` of scripts, the `update` event of the
app, physics, animations, particles and sounds stop. `app.timeScale` does not change, and the time
of the pause is not in the `dt` that follows. What does not come from the engine goes on: the Vue
interface, `setTimeout`, `setInterval`, promises and network messages. Scripts on objects that are
added during a pause run `initialize` right away and `update` when the game goes on. The pause is
only in Play windows; a built game never has it.

Only what was edited changes. The rest stays as the game made it:

- A new value replaces what the game made of that value, and nothing else. After changing the color
  of a door, a door that a script opened is still open; after moving it, it is where it was put.
- Physics: a body that is moved, rotated, scaled or gets another parent is at rest, with the whole
  transform of the scene: position, rotation and scale, also those that were not edited. So after
  moving a crate that fell over, it stands upright again. Bodies below it in the Hierarchy go back
  to their transform in the scene too, and go along. A change to Collider, Rigidbody or Character
  Controller makes the body again with the speed it had, so get it from `entity.physics` each time
  instead of keeping `entity.physics.body` in a variable. Other bodies go on, and wake up if they
  slept.
- Scripts keep running. A changed attribute is set on the running script, which hears about it by
  event, with the new value and the one before. A script that uses an attribute only in
  `initialize` can follow it like this:

  ```js
  initialize() {
    this.grow(this.size);
    this.on('attr:size', (value, previous) => this.grow(value));
    // For every attribute: this.on('attr', (name, value, previous) => { … });
  }
  ```

  These events only happen while editing a running game. `initialize` runs for objects and scripts
  that are added, not again for the others. Removed ones fire `destroy` as usual.

- Changing the mesh or materials of a Mesh Renderer, or a Sprite, Particle System, Gaussian Splat,
  Animation or Sound component makes that component again, so animations, particles and sounds start
  over. Only switching it on or off does not, nor do the speed of an animation and the volume, pitch
  and loop of a sound. Cameras, lights and UI components change in place.
- An object that the game destroyed stays away when it is edited. Prefabs that scripts created with
  `addPrefab` do not change. A game that destroyed the root of the scene, for example to load another
  scene, no longer follows the editor until `F5`.

Changes to materials (`*.material.json`) and post-processing profiles (`*.postprocessing.json`) made in
the Inspector appear at once too, saved or not, on everything that uses the file. A changed profile replaces what
scripts changed with `camera.postProcessing.set`.

These need a new Play or `F5`: Game Settings, texture settings, font settings, sprites, animation graphs, asset tags
and files that were replaced on disk. [Unsaved changes](editor.md#saving-files) of them are in the
game then too. Script files that were added after the window opened need a
new Play. Changes in prefab mode appear when the prefab is saved. Windows follow the scene they were
opened for until you open or create another scene in the editor, even if you come back to it; then
press Play again. Games [on a phone](#testing-on-a-phone) do not follow the editor. Changes made in
a Play window are never written to the scene.

### Testing on a phone

The [phone button](editor.md#test-on-a-phone) next to Play serves the same page as a play window,
with the same loader, settings, scripts and Console, to browsers on the local network. The
differences:

- The game is at `/` of `http://<IPv4 address of the computer>:<port>/`. The port is from 10000 to
  19999 (10000 plus the number that gives Play its port, modulo 10000), or the next free one if it
  is busy. The project always gets the same port otherwise, so the phone keeps the game's local
  storage.
- Any number of phones can open the address. Each has the storage of its own browser; there are no
  numbered profiles.
- The address is `http`, not `https`, and not `localhost`, so browsers turn off what needs a
  [secure context](https://developer.mozilla.org/docs/Web/Security/Secure_Contexts): WebGPU (the
  game uses WebGL 2 instead), `crypto.randomUUID()`, `navigator.clipboard`, service workers, the
  camera and microphone, and on many phones the motion sensors.
- Touch works through `app.touch` and Elements when **Touch** is on in
  [Game Settings](game-settings.md).
- It does not [follow what you edit](#editing-while-the-game-runs).

While the server is on, everyone on the same network can open the game and read the source files of
the project, as with `vite --host`. Use it on networks you trust. Mobile data and most guest
Wi-Fi cannot reach it.
