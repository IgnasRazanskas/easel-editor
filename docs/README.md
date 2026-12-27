# Easel documentation

These pages describe everything Easel can do, for someone who will make games with it without
seeing the editor: an agent that writes scenes, prefabs and scripts as files, or tells a person
what to click. Each page says what a feature does, how it looks in the editor, and how it is
written on disk.

Easel is a desktop scene editor for the [PlayCanvas](https://playcanvas.com) engine, laid out like
Unity. A project is an ordinary Vite + PlayCanvas app; Easel edits the scenes and prefabs in it and
reads its scripts.

| Page                                       | What is in it                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| [Projects](projects.md)                    | The folders and files of a project, settings in `.easel/`, how the game runs   |
| [Linked packages](packages.md)             | Sharing code, prefabs and assets between projects by name                      |
| [Listing packages](package-listing.md)     | How a package describes itself, with screenshots, and how a website reads it   |
| [Extending the editor](editor-packages.md) | Panels, tools, sidebar sections and commands that packages add to Easel        |
| [Game settings](game-settings.md)          | Display, input, scripts, loading, render layers, batch groups and app icon     |
| [Game UI](ui.md)                           | Vue loading screen, menus, HUDs, game state, actions, input and translations   |
| [World UI](world-ui.md)                    | PlayCanvas screens, elements, buttons, layout and scrolling in 3D              |
| [Scenes and prefabs](scene-format.md)      | The JSON of `*.scene.json` and `*.prefab.json`, every component and its fields |
| [Assets](assets.md)                        | Meshes, materials, textures, sprites, animation clips and animation graphs     |
| [Post-processing](post-processing.md)      | Bloom, vignette, film grain, color, depth of field and ambient occlusion       |
| [Scripts](scripts.md)                      | Writing scripts, the attribute types and JSDoc tags, how values are stored     |
| [Physics](physics.md)                      | Colliders, rigidbodies, joints, character movement, events and Rapier queries  |
| [Multiplayer](packages.md#multiplayer)     | Which package it needs, and projects from when it was a part of Easel          |
| [The editor](editor.md)                    | The window, every panel, menu, button and shortcut, Play and Build Game        |
| [Version control](version-control.md)      | Commits, branches and history with Git; comparing and merging scenes by object |
| [AI Code](claude-code.md)                  | The panel in which an AI works on the project, task list, chats, going back    |

## Making a game without the editor

Everything Easel saves is readable JSON, so a scene can be written by hand:

1. Start from a project made by **New Project** ([its files](projects.md#a-new-project)).
2. Write scripts in `src/scripts/` ([Scripts](scripts.md)).
3. Write scenes in `public/scenes/` and prefabs anywhere below `public/`
   ([Scenes and prefabs](scene-format.md)). Fill in `scripts` with the attribute types of the
   scripts used, or the game cannot convert vectors, colors, entities and assets.
4. Run `npm install` and `npm run dev` in the project to play it in a browser.
5. To publish it, have a person use [**Build Game**](editor.md#build-game) in the editor, or run
   `npm run build`, which puts a web build in `dist/`
   ([Building the game](projects.md#building-the-game)).

The editor accepts such files as long as they follow the rules in
[Scenes and prefabs](scene-format.md#rules-the-editor-checks). It rewrites them in its own form the
next time someone saves them.

## What Easel cannot do yet

Plan around these; they are not in the files either.

- Textures and meshes cannot be compressed with Basis or Draco
  ([details](assets.md#compression)).
- Easel has no code editor of its own. Scripts, Vue files, JSON, shaders, HTML and CSS open in
  Visual Studio Code, or the editor chosen in File ▸ Settings… ([details](projects.md#code-editor)).
- The Settings window has only the code editor, the look sensitivity of the Scene view, whether that
  view draws less while another window is used, and the start scene of the project
  ([Settings](editor.md#settings)); everything else of `.easel/` is changed where it is used.
- Version control has no push, pull or clone, and cannot discard changes or restore old versions
  ([details](version-control.md#what-it-cannot-do-yet)).
- The AI in the AI Code panel cannot see pictures of the scene or game, or be sent images
  ([details](claude-code.md#what-it-cannot-do-yet)).
- Play does not run the project's own page or `src/main.js` ([details](projects.md#play-in-the-editor)).
