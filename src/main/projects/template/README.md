# {{name}}

A [PlayCanvas](https://playcanvas.com) game built with [Vite](https://vite.dev). Edit its scenes
with Easel.

```sh
npm install
npm run dev
```

- `public/scenes/` holds the scenes. `src/main.js` loads `Main.scene.json`.
- `src/scripts/` holds the scripts. Every script there can be added to objects in Easel, with its
  `@attribute` properties in the Inspector.
- `public/` is also the place for models, textures and sounds that scripts use as attributes.
