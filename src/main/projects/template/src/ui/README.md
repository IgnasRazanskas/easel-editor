# Game UI

Both Play and the browser call `mountUi(app)` in `index.js`. Start in `App.vue`, the Vue root.

- Put whole views like the main menu, HUD or inventory in `screens/`.
- Put reusable controls like buttons and health bars in `components/`.
- Keep shared reactive data in `stores/`.

Use **`game.js`** for all communication. Scripts import `game` from `../ui/game.js`
and update it, as `src/scripts/rotate.mjs` does with `game.turns`. Screens import read-only
`state` and named actions like `startGame` from `../game.js`. Add actions there to change
game state. Keep entities out of components and DOM access out of scripts.

Buttons and form fields take input. Add `data-ui` to a custom control or a whole menu to
catch clicks inside it. The rest of the overlay lets clicks through to the game.
