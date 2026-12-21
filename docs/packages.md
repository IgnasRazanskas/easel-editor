# Linked packages

A local package is a folder shared by games on this computer. The folder can be on
another drive. Keep it separate from the project, with neither folder inside the other.

```text
Tween library/
  index.js
  scripts/Slide.ts
  assets/Slider.prefab.json
  assets/track.png
```

The optional root `index.js` exports the package API. Use one index module. The index and
the files anywhere under `scripts/` can use `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.jsx` or
`.tsx`. Use ES module exports for script classes. Keep runtime files, including prefabs,
under `assets/`. Treat that entire folder as public. Easel skips hidden names starting with
a dot, symbolic links, `node_modules`, declaration files and minified scripts in `scripts/`.
Files outside those two folders other than the index are not discovered.

## Registration and links

The registry shared by all projects is `~/.easel/packages.json` in the user's home folder
(`%USERPROFILE%\.easel\packages.json` on Windows). If `EASEL_USER_DATA_DIR` is set, the
registry is `packages.json` in that directory instead. Use absolute paths.

```json
{ "version": 1, "packages": { "tween": "D:/Libraries/Tween library" } }
```

Names are 1–64 lowercase ASCII letters, digits, hyphens or underscores with a letter
first. `playcanvas`, `vue`, `vite` and `node_modules` are reserved. Each name identifies
one folder. Moving a package only requires changing this registry.

Commit the game's `.easel/packages.json` with the project. It selects packages by name.
Missing files default to an empty list. Only the local source is supported. The version
number describes the file format. There is no remote download or package version selection.

```json
{ "version": 1, "packages": { "tween": { "source": "local" } } }
```
