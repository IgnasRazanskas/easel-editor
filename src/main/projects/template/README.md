# {{name}}

A [PlayCanvas](https://playcanvas.com) game built with [Vite](https://vite.dev). Edit its scenes
with Easel, and press Play there to try them. To play the game in a browser:

```sh
npm install
npm run dev
```

To publish it, choose **File ▸ Build Game…** in Easel, which makes a folder or zip file for a web
server.

- `public/scenes/` holds the scenes. `src/main.js` loads `Main.scene.json`, or the start scene
  chosen in Build Game.
- [`src/ui/`](src/ui/README.md) holds the Vue menu and HUD. **Start game** makes the cube
  turn. Edit `App.vue` or a screen and save to see it change in Play.
- **Game Settings** saves display, input, tick rate, script order, import maps, preloads and loading screen
  options in `public/game-settings.json` for Play and the browser. It also defines render layers
  for cameras, lights and meshes, and batch groups for compatible meshes.
- `src/scripts/` holds the scripts. Every script there can be added to objects in Easel, with its
  `@attribute` properties in the Inspector.
- `public/` is also the place for prefabs, and for models, textures and sounds that scripts use as
  attributes. `addPrefab` in `src/easel/load-scene.js` adds a prefab while the game runs.
- `.easel/` holds editor settings and optional local package links in `packages.json`.
  Vite reads linked package names using `easel-packages.mjs`. Commit these files. How you left the
  editor yourself is in `user.json`, which Git ignores.
- `tsconfig.json` is only for your code editor, which completes the PlayCanvas API in scripts (set
  `"checkJs": true` in it to also see type errors in JavaScript). Before `npm install`, the types
  for that are in `node_modules/@types/playcanvas`, which Easel writes when you open a file from it.
  Easel puts the types of linked packages next to them, and lists the packages in
  `src/easel/packages.d.ts`. `src/easel/scripts.d.ts` tells which class the name of a script stands for.
  Commit both files, and leave it to Easel to change them.
  `src/easel/types.d.ts` has the types of scene and prefab files.
