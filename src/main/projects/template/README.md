# {{name}}

A [PlayCanvas](https://playcanvas.com) game built with [Vite](https://vite.dev). Edit its scenes
with Easel, and press Play there to try them. To play the game in a browser:

```sh
npm install
npm run dev
```

- `public/scenes/` holds the scenes. `src/main.js` loads `Main.scene.json`.
- `src/scripts/` holds the scripts. Every script there can be added to objects in Easel, with its
  `@attribute` properties in the Inspector.
- `public/` is also the place for prefabs, and for models, textures and sounds that scripts use as
  attributes. `addPrefab` in `src/easel/load-scene.js` adds a prefab while the game runs.
- `.easel/` holds settings of the editor, which the game does not use. Commit it: how you left the
  editor yourself is in `user.json`, which Git ignores.
