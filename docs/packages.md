# Linked packages

A package is a folder that any number of games can use. It can be a folder of your own, whose
changes reach all of them, or a [version from a Git repository](#online-packages), which each
game chooses for itself. The folder can be on another drive. Keep it separate from the project,
with neither folder inside the other.

```text
Tween library/
  package.json
  thumbnail.png
  images/slide.png
  index.js
  scripts/Slide.ts
  assets/Slider.prefab.json
  assets/track.png
  components/mover.json
  game/index.js
  editor/index.js
  ai/instructions.md
  docs/guide.md
```

The optional root `index.js` exports the package API. Use one index module. The index and
the files anywhere under `scripts/` can use `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.jsx` or
`.tsx`. Use ES module exports for script classes. Keep runtime files, including prefabs,
under `assets/`. Treat that entire folder as public. Easel skips hidden names starting with
a dot, symbolic links, `node_modules`, declaration files and minified scripts in `scripts/`.
Files outside the folders on this page other than the index, `package.json` and the images that it
names are not discovered.

The optional `components/` folder adds [types of components](#component-types) to **Add Component**,
scenes and prefabs, and `game/` has the [code that makes them work](#code-that-runs-when-the-game-starts).

The optional `editor/` folder [extends Easel itself](#extending-the-editor), and `ai/instructions.md` and
`docs/` [tell the AI Code panel](#telling-the-ai-how-to-use-a-package) how to use the package. They never
become part of a game.

## Describing a package

The optional `package.json` in the folder of the package says what it is, for the Package
Manager and for [websites that list packages](package-listing.md). The file and the images it
names never become part of a game.

```json
{
  "name": "tween",
  "displayName": "Easy Tween",
  "description": "Moves, turns and scales objects over time.",
  "version": "1.2.0",
  "author": "Ada",
  "license": "MIT",
  "homepage": "https://ada.example/tween",
  "keywords": ["animation", "motion"],
  "thumbnail": "images/cover.png",
  "screenshots": ["images/slide.png", { "image": "images/ease.png", "caption": "Every ease" }]
}
```

| Field         | Meaning                                                                                    | Longest text |
| ------------- | ------------------------------------------------------------------------------------------ | ------------ |
| `displayName` | The title. Without it, the registered name is shown.                                       | 80           |
| `description` | What it is for. Can have several lines, with `\n`.                                         | 2000         |
| `version`     | Any text, for people to read.                                                              | 40           |
| `author`      | A name, or an object with a `name` as npm has it.                                          | 120          |
| `license`     | Any text, such as `MIT`.                                                                   | 60           |
| `homepage`    | An address that starts with `https://`.                                                    | 500          |
| `keywords`    | At most 20 words that Search in the Package Manager finds the package by.                  | 40 each      |
| `thumbnail`   | An image inside the package: `.png`, `.jpg`, `.jpeg`, `.webp` or `.avif`, of at most 2 MB. | —            |
| `screenshots` | At most 8 such images: paths, or objects with `image` and an optional `caption`.           | 200, caption |

Longer text is cut off. Every field is optional. [Listing packages](package-listing.md#fields)
has the exact rules. What is new in each version goes in [`CHANGELOG.md`](#what-is-new-in-a-version). Two more fields have a meaning: `types` for [autocomplete](#autocomplete), and
`easel` for [what the package needs](#what-a-package-needs). Others are ignored, also npm's
`dependencies` and `peerDependencies`. Without `thumbnail`, Easel
uses `thumbnail.png`, `thumbnail.jpg` or `thumbnail.webp` next to `package.json`, the first that
exists. A `package.json` that is not valid JSON is reported in a notification, and the package
keeps working without its description.

Select the folder of a package under **Packages** in the Project panel, or open it, to see
its title, image, description, version and author in the Inspector, with its name in code,
contents, size and folder on this computer. The folders inside it show the usual details of
a folder. The text cannot be edited in Easel; change `package.json` in another editor and
return to Easel to see it.

## What a package needs

A package can say which Easel it needs, in the object `easel` of its `package.json`. Without the
object it works as described here, in every version of Easel.

```json
{
  "name": "inventory",
  "displayName": "Inventory",
  "version": "1.3.0",
  "easel": {
    "api": 2,
    "dependencies": {
      "net": { "url": "https://github.com/ada/net", "version": "1.0.0" },
      "voice": { "url": "https://github.com/ada/voice", "version": "0.3.1", "optional": true }
    },
    "uses": ["programs"]
  }
}
```

- `api` is the oldest version of the API for packages that the package works with, a whole number
  of 2 or more. The API is what is in `package.json`, what [editor code](editor-packages.md) can use,
  and the files in `src/easel/` of a game. It is **8** in this version of Easel, and goes up by one
  when something is added for packages. Nothing is taken away, so a package that needs 2 also works
  with 8. What needs 3 is `loadScene`, `addScene`, `findScene`, `onLoadScene` and `showLoading` of
  [`game`](#code-that-runs-when-the-game-starts). What needs 4 is `app.physics.tickRate`, the
  [tick rate](physics.md#tick-rate), and `tickRate` in `game.settings`. What needs 5 is `static` of
  [objects](editor-packages.md#the-scene), and the files that draw
  [static objects](scene-format.md#static-objects) together in a game. What needs 6 is `postProcessing` of
  [cameras](scene-format.md#camera) and [in scripts](post-processing.md#in-scripts). What needs 7 is `menu: 'play'` of
  [commands](editor-packages.md#commands), for settings in the menu beside Play. What needs 8 are
  [blend trees](assets.md#blend-trees) and [layers](assets.md#layers) of animation graphs, and
  [events in clips](assets.md#events-in-clips).
- `dependencies` are the [other packages that it needs](#packages-that-need-others), by the names that
  code imports them by. Leave it out if there are none.
- `uses` lists what its [editor code](editor-packages.md) does outside of the window: `programs`, `files`
  and `build`, and `ai` if the package [tells the AI something](#telling-the-ai-how-to-use-a-package). The
  user has to [allow each](#what-it-may-do-outside-of-the-window). Leave it out if there is nothing.
- `prepare` is a module that [runs before `npm run dev` and builds](#files-that-are-made-before-a-build),
  such as `"prepare.mjs"`. It needs `programs` in `uses`. Leave it out if there is none.
- `scriptTags` lists [tags in the comments of scripts](#tags-in-the-comments-of-scripts) that the package
  reads, such as `["server"]` for `@server`. Leave it out if there are none.
- `scriptTemplates` lists [templates for scripts](#templates-for-scripts). Leave it out if there are none.
- With `easel`, `name` is required and is what everyone has to call the package, because scenes and
  other packages use that name. A scope such as `@ada/` is not part of it. `script` and names that
  start with `easel` are reserved, apart from `easel-net` for [Multiplayer](#multiplayer).
  Never change the name once others use the package: it is in their scenes and code. `displayName` can change.
- Only add `easel` if the package needs it. Older versions of Easel ignore the object, and import the
  package without a warning and without what it needs.

**If Easel is too old** for a package, it refuses to import that version: "Inventory 1.3.0 needs a
newer Easel." If a project links one already, the project opens. The package does not extend the
editor, and Play and builds stop with the message.

**If the files of the game are too old**, Easel offers to update them when the package is imported.
A game has copies of files of Easel, which `src/easel/api.json` has the number of. Without that file
it is 1. Easel asks before it replaces `easel-packages.mjs`, `.easel/refresh-prefabs.mjs` and the files
in `src/easel/`. Files that someone changed are listed in the question. **Replace Anyway** moves them to
the Recycle Bin or Trash first, and **Cancel** changes nothing and does not import the package.
`src/main.js` and `vite.config.js` belong to the game and stay as they are. If `package.json` of the game
lacks something that the newer files import, Easel adds it and says that `npm install` is needed.
Games without such a package keep their files, unless they have
[static objects](scene-format.md#static-objects) or a camera with [post-processing](post-processing.md) and are built with **Update and Build**.

Older games get everything that a package uses from `game`, and the events `physics:frame` and
`physics:body`, in this way. Play always uses the files of Easel itself. `npm run dev`, `npm run build` and
Build Game use those in the game:

- Build Game stops with a message while they are too old for a package.
- So do `npm run dev` and `npm run build`, but not in a game from before the API had a number. There they leave
  the code in `game/` out, or fail with `unknown component type`. That can only happen if the package was linked
  before it had `easel.api`, or by hand. Use **Get What It Needs…** in the Package Manager then.

To update a game by hand, see [The game](projects.md#the-game).

The Package Manager lists what is wrong with a package on its right side, and **Needs attention** in the
list. **Get What It Needs…** asks again about what Easel can do. The project shows the same problems in the
[Console](editor.md#status-line-and-console). A mistake in `easel` is one of them, with the name of the
field. A version with a mistake cannot be imported. A folder of your own can, so that you can correct it.

### Packages that need others

A dependency has these fields. npm's own `dependencies` have no meaning for Easel.

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `url`      | The `https` address of its repository. Required                                               |
| `version`  | The oldest version that works, such as `"1.0.0"`. Required                                    |
| `optional` | `true` if the package also works without it. It is then not added, but its version has to fit |

- Newer versions fit too, as long as the first number stays the same: `1.2.0` takes 1.2.0 and newer,
  but not 2.0.0. Below 1.0.0 the second number counts: `0.3.1` takes 0.3.1 and newer, but not 0.4.0.
  There are no ranges such as `^1.0.0` or `>=1`.
- The version of a downloaded package is that of its tag. For a folder, it is `version` in
  its `package.json`.
- The code of the package imports the other one by its name: `import { connect } from 'net';`.

**Import** works out what else the project needs. It asks before it changes anything, for example:

```text
Import Inventory 1.3.0?

It needs other packages:
• Adds Voice Chat 1.2.0 from https://github.com/ada/voice
• Changes Multiplayer 1.0.0 to 1.0.3
```

- What the project has and fits stays as it is. Otherwise Easel takes the newest version that fits and is
  not a preview. Each package is there once, for all that need it. The same happens when you update,
  downgrade or choose another version.
- If you have a folder with the name of a needed package on this computer, the project uses that.
- `"auto": true` in `.easel/packages.json` marks packages that are only there because another one needs
  them. When you remove that one, Easel asks whether to remove them too: **Remove All**, or **Keep** if
  your game uses them itself.

Before a project gets another version of a package, Easel compares the [types of components](#component-types)
of both, and asks if something changes for scenes that use them:

```text
Use Inventory 2.0.0?

It changes components that your scenes and prefabs may have:
• Container ▸ Slots is 20 instead of 12 where it was left at its default.
• Container ▸ Weight is gone. Values of it are kept, but do nothing.
```

It tells of types and fields that are gone, defaults and types of fields that are different, and another
`property`. It does not look whether scenes have such a component, and says nothing about new types and
fields, or about folders of your own.

Easel refuses a change that does not work, says why, and changes nothing:

| Problem                                   | What to do                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| Two packages need versions that differ    | Choose another version of one of them: a project has one version of a package |
| A version that another package cannot use | Update the other package first                                                |
| No version fits                           | Tell the author of the package. The message says what the newest version is   |
| Two packages with the same name           | One of them cannot be used. The message has both addresses                    |
| Packages that need each other             | Tell their authors. Packages start after those that they need                 |
| Removing a package that another one needs | Remove the other one first                                                    |

A folder of your own is never the reason to refuse something, because you are working on it. You get a
message instead. **Use My Folder…** is therefore also the way around a requirement that is wrong.

The Package Manager shows what a package **Needs**, what it **Also works with** and what it is **Needed by**.
If a needed package is missing in a project, for example after a merge, the project opens and
**Get What It Needs…** adds it. Until then, `npm run dev`, Play and builds stop with a message.

## Component types

A package can add types of components. Each is a JSON file directly in its `components/` folder, with any
name. It is data and not code: scenes open and show the component before anything of the package runs, and
nobody has to allow it. This needs `"easel": { "api": 2 }` in [`package.json`](#what-a-package-needs), or the
folder is ignored.

```json
{
  "type": "inventory:container",
  "title": "Container",
  "description": "Holds items that players can take.",
  "property": "container",
  "fields": [
    { "name": "slots", "type": "number", "default": 12, "min": 1, "max": 100, "step": 1 },
    { "name": "items", "type": "string", "array": true, "was": ["loot"] },
    {
      "name": "mode",
      "type": "string",
      "options": ["open", { "value": "key", "label": "Needs a key" }]
    },
    { "name": "key", "type": "asset", "assetType": "json", "visibleIf": "mode === 'key'" }
  ]
}
```

| Key           | Meaning                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| `type`        | The `name` of the package, `:` and 1–64 lowercase letters, digits, `-` or `_`, a letter first. Required      |
| `title`       | What people call it. Required                                                                                |
| `property`    | What scripts find it by, here `entity.container`: letters and digits, starting in lower case. Required       |
| `menu`        | Its group in **Add Component**. Without it, that is the title of the package                                 |
| `description` | What it is for, in a sentence                                                                                |
| `fields`      | A list of its fields, in the order of the Inspector. Every component also has `enabled`, which is not listed |

The fields are like the [attributes of scripts](scripts.md#attribute-types):

| Key                      | Meaning                                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                   | Letters, digits and underscores, a letter first. Not `type` or `enabled`. Required                                                                                               |
| `type`                   | `boolean`, `number`, `string`, `vec2`, `vec3`, `vec4`, `rgb`, `rgba`, `entity`, `asset`, `curve` or `json` (a group). Required                                                   |
| `array`                  | `true` for a list of such values                                                                                                                                                 |
| `default`                | As it is [stored in a scene](scene-format.md#scripts-scriptname). Without it: `false`, `0`, `""`, zeros, white, `null`, `[]`, a curve from 0 to 1, or the first of the `options` |
| `title`, `description`   | The label, instead of the name as words, and the text on hover                                                                                                                   |
| `header`, `space`        | A bold heading above the field, and `true` for an empty line above it                                                                                                            |
| `min`, `max`, `step`     | Limits of a number in the Inspector, and how much it changes per step                                                                                                            |
| `placeholder`            | Grey text in an empty text field                                                                                                                                                 |
| `options`                | Fixed choices for a `string` or `number`: values, or objects with a `value` and a `label`                                                                                        |
| `assetType`              | The kind of asset that fits, such as `texture`, `material`, `audio` or `json`                                                                                                    |
| `schema`                 | For `json`: the fields of the group, each like the ones here                                                                                                                     |
| `required`               | `true` if it has to be [set](scripts.md#required-attributes). For `string`, `entity`, `asset` and lists                                                                          |
| `visibleIf`, `enabledIf` | A condition as a text, with the names of the fields next to it, such as `"count > 1 && !locked"`. The operators are those of [`@visibleif`](scripts.md#tags)                     |
| `was`                    | Earlier names of the field. Scenes with such a name still work, and get the new one when they are saved                                                                          |

- A default of `entity` can only be `null`, as each scene has its own objects.
- An object has each type at most once.
- A key that is not in these tables is a mistake. A file with a mistake is left out, and the Console and
  the Package Manager say what is wrong with it.
- A game cannot use two packages whose types have the same `property`. Easel shows that as a problem.
- To rename a field, put its old name in `was`. Without that, scenes keep the old value and it does nothing.
  Do not rename a type: scenes find it by `type`.
- Changing a `default` changes every object that left the field alone, because scenes do not store it.
  Easel [tells of that](#packages-that-need-others) before a project gets the new version.

In the editor the components are like those of Easel. They are in **Add Component** and in the Inspector,
which shows the fields above with the same controls as attributes of scripts. They can be copied, undone,
edited on several objects at once, overridden in instances of prefabs, compared and merged. In **Add
Component** the type above is **Inventory ▸ Container** if the title of the package is `Inventory`.

[Scenes and prefabs](scene-format.md#components-of-packages-packagename) describes how the components are
stored. Without the package they are [placeholders](editor.md#inspector), which keep what is saved.

## Code that runs when the game starts

The files in `components/` only describe components. What they do is up to `game/index.js`, which can have the
same endings as the index of the package. It runs in Play, `npm run dev` and builds alike, and like the
folder above it needs `"easel": { "api": 2 }`. This package turns objects:

```json
{
  "type": "spinner:spinner",
  "title": "Spinner",
  "description": "Turns the object around its Y axis.",
  "property": "spinner",
  "fields": [
    { "name": "speed", "type": "number", "default": 90, "description": "Degrees per second" }
  ]
}
```

```js
// game/index.js of the package spinner, next to components/spinner.json with the text above
export function setup(app, game) {
  const spinners = new Set();
  game.addComponent('spinner:spinner', {
    add(entity, { speed }) {
      const spinner = { entity, speed };
      spinners.add(spinner);
      return spinner;
    },
    update(spinner, { speed }) {
      spinner.speed = speed;
    },
    remove(spinner) {
      spinners.delete(spinner);
    },
  });
  app.on('update', (dt) => {
    for (const { entity, speed } of spinners) entity.rotate(0, speed * dt, 0);
  });
}
```

Scripts of the game then have `this.entity.spinner.speed = 180;`.

`setup(app, game)` is called once, before physics, scripts and the scene. It can be `async`; the game waits for
it. It can return a function, which is called when the app is destroyed. `app` is the PlayCanvas application.
`game` has:

| On `game`                         | What it does                                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `addComponent(type, hooks)`       | Says what a type of component does that a file in `components/` of the same package describes                               |
| `attach(entity, type, data = {})` | Adds a component of any package from code. Returns a promise of it, as the files of its fields load first                   |
| `detach(entity, type)`            | Removes such a component, however it was added. Does nothing if it is not there                                             |
| `addToApp(name, value)`           | Gives scripts and other packages `app.<name>`. Throws if the app or another package has that name already                   |
| `onEntities(listener)`            | Calls it for each [scene and prefab](#scenes-and-prefabs-that-appear-and-disappear) that is added, before its scripts start |
| `loadPrefab(path)`                | Loads a prefab by its path below `public/`, such as `__packages/spinner/assets/Top.prefab.json`                             |
| `addPrefab(prefab, options)`      | Adds it, with the options of [`addPrefab`](projects.md#the-game) but without `app`. Not in `setup` itself, see below        |
| `loadScene(path)`                 | Loads the file of a scene, without adding it. Needs `"api": 3`, like the next four                                          |
| `addScene(scene, { prepare })`    | Adds what `loadScene` returned, see [Loading scenes](#loading-scenes)                                                       |
| `findScene(path)`                 | A promise of the root of the scene with that path that is there or being loaded, whoever loads it, or `null`                |
| `onLoadScene(listener)`           | Calls it when the game loads a scene. It can return one that is there, see [Loading scenes](#loading-scenes)                |
| `showLoading(path)`               | Shows the loading screen for the scene with that path, until the function that it returns is called                         |
| `assetUrl(path)`                  | The complete address of a file in `assets/` of the package: `assetUrl('rules.wasm')`                                        |
| `settings`                        | A copy of the [Game Settings](game-settings.md). Changing it does nothing                                                   |
| `package`                         | `{ name, title, version }` of the package                                                                                   |

| Hook                      | When it is called                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `add(entity, data)`       | For each component of a scene, prefab or `attach`. What it returns is `entity.<property>`. Required. It has to return right away, not a promise |
| `update(component, data)` | When the component is changed in Easel during Play. Without it, the component is removed and added again                                        |
| `remove(component)`       | When the entity is destroyed, the game ends, or the component is removed or switched off in Easel during Play                                   |

- `data` has every field, with defaults filled in, and as objects: `Vec2`, `Vec3`, `Vec4`, `Color`, `Curve` or
  `CurveSet`, the `Entity` with the id, and the `Asset` of a path, which is loaded. An entity or asset that is
  not there is `null`. An `entity` field that names a prefab is a
  [reference to it](scripts.md#prefabs-in-entity-attributes). `attach` takes values as a scene stores them, or such objects.
- Components are added when all entities, meshes and physics bodies of the scene or prefab are there, and before
  `initialize` of its scripts. A component with `enabled: false` is not added. One on an object that is
  switched off is.
- Packages start after those in their [`easel.dependencies`](#packages-that-need-others), and otherwise by
  name. All components of one package are added before those of the next.
- `entity.<property>` cannot be a name that entities have already, such as `name`, `camera` or `physics`.
- If `setup` throws, the Console says which package failed. The game starts without it and the packages that
  need it. If `add` throws, only that component is missing.
- A component whose package is not in the game is left out, with one warning for its type.
- `game/index.js` can import other files in `game/`, the index, `scripts/` and `components/` of its package, `playcanvas` and
  other linked packages. It cannot import `src/easel/` of the game, so use what `game` has to load prefabs and scenes.
- Not possible: `entity.clone()` with such components. Add a prefab again instead.

### Order at the start and in a frame

1. `setup` of each package, one after the other. `app.physics` and scripts are not there yet. So `addPrefab`
   throws until all packages are set up; call it from `onEntities`, a component or an event.
2. Physics, the preloaded assets, and the scripts of the game.
3. The scene, and later each prefab: entities, physics bodies, components of packages, `prepare` of `addPrefab`,
   `onEntities`, and then `initialize` of its scripts.

In each frame, `update` and `postUpdate` of scripts come first, then what packages do with
`app.on('update', …)` in `setup`, and then physics. For code around physics, listen to `physics:body`,
`physics:step` and `physics:frame` on `app`, see [Physics](physics.md#scripts). Do not count on 60 steps in a
second: `physics:step` gives the length of its step, and `app.physics.tickRate` how many there are. Only a package
that plays the game together with another computer sets that, to the rate of the other one.

### Scenes and prefabs that appear and disappear

```js
export function setup(app, game) {
  const areas = new Set();
  game.addToApp('radar', { areas });
  game.onEntities(({ kind, path, root, objects, entities }) => {
    if (kind !== 'scene') return;
    const enemies = objects.filter(({ tags }) => tags?.includes('enemy'));
    const area = { path, enemies: enemies.map(({ id }) => entities.get(id)) };
    areas.add(area);
    return () => areas.delete(area); // when the scene is unloaded
  });
}
```

| Key        | Meaning                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`     | `'scene'` or `'prefab'`                                                                                                                                         |
| `path`     | Its file below `public/`, such as `scenes/Main.scene.json`. `null` for a scene that was never saved, or data that did not come from `loadScene` or `loadPrefab` |
| `root`     | The root entity of the scene, or the top entity of the prefab                                                                                                   |
| `objects`  | The objects as [the file](scene-format.md) has them. In a prefab, each copy gets new ids. Do not change them                                                    |
| `entities` | A `Map` from the `id` of each object to its entity                                                                                                              |

- The function that the listener returns is called once: after `root` and all below it are destroyed, or when the
  game ends. Other packages that need yours clean up before it.
- For single objects, use `remove` of a component or `entity.once('destroy', …)`. Switching an entity off is not
  the same as destroying it, and calls neither.
- The listener has to return right away, not a promise. If it throws, the Console says so and the game goes on.
- In Play, objects that someone adds to the running scene in Easel come as one more `'scene'` with the same
  `root` and `path`, and only these objects. The file at `path` is as it was saved last, but `objects` has the
  changes that are not saved yet.
- In a large game, prefabs can appear and disappear many times. Keep `add`, `remove` and listeners cheap, and keep
  nothing about an entity that is gone: one that comes back is a new entity.

### Loading scenes

A package can replace the scene of the game, for example by the one that a server plays. This needs
`"easel": { "api": 3 }`:

```js
export function setup(app, game) {
  const roots = new Set();
  game.onEntities(({ kind, root }) => {
    if (kind !== 'scene') return;
    roots.add(root);
    return () => roots.delete(root);
  });

  async function changeTo(path) {
    const hideLoading = game.showLoading(path);
    try {
      const scene = await game.loadScene(path); // throws if the file cannot be read: the old scene is still there
      for (const root of [...roots]) root.destroy();
      return await game.addScene(scene, {
        prepare: async (root) => {
          // Everything in the scene is there. Its scripts start when this is done.
        },
      });
    } finally {
      hideLoading();
    }
  }

  // loadScene of the game gives this scene instead of loading a second one.
  game.onLoadScene((path) => (path === 'scenes/Shared.scene.json' ? game.findScene(path) : null));
}
```

- `addScene` returns a promise of the root, like [`addScene` of the game](projects.md#the-game). It cannot be
  called in `setup` itself.
- `prepare(root)` can return a promise. Until it resolves, the scene is switched off: nothing is drawn, bodies do not
  collide, scripts and `onEntities` wait. If it throws, the scene is destroyed and `addScene` throws the same.
- Destroy the old scene first, as in the example. The engine finds components by the ids of objects, so two scenes
  with the same ids, such as the same file twice or a copy of it, break each other.
- `showLoading(path)` shows the [loading screen of the game](ui.md#a-new-scene), which counts the files that load
  meanwhile. Hide it before you show it for another scene.
- `findScene` forgets a scene when its root is destroyed. If there are more with the same path, it gives the newest.
- `onLoadScene` calls the listener with the path each time that code of the game calls `loadScene(app, path)`. If it
  returns a root or a promise of one, the game gets that. If it returns nothing, the scene is loaded as usual. The
  first scene of a game does not ask, as it is loaded before scripts run.

A `.wasm` file has to be in `assets/`. Load it with
`WebAssembly.instantiate(await (await fetch(game.assetUrl('rules.wasm'))).arrayBuffer(), imports)`.
[Build Game](projects.md#which-assets-are-in-a-build) keeps every `.wasm` file. It finds others that only code
names if the code has the whole name in a text.

## Registration and links

Open **File ▸ Package Manager…** or click **Packages** beside Search in the Project
panel. The list on the left has the packages **In this project** first, then the others
**On this computer**, and then the online ones that are **Not downloaded**. Each has its
image, title and version, or its state: `Not downloaded`, `Missing folder` or `Needs attention`. If
there is a newer version for this project, a small **Update** tag is next to the title, and both
versions are below it, such as `v1.1.0 → v1.3.0`. The Search field above it looks in titles, names and keywords. Click a
package to see it on the right. Changes take effect immediately.

1. Get the package on the list with one of the buttons at the top. Each opens a form on the
   right.
   - **Add from Git…** takes the **Address** of a repository and an optional **Package
     name**. **Add** looks the package up without downloading it. See
     [Online packages](#online-packages).
   - **Add from Folder…** takes an optional **Package name**. **Choose Folder…** selects an
     existing package and leaves its files untouched. Without a name it gets the `name` in
     its `package.json`, or else that of the folder.
   - **New Package…** needs a **Package name** such as `tween`. **Create Package…** makes a
     new or empty folder with `index.js` (an empty module), `scripts/`, `assets/` and a
     `package.json` with a title made from the name, an empty description and version
     `0.1.0`.
   - Drag **Add to Easel** from the page of a package on [the website](#packages-on-the-website)
     to anywhere in the window.
2. Click **Import** to link the package to the open project. For an online package, choose a
   version in the menu first, or leave the newest. It is downloaded if this computer does not
   have it. The menu shows the date of each version, and which are downloaded. An online package
   without any [version](#online-packages) cannot be imported.
3. **Remove** takes away just this project's link. The files of the package stay. Update code
   and asset references before removing a package that is in use.

The right side shows the image, title, author, description and screenshots from
[`package.json`](#describing-a-package). Click a screenshot to see it large with its caption, and
use the arrow keys or **‹** and **›** for the others. The **X** closes it. Below the buttons is the
[**Changelog**](#what-is-new-in-a-version), and then these facts:

| Fact                   | Meaning                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Name in code**       | The name to import it by                                                                                                                                                                                                 |
| **In this project**    | Whether the open project links it                                                                                                                                                                                        |
| **Downloaded**         | `Yes`, `No`, the versions on this computer, or which folder is used                                                                                                                                                      |
| **Version**            | The version that this project uses, or else the one in `package.json`                                                                                                                                                    |
| **Needs**              | The [other packages](#packages-that-need-others) it cannot work without                                                                                                                                                  |
| **Also works with**    | Those that are optional                                                                                                                                                                                                  |
| **Needed by**          | The packages of this project that need it                                                                                                                                                                                |
| **Author**             | From `package.json`, like the next three. Each is left out if it is not in there                                                                                                                                         |
| **License**            | Such as `MIT`                                                                                                                                                                                                            |
| **Keywords**           | What Search finds the package by                                                                                                                                                                                         |
| **Website**            | `homepage`, which opens in the browser                                                                                                                                                                                   |
| **Extends the editor** | Whether it [does](#extending-the-editor), and may. Left out if it does not. A package without editor code has **It can** and **It wants to** instead, with what it [does without](#what-it-may-do-outside-of-the-window) |
| **Adds components**    | The titles of its [types of components](#component-types). Left out without any                                                                                                                                          |
| **Last update**        | The date of the newest online version, or when a file in the folder last changed                                                                                                                                         |
| **Update available**   | A newer version for this project, or `No`. Only if it uses a version                                                                                                                                                     |
| **Last checked**       | When the versions were looked up. Only for online packages                                                                                                                                                               |
| **Source**             | The address of the repository, which opens in the browser, or a folder                                                                                                                                                   |
| **Folder**             | Where it is on this computer                                                                                                                                                                                             |

- The button next to the menu with the versions changes this project to the chosen one:
  **Update to v1.3.0** for a newer one and **Downgrade to v1.1.0** for an older one. It is
  **Use This Version** if the project uses no version yet, such as a folder of yours. Other projects
  keep the version that they use. See [Versions of a project](#versions-of-a-project).
- **Use My Folder…** makes this project use a folder of your own instead of the version, on this
  computer only. **Stop Using My Folder** goes back to the version.
- **Edit a Copy…** clones the repository at the version of this project to a new or empty folder
  that you choose, and uses that folder like **Use My Folder…** does. This is how to change an
  online package.
- **Remove Unused Versions…** at the top moves the downloaded versions that no project uses to
  the Recycle Bin or Trash. It lists them first. It knows the projects on the list that Easel
  starts with. A project elsewhere downloads its version again.
- **Check for Updates** looks up new versions, at the top for all online packages and on the
  right for one. Opening the manager does it too, for those not looked up in the last hour.
  Updates are never downloaded by themselves.
- **Locate…** selects the new location of a folder that moved, for every project that links the
  package without a version.
- **Allow in Editor…** lets the package run code that [extends Easel](#extending-the-editor),
  [tell the AI something](#telling-the-ai-how-to-use-a-package), or do more there than you allowed before.
  Only for packages that want to. The details list what it can do and what it wants to do.
- **Turn Off in Editor** takes away all that the package adds to Easel, including its
  [types of components](#component-types), in every project on this computer. Scenes keep the data of those
  components, and games work as before. **Turn On in Editor** or **Allow in Editor…** brings it back.
- **Add Editor Code** writes the first files for that to a package in a folder of your own. If it
  has them, **Update Types** writes `editor/easel.d.ts` again.
- **Unregister** takes a package that this project does not link off the list and keeps its
  files. Other projects that link it then miss it. For an online package the button is
  **Delete**. Projects that use a version of it keep that.
- When a project links a package that is not on this computer, the manager opens
  automatically and shows it. The **Packages** button shows the number still missing. Use
  **Download** if it is online and **Locate…** if not. **Download** gets the version that the
  project says, unless another one is chosen.
- Leave prefab mode of a prefab in a package before importing, removing or changing packages.

The registry shared by all projects is `~/.easel/packages.json` in the user's home folder
(`%USERPROFILE%\.easel\packages.json` on Windows). If `EASEL_USER_DATA_DIR` is set, the
registry is `packages.json` in that directory instead. Easel then keeps all else there too: its list of projects,
settings, answers and downloads. So a package can be tried without a change to yours:
start Easel from a terminal in which the variable is set. Set it there for `npm run dev` and `npm run build` of the game as well.
Easel records the absolute path
of each folder after resolving links. A folder can only be registered under one name.

```json
{ "version": 1, "packages": { "tween": "D:/Libraries/Tween library" } }
```

Names are 1–64 lowercase ASCII letters, digits, hyphens or underscores with a letter
first. The only reserved names are `playcanvas`, `vue`, `vite` and `node_modules`.
Moving a package only requires changing this registry.

Commit the game's `.easel/packages.json` with the project. It selects packages by name.
Missing files default to an empty list. The version number at the top describes the file
format. `source` is always `"local"`, also for [online packages](#versions-of-a-project), which
are used from a folder on this computer.

```json
{ "version": 1, "packages": { "tween": { "source": "local" } } }
```

## Online packages

A package can be hosted as a Git repository, for example on GitHub. Each project chooses which
version it uses, and Easel downloads that once per computer. This needs
[Git](https://git-scm.com) on the computer.

To publish a package, put its files at the top of a repository of its own: `index.js`,
`scripts/`, `assets/`, `components/`, `game/` or `editor/`, and a [`package.json`](#describing-a-package). Then give
each version a tag and push it. A release on GitHub makes such a tag too. **A package needs at least one
version**: without one, Easel does not add it.

```sh
git tag v1.2.0
git push origin main v1.2.0
```

- A tag is a version if it is a number of one to three parts, with or without a `v`:
  `v1.2.0`, `1.2` or `2.0.0-beta.1`. Easel ignores other tags. It orders versions by number
  and lists the newest 200.
- Commits after the newest tag are in no version, so nobody gets them until the next tag. Unfinished
  work can be pushed at any time. To try it in a game, link the folder of the package with
  **Add from Folder…** or **Use My Folder…**.
- The default branch, such as `main`, is not offered. A project from before versions were required
  can still say that it uses one. It stays at that commit, on every computer, until the user chooses a
  version. The Package Manager says so.
- Do not move a tag to another commit. Projects that use the version keep the old commit. If
  that is not in the history of the default branch either, other computers cannot download it.
- The newest version without a suffix like `-beta.1` is the suggested one. Its
  `package.json`, image and screenshots describe the package until a project uses it.
- `version` in `package.json` is only text to show. The tag decides, so keep them the same.
- If the package gets no name when it is added, it is the `name` in `package.json` without
  an npm scope (`@ada/tween` gives `tween`), or else that of the repository.
- The address is that of the whole repository and starts with `https://`, such as
  `https://github.com/ada/tween`. Private repositories work if Git remembers a sign-in for
  them. Easel never asks for one, and refuses addresses with a password in them.
- Not possible: a package in a folder of a repository, `ssh` and `http` addresses, submodules
  and packages from npm. A package names the packages of Easel that it imports in
  [`easel.dependencies`](#packages-that-need-others).

### What is new in a version

A file `CHANGELOG.md` next to `package.json` tells it, with a heading for each version. It is optional,
and Markdown:

```markdown
# Changelog

## 1.3.0

- Added a shake effect.
- Fixed fading of buttons.

## 1.2.0

The first version.
```

The Package Manager lists the versions under **Changelog**, the newest first, with their dates. Those that
are newer than the one of the project are marked **New** and open, so that the user can read them before
updating. The one of the project is marked **Used here**. Click a version to open or close it. Five are
shown until the user clicks **Show … Older Versions**.

- A heading has one to three `#` and starts with the version, with or without a `v`, `Version` or
  brackets: `## 1.3.0`, `## v1.3.0 - 2026-12-24` or `## [1.3.0](https://…)`. It needs at least two
  numbers, so `## 2` is not one. All until the next version belongs to it.
- Easel reads the file of the suggested version, so write the notes **before** you make the tag. Notes that
  are added later are only seen with the next version. For a package in a folder of yours, it is the file
  in there, without dates.
- What is before the first version or under **Unreleased** is not shown. A version without notes says
  `No notes.`
- The file can have 500 KB, 100 versions, and 20,000 characters for each. Images and HTML are not shown,
  and links only work if they start with `http`.

### Versions of a project

The link in `.easel/packages.json` of a game says which version of an online package it uses.
Everyone who opens the game gets the same one, in Easel, `npm run dev` and builds alike.

```json
{
  "version": 1,
  "packages": {
    "tween": {
      "source": "local",
      "url": "https://github.com/ada/tween",
      "version": "v1.2.0",
      "commit": "3f2a91c04b7d5e6f708192a3b4c5d6e7f8091a2b"
    }
  }
}
```

- `commit` is what counts, with all of its digits. `version` is the name of the tag that it came
  from. Let the Package Manager write them, because they have to fit together and the files have to
  be downloaded.
- Two projects on one computer can use different versions at the same time. An update changes
  only the open project. Each version has a folder of its own that never changes.
- The files of a version cannot be changed, because other projects can use it too: saving its
  prefabs, materials, sprites and animation graphs is refused with a message, and the files on
  disk are read-only. Use **Edit a Copy…**.
- With **Use My Folder…** and **Edit a Copy…**, the link in the project stays the same, so other
  people go on using the version. To give them your changes, publish them in the repository and
  choose that version.
- A link without `commit` uses the folder that the [registry](#registration-and-links) has for
  the name. That is how a package in a folder of your own is linked. Projects from before Easel
  had versions for each project share one downloaded copy in this way. The copy does not change
  anymore, and the Package Manager says so. Choose a version there to give the project its own.
- Easel only downloads a commit that a version of the repository has or that is in the history of
  its default branch. Otherwise it says that the commit is not part of the repository.
- The game needs a file `easel-packages.mjs` that knows versions. Easel replaces an older one
  when a version is chosen. If someone changed the file, Easel asks first and moves the old one to
  the Recycle Bin or Trash.

These are next to the registry, in `~/.easel/`. Easel writes them and nobody has to edit them.

| Path                                             | Contents                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| `online-packages.json`                           | The address and known versions of online packages                      |
| `package-folders.json`                           | The folders chosen with **Use My Folder…**, for each project           |
| `editor-packages.json`                           | Which packages may [extend the editor](#extending-the-editor)          |
| `package-versions/<repository>-<code>/<commit>/` | The files of a version, for all projects that use it                   |
| `package-downloads/<name>/preview/`              | The description and images of the suggested version                    |
| `package-downloads/<name>/<version>-<code>/`     | The one copy that older projects share. Nothing is added there anymore |

## Packages on the website

[easel.ignasr.com](https://easel.ignasr.com/packages/) lists packages that people made. On the page of
one, click **Get package** and drag **Add to Easel** into the window of an open project. The drop
works everywhere in the window, except that a text field takes other links as text. Easel shows the
address of the repository and asks **Add this package?** Nothing was downloaded yet.

- **Add to This Project** adds the package to the list of this computer and imports its newest version. What was done before is left out. If it [extends the editor](#extending-the-editor),
  Easel asks about that next.
- If its name is taken on this computer, Easel shows the form of **Add from Git…** with the reason.
  Enter another **Package name** there.
- **Cancel** changes nothing.

Without dragging, copy the address on that page and use **Add from Git…**. The list of projects that
Easel starts with does not take packages; open a project first. Other links that are dropped are
refused with a notification.

To list your own package there, see [Listing packages](package-listing.md#on-the-website-of-easel).

## Extending the editor

A package with an index module in its `editor/` folder, such as `editor/index.js`, can add panels,
tools, commands and more to Easel, in every project that links it. The module can have the same
file types as the index of the package, and can import other files of the package.
[Extending the editor](editor-packages.md) describes how to write it, with everything it can use.

Its code runs in Easel itself and can do all that Easel can, so Easel asks first: **Let “Map
Prototyper” extend the editor?** The question comes when the package is imported, or when a
project is opened that links it. It says where the package comes from.

- **Allow** runs it, in every project that links the package, and also its later versions.
- **Don't Allow** leaves it out. The scripts, assets and [components](#component-types) of the package work
  either way.

The answer is for this computer only, and never part of a project. Easel asks again if a package
of the same name comes from another repository or folder. To change the answer, use **Allow in
Editor…** or **Turn Off in Editor** in the Package Manager.

One question is about a package and all that come with it because it [needs them](#packages-that-need-others).
It names each of them, with what it wants to do and where it comes from. The answer is for all of them.

### What it may do outside of the window

Everything that a package adds to the window needs no more than that. What reaches further has to be in
`easel.uses` of its `package.json`, and the question lists it:

| `uses`     | The question says                                   | For                                                                   |
| ---------- | --------------------------------------------------- | --------------------------------------------------------------------- |
| `programs` | run programs on this computer                       | [Programs](editor-packages.md#programs)                               |
| `files`    | change files of the project outside of public/      | [Files outside of `public/`](editor-packages.md#files-of-the-project) |
| `build`    | add to Build Game                                   | [Steps of Build Game](editor-packages.md#build-game)                  |
| `ai`       | give the AI Code panel instructions, docs and tools | [Instructions and docs](#telling-the-ai-how-to-use-a-package)         |

A package without editor code can use two of them. The others do nothing then, and are not asked about:

- `ai` for its instructions and docs: **give the AI Code panel instructions and docs**.
- `programs` for code that another package compiles or runs, such as
  [code for a game server](#code-for-the-server-in-a-package): **add code to programs that run on this computer,
  such as a game server**. The question is **Let “Inventory” run code on this computer?** It is also for the
  module that [prepares builds](#files-that-are-made-before-a-build).

If a later version wants more than you allowed, Easel asks once: **Let “Map Prototyper” do more in the
editor?** Until you answer, and after **Don't Allow**, the package goes on with what it had. **Allow in
Editor…** asks again.

**Allow means that you trust who made the package.** The list tells what a package is meant to do, and keeps
it from doing more by mistake. It is no wall against bad code: that runs in Easel itself, and a program
can do everything that you can on this computer.

The answers are in `~/.easel/editor-packages.json`, next to the [registry](#registration-and-links):

```json
{
  "version": 1,
  "packages": {
    "map-prototyper": {
      "source": "https://github.com/ada/map-prototyper",
      "allowed": true,
      "can": ["editor", "programs"]
    }
  }
}
```

Without `can`, the package can only add to the window. Without `editor` in it, the package has no code that
may run, and Easel asks again if a later version has some. `refused` lists what it wanted too and did not get.
`"off": true` means **Turn Off in Editor**, which also leaves out the components.

**Add Editor Code** in the Package Manager writes a first `editor/index.js` and
`editor/easel.d.ts`, the types of everything it can use, to a package in a folder of your own. Code
that you add this way is allowed right away. For an online package, choose **Edit a Copy…** first.

### Telling the AI how to use a package

A package can tell Claude and ChatGPT in the [AI Code panel](claude-code.md) how to work with it. Put
`"ai"` in `easel.uses` of its `package.json`; it needs no editor code:

```json
{ "name": "inventory", "easel": { "api": 2, "uses": ["ai"] } }
```

- `ai/instructions.md` is what the AI always has to know, in at most **2,000 characters**. It is sent with
  every chat, so keep it to rules and names, and leave the details to `docs/`.
- `docs/` has pages in Markdown, such as `docs/guide.md`. The AI only gets their names, and reads a page or a
  section, or searches in them, when it needs to. A name has letters, digits, `_`, `.` and `-`, up to 64, and a page has
  at most 1 MB. Pages in folders inside `docs/` are not found. Start each with a `# Title` and give its parts
  `## Headings`.

```markdown
<!-- ai/instructions.md -->

Items are described in `public/items.json`, never in scripts. Add one with a unique `id`, then give a chest
the component `inventory:container` with that id in `items`. Read `inventory/guide` before you change slots.
```

Editor code can also give the AI [tools](editor-packages.md#tools-for-the-ai), such as one that adds an item.

The page `docs/guide.md` of the package `inventory` is `inventory/guide` for the AI. Links between pages can be
as usual, such as `[Slots](slots.md)`.

**Only for packages that the project links and the user allowed.** Easel asks **Let “Inventory” give
instructions to the AI?** when the package is imported, or as a part of the question about its
[editor code](#extending-the-editor). Without that, and after **Turn Off in Editor**, nothing of it is sent.
A project without such packages sends nothing more than before.

Instructions longer than 2,000 characters are left out as a whole, and the Package Manager and the Console say
so. All packages of a project have 8,000 characters together, with the names of their pages: at most ten for
each, and `read_docs` lists the others. Those that others need come first, and then they go by name; those for
which there is no room are left out. Files that the package changes count from the next message.

## Code for the server in a package

What decides something for all players of a game, such as who gets an item, are **rules**. The package
[Multiplayer](#multiplayer) runs them, on its server or in the game of someone who plays alone, and other packages can bring
them for their scripts and components, in JavaScript or TypeScript. The package only needs `easel-net` in `easel.dependencies`,
and the user has to allow nothing for it. How to write rules is in the docs of Multiplayer, in `docs/scripts.md` under **In a package**:
page `easel-net/scripts` for the AI.

A package can also bring code in Rust, in `server/`, for what scripts are too slow for. It is compiled into the server of each game
that links the package, so those who make the game need Rust. See `docs/server-code.md` of Multiplayer, page `easel-net/server-code`.
That needs `"programs"` in `easel.uses` too, which the user has to allow, as such code can do everything on the
computer that it runs on.

Easel itself knows nothing about it. A package that others build on finds them with
[`easel.packages`](editor-packages.md#other-packages-of-the-project).

## Multiplayer

Games with several players need the package **Multiplayer**, `easel-net`, from
`https://github.com/IgnasRazanskas/easel-multiplayer`. It adds the component **Network Object**,
`app.network` and `entity.network` for scripts, scripts whose rules run in a server or alone and can move all players to another scene, a server that Play starts, the panel
**Server Console**, the template **New Network Script**, and two steps in Build Game: one puts the server into [desktop apps](projects.md#desktop-apps), so that players can host and join, also over Steam, and one makes a server to run yourself. Nobody has to install or compile anything for it. How to use all of
that is in the package, in `docs/multiplayer.md`: page `easel-net/multiplayer` for the AI. Easel itself
has nothing for connecting games, and a new game without the package has no code for it.

Add it in the Package Manager. Once it runs in the editor, it has the item **File ▸ Add Multiplayer Server…**,
which adds the server to the project. Without the package there is no such item.

### Projects from before it was a package

Multiplayer was a part of Easel at first. A project from then needs the package now, and keeps all of its
files and names. When such a project is opened without the package, the Package Manager asks: **This
project needs the package Multiplayer**.

- **Add to This Project** downloads the package and links it, or links your folder with it if you have one.
- **Not Now** leaves the project as it is. Easel asks again the next time that it is opened. Until then the
  components and scripts stay, but games are not connected in Play, and Easel neither runs nor builds the
  server. `npm run dev` goes on working, with the old files in `src/easel/`.

Easel asks if a scene or prefab in `public/` has a `network-object`, a script in `src/` or `public/` uses
`app.network`, `entity.network` or `src/easel/network.js`, or there is `server/crates/easel-net/`.

| In the project                            | With the package                                                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `{ "type": "network-object" }` in scenes  | Stays. No other package has a type without its own name in front                                            |
| `app.network`, `entity.network`           | Stay                                                                                                        |
| `import … from '../easel/network.js'`     | Stays. `src/easel/network.js` and `network.d.ts` pass on what `easel-net` exports. New code imports that    |
| `src/easel/network-*.js`                  | Not used anymore. Delete them if you like                                                                   |
| `server/`                                 | Stays, with your code and `server.json`                                                                     |
| Choices of Build Game and the open panels | The step **Multiplayer server** and the panel **Server Console** take over what was chosen for the old ones |

Adding the package also updates the other [files of Easel in the game](#what-a-package-needs), which
connected it themselves before. If another package needs newer ones first, Easel refuses to import it and
asks for Multiplayer, because the game would lose its connection.

A game that does not use multiplayer, but was made when it was a part of Easel, has the old
`src/easel/network*.js` and they go into its builds, though they do nothing. Update its files to get rid of
them, see [The game](projects.md#the-game).

## Imports, Play and builds

For example, write this in the package's `index.js`.

```js
export function tween(a, b, t) {
  return a + (b - a) * t;
}
```

Use the registered name in game code, including other linked packages. The files in the `game/` folder run at
startup too, before all scripts.

```js
import { tween } from 'tween';
import { Script } from 'playcanvas';

export class Slide extends Script {
  static scriptName = 'slide';
  update() {
    this.entity.setLocalPosition(tween(0, 10, 0.5), 0, 0);
  }
}
```

Play, `npm run dev` and `npm run build` resolve each name directly to its index and
use the project's PlayCanvas, including when the package has its own installation.
Play supplies its usual fallback before installation. Only link trusted code. The index
and scripts run at startup like project scripts. In Game Settings the path for the example
is `public/__packages/tween/scripts/Slide.ts`. Avoid giving a package the name of another
dependency or import map entry. A package can only import packages that the game links. Those in
its [`easel.dependencies`](#packages-that-need-others) are added with it.

Asset paths start with `__packages/<name>/assets/`. For example, call
`await loadPrefab('__packages/tween/assets/Slider.prefab.json')`. Use the same prefix for
references inside a package, including texture paths in materials. Keep the project's
`public/__packages` path free. Vite bundles code and writes every linked `assets/` tree
to `dist/__packages/<name>/assets/`, including files loaded by path at runtime.
[Build Game](projects.md#which-assets-are-in-a-build) then leaves out those that the game does
not use. The built game runs without the registry or original folders.

### Files that are made before a build

A package can make files that a game needs, such as compiled code or packed levels, each time before
`npm run dev`, `npm run build` and Build Game read the project. `easel.prepare` in its `package.json` names
a module of the package, relative to it and with `/`, that ends with `.mjs` or `.js`:

```json
{ "name": "tree-baker", "easel": { "api": 2, "uses": ["programs"], "prepare": "prepare.mjs" } }
```

```js
import { execFileSync } from 'node:child_process';

export async function prepare({ root, command, packages, log, warn }) {
  log('Baking trees…');
  execFileSync('tree-baker', ['--out', 'public/trees.json'], { cwd: root });
}
```

| It gets    | What it is                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------- |
| `root`     | The folder of the project                                                                    |
| `command`  | `"serve"` for `npm run dev`, `"build"` for `npm run build` and Build Game                    |
| `packages` | The packages of the project, each with `name` and `folder`, in the order in which they start |
| `log`      | Prints a message                                                                             |
| `warn`     | Prints one about something that did not work                                                 |

- The module runs in Node and can use all of it. It is not part of the game.
- Everything waits until `prepare` resolves. Look first whether anything changed, as it also runs when
  `npm run dev` starts again by itself.
- What it returns can [leave functions out](#functions-that-a-build-leaves-out) of the build.
- An error stops a build with its message. `npm run dev` prints it and goes on.
- It only runs if the user [allowed](#what-it-may-do-outside-of-the-window) the package to run programs on this
  computer. Otherwise a warning says so, and the build goes on without what it makes. A computer
  without Easel, such as one that only builds, needs the answer in `~/.easel/editor-packages.json`.
- **Play does not run it.** Do the same there with [`easel.play.before`](editor-packages.md#play) of the editor
  code, and in Build Game with [`prepare` of a step](editor-packages.md#build-game) if the user should see its progress.
- Files that it writes to `public/` are part of the game if the game [uses them](projects.md#which-assets-are-in-a-build).
  Put a `.gitignore` next to them if they should not be in version control.
- A game from before this has an `easel-packages.mjs` that ignores `easel.prepare`. Importing the package or
  **Get What It Needs…** in the Package Manager replaces that file.

#### Functions that a build leaves out

Some functions of scripts run somewhere else than in the web build, such as on a server, and players should not be able to read
them. A package leaves out what is in them with what its `prepare` returns for a build:

```js
export async function prepare({ command }) {
  if (command !== 'build') return;
  return { extends: 'Bot', without: ['think', '*Secret', '@hidden'] };
}
```

- `extends` names a class that the package exports. It is about all classes that extend it, directly or through others, at the top level of
  files in `src/scripts/` and in `scripts/` and `game/` of packages. `without` names their functions as for
  [`files.bundleScripts`](editor-packages.md#scripts-for-a-program-without-a-page): by name, with `*` for any text, or by a
  [tag](#tags-in-the-comments-of-scripts).
- The functions stay and do nothing. Easel writes `static leftOut = ["think", "*Secret", "@hidden"];` into each of these classes, so the
  code of the package can tell while the game runs.
- What only these functions import is left out too, unless the file is in `src/scripts/`: all files there are part of every game.
  Constants at the top level of the file, fields, and functions that nobody named stay as well.
- Files that the functions name, such as prefabs that a server spawns, stay in [Build Game](projects.md#which-assets-are-in-a-build).
- It has no effect in Play and `npm run dev`.

### Tags in the comments of scripts

A package can let scripts mark their fields and functions, like `@attribute` does for Easel. List the
tags without the `@` as `easel.scriptTags` in `package.json`. Easel then writes what it finds into the class,
as `static scriptTags`, where the code of the package can read it while the game runs. No code of the package runs
for that, so the user does not have to allow anything.

```json
{ "name": "cheats", "easel": { "api": 2, "scriptTags": ["cheat"] } }
```

```ts
import { Script } from 'playcanvas';

export class Player extends Script {
  static scriptName = 'player';

  /** @cheat */
  lives = 3;

  /**
   * Moves the player at once.
   * @cheat t
   */
  teleport(x: number, z: number, name?: string) {}
}
```

`Player.scriptTags` is now:

```json
[
  { "name": "lives", "kind": "field", "tags": { "cheat": "" } },
  {
    "name": "teleport",
    "kind": "function",
    "tags": { "cheat": "t" },
    "parameters": [
      { "name": "x", "type": "number" },
      { "name": "z", "type": "number" },
      { "name": "name", "type": "string", "optional": true }
    ]
  }
]
```

| Field        | What it is                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------- |
| `name`       | The name of the member. Private ones start with `#`                                                   |
| `kind`       | `"field"`, `"function"`, or `"accessor"` for `get` and `set`                                          |
| `static`     | `true` for static members, otherwise left out                                                         |
| `tags`       | The tags of packages that are on it, each with the text behind it on the same line                    |
| `parameters` | Only for functions. What each takes, with `name`, `type`, and `optional` or `rest` if they are `true` |

- `type` is the text in the script: from TypeScript, from `@param {number} x`, or from a default such as `x = 0`.
  It is left out if the script does not say it. The browser does not check it.
- It works in every class with `extends` at the top level of a file, in JavaScript and TypeScript, in the
  scripts of the game and of linked packages. Such a class without any tags gets an empty list. Classes in
  `const Player = class …` are not read.
- Only comments with `/** … */` right above a member count, and tags at the start of a line or behind another tag.
- A class has only its own members. For those of the class that it extends, look at that one's list too.
- Files in `public/`, such as `public/scripts/`, are not changed. A class without `scriptTags` is from there, or
  the game has an `easel-packages.mjs` from before this. **Get What It Needs…** in the Package Manager
  replaces that file. Tell the user if your package needs the tags.
- Tags start with a lowercase letter and have up to 32 letters, digits and hyphens. `attribute`, `interface`,
  `param` and `type` are taken. If several packages list the same tag, each sees it.
- The editor does not show the tags.
- Tests of a package that run its files without a game can do the same with `addScriptTags(code, new Set(['cheat']), parse)` of the
  `easel-packages.mjs` in any game. `parse` gives the program in the code, as `this.parse` of a Vite plugin does.

### Templates for scripts

A package can offer scripts to start from. They are below **New Script** in the menus of the Project panel, as **New** and their title.
List them as `easel.scriptTemplates` in `package.json`:

```json
{
  "name": "bots",
  "easel": { "api": 2, "scriptTemplates": [{ "title": "Bot", "file": "templates/bot.ts" }] }
}
```

```ts
// templates/bot.ts
import { Bot } from 'bots';

/** Describe what this bot does. */
export class NewScript extends Bot {
  static scriptName = 'newScript';

  /** Runs ten times a second. */
  think() {}
}
```

- The user types a name, and Easel copies the file to `src/scripts/` under it. The words `NewScript` and `newScript` become the names for the new
  file, such as `NightGuard` and `nightGuard` in `night-guard.ts`. The rest stays as it is, so the template can be a script that works.
- `file` is a path in the package that ends in `.ts`, `.mts`, `.js` or `.mjs`. New scripts get the same ending. A folder such as `templates/` keeps it out
  of games. In `scripts/`, it would be a script of the package itself.
- No code of the package runs for that, so the user does not have to allow anything. Templates are gone while the package is turned off.

## Autocomplete

A code editor completes what a linked package exports, with its documentation on hover. Nothing
has to be run or installed for it. In every script of the game:

- Methods that a package adds to PlayCanvas classes, such as `this.entity.doMove(…)`, complete and
  work without importing the package.
- Exported names, such as `Ease`, need `import { Ease } from 'tween';`. The code editor offers
  them before they are imported, and adds that line when you pick one.

Easel writes `node_modules/@types/<name>/` in the game for each
linked package that is on this computer, and deletes it when the package is removed from the game.
It does so when the project is opened, when Easel gets focus, after every change in the Package
Manager, and on **Open in Code Editor**. `npm install` in the game may delete these folders; go
back to Easel to have them again. If an editor that was already open still has no suggestions,
restart it (in Visual Studio Code: **TypeScript: Restart TS Server**).

Scripts of packages have types by their names, too: `this.entity.script.get('lamp')` is the class of the
script `lamp` in `scripts/` of a package ([Using another script](scripts.md#using-another-script)).
The class has to be exported by its file, and needs no declarations.

Easel also writes `src/easel/packages.d.ts`, which declares every linked package. It is what makes
them known in scripts that do not import them. Commit it with the game and do not edit it. Easel
rewrites it when the links change and deletes it with the last one. It has no effect on the game.
A project without a `src/` folder does not get it, and a file there that Easel did not generate is
left as it is.

```ts
// Generated by Easel from .easel/packages.json, for code editors only.

declare module 'tween' {
  import all = require('@types/tween');
  export = all;
}
```

What the code editor knows depends on the package:

- **With declarations**: the file that `types` (or `typings`) in `package.json` names, or else
  `index.d.ts`, `index.d.mts` or `index.d.cts` next to it. Easel copies all `.d.ts`, `.d.mts` and
  `.d.cts` files of the package, except those in `assets/`, `node_modules` and hidden folders.
  They may import each other, `playcanvas` and other linked packages. This is the only way to
  complete methods that a package adds to PlayCanvas classes.
- **Without declarations**: the code editor reads the index module itself, JavaScript with JSDoc
  or TypeScript. PlayCanvas types in it are unknown unless the package has its own `playcanvas`
  installed. A game with its own `jsconfig.json` or `tsconfig.json` needs `allowJs` for JavaScript.
  The code editor can offer a name twice, from `tween` and from a path to the folder of the
  package. Pick the one from `tween`: the path only works on this computer.

For example, this `index.d.ts` declares a function and a method for every entity.

```ts
import type { Vec3 } from 'playcanvas';

/** Goes from `a` to `b` as `t` goes from 0 to 1. */
export function tween(a: number, b: number, t: number): number;

declare module 'playcanvas' {
  interface Entity {
    /** Moves the entity in `duration` seconds. */
    doMove(to: Vec3, duration: number): void;
  }
}
```

Declarations do not make the code work: `index.js` still has to add the method.
Easel does not read declarations named in the `exports` field of `package.json`. A folder in
`node_modules/@types/` without `"easel": true` in its `package.json` is not from Easel and is left
as it is.

## In the editor

The Project panel shows available links under **Packages** beside **Assets**. Expand
the package name to see its index, **scripts** and **assets**. Search includes these
files. Double-click code to edit the original, or right-click and choose **Show in
Explorer**. Use **Add Component** or drag a script onto the Inspector as for project
scripts. Keep script names and prefab IDs unique across the game and its packages.
The [script discovery limits](projects.md#where-things-go) apply here too.

Drag a prefab into a scene or select a linked asset in a component field.
Double-click a prefab to edit it or drag a Hierarchy object into an existing package
**assets** folder to create one. Saving a prefab or editing a material, sprite or
animation graph writes to the original package, if that is a folder of your own. Those of a
[version](#versions-of-a-project) can be opened but not changed. Tags and texture settings stay
in the project. Use the original folder outside Easel to organize, rename or delete package
files. Fix references in every game after renaming. Scenes belong in the project.

Returning to the editor rescans linked files. As with other prefabs, scenes store
instances in full. For example, a game might have saved an instance of a package's
`Badge.prefab.json` before another project changed its scale. The editor updates
that instance on opening the scene. The Vite plugin also updates instances, including
those inside variants, in the JSON it serves or builds. It uses the same
[override rules](scene-format.md#prefab-instances) and leaves the original files
unchanged. No need to reopen each game to save those changes.

### Older and custom projects

New projects have the Vite plugin in `easel-packages.mjs` and the prefab reader in
`.easel/refresh-prefabs.mjs`. Adding a link installs these helpers if absent,
creates a minimal `vite.config.mjs` when there is no config, and updates
the previous Easel template's `vite.config.js` and `src/main.js` when it recognizes their
script setup. Commit those changes. Play supplies the plugin itself. For a custom Vite
config, import `linkedPackages` from `./easel-packages.mjs` and put `linkedPackages()`
first in `plugins`. For a custom game entry, include these additions before calling
`start` from `src/easel/startup.js`.

```js
import { packageImports, packageScripts } from 'virtual:easel-packages';

// After reading Game Settings and assembling the project's scripts
Object.assign(settings.importMap.imports, packageImports);
scripts.push(...packageScripts);
```
