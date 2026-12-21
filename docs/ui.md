# Game UI

For signs and menus attached to objects, see [PlayCanvas world UI](world-ui.md).

**File ▸ New Project** includes a Vue 3 app above the game canvas. Press **Play** to see
the **Orbit** menu in the upper left. **Start game** makes the starter cube turn and shows
a HUD with the number of turns to one decimal place. **Menu** stops the cube and returns
to the menu. Each start resets the counter. This example only controls the `rotate` script.
Other scripts and physics run while the menu is visible.

## Editing the interface

Choose **Open Project in Code Editor** and edit these files in the project folder.
Save a Vue template or style to update every open Play window without restarting the
game. Changes to ordinary JavaScript modules may reload the game. Each window has its own
Vue app and state. No package install is needed for Play.

| File under `src/ui/`                      | Purpose                                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `README.md`                               | Short guide for contributors                                                                             |
| `index.js`                                | Exports `mountUi(app)`, attaches `#game-ui` to the page and removes it when the application is destroyed |
| `App.vue`                                 | Root component, screen selection and shared styles                                                       |
| `screens/MainMenu.vue`, `screens/Hud.vue` | Top-level views. Add `screens/Inventory.vue` here and select it in `App.vue`                             |
| `components/GameButton.vue`               | A reusable control. Put other shared parts such as health bars here                                      |
| `stores/game.js`                          | Shared reactive data. Defaults to `{ playing: false, turns: 0 }`                                         |
| `game.js`                                 | The one module that scripts and screens import to communicate                                            |
| `locales/*.json`, `locales.js`            | One file per language and the loader that registers them with PlayCanvas                                 |

Both Play and `src/main.js` call `mountUi(app)` once before loading scripts and the scene.
The same UI appears for every scene, including unsaved scenes in Play. For the browser,
run `npm install` and `npm run dev` in the project. `npm run build` includes the UI.
Keep the Vue plugin in `vite.config.js`. Older projects are unchanged. To adopt the UI,
copy `src/ui/` from a new project, install `vue` and `@vitejs/plugin-vue`, add the plugin
to the Vite config and add the following to the standalone entry point.

```js
import { mountUi } from './ui/index.js';
// After creating the PlayCanvas Application and before starting it
mountUi(app);
```

## State and actions

Use `src/ui/game.js` as the public interface. A script in `src/scripts/` writes to
`game` without knowing which screens are visible. For example, the starter script
adds its share of a turn every update. Multiple copies contribute to the same counter.

```js
import { game } from '../ui/game.js';

// Inside update(dt)
if (game.playing) game.turns += Math.abs(this.speed * dt) / 360;
```

Screens read the same values through the read-only `state` and call named functions
such as `startGame()` and `backToMenu()`. To add an action, define it in `game.js`
and let scripts respond to the state change. Keep PlayCanvas entities out of Vue.

```vue
<script setup>
import { state, startGame } from '../game.js';
</script>

<template>
  <button v-if="!state.playing" @click="startGame">Start game</button>
</template>
```

## Translations

The menu's **Language** selector switches all screens and PlayCanvas text Elements in
that game. New projects include English (`en-US`, the default) and Spanish (`es-ES`).
The choice lasts until the game reloads. Save a translation file to update running games.

To add a language, create a UTF-8 JSON file directly in `src/ui/locales/`. Use the
language and region as the filename, for example `src/ui/locales/fr-FR.json`. Use a
flat object with case-sensitive keys and string values. `languageName` is the option
label in that language. Each missing key falls back to `en-US.json`, then to the key
itself. Keep `en-US.json` as the base.

```json
{
  "languageName": "Français",
  "language": "Langue",
  "title": "Orbite",
  "startGame": "Jouer",
  "turns": "Tours",
  "menu": "Menu"
}
```

In a screen, import `t`, `locale`, `languages` and `setLocale` from `../game.js` as
needed. Use `{{ t('startGame') }}` for a label and `setLocale('fr-FR')` to switch.
`locale.value` is the active locale and `languages.value` lists `{ code, name }` pairs.
Vue unwraps both refs in templates. The HUD uses `Intl.NumberFormat` with that locale.

`src/ui/locales.js` collects the files at build time. `game.js` loads them into
`app.i18n` before scripts start. A script can use the same text in a PlayCanvas text
Element with a font, or switch the locale for both interfaces.

```js
this.entity.element.key = 'startGame';
this.app.i18n.locale = 'es-ES';
// this.app.i18n.getText('startGame') and the Vue button now say "Empezar".
```

## Input

The overlay fills the window in CSS pixels, independent of the canvas resolution.
It uses `pointer-events: none` so empty space and decorative text pass clicks to the
game, including PlayCanvas Element input. Buttons, inputs, selects, textareas, labels,
links and editable content take input. Use `<section data-ui>…</section>` to make an
entire panel, including its padding, interactive. The starter menu uses this attribute.
On the HUD only the button takes clicks.

The host stops mouse, pointer, touch, wheel and keyboard events from bubbling to game
devices. A release for a button or key held by the game can still reach it. Use the
engine devices or bubbling listeners for game input. A window capture listener runs
before the UI can stop the event. [Game Settings](game-settings.md) controls PlayCanvas
devices independently of browser controls.
