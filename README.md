<p align="center"><img src="resources/icon.png" alt="Easel" width="128" /></p>

# Easel

A desktop scene editor for the [PlayCanvas](https://playcanvas.com) engine, laid out like Unity.
It runs locally as an Electron app and is written in TypeScript.

> Early days: you can build scenes from built-in meshes and your own models, add materials,
> animations and the scripts of your project to them, save them and play them. More components,
> such as lights and physics, come later.

Everything Easel does, and every file it reads and writes, is described in [docs/](docs/README.md).

## Features

- **Unity-style layout**: Hierarchy, Scene, Inspector and Project panels, resizable. Drag them by
  their tabs to [arrange them](#arranging-the-panels) any way you like.
- **Projects** are ordinary Vite + PlayCanvas apps: create one, or open one you already have.
- **GameObjects and components**: every GameObject has a Transform, which cannot be removed.
  The other components are **Mesh Renderer**, **Anim**, **Camera** and the scripts of your project.
- **Script attributes** work like in the PlayCanvas editor, from the same JSDoc tags.
- **Prefabs and prefab variants** with overrides: drag an object from the Hierarchy to a folder in
  the Project panel to make one.
- **Project files**: drag files in from your desktop, create folders, and rename, move and delete
  files in the Project panel.
- **Models**: drop a `.glb` or `.gltf` file on the Project panel and it becomes meshes, materials,
  images, animation clips and a prefab. Skinned meshes follow their bones.
- **Materials and textures**: make materials in the Project panel and edit them in the Inspector,
  one for each slot of a mesh. Every image has settings for filtering, wrapping, mipmaps and sRGB.
- **Post-processing**: bloom, vignette, film grain, color grading, depth of field and ambient occlusion in a
  profile that you make in the Project panel and drag onto a camera
  ([the docs](docs/post-processing.md)).
- **Animation**: an Anim component plays clips, or an
  [animation graph](#animating-a-model) with states, timed transitions and conditions.
- **Play** the open scene in its own window, as many at once as you like, or
  [on your phone](#playing-on-a-phone) by scanning a QR code.
- **Build** a finished web version of the game into a folder or zip file, or a Windows app that players
  start without installing anything, with the scenes and start scene you choose. Each build gets a version and is kept, so you can test an old one again
  ([the docs](docs/editor.md#build-game)).
- **Multiplayer** is a [package](https://github.com/IgnasRazanskas/easel-multiplayer). Rules are written once in
  scripts, for playing alone, hosting and a server of its own ([the docs](docs/packages.md#multiplayer)).
- **Packages** share scripts, prefabs and assets between projects ([the docs](docs/packages.md)). Drag
  those of others from [easel.ignasr.com](https://easel.ignasr.com/packages/) into the editor. They
  can also [extend the editor](docs/editor-packages.md) with panels, tools and a sidebar in the Scene
  view, Inspector sections and commands.
- **Version control** with Git: commit, switch branches and look through the history in a panel of
  the editor, which compares and merges scenes by object
  ([the docs](docs/version-control.md)).
- **AI Code** in a panel of the editor: chat with Claude or ChatGPT, on your own plan, while it
  builds scenes and prefabs, writes scripts and plays the game to find errors. It runs Claude Code or
  Codex, whichever you have installed, and you choose for each chat. What it changes shows at once
  and is saved, which clears the undo history. Instead, the project is kept from before and after
  each of the last messages, and a timeline takes you back to any of them. Or write down all that you
  want to have made: the AI groups it, finds out what comes first, picks a model for each group and
  works through the list, also across a reset of your usage limit
  ([the docs](docs/claude-code.md)).
- **Changelog** next to the list of projects: what is new in each version of Easel, with a bubble when
  there is one to update to.
- **Built-in meshes** (Cube, Sphere, Capsule, Cylinder, Cone, Plane, Torus) that ship with the
  editor, so any project can use them. Drag one into the Scene view or Hierarchy, or double-click it.
- **Click to select**: clicking an object's mesh selects it (the mesh is its click shape).
- **Component icons**: cameras, lights, particle systems, sounds and audio listeners have icons in
  the Scene view, drawn over everything and always the same size. Click one, or drag a box over it,
  to select its object. Each kind can be turned off in the Gizmos menu.
- **Scene icons and labels**: click the icon next to an object's checkbox in the Inspector to mark it
  in the Scene view with a colored icon or its name. The game never shows them.
- **Static objects**: tick **Static** on a map in the Inspector, and the game draws its many pieces
  together, which is much faster.
- **Hierarchy colors**: right-click an object ▸ **Color** to color its row and those of its children,
  like layers in Photoshop.
- **Field of view**: a selected camera shows lines around what it sees in a 16:9 game window, up to
  5 units away.
- **Gizmos** to move, rotate and scale the selection, in Global, Local, Normal, View or Parent
  space, chosen from a menu in the toolbar.
- **Scene view options**, above the view: draw the scene **Shaded** or as a **Wireframe**, and
  turn **Shadows** on. They change only what you see in the editor.
- **Picks up where you left off**: each project [remembers](#what-easel-remembers-about-a-project) the
  view of its scenes and how you had things set up.
- **Multi-selection**: Ctrl+click, Shift+click in the Hierarchy, or drag a box in the Scene view,
  Hierarchy or Project panel.
  The Inspector edits all selected objects at once.
- **Undo/redo** for every edit, including component values.
- **Endless grid** that fades out with distance.
- **Scenes** save to readable, versioned JSON (`*.scene.json`).

## Controls

| Action                      | Input                                                         |
| --------------------------- | ------------------------------------------------------------- |
| Select                      | Left-click a mesh, or click in Hierarchy                      |
| Add / remove from selection | `Ctrl` + click (Scene view or Hierarchy)                      |
| Select a range              | `Shift` + click in Hierarchy                                  |
| Box select                  | Left-drag on empty space (`Ctrl`/`Shift` to add)              |
| Find any action             | `Ctrl+T`, then type what you want to do                       |
| Move / Rotate / Scale       | `W` / `E` / `R`                                               |
| Gizmo space                 | Toolbar menu; `X` toggles Global                              |
| Look around                 | Hold right mouse and drag (the cursor hides and stays put)    |
| Fly                         | Hold right mouse + `W` `A` `S` `D` `Q` `E` (`Shift` = faster) |
| Orbit                       | `Alt` + left drag                                             |
| Pan                         | Middle drag                                                   |
| Zoom                        | Mouse wheel                                                   |
| Frame selection             | `F`, or double-click in Hierarchy                             |
| Scrub a value               | Drag the X / Y / Z label in the Inspector (`Shift` = finer)   |
| Rename                      | `F2`, or double-click the name in Hierarchy                   |
| Duplicate / Delete          | `Ctrl+D` / `Delete`                                           |
| Rename / Delete a file      | `F2` / `Delete` after clicking it in the Project panel        |
| Copy / Cut / Paste objects  | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` (children come along)          |
| Select all                  | `Ctrl+A` in the Hierarchy, Scene view or Project panel        |
| Undo / Redo                 | `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z`                         |
| Deselect                    | `Esc`                                                         |
| New / Open / Save / Save As | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S`               |
| Play in a new window        | `Ctrl+P`, or the toolbar button                               |
| Version control             | `Ctrl+Shift+G`                                                |
| AI Code                     | `Ctrl+Shift+L`                                                |
| Fullscreen a panel          | `Shift` + `Space` with the mouse over it, and again to return |

Drag a row in the Hierarchy onto another to parent it, or above/below it to reorder. To drag a row
that is not selected, take it by its name or icon: a drag that starts next to the name draws a
selection box, as it does below the rows. `Esc` while dragging a box brings back what was selected.

Copying an object copies its children and every component value too. Paste puts the copy next to
the selected object; **Paste As Child** in the Hierarchy's right-click menu puts it inside. To copy
one component, right-click its header or use the three dots: **Copy Component**, then **Paste
Component Values** on another object's component of the same kind, or **Paste Component As New**
to add it. Select All acts on the panel you clicked last, so it never selects the editor itself.

### Arranging the panels

Drag the tab of a panel to move it. What is highlighted while you drag is where it goes:

- In the **middle** of another panel, or among its tabs, the two share that place and you switch
  between them with their tabs. Drag a tab sideways to change the order.
- Near a **side** of another panel, it goes next to that panel.
- At the very **edge** of the window, it goes along that whole side.

`Esc` while dragging leaves everything as it was. To drop something in a panel that is behind
another, hold it over the tab of that panel for a moment. Easel remembers the arrangement for all
projects; **View ▸ Reset Layout** goes back to the one it came with.

`Shift` + `Space` fills the window with just the panel under the mouse. Press it again to get the
others back, or hold it for a quick look: they return when you let go.

## Projects

A project is the folder of a Vite app that uses PlayCanvas: the one with `package.json` in it.
Easel starts with a list of your projects, the one you opened last at the top.

- **New Project** creates one with a starter scene and a sample script. Press Play to try it. Run
  `npm install` and `npm run dev` in its folder to play it in a browser.
- **Open Project…** opens a project you already have. The only files Easel writes are the scenes
  you save, your prefabs, scenes that contain a prefab you changed, what you change in the
  Project panel, and [its own settings](#what-easel-remembers-about-a-project) in `.easel/`. It runs
  code of the project (its scripts and Vite config) only when you press Play or test on a phone.
- Click a project in the list to open it with the scene you left it with. The buttons next to it
  show its folder in Explorer, or take it off the list without touching its files.

All of this is in the editor's **File** menu too; **All Projects…** goes back to the list.

Easel looks through the folder again each time you come back to its window, so a script you just
edited is up to date. It skips `node_modules`, folders starting with a dot, and build output.

### What Easel remembers about a project

Settings of the editor are in the `.easel/` folder of the project. The game never uses them. There
are two kinds:

| File                  | Whose it is                              | Commit it? |
| --------------------- | ---------------------------------------- | ---------- |
| `.easel/project.json` | Shared by all who work on the project    | Yes        |
| `.easel/user.json`    | Yours: how you left the project in Easel | No         |
| `.easel/chats/`       | Yours: your chats in AI Code             | No         |
| `.easel/tasks/`       | Yours: your task list in AI Code         | No         |
| `.easel/snapshots/`   | Yours: versions to go back to            | No         |

Easel adds `.easel/.gitignore`, which keeps `user.json` out of Git; commit that file too. With another
version control system, ignore `.easel/user.json` and `.easel/chats/` yourself.

- **Yours** are, for each scene, where the view was and which objects were collapsed in the Hierarchy;
  and for the project the draw mode and shadows, the tool, the gizmo space, and the zoom and
  folders of the Project panel, the fly speed of the camera and the number of Play instances. They are
  saved by themselves. To start afresh, delete the file while the project is closed.
- **Shared** is for now only `startScene`, the scene that opens for someone who has not had a scene of
  the project open before, such as `"public/scenes/Main.scene.json"`. New projects have it. There is
  no window for it yet, so edit the file to change it. Easel follows the scene if you move it in the
  Project panel.

How the panels are arranged is the same for all projects, so it is not in here.

### Files in the Project panel

**Assets** is the project's `public/` folder, with everything in it, and its **scripts** folder is the
project's `src/scripts/`. After a gap comes what is **Built-in**: you can use that, but not change it.

- Click the arrow of a folder to show or hide the folders inside of it.
- The slider above the files zooms: smaller or larger tiles, and all the way to the left a list.
- **Search** above the files looks through all folders, the built-in meshes too, for names with
  all the words you type. `Esc` or opening a folder ends the search.
- Right-click a folder or empty space for **New Folder**, and a file or folder to **Rename** or
  **Delete** it. Deleted files go to the Recycle Bin (Trash on macOS and Linux).
- **Show in Explorer**, in the same menus, opens your file manager with that file or folder
  selected.
- Drag files and folders from your desktop onto a folder, or among the files, to copy them into the
  project. A `.glb` or `.gltf` model is split into its meshes, materials, images, animation clips and
  a prefab to drag into your scene.
- Drag files and folders onto another folder, on the left or among the files, to move them. Nothing
  is ever replaced: if the name is taken, the files stay where they are.
- The Inspector describes what you select: the size and number of files in a folder; the type, size
  and date of a file; the objects and components of a prefab; the attributes of a script. Objects
  stay selected meanwhile; click one to see it in the Inspector again.

When you move or rename an asset, Easel updates the scripts in your scenes and prefabs that use it.
It does not change code, so paths you wrote there, such as the scene your game starts with, are
yours to update.

Scripts are files like all others: put them in folders, and rename, move and delete them. Objects
keep their scripts, but if code imports a file you moved, update that `import`. Only the **scripts**
folder itself stays, and files cannot move between it and the rest of Assets: the game builds the
code in there, and loads all other files as they are. Scripts that are elsewhere in your project are
listed there too, so you can add them to objects, but not changed.

### Playing the game

**Play** in the middle of the toolbar starts the open scene in a window of its own, with the
changes you have not saved yet. Click it again for another instance, for example to test a
multiplayer game with several players. What you change in the scene appears in them at once, without
a restart, and they close when you close the project. The games pause while you edit, until you click
one; the arrow next to Play turns that off (**Pause while editing**). In a game window, `F5` starts
over, `F11` is full screen, and `F12` or `Ctrl+Shift+I` (`Cmd+Option+I` on a Mac) opens the
developer tools, as in a browser; so do `Ctrl+Shift+J` and `Ctrl+Shift+C`.

- The **Console** at the bottom of a game window counts what the game printed: grey for logs, blue
  for info, yellow for warnings and red for errors. Click it to see the messages. Show or hide each
  kind, search for text, and choose the scripts whose messages to show only (**Only**) or to hide
  (**Hide**); click the script name next to a message to show only that script, or Alt+click it to
  hide it. Messages the engine prints come from **engine**. The filters stay when the game starts
  over. The console hides while the developer tools are open, which have a console of their own.
  Click the line at the end of a message, such as `health.ts:24`, to open it in your code editor, or
  the arrow before it to see the calls that led there.
- The line at the bottom of the editor shows errors and warnings of your code, the open scene and
  running games. Click it for the full list, and double-click a message to go to the line or object.
  Select a message of a game to see the calls that led to it, and click one to open it.
- The tilde key (`` ` `` / `~`) adds the frame rate (min, average and max) next to the Console,
  press it again to hide both, and once more to bring the Console back. Click the frame rate to also
  see draw calls, triangles, update and render times and GPU memory.
- The game is shown by the cameras in the scene, so add a **Camera** first.
- All scripts of the project are loaded, through a Vite server like the one of `npm run dev`:
  TypeScript, packages and your Vite config work, and running games reload when you edit a script.
  Before `npm install`, Easel uses its own Vite and PlayCanvas; scripts that import other packages
  need them installed.
- Your own page and `src/main.js` do not run. What they set up, such as lights, physics or HTML
  for menus, is missing here; Easel adds the lights new projects have.

### Playing on a phone

The **phone** button next to Play starts a server with the open scene and shows a QR code. Scan it
with a phone on the same Wi-Fi to play there. The **QR code** button shows the code again, with the
scene as it is by then. Click the phone button once more to stop the server; closing Easel stops it
too. If the page does not open, allow Easel through the firewall of your computer. While the server
is on, others on the network can open the game and the project's source files as well. See
[the docs](docs/editor.md#test-on-a-phone) for more.

### Scripts as components

Every script in the project is listed under **Add Component**, in the **Scripts** folder and the
folders inside of it, like in the Project panel. The search field has the focus when the list
opens: typing finds scripts and components in all folders. To add a script from the Project panel
to the selected objects, double-click its file, or drag it to the Inspector to put it between two
components. Drag the header of a component, or use **Move Up** and **Move Down** in its menu, to put
the components in another order; the Transform stays first. A component is collapsed or expanded
for all objects. Both kinds of PlayCanvas script work: classes that extend `Script`, and
`pc.createScript('name')` with `attributes.add`. Easel reads the source without running it.

```js
import { Entity, Script } from 'playcanvas';

export class Turret extends Script {
  static scriptName = 'turret';

  /**
   * Shots per second.
   * @attribute
   * @range [0, 20]
   */
  fireRate = 2;

  /**
   * @attribute
   * @type {Entity}
   */
  target;
}
```

- The Inspector has fields for numbers, text, checkboxes, vectors, colors, enums, assets,
  entities, lists and JSON groups. The tags `@title`, `@range`, `@step`, `@precision`,
  `@placeholder`, `@resource`, `@visibleif` and `@enabledif` work as well.
- Asset attributes offer the files in the project's `public/` folder.
- Drag an object from the Hierarchy onto an entity attribute, or click the field to pick one.
- Curves cannot be edited yet; the game uses the ones written in the script.

### Prefabs

The Project panel shows the folders of the project under **Assets**. Drag an
object from the Hierarchy into one to save it, with its children, as a prefab
(`Enemy.prefab.json`). The object becomes an instance of the prefab: it turns blue, and follows
changes to the prefab. Drag a prefab into the Scene view or the Hierarchy, or double-click it, to
add another instance.

Dragging an instance into a folder again asks what you want:

- **Replace** writes the changes you made to the instance into its prefab.
- **Create Variant** saves them as a new prefab that still follows the first one in everything
  else. Variants can have variants of their own.
- **Create New Prefab** makes one that has nothing to do with the old one.

Drop an object on a prefab instead of next to it to replace that prefab with the object.

Whatever you change on an instance is an override: it stays when the prefab changes. The Inspector
shows overrides, names and values, in bold with a blue bar, and so are the titles of their
components. In the Hierarchy, the names of objects with overrides are bold, as are objects added to
an instance and objects that something was removed from. Right-click a value or title to **Apply**
it to the prefab or **Revert** it, or use the **Overrides** button for the whole instance. The name,
position and rotation of the instance itself are never overrides. **Prefab ▸ Unpack** in the
Hierarchy's right-click menu disconnects an instance.

Prefabs are saved right away, without `Ctrl+S`. `Ctrl+Z` undoes a change to a prefab in its file
too; undoing the creation of a prefab disconnects the object but leaves the file. Scenes contain a
copy of the prefabs in them, so Easel also updates your other scenes when a prefab changes.

### Models and materials

Drag a `.glb` or `.gltf` file from your desktop into the Project panel. It becomes a folder with its
meshes, materials, images and animation clips, and a prefab with all its objects: drag that into
your scene. From then on they are ordinary files that you can rename, move and use on their own.
Export models in other formats, such as `.fbx`, as `.glb` first.

Right-click a folder for **New Material**, or select one that came with a model, and the Inspector
shows its color, images, metalness, gloss, transparency and the rest. A Mesh Renderer has a field
for each material slot of its mesh. Select an image for its filtering, wrapping, mipmaps,
anisotropy and sRGB setting. These changes are saved right away, and `Ctrl+Z` undoes them too.

Compressing images with Basis and meshes with Draco is not possible yet.

### Animating a model

A model with animation clips gets an **Anim** component that plays one of them. Set its clip, speed
and whether it starts by itself in the Inspector. To go from one clip to another, such as from
standing to walking, right-click a folder for **New Animation Graph**, double-click it, and:

1. Right-click the empty space for **Add State With Clip**, once for each clip.
2. Add a parameter on the left, such as `moving`.
3. Drag the dot at the edge of a state onto another one to make a transition, and give it a duration
   and a condition, such as `moving == true`.
4. Choose the graph in the Anim component of your model.

Your script decides what happens with `this.entity.anim.setBoolean('moving', true)`.

### Loading scenes in your game

New projects come with `src/easel/load-scene.js`, which turns a scene file into entities, and
`load-assets.js`, which loads the models and materials in it. To use scenes in a project you
already have, copy both files from [the template](src/main/projects/template/src/easel/) into one
folder, save your scenes below `public/`, and register your scripts before loading one:

```js
import { loadScene } from './easel/load-scene.js';

app.scripts.add(Turret);
await loadScene(app, 'scenes/Main.scene.json');
```

Prefabs in a scene are loaded with it. To add more of them while the game runs:

```js
import { addPrefab, loadPrefab } from './easel/load-scene.js';

const enemy = await loadPrefab('prefabs/Enemy.prefab.json');
const entity = await addPrefab(app, enemy, { position: new Vec3(0, 0, 5) });
```

## Getting started

Installers for Windows, macOS (Apple chips) and Linux are on the
[releases page](https://github.com/IgnasRazanskas/easel-editor/releases). They are not signed, so
Windows and macOS warn before the first start: choose **More info ▸ Run anyway** on Windows, or **Open
Anyway** in System Settings ▸ Privacy & Security on a Mac.

To run Easel from its source instead, you need Node.js 22.13 or newer (see `.nvmrc`).

```sh
npm install
npm run dev
```

| Script             | What it does                                                                 |
| ------------------ | ---------------------------------------------------------------------------- |
| `npm run dev`      | Starts the editor with hot reload                                            |
| `npm run build`    | Builds into `out/`                                                           |
| `npm start`        | Runs the built app                                                           |
| `npm run package`  | Builds, and makes an installer for your system in `dist/`                    |
| `npm test`         | Unit tests (Vitest)                                                          |
| `npm run test:e2e` | Launches the built app and drives it (Playwright); run `npm run build` first |
| `npm run check`    | Typecheck, lint, format check and unit tests, as CI does                     |
| `npm run release`  | [Releases](CONTRIBUTING.md#releasing) a new version                          |

## How it is organised

```
src/
  main/        Electron main process: windows, native menus, file dialogs
    projects/  Creating, opening and scanning projects, reading their scripts, and the files with
               their settings (`settings.ts`)
    play/      Game windows, and the Vite server they load the project's scripts from
      runtime/ The page in those windows. It runs in the browser, next to the project's code
    claude/    Runs Claude Code and Codex, keeps the chats and the versions of the project to go back
               to, and has the instructions they get about Easel (`instructions.md`). The tools they
               have are in `shared/claude-tools.ts` and `ui/claude-tools.ts`
  preload/     Exposes a small typed API (window.easel) to the editor
  shared/      Types and data used by both sides (IPC contract, built-in assets)
  renderer/src/
    core/      Scene model: GameObject, components, Scene, serialization, editor state.
               No rendering, so it is unit-tested in Node.
      prefabs/ Prefabs, their instances and overrides
    viewport/  PlayCanvas scene view: mirrors the core scene, camera, picking, gizmos
    ui/        Panels and widgets, plain DOM + TypeScript. `dock-tree.ts` describes how the
               panels are arranged, `dock.ts` shows that. `user-settings.ts` describes what is
               remembered for the user, `remember-view.ts` does it
    extensions/ What packages can add to the editor: `editor-api.ts` describes it for them, and
               `extension-host.ts` starts and stops them
    launcher/  The list of projects the app starts with, and the changelog next to it
e2e/           End-to-end tests against the real Electron app
scripts/       Releasing a new version
```

The core scene is the source of truth. The viewport and panels listen to its change events and
update themselves; edits from the gizmo or inspector go back through the core model.

Undo works by recording those change events: each one carries its old and new state, so
`core/history.ts` can reverse any of them without knowing what feature made it. Group a user
action into one undo step with `editor.history.transact(label, fn)`, or `begin`/`end` for
continuous edits like drags.

To add a component: create a class extending `Component` in `core/components/` that declares its
properties (plain data) in the constructor and changes them only through `setProperties`; that
is all it takes for saving, the Inspector refresh and undo to work. Register it in
`core/components/registry.ts`, mirror it in `viewport/scene-sync.ts`, and add its fields in
`ui/inspector-panel.ts`.

### Scene file format

```json
{
  "format": "easel-scene",
  "version": 1,
  "name": "Arena",
  "objects": [
    {
      "id": "…",
      "name": "Cube",
      "parent": null,
      "components": [
        { "type": "transform", "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
        { "type": "mesh-renderer", "mesh": "builtin:cube" },
        { "type": "script:turret", "enabled": true, "attributes": { "fireRate": 2 } }
      ]
    }
  ],
  "scripts": { "turret": { "attributes": { "fireRate": { "type": "number" } } } }
}
```

Parents come before their children. Rotation is Euler angles in degrees. Attribute values are
stored the way PlayCanvas stores them: vectors and colors as lists, entities as the object's
`id`, assets as a path below `public/`. `scripts` holds the types of the attributes, which the
engine needs to turn those values back into vectors, entities and assets.

Prefab files look the same, with the format `easel-prefab`, no `name` (that is the file's name) and
one root object. The id of that root is the id of the prefab, so prefabs can be renamed and moved.
Objects of an instance are saved in full and say where they come from:

```json
"prefab": { "id": "…", "object": "…", "overrides": ["camera.fov", "script:turret.enabled"] }
```

`id` is the prefab, `object` the object in it, and `overrides` what differs from it. The root of an
instance can also have `removed`, the objects of the prefab that were deleted from the instance. A
variant is a prefab whose root has `prefab`. Overrides are found by comparing an instance with its
prefab (`core/prefabs/overrides.ts`), so editing code does not need to know about prefabs.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)

Games made with Easel do not have to credit it. The files that Easel puts into a game may be used, changed
and shared as part of that game without the copyright and license notice.
