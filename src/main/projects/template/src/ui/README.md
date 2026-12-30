# Game UI

Both Play and the browser call `showLoading(screen)` and `mountUi(app)` in `index.js`. Start in
`App.vue`, the Vue root.

- `screens/Loading.vue` covers the game while it loads. It reads `loading` from `game.js`:
  `progress` (0 to 1), `stage`, `file`, and the title, image and colors of Game Settings.
  It shows again while the game goes to another scene, whose path is `loading.scene` then.
  It shows before the engine has loaded, so keep `playcanvas` imports out of this folder.
- Put whole views like the main menu, HUD or inventory in `screens/`.
- Put reusable controls like buttons and health bars in `components/`.
- Keep shared reactive data in `stores/`.
- Copy `locales/en-US.json` to a new locale like `locales/fr-FR.json` and translate its
  values, including `languageName`. `languages` of `game.js` lists all files, for a language picker.

Use **`game.js`** for all communication. Scripts import `game` from `../ui/game.js`
and update it, for example `game.playing = false`. Screens import read-only
`state` and named actions like `startGame` from `../game.js`. Add actions there to change
game state. Keep entities out of components and DOM access out of scripts.

Import `t` and `setLocale` from `game.js` for text and language changes. A Vue screen's
`t('startGame')` and a PlayCanvas text Element with `key = 'startGame'` share the same text.

Buttons and form fields take input. Add `data-ui` to a custom control or a whole menu to
catch clicks inside it. The rest of the overlay lets clicks through to the game.
