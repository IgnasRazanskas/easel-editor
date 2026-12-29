# Extending the editor

A [package](packages.md) can add to Easel itself: panels, tools and a sidebar in the Scene view,
sections in the Inspector, menu commands with shortcuts, and controls that look like those of Easel.
It can also change the panels that are there. Everything works in each project that links the
package, once the user [allows it](packages.md#extending-the-editor). None of it is in games.

## Getting started

1. In the Package Manager, choose **New Package…**, or select a package in a folder of your own.
2. Choose **Add Editor Code**. It writes `editor/index.js`, which adds a section to the sidebar and
   a command, and `editor/easel.d.ts`, the types of everything on this page. Later, **Update Types**
   writes the types of a newer version of Easel.
3. **Import** the package into a project to run it.
4. Change the code, and go back to the window of Easel. The package starts again by itself.

The module exports `activate`, which gets the API when a project is open:

```js
// editor/index.js
// @ts-check
/** @param {import('./easel').Easel} easel */
export function activate(easel) {
  easel.commands.add({ id: 'hello', title: 'Say Hello', run: () => easel.notify('Hello!') });
}
```

Everything that is added goes away by itself when the package is changed, removed from the project
or turned off. For things outside of the API, such as a timer or a listener on `window`, return a
function from `activate`, or pass one to `easel.onStop(() => …)`. `activate` can be `async`; Easel
does not wait for it.

`easel.apiVersion` is the version of this API as a number. It is the one that Easel has for a package
that [says which it needs](packages.md#what-a-package-needs), and 1 for others.

### Files and imports

- The entry is `index` in `editor/`, with `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.jsx` or
  `.tsx`. There can be only one. TypeScript needs no build.
- It can import files of the package, also JSON and `.css`. Style sheets are added to the window and
  taken away with the package. Give classes a prefix, because they are shared with Easel.
- `import { Vec3 } from 'playcanvas'` gives the engine of the editor itself. Never copy the engine
  into the package: its objects would not fit those of the Scene view.
- Other names cannot be imported, also if `node_modules` has them. Copy a library into the package
  as one ES module instead.
- `easel.package.url('images/tree.png')` is the address of a file in the package, for `<img>` and
  `fetch`. `easel.package.file('tools/bake.mjs')` is where it is on this computer, for
  [programs](#programs). `easel.package` also has `name`, `title` and `version`.

### Outside of the window

Three parts of the API reach further than the window of Easel: [programs](#programs),
[files of the project](#files-of-the-project) and [Build Game](#build-game). A package lists which it uses
in its `package.json`:

```json
{ "name": "tree-baker", "easel": { "api": 2, "uses": ["programs", "files", "build"] } }
```

`"ai"` can be on the list too. It is for [tools for the AI](#tools-for-the-ai), and for
[instructions and docs](packages.md#telling-the-ai-how-to-use-a-package), which need no code.

The user is asked about [what is on the list](packages.md#what-it-may-do-outside-of-the-window). A call
that is not on it, or that the user did not allow, throws an error that says so. If you add something to
the list, Easel asks again, and starts the package again once it may.

### Errors

An error in a package never stops Easel. It is shown once as a notification, and as **Package** in
the [Console](editor.md#status-line-and-console) until the package starts again or is gone. After an
error in `activate`, nothing of the package stays. A tool that throws is stopped, and a drawing that
throws is removed. **View ▸ Toggle Developer Tools** has the stack of an error, and shows what
`console.log` prints.

An `id` has letters, digits, `-` and `_`, and is used once for each kind of thing in a package.

## Panels

```js
const view = easel.views.add({
  id: 'rooms',
  title: 'Rooms',
  beside: 'inspector',
  mount(element) {
    const list = document.createElement('ul');
    const show = () =>
      list.replaceChildren(
        ...easel.scene
          .objects()
          .map(({ name }) => Object.assign(document.createElement('li'), { textContent: name })),
      );
    show();
    element.append(list);
    const listener = easel.scene.on('changed', show);
    return () => listener.remove();
  },
});
view.show();
```

`mount` fills the empty panel once, and can return a function to clean up. The panel is a tab like
every other: users [move, close and reopen it](editor.md#arranging-the-panels) with **Add Tab**, and
Easel remembers where it is. It opens by itself the first time, as a tab next to `beside`
(`'inspector'` by default), unless `open` is `false`. `view.isShown` tells whether it can be seen
now, and `view.remove()` takes it away.

To change a panel of Easel:

- `easel.views.extend('hierarchy', { place: 'bottom', mount })` adds a strip above (`'top'`, the
  default) or below what is in the panel.
- `easel.views.element('project')` is the element of a panel, for every other change. What is inside
  it can be different in each version of Easel, so prefer the rest of the API.
- `easel.views.addStyle('.tree-row { font-size: 13px }')` adds a style sheet to the window.
- `easel.views.show('console')` brings a panel to the front.

The names of the panels are `hierarchy`, `scene`, `inspector`, `project`, `animGraph`,
`versionControl`, `claude` (AI Code) and `console`.

## Scene view

### Sidebar

```js
easel.sceneView.addSection({
  id: 'blocks',
  title: 'Blocks',
  mount(element) {
    element.append(easel.ui.button('Add', () => addBlock()));
  },
});
```

The [sidebar](editor.md#sidebar-and-tools-of-packages) has sideways tabs along the right edge of the
Scene view, one for each package, with the title of the package. A click on a tab shows its sections
in a box that floats over the view and is as high as they are. All sections of a package are in its
tab, unless they name another with `tab: 'Rooms'`. Use one or two words for it. Sections with the
same `tab` are together, also those of different packages.

`view` says when a section is there. Set it for tools that are for UI:

| `view`    | The section is there                                                                             |
| --------- | ------------------------------------------------------------------------------------------------ |
| `'scene'` | While the Scene view shows the scene. The default                                                |
| `'ui'`    | Only in the [UI view](editor.md#ui-view), which shows the UI that covers the window and no scene |
| `'both'`  | Always                                                                                           |

A tab is only there while one of its sections is. `view` needs `easel.apiVersion` 9: older versions of
Easel have no UI view, and show every section.

A click on its title folds a section. `open: false` folds it until the user opens it. The result has
`show()`, which opens the tab, unfolds the section and switches to the view that it is for, and `remove()`.

### Tools

A tool is a button at the left of the Scene view. While it is active it has the left mouse button to
itself: nothing is selected, and the gizmos are hidden. Looking around, flying, orbiting with `Alt`
and panning work as always.

```js
let from = null;
let to = null;

easel.sceneView.addTool({
  id: 'measure',
  title: 'Measure',
  icon: 'scale',
  shortcut: 'M',
  hint: 'Drag from one point to another.',
  pointerDown(pointer) {
    from = to = pointer.hit()?.point ?? pointer.onGround();
  },
  pointerMove(pointer) {
    if (pointer.isDown && from) to = pointer.hit()?.point ?? pointer.onGround() ?? to;
  },
  pointerUp() {
    from = to = null;
  },
  cancel() {
    from = to = null;
  },
  draw(draw) {
    if (!from) return;
    draw.line(from, to, '#ffcc00');
    draw.label(to, `${Math.hypot(...to.map((v, i) => v - from[i])).toFixed(2)} m`);
  },
});
```

| Field                                                 | Meaning                                                                                                                                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icon`                                                | An [icon](#controls)                                                                                                                                                                                                  |
| `hint`                                                | How to use it, at the bottom of the view while it is active                                                                                                                                                           |
| `shortcut`                                            | Starts and stops it, see [Shortcuts](#shortcuts)                                                                                                                                                                      |
| `cursor`                                              | The CSS cursor over the view. `'crosshair'` by default                                                                                                                                                                |
| `activate()`, `deactivate()`                          | It started, or stopped: another tool, `Esc`, another scene, or the package stops                                                                                                                                      |
| `pointerDown`, `pointerMove`, `pointerUp` `(pointer)` | The left mouse button and the mouse. While the button is held, also outside of the view                                                                                                                               |
| `cancel()`                                            | `Esc` was pressed during a drag, or it was cut short: forget what `pointerDown` started. `pointerUp` is not called after that                                                                                         |
| `keyDown(event)`                                      | A key, except `Esc`. Return `true` to keep it from Easel                                                                                                                                                              |
| `wheel(steps, pointer)`                               | The mouse wheel: `1` for a notch up, `-1` for one down, parts of that on touchpads. Return `true` to keep it from Easel, which changes the fly speed with it. While the left button is held, also outside of the view |
| `draw(draw)`                                          | [Draws](#drawing) for each frame while the tool is active                                                                                                                                                             |

A `pointer` has:

- `x` and `y` in pixels from the top left corner of the view, `isDown`, `shift` and `ctrl`
- `ray`, with the `origin` and `direction` of the line from the camera through the mouse
- `hit({ filter })`: the nearest face of an object, as `{ id, point, normal, distance }`, or `null`.
  `filter(id)` leaves out objects for which it returns `false`. Skinned meshes, splats, particles and
  UI are never hit.
- `onPlane(point, normal)`: where the mouse is on a plane, or `null` if it does not point there
- `onGround(height)`: the same for the level plane at a height, `0` by default

The result of `addTool` has `isActive`, `activate()`, `deactivate()` and `remove()`.

### Drawing

`easel.sceneView.addDrawing((draw) => …)` draws with every frame, also without a tool, except in the
[UI view](editor.md#ui-view), which shows nothing of packages but their
[sidebar sections for UI](#sidebar). Nothing that
is drawn stays for the next frame. All points are in the world, and lines are in front of the scene.
While the user is in another window, the view draws only
[about 4 frames per second](editor.md#while-you-use-another-window), so what a package moves by itself
is not smooth then. Move it by the time that has passed and not by a step for each frame.

| Call                               | Draws                                                                |
| ---------------------------------- | -------------------------------------------------------------------- |
| `draw.line(from, to, color)`       | A line of one pixel                                                  |
| `draw.path(points, color, closed)` | Lines from each point to the next, and back to the first if `closed` |
| `draw.box(min, max, color)`        | The 12 edges of a box between its lowest and highest corner          |
| `draw.label(point, text)`          | Text next to a point                                                 |

A color is `'#ff8000'` or `[1, 0.5, 0]`, and white if it is left out. Points are lists of three
numbers.

### More of the view

- `sceneView.hit(x, y, options)`, like that of a pointer, and `sceneView.toScreen(point)`
- `sceneView.frame(ids)` moves the camera to objects. It opens the [UI view](editor.md#ui-view) if they are
  all UI that covers the window.
- `sceneView.element` lies over the view for HTML of your own. Only elements in it take the mouse, and
  a click on one does not select what is behind it.
- `sceneView.overlay` is a PlayCanvas entity for previews and help lines of your own. What is in it
  is never saved, selected, or in a game: `overlay.addComponent('render', { type: 'sphere' })`.
- `sceneView.entityOf(id)` is the entity that shows an object, `sceneView.app` the application and
  `sceneView.camera` the camera component. Do not change objects through their entities: that is not
  saved, and lost with the next change. Easel makes new entities at any time, so ask again each time.

## The scene

`easel.scene` is the open scene, or the prefab that is open in [prefab mode](editor.md#prefab-mode).

```js
const [room] = easel.scene.create([
  {
    name: 'Room',
    tags: ['room'],
    children: [
      {
        name: 'Wall',
        position: [0, 1.5, 0],
        scale: [4, 3, 0.2],
        components: [{ type: 'mesh-renderer', mesh: 'builtin:cube' }, { type: 'collider' }],
      },
    ],
  },
]);
easel.scene.update([{ id: room, position: [2, 0, 0] }]);
easel.scene.select([room]);
```

| Call                                       | Does                                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`                                     | The file that is open, see below                                                                                                                  |
| `objects()`                                | All objects, parents before children                                                                                                              |
| `get(id)`                                  | One object, or `null`                                                                                                                             |
| `create(objects, parent)`                  | Adds objects, in the object with the id `parent` or at the top. Returns their ids, without those of `children`                                    |
| `update(changes)`                          | Changes the given fields of objects by `id`. `components` adds components or changes the fields given, `removeComponents` lists types to take off |
| `delete(ids)`                              | Deletes objects with everything in them                                                                                                           |
| `selection`, `select(ids)`                 | The ids of the selected objects                                                                                                                   |
| `toWorld(id, point)`, `toLocal(id, point)` | Go between the space of an object and the world                                                                                                   |
| `on(event, listener)`                      | `'changed'` (once for all changes made in one go, also by undo), `'selected'`, or `'opened'`: another scene, so all ids from before are gone      |

`path` is relative to `public/`, such as `scenes/Main.scene.json`, and fits `easel.assets`. In prefab mode it is
the file of the prefab, such as `prefabs/Door.prefab.json`. It is `null` for a scene that was not saved yet, and
for one outside of `public/`. `'opened'` tells about another scene or prefab, but not when the file is moved or
the scene is saved under another name, so read `path` when you need it and do not keep it.

An object has `id`, `name`, `parent` and `children` (ids), `enabled`, `tags`, `static`, `position`,
`rotation` (degrees) and `scale` relative to its parent, and `components` as they are in
[scene files](scene-format.md#components), without the Transform and without fields that have their
default. It is a copy: to change the scene, call `update`.

`static` is true if the object is [Static](scene-format.md#static-objects), also because of an object that
it is in. Set it with `create` or `update` on what never moves, such as the parts of a map; what is in it
follows. Easel before API 5 does not have it and refuses the field, so a package that also works there
checks first, and sets it in the same step:

```js
easel.scene.step('Add Block', () => {
  const [id] = easel.scene.create([{ name: 'Block' }]);
  if ('static' in easel.scene.get(id)) easel.scene.update([{ id, static: true }]);
});
```

New objects can have the same fields. `prefab: 'enemies/Orc.prefab.json'` adds an instance of a
prefab, and `key: 'door'` lets components of objects in the same call use `'door'` where they need an
id. Everything is checked, and an error says what is wrong. Nothing changes then.

Every call is one step to undo. To make several one step, with a name:

```js
easel.scene.step('Build Room', () => {
  const [room] = easel.scene.create([{ name: 'Room' }]);
  easel.scene.create([{ name: 'Door' }], room);
});
```

If the function throws, all of it is taken back. It cannot be `async`. For a drag, use
`const step = easel.scene.beginStep('Resize')` in `pointerDown`, `step.end()` in `pointerUp` and
`step.cancel()` in `cancel`, which takes back everything since then.

## Inspector

```js
easel.inspector.addSection({
  id: 'room',
  title: 'Room',
  when: (objects) => objects.length === 1 && objects[0].tags.includes('room'),
  mount(element, [room]) {
    element.append(easel.ui.note(`${room.children.length} walls`));
  },
});
```

The section is below the components of the selected objects. `mount` is called again each time the
Inspector shows other objects, or theirs got or lost a component. For other changes, listen to
`scene.on('changed')` and get the object again.

## Commands

```js
easel.commands.add({
  id: 'fill',
  title: 'Fill Cutouts',
  shortcut: 'Ctrl+Alt+F',
  forObjects: true,
  enabled: () => easel.scene.selection.length > 0,
  run: () => fillCutouts(),
});
```

The menu bar gets a **Packages** menu, with a menu for each package. These fields put a command elsewhere:

| Field        | Does                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `menu`       | `'packages'` by default. `'file'` puts it in the **File** menu instead, above **Game Settings…**, and `'create'` in the **+** menu of the Hierarchy and the right-click menu there and in the Scene view, for what adds objects. `'play'` puts it in the menu of the arrow (**▾**) beside **Play**, below [the settings there](editor.md#play): it needs `easel.apiVersion` 7. `'none'` is for a button in the toolbar that needs no menu |
| `forObjects` | `true` also adds it to the right-click menu of objects in the Scene view and the Hierarchy                                                                                                                                                                                                                                                                                                                                                |
| `toolbar`    | `true` also adds a button beside **Play**, with the title when the mouse is over it. The buttons of one package are joined                                                                                                                                                                                                                                                                                                                |
| `tip`        | More about it, which follows the title while the mouse is over the button                                                                                                                                                                                                                                                                                                                                                                 |
| `icon`       | The [icon](#controls) for the **+** menu and the toolbar. `'gameObject'` by default                                                                                                                                                                                                                                                                                                                                                       |

`run` gets `{ parent }`: the `id` of the object to put a new one into, if a command with `menu: 'create'` was
chosen in the right-click menu of an object, and `null` otherwise:

```js
easel.commands.add({
  id: 'tree',
  title: 'Tree',
  menu: 'create',
  icon: 'prefab',
  run: ({ parent }) => plantTree(parent),
});
```

`add` returns the command, which can change at any time:

```js
const server = easel.commands.add({ id: 'server', title: 'Start Server', toolbar: true, run });
server.title = 'Stop Server';
server.isActive = true;
```

| Member         | Does                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| `title`, `tip` | What it is called, and more about it                                                                            |
| `isActive`     | Whether what it switches is on. Its button is highlighted then, and it has a check mark in the menu beside Play |
| `isBusy`       | Whether it does something that takes a while. Its button is dimmed, but can still be clicked                    |
| `isHidden`     | Whether it is left out of menus and the toolbar, while there is nothing to use it for                           |
| `remove()`     | Takes it away for good                                                                                          |

A setting of Play that is remembered for the user and the project:

```js
if (easel.apiVersion >= 7) {
  const bakes = easel.commands.add({
    id: 'bake-with-play',
    title: 'Bake Trees with Play',
    tip: 'Play bakes trees that changed before the game starts.',
    menu: 'play',
    run: () => {
      bakes.isActive = !bakes.isActive;
      easel.storage.set('bakes', bakes.isActive);
    },
  });
  bakes.isActive = easel.storage.get('bakes', true);
}
```

The `tip` shows while the mouse is over it, and the menu stays open after a click. In an older Easel, `add` throws
an error for `menu: 'play'`, so ask for the version, or [need it](packages.md#what-a-package-needs) with `"api": 7`.

In a menu of the window and in the toolbar, commands are not greyed out: one that is not `enabled` says
**This command cannot be used now.**
[Find Action](editor.md#finding-actions) (`Ctrl+T`) finds commands by their title and that of the
package, and also tools, and the buttons and checkboxes in panels and sections that are shown. A
button without text needs an `aria-label` or a `title` for that.

### Tools for the AI

`easel.ai.addTool` gives Claude and ChatGPT in the [AI Code panel](claude-code.md) something to do, next to the
[tools of Easel](claude-code.md#what-the-ai-can-do-in-the-editor). It needs `"ai"` in
[`easel.uses`](#outside-of-the-window).

```js
easel.ai.addTool({
  name: 'add_item',
  title: 'Add an item',
  description: 'Adds an item to public/items.json. Use it instead of writing that file.',
  input: [
    { name: 'id', type: 'string', description: 'A unique id, such as "oak-log".' },
    { name: 'kind', type: 'string', description: 'What it is.', options: ['tool', 'food'] },
    {
      name: 'tags',
      type: 'string',
      description: 'Words to find it by.',
      array: true,
      optional: true,
    },
  ],
  run: async ({ id, kind, tags = [] }) => {
    const items = JSON.parse(await easel.assets.readText('items.json'));
    if (items.some((item) => item.id === id)) throw new Error(`There is an item "${id}" already.`);
    await easel.assets.write('items.json', JSON.stringify([...items, { id, kind, tags }], null, 2));
    return `Added ${id}. There are ${items.length + 1} items now.`;
  },
});
```

| Field         | Meaning                                                                                                                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Lowercase letters, digits and `_`. The AI calls it with the package before it, such as `inventory_add_item`, which can have 52 characters                                                                                                                                          |
| `title`       | What the chat calls it, after the title of the package: **Inventory: Add an item**                                                                                                                                                                                                 |
| `description` | Tells the AI what it does and when to use it                                                                                                                                                                                                                                       |
| `input`       | What it is called with: a list of `{ name, type, description }`, with the type `'string'`, `'number'` or `'boolean'`. `array: true` makes it a list, `optional: true` one that can be left out. `options` are the only texts there are, and `min` and `max` the limits of a number |
| `readOnly`    | `true` for a tool that only looks. After others, Easel saves the open scene and prefab and [clears the undo history](claude-code.md#saving-and-undo), as after its own tools                                                                                                       |
| `run`         | Does it. Gets the values by name, which Easel checked, and `{ signal }`, which is aborted when nobody waits anymore                                                                                                                                                                |

What `run` returns goes to the AI: a text, or anything else as JSON, up to 40,000 characters. So does the message
of an error, which should say what to do instead; the user is not told about it. A tool has five minutes, and
all other tools wait for it. It runs without a question to the user, who allowed the package.

The names, titles, descriptions and inputs of all tools of a package can have **4,000 characters** together, as
they are a part of every chat; `addTool` throws if they have more. All packages of a project can have 12,000. The
tools that were added after that are left out, which the Console tells. Chats get new tools with their next message.

### Shortcuts

Write them like `B`, `Shift+B`, `Ctrl+Alt+F5` or `Alt+ArrowUp`: any of `Ctrl`, `Shift` and `Alt`, and
one letter, digit, `F1` to `F24`, arrow (`ArrowUp`…), `Enter`, `Tab`, `Backspace`, `Delete`,
`Insert`, `Home`, `End`, `PageUp` or `PageDown`. `Ctrl` is `Cmd` on macOS, where menus do not show the
shortcuts of packages. They do nothing while a text field, menu or dialog is open.

[Shortcuts of Easel](editor.md#shortcuts) stay with Easel. Such a shortcut is left out, with a
warning in the developer tools. If two packages use the same one, the one that started first has it.

## Files

Paths are relative to `public/`, like those in scenes.

| Call                                 | Does                                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `await assets.read(path)`            | The bytes of a file as it was last saved. `readText` gives text                                                  |
| `assets.list()`                      | All files as `{ path, size }`, also those of linked packages in `__packages/<name>/assets/`                      |
| `await assets.write(path, contents)` | Writes text or bytes, and makes folders. **It replaces the file that is there, and undo does not bring it back** |
| `await assets.writeMesh(path, mesh)` | Writes a mesh for `mesh-renderer`. The path ends with `.mesh.glb`                                                |

```js
await easel.assets.writeMesh('maps/ramp.mesh.glb', {
  positions: [0, 0, 0, 0, 0, 1, 1, 1, 0],
  indices: [0, 1, 2],
});
easel.scene.create([
  { name: 'Ramp', components: [{ type: 'mesh-renderer', mesh: 'maps/ramp.mesh.glb' }] },
]);
```

Easel looks at all files of the project after it wrote one, which can take a while in a large project. Files
that are asked for together are written together, and it looks once. So for several files, do not wait for
one before the next:

```js
await Promise.all(meshes.map(({ path, mesh }) => easel.assets.writeMesh(path, mesh)));
```

Each call still rejects on its own if its file cannot be written, and the others are written.

The corners of a triangle go counterclockwise, seen from its front. Without `normals`, every triangle
is flat. `uvs` are optional too. `slots` has a number for each triangle, such as `slots: [0, 1]`: the
entry of `materials` of the Mesh Renderer that it gets. The numbers start at 0 and leave none out.
Without `slots`, all triangles are in slot 0.

Files cannot be written outside of `public/`, in the folder for scripts, in linked packages, with
hidden names, or over the scene or prefab that is open. There is no call to delete files. For the rest of
the project there is [`easel.files`](#files-of-the-project).

## Files of the project

`easel.files` is for everything else in the folder of the project, such as settings of a tool, scripts in
`src/scripts/` or a template that the package comes with. It needs `"files"` in
[`easel.uses`](#outside-of-the-window). Paths are relative to the project.

| Call                                 | Does                                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `await files.list(folder)`           | All files in a folder and in those in it, as `{ path, size }`. The project itself without a folder. `list(folder, { deep: false })` leaves out those in the folders in it |
| `await files.read(path)`             | The bytes of a file. `readText` gives text. Rejects if there is no such file                                                                                              |
| `await files.write(path, contents)`  | Writes text or bytes, and makes folders. **It replaces the file that is there**                                                                                           |
| `await files.remove(path)`           | Moves a file or folder to the Recycle Bin or Trash, without a question. Ask with `easel.confirm` before                                                                   |
| `await files.install({ from, to })`  | Copies a folder of the package to one of the project, which is the project itself by default. With `package`, that of [another package](#other-packages-of-the-project)   |
| `await files.bundleScripts(options)` | Makes one file of scripts of the game for [a program without a page](#scripts-for-a-program-without-a-page)                                                               |
| `files.onChange(listener)`           | Calls back each time that Easel has read the project again, see [below](#when-files-change)                                                                               |

Not possible: files in `public/`, which are for [`easel.assets`](#files); anything in a folder `.git`,
`.easel` or `node_modules`; other places on the computer, also through links; and changing what Easel
updates itself, `easel-packages.mjs` and `src/easel/`. Undo in Easel does not take these changes back.

### Scripts for a program without a page

A package can have a program that runs scripts of the game itself, such as a server with a JavaScript engine or a test with
bots. `files.bundleScripts` puts the scripts that are for it into one file, with everything that they import:

```js
const { file, scripts } = await easel.files.bundleScripts({
  entry: 'robot/start.js', // a module of the package
  extends: 'Bot', // a class that the package exports
  without: ['update', '*Changed', '@shown'],
});
await easel.programs.start({
  id: 'bots',
  command: easel.package.file('robot/bots.exe'),
  args: [file],
});
```

```js
// robot/start.js of the package
export class Bot {} // what the scripts import from the package here
export function start(classes) {
  for (const type of classes) console.log(type.name); // Guard, Boss
}
```

| Option    | Default   | Meaning                                                                                                                                                                                                                                                  |
| --------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entry`   |           | The module that starts them. It exports `start(classes)`, which is called once their files ran. Scripts that import the package get this module instead of its `index`                                                                                   |
| `extends` |           | The name of a class of the package. Only scripts that extend it are in the file, also through other scripts and in linked packages. They have to be exported at the top level of a file in `src/scripts/`, or in `scripts/` or `game/` of a package      |
| `without` | `[]`      | Functions of these scripts that the program does not run. What is in them is left out, so their imports are too. `'update'` is one name, `'*Changed'` all that end so, and `'@shown'` those with that [tag](packages.md#tags-in-the-comments-of-scripts) |
| `mode`    | `'build'` | `'play'` makes `import.meta.env.DEV` true                                                                                                                                                                                                                |

It gives `{ code, map, file, scripts }`: the code as one classic script in the JavaScript of today, its source map as a text, where Easel put both
on this computer (`file`, and `file` with `.map` after it), and a list of the classes as `{ name, path }`. The next call of the package
replaces the files, so copy them if they have to stay, for example with `output.write('scripts.js', code)` in a [step of a build](#build-game).

- PlayCanvas is there as far as scripts use it, for example `Vec3`. Files of the interface such as `.vue` and `.css` are empty.
- Names of the **import map** cannot be in it, because only pages load them. The call says which one, if something that stays uses it.
- `document`, `window` and so on are not there, unless the program has them. A module that needs them while it loads can only be used in functions of `without`.
- The source map names files of the game by their path in the project, such as `src/scripts/door.ts`, and those of packages by the name of the
  package: `inventory/game/bag.ts`. Its `ignoreList` has the numbers of the files that are neither, and of those of your package, as in browsers.
- It rejects with what is wrong if a script has a mistake.

### When files change

`files.onChange` calls back when the user returns to the window of Easel, and after version control, the AI
or a package changed something. It does not say which files are others now, or whether any are. So look only at
those that matter, as with `files.read`, which is much faster than a `list` of a large folder:

```js
const exists = (path) =>
  easel.files.read(path).then(
    () => true,
    () => false,
  );
const update = async () => (bake.isHidden = !(await exists('tools/bake/bake.json')));
easel.files.onChange(update);
await update();
```

### Template files

`install` is made to be called again, for example by a command **Add Bake Settings** and after an update of
the package:

```js
const { added, updated, kept } = await easel.files.install({ from: 'template', to: 'tools/bake' });
easel.notify(`Added ${added.length} files, updated ${updated.length}.`);
if (kept.length > 0)
  console.warn(`You changed these, so they stay as they are: ${kept.join(', ')}`);
```

- A file that is not in the project is added, also if the user deleted it before.
- A file that nobody changed since the package put it there gets the contents of now. Other line endings are
  no change.
- Every other file **stays as it is**, and is in `kept`. With `replace: true`, it is replaced too, and is in
  `updated`. That is for a folder of its own with files that nobody should change, such as a library.
- A file that a newer version of the package does not have anymore stays in the project.

All paths are checked before the first file is written. If one cannot be written after that, `install`
rejects with its name, and those before it stay: call it again to go on. Links, `.git`, `node_modules` and
folders with a file `CACHEDIR.TAG`, such as the `target` of Cargo, are left out. `files.list` leaves them out too.

Easel remembers in [`.easel/installed.json`](projects.md#settings-in-easel) what each package put where.
Commit it with the files, so that this works for everyone on the project. A template belongs in a folder
of its own: `game/`, `assets/`, `components/` and `editor/` of a package [have a meaning](packages.md).

## Other packages of the project

A package can be made for others to build on, such as one with a server that they add code to. `easel.packages`
tells what the project links, so that it finds what they bring without knowing them:

| Call                                  | Does                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `packages.linked()`                   | The packages that the project links, this one too. Each comes after those that it needs                    |
| `packages.onChange(listener)`         | Calls back when something in `linked()` is different. Changes of other files in a package are not told     |
| `await packages.list(name, folder)`   | All files in a folder of a package, as `{ path, size }` with paths in the package. Empty if there are none |
| `await packages.readText(name, path)` | The text of a file in a package. Rejects if there is no such file                                          |

`list` and `readText` need `"files"` in [`easel.uses`](#outside-of-the-window), like `easel.files`. Files of other
packages can only be read, or copied to the project with `files.install`.

| In `linked()`              | Is                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `name`, `title`, `version` | From its `package.json`. The title is the name, and the version empty, if it does not say                         |
| `folder`                   | Where it is on this computer, with `/`. `null` if it is not there: the project links it, but nobody downloaded it |
| `needs`                    | The names of the packages in its `easel.dependencies`, also the optional ones                                     |
| `can`, `wants`             | What of its `easel.uses` the user allowed, and the rest of it                                                     |
| `components`               | Its [types of components](packages.md#component-types), with `type`, `title`, `property` and `fields`             |

This copies the plug-ins that other packages have for a tool in `tools/bake`, and runs again when there are
others:

```js
const own = easel.package.name;
const update = async () => {
  for (const { name, title, folder, needs, can } of easel.packages.linked()) {
    if (!needs.includes(own) || folder === null) continue;
    if ((await easel.packages.list(name, 'bake-plugin')).length === 0) continue;
    if (!can.includes('programs')) {
      console.warn(`Allow ${title} in the Package Manager to bake with it.`);
      continue;
    }
    await easel.files.install({
      package: name,
      from: 'bake-plugin',
      to: `tools/bake/plugins/${name}`,
    });
  }
};
easel.packages.onChange(() => update().catch(console.error));
await update();
```

**Look for `programs` in `can` before you compile or run code of another package.** It is what the user allows
for that, see [below](#code-for-programs-of-another-package). `files.install` does not look.

Files that came from another package count as put there by the one that called `install`. What a package
brought stays when it is removed: compare the folders with `linked()`, and take them away with
`files.remove`.

### Code for programs of another package

A package with such a plug-in needs no code for the editor. It lists `"programs"` in `easel.uses`, and names
the package that runs it in `easel.dependencies`:

```json
{
  "name": "bake-moss",
  "version": "1.0.0",
  "easel": {
    "api": 2,
    "dependencies": {
      "tree-baker": { "url": "https://github.com/ada/tree-baker", "version": "1.0.0" }
    },
    "uses": ["programs"]
  }
}
```

Easel then asks **Let “bake-moss” run code on this computer?**, or as a part of the question about the
package that it comes with. Without that, its scripts, assets and components work as before.

## Programs

`easel.programs` runs programs on the computer of the user. It needs `"programs"` in
[`easel.uses`](#outside-of-the-window).

```js
const node = await easel.programs.find('node');
if (!node) return easel.notify('This needs Node.js. Install it from nodejs.org.');
const { problem, output, errors } = await easel.programs.run({
  command: node,
  args: [easel.package.file('tools/bake.mjs'), '--size', '512'],
  folder: 'art',
});
if (problem) throw new Error(`Could not bake the trees. ${problem}\n${errors}`);
```

| Call                              | Does                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `await programs.find(name)`       | The path of a program on the PATH, or where installers put it, such as `~/.cargo/bin`. Or `null` |
| `await programs.run(options)`     | Runs a program to its end. Gives `exitCode`, `problem`, `output` and `errors`                    |
| `await programs.start({ id, … })` | Starts a program in the background, and gives a [program](#programs-in-the-background)           |
| `await programs.get(id)`          | A background program that was started before, also one that ended. Or `null`                     |
| `await programs.download({ … })`  | Gets [files that are too large for the package](#programs-that-a-package-brings)                 |

| Option                    | Meaning                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `command`                 | The name of a program, or a path: absolute, or relative to the project with a slash in it, `./tools/bake` |
| `args`                    | A list of texts. Each reaches the program as it is, so never put quotes around one                        |
| `folder`                  | Where it runs, relative to the project or absolute. The project by default                                |
| `env`                     | Variables to add to its environment                                                                       |
| `onOutput(text, isError)` | Called with what it prints, up to ten times a second. A text can end in the middle of a line              |
| `input`                   | Only for `run`: what the program can read from its input. Empty by default                                |
| `signal`                  | Only for `run`: an `AbortSignal` that stops it. `run` then rejects                                        |

- `run` rejects if there is no such program or folder. A program that fails does not make it reject: look at
  `problem`, which is `null` after the exit code 0.
- There is no shell, so `command` is never a command line, and `|`, `>`, `*` and `$HOME` mean nothing. On
  Windows, scripts such as `npm.cmd` are found by their name too. Their arguments cannot have quotes, percent
  signs or line breaks.
- A program does not see a terminal, so many leave out colors and progress.
- Easel comes with no programs of its own, also not with Node.js. Tell the user what to install, or
  [bring the program](#programs-that-a-package-brings).

### Programs that a package brings

A small program can be a file of the package: `easel.package.file('tools/bake.exe')`. A larger one makes the
repository slow for everyone. Put it somewhere on the internet, for example in a release on GitHub, and have Easel
download it:

```js
const folder = await easel.programs.download({
  files: {
    'bake.exe': {
      url: 'https://github.com/me/tree-baker/releases/download/v1.2.0/bake-windows.exe.gz',
      sha256: '0f1c5cfb8dba3a7b4ba3a7e9b3f5d2a1c6e8907f4b2d1a3c5e7f90b1d2c3a4e5',
      size: 5120000,
    },
  },
  signal,
  onProgress: (part) => progress('Downloading the baker', part),
});
await easel.programs.run({ command: `${folder}/bake.exe` });
```

- `files` has one or more files by the names that they get, which end up in the same folder. So a program finds
  its libraries next to it.
- `url` starts with `https://`. If it ends in `.gz` and the name does not, Easel unpacks the file. Other archives,
  such as `.zip`, stay as they are.
- `sha256` and `size` are those of the file as it is unpacked. Anything else is thrown away, and `download` rejects.
  So give each version an address of its own, and never replace a file that was published.
- It gives the full path of the folder. Files that were downloaded before are there at once, for all projects and without
  internet, and `onProgress` is not called. Easel deletes them when the package has not asked for them in 60 days. Do not
  change them, and do not write into that folder.
- Ask for the file of the system that Easel runs on. `navigator.platform` starts with `Win`, `Mac` or `Linux`.
- A [step of a build](#build-game) can copy such a file: `output.copy(`${folder}/bake.exe`, 'bake.exe')`.

### Programs in the background

```js
const watch =
  (await easel.programs.get('watch')) ??
  (await easel.programs.start({ id: 'watch', command: 'bake', args: ['--watch'] }));
watch.onEnd(() => {
  if (watch.problem) easel.notify(`The baker stopped. ${watch.problem}`);
});
```

A program that was started has `isRunning`, `exitCode`, `problem`, `output` (the last 50,000 characters, as
a list of `{ text, isError }`), `onOutput(listener)`, `onEnd(listener)`, `write(text)` for its input, and
`stop()`, which resolves once it has ended. After `stop()`, `exitCode` and `problem` are `null`.

It goes on when the window is loaded again and when the code of the package changes, which starts the package
anew. So look for it with `get` first. `start` throws while a program with the same id of the package runs.

**Everything ends by itself** when the project or Easel is closed, and when the package is removed, turned
off or not allowed to run programs anymore. All programs that it started itself end too, right away and
without a word: on Windows none can refuse, elsewhere they get `SIGTERM` and three seconds. What `run`
started also ends when the package stops or the window is loaded again. If Easel itself crashes, programs
can go on.

## Consoles

A console is a panel with text, such as what a program prints:

```js
const log = easel.consoles.add({ id: 'bake', title: 'Tree Baker', inPlay: true });

const { problem } = await easel.programs.run({ command: 'bake', onOutput: log.write });
log.problem = problem;
if (problem) log.show();
```

| Member                          | Does                                                                                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `write(text, isError)`          | Adds text as it is, also a part of a line. It fits `onOutput` of a [program](#programs)                                                                              |
| `print(line, isError)`          | Adds a line                                                                                                                                                          |
| `clear()`                       | Empties it. The problem stays                                                                                                                                        |
| `problem`                       | What is wrong now, or `null`. It stays above the text and in the [Console](editor.md#status-line-and-console) of Easel as **Package** until it is set to `null`      |
| `status`                        | What goes on now, such as `'running on port 7777'`, or `null`. Play windows show it beside the title, instead of the problem                                         |
| `empty`                         | What it shows while there is no text. Also an option of `add`                                                                                                        |
| `inPlay`                        | Whether Play windows show it now. Also an option of `add`                                                                                                            |
| `follow(program)`               | Shows what a [program in the background](#programs-in-the-background) printed and prints from now on, and sets `problem` when it ends. The one from before is let go |
| `show()`, `isShown`, `remove()` | Like those of a [panel](#panels)                                                                                                                                     |

Errors are red. The place of a script in the text is a link that opens the line in the code editor, if it is written as in the errors of
JavaScript: `src/scripts/door.ts:12:5`, from the folder of the project and with the column. In a `problem`, the
Console of Easel and that of Play windows have such links too. The last 50,000 characters stay. The panel follows new text, unless the user scrolled up. It
never opens by itself: call `show()`, for example from a command, or users get it with **Add Tab**. Its `id`
is shared with panels, so no panel of the package can have the same.

With `inPlay: true`, [Play windows](projects.md#play-in-the-editor) show it too, beside the messages of the
game, with a button in the toolbar that hides it. A `problem` is printed there as an error. Phones and
finished games never show it. No permission is needed for any of this.

For errors in the code of the package itself, throw: Easel [shows them](#errors).

## Play

`easel.play` takes part when the user presses [**Play**](editor.md#play) or
[**Play in Editor**](editor.md#play-in-editor):

```js
easel.play.before(async ({ signal, message }) => {
  message('Baking trees…');
  const { problem } = await easel.programs.run({ command: 'bake', signal, onOutput: log.write });
  if (problem) throw new Error(`Could not bake the trees. ${problem}`);
});
easel.play.onStop(() => easel.notify('Good game!'));
```

| Member              | Does                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `before(prepare)`   | Calls `prepare` each time that Play is pressed. The game starts once what it returns resolves |
| `onStart(listener)` | Calls back when a Play window opens while there is no other, also if its game still waits     |
| `onStop(listener)`  | Calls back when the last Play window is closed                                                |
| `isPlaying`         | Whether a Play window is open                                                                 |

- The game of Play in Editor counts as a Play window in all of this. It opens with its button and closes
  when it stops. While it runs, `easel` still reads and changes the open scene, not the game. The Scene view, the
  Hierarchy and the Inspector show the game then, without the tools, drawings, sidebar, sections and menu entries of
  packages. An active tool is deactivated when the game starts, and the shortcuts of tools do nothing meanwhile.
- The window opens at once with the [easel that is painted](editor.md#the-editor-window), and says **Waiting
  for Tree Baker…** with the title of the package, or what `message` gives it: **Tree Baker: Baking trees…** The **Play** button is busy meanwhile.
- Several packages get ready one after the other.
- After an **error**, the game starts all the same and prints it, and Easel [shows it](#errors). Nothing can
  keep a game from starting for good.
- `signal` is aborted when nobody waits anymore: the user clicked **Start Without Waiting**, closed the last
  window, or pressed Play again. After the last, `prepare` is called again once the call before is over, and
  all windows that wait do so for the new one. Pass `signal` on, so that the user does not have to wait for work
  that nobody needs.
- The game reads its files after the wait, so it has those that `prepare` wrote. Changes of the
  [scene](#the-scene) get to the game as they do while it runs. New script files are in the game from the next
  Play on.

A package cannot open or close Play windows, or change what the game gets. It hears nothing of
[Test on a phone](editor.md#test-on-a-phone), which waits for nothing, and nothing of finished games. For code
in the game itself, write [`game/index.js`](packages.md).

## Build Game

`easel.build.addStep` adds a step to [**Build Game**](editor.md#build-game). It needs `"build"` in
[`easel.uses`](#outside-of-the-window). This one makes a folder with a list of the files in each build:

```js
easel.build.addStep({
  id: 'file-list',
  title: 'File List',
  description: 'Lists the files of the game with their sizes.',
  folder: 'build/file-list',
  options: [
    { name: 'format', type: 'string', options: ['json', 'csv'] },
    { name: 'smallest', title: 'From (KB)', type: 'number', default: 0, min: 0 },
  ],
  run: async ({ game, output, options, version, progress, warn }) => {
    progress('Reading the game');
    const files = (await game.list()).filter(({ size }) => size >= options.smallest * 1024);
    if (files.length === 0) warn('No file is that large.');
    const lines = files.map(({ path, size }) => `${path},${size}`);
    const text = options.format === 'csv' ? lines.join('\n') : JSON.stringify({ version, files });
    await output.write(`files.${options.format}`, text);
  },
});
```

| Field         | Is                                                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | Its [id](#errors), by which the choices of the user are remembered                                                                      |
| `title`       | Its heading in the window, next to the title of the package                                                                             |
| `description` | A text below that. Optional                                                                                                             |
| `icon`        | Its [icon](#controls), beside the title. A piece of a puzzle by default                                                                 |
| `folder`      | The folder that `run` fills, relative to the project, such as `build/file-list`. Without it, what `run` makes is a part of the game     |
| `app`         | For a step of desktop apps only, instead of `folder`, see [below](#desktop-apps)                                                        |
| `on`          | Whether it is on until the user turns it off. `true` by default                                                                         |
| `options`     | What the user can choose, see [below](#options)                                                                                         |
| `prepare`     | A function that is called before anything is built                                                                                      |
| `needs`       | A function that names files which the game needs also while the step is off, see below. Optional                                        |
| `run`         | A function that is called with the finished game, before the last build is replaced. Needed with `folder`, and if there is no `prepare` |

`prepare`, `needs` and `run` can be asynchronous, and get an object with:

| Member                     | Is                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                  | The version of this build, such as `0.1.4`                                                                                                    |
| `minify`                   | Whether **Minify** is on, so that files should be small rather than easy to read                                                              |
| `scenes`, `startScene`     | The scenes in the build, relative to `public/`. `startScene` is `null` in a project without scenes                                            |
| `options`                  | What the user chose, by the names of the options                                                                                              |
| `system`                   | `'windows'` if the game becomes a [desktop app](projects.md#desktop-apps), and `null` for a web build                                         |
| `signal`                   | Aborted when the user cancels, and when the step is over. Pass it on, for example to `easel.programs.run`                                     |
| `progress(message, part?)` | Shows at the bottom of the window what the step does, and how much of it is done: `part` from `0` to `1`. Leave `part` out if you cannot know |
| `warn(message)`            | For something that did not work although the build can go on. The window shows it with the result                                             |
| `game`                     | Only in `run`: the folder with the finished game                                                                                              |
| `output`                   | Only in `run`: an empty folder for what the step makes                                                                                        |

`game` and `output` have these, all with paths relative to them and forward slashes:

| Member                         | Does                                                                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`                         | Where the folder is on this computer, for a [program](#programs). It is a temporary one, gone after the build                                                                                                                   |
| `list()`                       | Resolves to every file in it, as `{ path, size }`                                                                                                                                                                               |
| `read(path)`, `readText(path)` | Resolves to the contents, as a `Uint8Array` or as text                                                                                                                                                                          |
| `output.write(path, contents)` | Writes a text or a `Uint8Array`, and makes the folders it needs                                                                                                                                                                 |
| `output.copy(from, to)`        | Copies a file or folder. `from` is relative to the project, or a full path in the project, the package (`easel.package.file('page')`), a [download](#programs-that-a-package-brings) or the build (`game.path + '/index.html'`) |

A build with steps goes like this:

1. Easel checks all choices, so that a wrong folder is found before anything runs.
2. Every step that is on gets ready with `prepare`, one after the other, in the order they were added. `needs` of
   each step is called too, after its `prepare`, and also if the user turned the step off.
3. Easel builds the game without the files that it does not use.
4. Every step that is on runs with `run`, in the same order. Those without a `folder` or `app` add their files to the
   game, also to a zip file. A step does not see what the others add in this build.
5. Easel replaces the last game and folders of steps, all together, and keeps a
   [copy of each](projects.md#stored-builds).

- **Files the game needs**: write them into `public/` in `prepare`, with [`easel.assets`](#files). Easel
  leaves out the ones that nothing [names](projects.md#which-assets-are-in-a-build), so return their names from
  `prepare` unless the game has them in its code: `return ['levels/map.bin']`. A text is read like one in the
  code of a game, so `'levels/'` keeps all that is in there. The character `'\uffff'` stands for any part: `'levels/\uffff.json'`.
- **Files the game needs without the step**: return their names from `needs` instead, in the same way. `prepare` and
  `run` are not called for a step that is off, but the game can still need files that only the package knows of. A
  step that builds a server, for example, names the prefabs that the server spawns, as players of a server from
  an earlier build load them too:

  ```js
  easel.build.addStep({
    id: 'server',
    title: 'Server',
    folder: 'build/server',
    needs: async () => JSON.parse(await easel.files.readText('server/spawns.json')),
    run: buildServer,
  });
  ```

  It runs in every build, so only read files in it: write nothing, and leave what takes long to `prepare`. An
  error in it stops the build if the step is on. If it is off, the build goes on without these names, and the
  window shows the message as a warning. A step needs `run` or `prepare` besides `needs`.

- **What it made**: the result and the [history](projects.md#stored-builds) show the number and size of its
  files. `run` can return a few words to show instead of the number: `return 'For Windows and Linux'`.
- **Errors**: throw one if the build is no good without the step. The build stops there, and the window says
  **“File List” of Tree Baker failed.** with the message. A step with a `folder` that makes no file is an error
  too, and so is one that adds a file which the game has already, such as `index.html`.
- **Earlier builds are safe.** `output` is a temporary folder, and only Easel copies from there. After an
  error, or when the user cancels, all earlier builds are as they were. So never write into the folder of a
  build yourself, with `easel.files` or a program.
- **Cancelling**: the build ends at once, and whatever the step still does with `game` and `output` fails.
  Stop what else you started when `signal` is aborted. It cannot be cancelled anymore while the last build is
  replaced, which is after all steps.
- A step whose package stops while it runs, for example because its code changed, fails like after an error.

### Desktop apps

A step with `app` is only there while the user builds a [desktop app](projects.md#desktop-apps). What it makes is
in the app next to the game, where its page cannot load it, and the app can run a program of it:

```js
easel.build.addStep({
  id: 'scores',
  title: 'Score Server',
  app: { program: 'score-server', args: ['--port', '{port}', '--page', '{origin}'] },
  run: async ({ output }) => {
    await output.copy(easel.package.file('programs/score-server.exe'), 'score-server.exe');
  },
});
```

- `program` is a file that `run` makes, without `.exe`. It starts hidden with the game, in the folder with what the
  step made. `app: true` is for files without a program.
- `{port}` in `args` becomes a free port of the computer. The game, or `game/index.js` of the package, finds it in
  `globalThis.easelApp?.programs['tree-baker/scores'].port`, by the name of the package, a slash and the `id`.
  Do not use a fixed port: two games can run at once.
- `{origin}` becomes the address of the page, which is `app://game`. A program that answers pages has to refuse all others,
  as any web page that the player opens can reach a port of the computer.
- **It has to end by itself** when its standard input closes, which happens when the game ends in any way. It gets about a second
  before that, once the window is closed.
- What it prints goes into `log.txt` of the game. If it ends early, nobody starts it again.
- With `needs`, a step tells which files the game needs, but only in builds of an app.

### Options

Each option is a field in the window, written like a [field of a component](packages.md#component-types):

| Key                  | Is                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `name`               | Its name in `options`: a letter first, then letters, digits and `_`                                     |
| `type`               | `boolean`, `number` or `string`. There are no others                                                    |
| `title`              | Its label. Without it, `maxDepth` becomes **Max Depth**                                                 |
| `description`        | Shown when the mouse is over it                                                                         |
| `default`            | The value until the user changes it. Without it: `false`, `0`, an empty text, or the first of `options` |
| `options`            | The only choices for a number or text, as values or as `{ value, label }`                               |
| `min`, `max`, `step` | For a number                                                                                            |
| `placeholder`        | For a text, shown while it is empty                                                                     |

Easel remembers the choices in [`.easel/project.json`](projects.md#settings-in-easel), for everyone on the
project, and the folder in `.easel/user.json`. A saved value that does not fit the option anymore becomes the
default.

Not possible: steps in `npm run build`, starting a build from code, changing the choices of Easel itself or
of other steps, fields that depend on each other, and running after the last build was replaced, for example
to upload it. Add a [command](#commands) for that, which reads the folder of the build.

## Controls

`easel.ui` makes the controls of the Inspector. Append their `element`:

```js
const height = easel.ui.number('Height', {
  value: easel.storage.get('height', 3),
  min: 0.1,
  max: 10,
  slider: true,
  tip: 'Of new walls, in metres',
  onChange: (value) => easel.storage.set('height', value),
});
element.append(height.element);
```

| Call                              | Makes                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `number(label, options)`          | A number, dragged by its label if it has no slider. `min`, `max`, `step`, and `slider` with both limits |
| `text(label, options)`            | A line of text, with `placeholder`                                                                      |
| `checkbox(label, options)`        | A checkbox                                                                                              |
| `select(label, options)`          | A list to choose from: `items: [{ value: 'a', label: 'A' }]`                                            |
| `color(label, options)`           | A color as `[r, g, b]` from 0 to 1, or `[r, g, b, a]`                                                   |
| `vector(label, options)`          | Two to four numbers in a row                                                                            |
| `button(label, onClick, options)` | A button, with `icon`, `tip` and `primary`                                                              |
| `buttons(...elements)`            | Buttons next to each other                                                                              |
| `row(label, element)`             | A label with an element of your own                                                                     |
| `group(title, ...elements)`       | Elements below a title that folds them                                                                  |
| `note(text)`                      | Dimmed text                                                                                             |
| `icon(icon)`                      | An icon as an SVG element                                                                               |
| `menu(x, y, items)`               | Opens a menu at a point of the window. Items have `label`, `run`, `disabled`, `separator` or `items`    |

The options of the first six have `value`, `tip` and `onChange(value)`, which is called while the user
types or drags. The result has `element`, `value` (setting it does not call `onChange`) and
`disabled`. Buttons and the last five are elements themselves.

An icon is the name of one of Easel (`gameObject`, `prefab`, `file`, `scene`, `material`, `mesh`,
`image`, `ui`, `move`, `rotate`, `scale`, `folder`, `camera`, `light`, `particles`, `sound`,
`repeat`, `stop`, `pause`, `lock`, `back`, `more`, `server`, `output`), or the markup of an SVG of 16 by 16 that uses
`currentColor`.

For HTML of your own, use the colors of Easel, so that it fits: `var(--text)`, `var(--text-dim)`,
`var(--bg-panel)`, `var(--bg-header)`, `var(--bg-button)`, `var(--bg-button-hover)`,
`var(--bg-active)`, `var(--border)`, `var(--border-input)` and `var(--accent)`.

`easel.notify('Done')` shows a message in the corner for a few seconds.
`await easel.confirm('Delete all rooms?', { detail: 'This cannot be undone.', accept: 'Delete' })`
asks in a dialog, and gives `true` or `false`.
`await easel.alert('Added the bake settings', { detail: 'They are in tools/bake/.' })` only says something, in a
dialog that stays until the user closes it.

## Remembering values

`easel.storage.get(key, fallback)` and `easel.storage.set(key, value)` keep anything that JSON can
have, for this user and this project. `undefined` forgets a value. They are in `packages` of
[`.easel/user.json`](projects.md#settings-in-easel), which is not in version control. For what
others need too, write a file with `easel.assets.write`.

## What is not possible yet

- Types of components for scenes from the code of the editor. They are
  [files in `components/`](packages.md#component-types), which also puts them in **Add Component**
  and gives them fields in the Inspector. Those fields cannot have controls of your own; add a
  [section](#inspector) instead.
- Entries in the menus of the Project panel
- Previews or editors for types of files
- Shortcuts that replace those of Easel
- Editor code in Play windows, the launcher or the Settings window
- Packages from npm, and the modules of Node. A [program](#programs) can use them
- A terminal, in which users can type
- Running without a project, or in builds with `npm run build`. A module of the package can
  [prepare files](packages.md#files-that-are-made-before-a-build) for those
