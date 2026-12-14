# Easel

A desktop scene editor for the [PlayCanvas](https://playcanvas.com) engine, laid out like Unity.
It runs locally as an Electron app and is written in TypeScript.

> Early days: you can build scenes from built-in meshes, arrange them, and save them. More
> components, project assets and play mode come later.

## Features

- **Unity-style layout**: Hierarchy, Scene, Inspector and Project panels, resizable.
- **GameObjects and components**: every GameObject has a Transform, which cannot be removed.
  For now the only other component is **Mesh Renderer**.
- **Built-in meshes** (Cube, Sphere, Capsule, Cylinder, Cone, Plane, Torus) that ship with the
  editor, so any project can use them. Drag one into the Scene view or Hierarchy, or double-click it.
- **Click to select**: clicking an object's mesh selects it (the mesh is its click shape).
- **Gizmos** to move, rotate and scale the selection, in Global or Local space.
- **Multi-selection**: Ctrl+click, Shift+click in the Hierarchy, or drag a box in the Scene view.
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
| Move / Rotate / Scale       | `W` / `E` / `R`                                               |
| Global / Local gizmos       | `X`, or the toolbar button                                    |
| Look around                 | Hold right mouse and drag (the cursor hides and stays put)    |
| Fly                         | Hold right mouse + `W` `A` `S` `D` `Q` `E` (`Shift` = faster) |
| Orbit                       | `Alt` + left drag                                             |
| Pan                         | Middle drag                                                   |
| Zoom                        | Mouse wheel                                                   |
| Frame selection             | `F`, or double-click in Hierarchy                             |
| Scrub a value               | Drag the X / Y / Z label in the Inspector (`Shift` = finer)   |
| Rename                      | `F2`, or double-click the name                                |
| Duplicate / Delete          | `Ctrl+D` / `Delete`                                           |
| Undo / Redo                 | `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z`                         |
| Deselect                    | `Esc`                                                         |
| New / Open / Save / Save As | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S`               |

Drag a row in the Hierarchy onto another to parent it, or above/below it to reorder.

## Getting started

Requires Node.js 22.13 or newer (see `.nvmrc`).

```sh
npm install
npm run dev
```

| Script             | What it does                                                                 |
| ------------------ | ---------------------------------------------------------------------------- |
| `npm run dev`      | Starts the editor with hot reload                                            |
| `npm run build`    | Builds into `out/`                                                           |
| `npm start`        | Runs the built app                                                           |
| `npm test`         | Unit tests (Vitest)                                                          |
| `npm run test:e2e` | Launches the built app and drives it (Playwright); run `npm run build` first |
| `npm run check`    | Typecheck, lint, format check and unit tests, as CI does                     |

## How it is organised

```
src/
  main/        Electron main process: window, native menus, file dialogs
  preload/     Exposes a small typed API (window.easel) to the editor
  shared/      Types and data used by both sides (IPC contract, built-in assets)
  renderer/src/
    core/      Scene model: GameObject, components, Scene, serialization, editor state.
               No rendering, so it is unit-tested in Node.
    viewport/  PlayCanvas scene view: mirrors the core scene, camera, picking, gizmos
    ui/        Panels and widgets, plain DOM + TypeScript
e2e/           End-to-end tests against the real Electron app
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
        { "type": "mesh-renderer", "mesh": "builtin:cube" }
      ]
    }
  ]
}
```

Parents come before their children. Rotation is Euler angles in degrees.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
