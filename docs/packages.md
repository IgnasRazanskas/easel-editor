# Linked packages

A package is a folder shared by games on this computer. It can be a folder of your own or
[downloaded from a Git repository](#online-packages). The folder can be on another drive.
Keep it separate from the project, with neither folder inside the other.

```text
Tween library/
  package.json
  thumbnail.png
  images/slide.png
  index.js
  scripts/Slide.ts
  assets/Slider.prefab.json
  assets/track.png
  editor/index.js
```

The optional root `index.js` exports the package API. Use one index module. The index and
the files anywhere under `scripts/` can use `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.jsx` or
`.tsx`. Use ES module exports for script classes. Keep runtime files, including prefabs,
under `assets/`. Treat that entire folder as public. Easel skips hidden names starting with
a dot, symbolic links, `node_modules`, declaration files and minified scripts in `scripts/`.
Files outside those two folders other than the index, `package.json` and the images that it
names are not discovered.

The optional `editor/` folder [extends Easel itself](#extending-the-editor). It never becomes part
of a game.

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
has the exact rules. Other fields are ignored, also
`dependencies`, except `types` for [autocomplete](#autocomplete). Without `thumbnail`, Easel
uses `thumbnail.png`, `thumbnail.jpg` or `thumbnail.webp` next to `package.json`, the first that
exists. A `package.json` that is not valid JSON is reported in a notification, and the package
keeps working without its description.

Select the folder of a package under **Packages** in the Project panel, or open it, to see
its title, image, description, version and author in the Inspector, with its name in code,
contents, size and folder on this computer. The folders inside it show the usual details of
a folder. The text cannot be edited in Easel; change `package.json` in another editor and
return to Easel to see it.

## Registration and links

Open **File ▸ Package Manager…** or click **Packages** beside Search in the Project
panel. The list on the left has the packages **In this project** first, then the others
**On this computer**, and then the online ones that are **Not downloaded**. Each has its
image, title and version, or what needs attention: `Update to v1.3.0`, `Not downloaded` or
`Missing folder`. The Search field above it looks in titles, names and keywords. Click a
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
2. For an online package, choose a version in the menu and click **Download**. The menu shows
   the date of each version.
3. Click **Import** to link the package to the open project. The button is there once the
   package is on this computer. **Remove** takes away just this project's link. The files
   of the package stay. Update code and asset references before removing a package that is
   in use.

The right side shows the image, title, author, description and screenshots from
[`package.json`](#describing-a-package). Click a screenshot to see it large with its caption, and
use the arrow keys or **‹** and **›** for the others. Below it are these facts:

| Fact                   | Meaning                                                                          |
| ---------------------- | -------------------------------------------------------------------------------- |
| **Name in code**       | The name to import it by                                                         |
| **In this project**    | Whether the open project links it                                                |
| **Downloaded**         | `Yes`, `No`, `Uses a folder of your own` or `Missing folder`                     |
| **Version**            | The downloaded version, or else the one in `package.json`                        |
| **Author**             | From `package.json`, like the next three. Each is left out if it is not in there |
| **License**            | Such as `MIT`                                                                    |
| **Keywords**           | What Search finds the package by                                                 |
| **Website**            | `homepage`, which opens in the browser                                           |
| **Extends the editor** | Whether it [does](#extending-the-editor), and may. Left out if it does not       |
| **Last update**        | The date of the newest online version, or when a file in the folder last changed |
| **Update available**   | The newer version, or `No`. Only for downloads                                   |
| **Last checked**       | When the versions were looked up. Only for online packages                       |
| **Source**             | The address of the repository, which opens in the browser, or a folder           |
| **Folder**             | Where it is on this computer                                                     |

- **Update** replaces **Download** when the chosen version is newer than the downloaded one,
  and **Download Again** when it is the same. All of them change the package for every
  project on this computer. A game that was used with another version shows a notice with a
  button such as **Use v1.3.0**, which notes the current version in that game. The package
  works either way.
- **Check for Updates** looks up new versions, at the top for all online packages and on the
  right for one. Opening the manager does it too, for those not looked up in the last hour.
  Updates are never downloaded by themselves.
- **Locate…** selects the new location of a folder that moved, for every project. For an
  online package that is not downloaded, it can select a clone of the repository instead.
- **Allow in Editor…** and **Turn Off in Editor** decide whether the package may
  [extend Easel](#extending-the-editor). Only for packages that can.
- **Add Editor Code** writes the first files for that to a package in a folder of your own. If it
  has them, **Update Types** writes `editor/easel.d.ts` again.
- **Unregister** takes a package that this project does not link off the list and keeps its
  files. For an online package the button is **Delete**, which also moves the downloaded
  files to the Recycle Bin or Trash. Other projects that link it then miss it.
- When a project links a package that is not on this computer, the manager opens
  automatically and shows it. The **Packages** button shows the number still missing. Use
  **Download** if it is online and **Locate…** if not. A download gets the version that the
  project was last used with, unless another one is chosen.
- Leave prefab mode before downloading, moving or removing the package of the open prefab.

The registry shared by all projects is `~/.easel/packages.json` in the user's home folder
(`%USERPROFILE%\.easel\packages.json` on Windows). If `EASEL_USER_DATA_DIR` is set, the
registry is `packages.json` in that directory instead. Easel records the absolute path
of each folder after resolving links. A folder can only be registered under one name.

```json
{ "version": 1, "packages": { "tween": "D:/Libraries/Tween library" } }
```

Names are 1–64 lowercase ASCII letters, digits, hyphens or underscores with a letter
first. The only reserved names are `playcanvas`, `vue`, `vite` and `node_modules`.
Moving a package only requires changing this registry.

Commit the game's `.easel/packages.json` with the project. It selects packages by name.
Missing files default to an empty list. The version number at the top describes the file
format. `source` is always `"local"`, also for [online packages](#online-packages), which
are used from their folder on this computer.

```json
{ "version": 1, "packages": { "tween": { "source": "local" } } }
```

## Online packages

A package can be hosted as a Git repository, for example on GitHub. Easel downloads it once
per computer, and any project there can then link it like a package in a local folder.
This needs [Git](https://git-scm.com) on the computer.

To publish a package, put its files at the top of a repository of its own: `index.js`,
`scripts/`, `assets/` or `editor/`, and a [`package.json`](#describing-a-package). Then give
each version a tag and push it.

```sh
git tag v1.2.0
git push origin main v1.2.0
```

- A tag is a version if it is a number of one to three parts, with or without a `v`:
  `v1.2.0`, `1.2` or `2.0.0-beta.1`. Easel ignores other tags. It orders versions by number
  and lists the newest 200.
- The default branch, such as `main`, is listed last and always has the latest changes. It
  is what is downloaded when there are no version tags.
- The newest version without a suffix like `-beta.1` is the suggested one. Its
  `package.json`, image and screenshots describe the package until it is downloaded.
- `version` in `package.json` is only text to show. The tag decides, so keep them the same.
- If the package gets no name when it is added, it is the `name` in `package.json` without
  an npm scope (`@ada/tween` gives `tween`), or else that of the repository.
- The address is that of the whole repository and starts with `https://`, such as
  `https://github.com/ada/tween`. Private repositories work if Git remembers a sign-in for
  them. Easel never asks for one, and refuses addresses with a password in them.
- Not possible: a package in a folder of a repository, `ssh` and `http` addresses, submodules
  and packages from npm. `dependencies` are not installed, so list every package that a
  package imports as a link of the game.

One version of a package is on a computer at a time, for all projects there. Downloading
another version, or the same one again, replaces it. The replaced files go to the Recycle
Bin or Trash, because they can have changes that were made in Easel. To change an online
package for good, edit a clone of its repository and publish a new version.

The link in `.easel/packages.json` of the game says where the package came from and the
version that the project was last used with. Another computer can download the package with
it. Both fields are left out for a package in a folder that the user chose.

```json
{
  "version": 1,
  "packages": {
    "tween": { "source": "local", "url": "https://github.com/ada/tween", "version": "v1.2.0" }
  }
}
```

These are next to the registry, in `~/.easel/`. Easel writes them and nobody has to edit them.

| Path                                         | Contents                                                              |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `online-packages.json`                       | The address, known versions and downloaded version of online packages |
| `editor-packages.json`                       | Which packages may [extend the editor](#extending-the-editor)         |
| `package-downloads/<name>/<version>-<code>/` | The downloaded files. The registry has this folder for the package.   |
| `package-downloads/<name>/preview/`          | The description and images of the suggested version                   |

## Packages on the website

[easel.ignasr.com](https://easel.ignasr.com/packages/) lists packages that people made. On the page of
one, click **Get package** and drag **Add to Easel** into the window of an open project. The drop
works everywhere in the window, except that a text field takes other links as text. Easel shows the
address of the repository and asks **Add this package?** Nothing was downloaded yet.

- **Add to This Project** adds the package to the list of this computer, downloads its newest version
  and imports it. What was done before is left out. If it [extends the editor](#extending-the-editor),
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
- **Don't Allow** leaves it out. The scripts and assets of the package work either way.

The answer is for this computer only, and never part of a project. Easel asks again if a package
of the same name comes from another repository or folder. To change the answer, use **Allow in
Editor…** or **Turn Off in Editor** in the Package Manager. The answers are in
`~/.easel/editor-packages.json`, next to the [registry](#registration-and-links):

```json
{
  "version": 1,
  "packages": {
    "map-prototyper": { "source": "https://github.com/ada/map-prototyper", "allowed": true }
  }
}
```

**Add Editor Code** in the Package Manager writes a first `editor/index.js` and
`editor/easel.d.ts`, the types of everything it can use, to a package in a folder of your own. Code
that you add this way is allowed right away. For a downloaded package, use a clone of its
repository instead, because the next download replaces the files.

## Imports, Play and builds

For example, write this in the package's `index.js`.

```js
export function tween(a, b, t) {
  return a + (b - a) * t;
}
```

Use the registered name in game code, including other linked packages.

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
dependency or import map entry. List every package the game uses, including imports from
another package. There is no dependency installation step for local links.

Asset paths start with `__packages/<name>/assets/`. For example, call
`await loadPrefab('__packages/tween/assets/Slider.prefab.json')`. Use the same prefix for
references inside a package, including texture paths in materials. Keep the project's
`public/__packages` path free. Vite bundles code and writes every linked `assets/` tree
to `dist/__packages/<name>/assets/`, including files loaded by path at runtime.
[Build Game](projects.md#which-assets-are-in-a-build) then leaves out those that the game does
not use. The built game runs without the registry or original folders.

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
animation graph writes to the original package. Tags and texture settings stay in the
project. Use the original folder outside Easel to organize, rename or delete package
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
