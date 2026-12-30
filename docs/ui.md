# Game UI

For signs and menus attached to objects, see [PlayCanvas world UI](world-ui.md). A HUD, touch controls or a
menu can also be made of objects in the editor, as an [overlay](world-ui.md#overlay), instead of Vue or
[beside it](world-ui.md#overlay-and-vue).

**File ▸ New Project** includes a Vue 3 app above the game canvas. This page describes that of the template
**Basic**; the [other templates](projects.md#templates) have the same files with other screens, and **Empty**
has only the loading screen. It first shows a
[loading screen](#loading-screen) while the game loads. Press **Play** to see
the **Orbit** menu in the upper left. **Start game** makes the starter cube turn and shows
a HUD with the number of turns to one decimal place. **Menu** stops the cube and returns
to the menu. Each start resets the counter. This example only controls the `rotate` script.
Other scripts and physics run while the menu is visible.

## Editing the interface

Choose **Open Project in Code Editor** and edit these files in the project folder.
Save a Vue template or style to update every open Play window without restarting the
game. Changes to ordinary JavaScript modules may reload the game. Each window has its own
Vue app and state. No package install is needed for Play.

| File under `src/ui/`                      | Purpose                                                                                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `README.md`                               | Short guide for contributors                                                                                               |
| `index.js`                                | Exports `showLoading(screen)` and `mountUi(app)`, attaches `#game-ui` to the page and removes it when the app is destroyed |
| `App.vue`                                 | Root component, screen selection and shared styles                                                                         |
| `screens/Loading.vue`                     | The [loading screen](#loading-screen)                                                                                      |
| `screens/MainMenu.vue`, `screens/Hud.vue` | Top-level views. Add `screens/Inventory.vue` here and select it in `App.vue`                                               |
| `components/GameButton.vue`               | A reusable control. Put other shared parts such as health bars here                                                        |
| `stores/game.js`                          | Shared reactive data: `playing`, and what `newGame()` returns, `{ turns: 0 }`, which `startGame()` sets again              |
| `stores/loading.js`                       | How far the game has loaded, filled in by `index.js`                                                                       |
| `game.js`                                 | The one module that scripts and screens import to communicate                                                              |
| `locales/*.json`, `locales.js`            | One file per language and the loader that registers them with PlayCanvas                                                   |

`src/main.js` calls `showLoading(settings.loadingScreen)` before the engine has downloaded.
Both it and Play call `mountUi(app)` once the PlayCanvas Application exists, before scripts
and the scene load. The same UI appears for every scene, including unsaved scenes in Play.
For the browser, run `npm install` and `npm run dev` in the project. `npm run build` and
[Build Game](editor.md#build-game) include the UI. Keep the Vue plugin in `vite.config.js`. Older projects are unchanged. To
adopt the UI, copy `src/ui/` and `src/easel/` from a new project, install `vue` and
`@vitejs/plugin-vue`, add the plugin to the Vite config and add the following to the
standalone entry point. The `start` of an older `src/easel/startup.js` does not end the
loading screen, which then covers the game. Copy `src/main.js` too for a loading screen that
shows before the engine has downloaded.

```js
import { mountUi } from './ui/index.js';
// After creating the PlayCanvas Application and before calling start()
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

## Loading screen

`src/ui/screens/Loading.vue` covers the game from the moment the interface has loaded until
the scene has loaded and the app has started. Then it fades out in 400 ms and `App.vue` shows
the menu. It is last in `App.vue`, so it stays above the menu while it fades. It shows again when the game
[goes to another scene](#a-new-scene). New projects
draw the **Title**, **Image**, **Background** and **Progress color** of
[Game Settings ▸ Loading](game-settings.md#loading), the percentage and a bar. Before the
engine has loaded nothing can be counted, so a short stripe slides along the bar instead.
Edit the component to design any screen. Save it to update open Play windows.

The screen reads `loading` from `../game.js`, a read-only reactive object:

| Field        | Value                                                                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `active`     | `true` until the app has started or startup failed, and again while a new scene loads                                                                            |
| `started`    | `true` once the app has started. `App.vue` shows the menus from then on                                                                                          |
| `scene`      | The scene that a running game goes to, such as `"scenes/Arena.scene.json"`. `""` at the start                                                                    |
| `stage`      | `"engine"` while the engine downloads, then `"assets"`, `"scripts"` and `"scene"`                                                                                |
| `progress`   | Share done, from `0` to `1`. `0` during `"engine"`                                                                                                               |
| `done`       | Steps finished                                                                                                                                                   |
| `total`      | One step per preloaded file, one per script and one for the scene. `0` during `"engine"`. For a new scene, one step per file that it needs and one for the scene |
| `file`       | The file or script that finished last, or `""`                                                                                                                   |
| `title`      | **Title**, default `"Loading…"`                                                                                                                                  |
| `image`      | URL of **Image**, such as `/menu/logo.png`, or `""` for None                                                                                                     |
| `background` | **Background**, six-digit hex, default `"#111214"`                                                                                                               |
| `accent`     | **Progress color**, six-digit hex, default `"#3b82f6"`                                                                                                           |
| `error`      | The message when startup failed after the app was created, or `""`                                                                                               |

`stage`, `progress`, `done`, `total`, `file` and `scene` come from the
[loading events](game-settings.md#loading-events). For example, this screen shows
the logo, a line for the stage and a meter. Add `loadingScripts` to every `locales/*.json`.

```vue
<script setup>
import { loading, t } from '../game.js';
</script>

<template>
  <div class="loading" :style="{ background: loading.background }">
    <img v-if="loading.image" :src="loading.image" alt="" />
    <p v-if="loading.stage === 'scripts'">{{ t('loadingScripts') }}</p>
    <meter :value="loading.progress" />
  </div>
</template>

<style scoped>
.loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
}
</style>
```

### A new scene

The same `Loading.vue` covers the game while it goes to another scene: when a rule of a
[multiplayer game](packages.md#multiplayer) moves all players, when a player joins a server that plays another scene, or when
another package loads one with [`game.showLoading`](packages.md#loading-scenes). It appears at once,
counts the files that the scene needs, and fades out when the scripts of the scene start. `App.vue` hides the menus
meanwhile, but keeps them, so a chat still has its text.

`loading.scene` is the path of that scene, and `stage` is `"scene"`. Use it to make the screen look different from the one
at the start, for example with the name and a picture of each map. Add the texts to every
`locales/*.json`:

```vue
<script setup>
import { computed } from 'vue';
import { loading, t } from '../game.js';

const maps = {
  'scenes/Arena.scene.json': { title: 'arenaTitle', image: 'menu/arena.webp' },
  'scenes/Lobby.scene.json': { title: 'lobbyTitle', image: 'menu/lobby.webp' },
};
const map = computed(() => maps[loading.scene]);
</script>

<template>
  <div class="loading" :style="{ background: loading.background }">
    <img v-if="map" :src="map.image" alt="" />
    <p>{{ map ? t(map.title) : loading.title }}</p>
    <meter :value="loading.progress" />
  </div>
</template>
```

Or make a screen of its own, `screens/NewScene.vue`, and choose it in `App.vue`. To show no screen at all, only use the first line:

```vue
<Loading v-if="loading.active && !loading.scene" />
<NewScene v-if="loading.active && loading.scene" />
```

A script that changes scenes with `loadScene` itself shows the screen with the same events: `import { showSceneLoading }
from '../easel/loading.js'`, then `const hide = showSceneLoading(app, screen, 'scenes/Cave.scene.json')` before it, and
`hide()` when the scene is there. `screen` is `{ title, image, background, accent }`.

In a project made before this, the screen does not show again by itself. In `followLoading` of `src/ui/index.js`, change the
listener of `loading:start` to `Object.assign(loading, status, { active: true, error: '' })`.

How the screen comes first:

- `src/main.js` imports only Vue, `src/ui/` and `src/easel/game-settings.js`. It starts
  `import('./easel/startup.js')` and `import('./easel/load-scene.js')`, reads
  `public/game-settings.json` and calls `showLoading(settings.loadingScreen)` while PlayCanvas,
  Rapier and the scene loader download. `npm run build` puts those in separate files, so a
  new project's page needs about 120 KB before the screen shows, instead of about 8 MB.
- `mountUi(app)` listens to the loading events of `start` and copies them into `loading`.
  Because something listens, Easel does not draw [its own screen](game-settings.md#loading-events).
- Play imports `src/ui/index.js` while it reads the game settings, then calls `showLoading` if
  the module exports it, creates the app and calls `mountUi(app)`. Play loads the engine before
  the interface, so `"engine"` only lasts while the graphics device is created.

Keep in mind:

- Keep `playcanvas`, and modules that import it, out of `src/ui/`, stores included. Otherwise
  the engine is part of the first file, and the screen only shows once it has downloaded.
  Scripts can still import `src/ui/game.js`.
- `t`, `locale`, `languages` and `setLocale` work before the engine has loaded. A language
  chosen then is passed to `app.i18n` when the app exists.
- `active` turns `false` at each `loading:end`. To keep a screen up longer, for example until a
  key is pressed, change the `v-if` of `Loading` in `App.vue`.
- The screen lets clicks through, like the rest of the overlay, until a control or `data-ui`
  takes them.
- If startup fails after the app was created, `error` is set and `App.vue` shows neither the
  loading screen nor the menu, so the page's message is visible: `Could not start the game: …`.
  If it fails before, for example without WebGL 2, the loading screen stays and the message
  appears above it.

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

### Looking around with a locked mouse

A game can lock the mouse to look around, with `requestPointerLock` in a click. `Esc` unlocks it:

```js
initialize() {
  const canvas = this.app.graphicsDevice.canvas;
  const lock = () => canvas.requestPointerLock()?.catch(() => {}); // refused, such as right after Esc
  const look = (event) => {
    if (document.pointerLockElement !== canvas) return;
    this.yaw -= event.movementX * this.sensitivity;
    this.pitch = Math.max(-89, Math.min(89, this.pitch - event.movementY * this.sensitivity));
  };
  canvas.addEventListener('click', lock);
  document.addEventListener('mousemove', look);
  this.once('destroy', () => {
    canvas.removeEventListener('click', lock);
    document.removeEventListener('mousemove', look);
  });
}
```

`app.mouse.enablePointerLock()` of PlayCanvas works too, with `event.dx` and `event.dy` of `app.mouse`.

On Windows, browsers move the hidden cursor back to the middle of the window whenever it comes near the
edge, and can count that as movement: the view jumps every few seconds. Easel prevents it. Its start code
adds `unadjustedMovement: true` to every lock on Windows, in browsers and in Windows apps, so that the
movement comes straight from the mouse, as in most shooters:

- The mouse speed and acceleration set in Windows do not count then. Give the player a setting for the
  sensitivity.
- Other systems, and browsers that cannot do it, lock the mouse the usual way.
- To lock it the usual way on Windows too, use `canvas.requestPointerLock({ unadjustedMovement: false })`.
- In a virtual machine or over remote desktop, the mouse can give positions instead of movement. The view then
  stops turning when the hidden cursor reaches the edge of the screen. Try such a game on a real computer.
- Play does this for every project. `npm run dev` and builds do it if `src/easel/startup.js` of the project
  has `steadyPointerLock`. In an [older project](projects.md#the-game), update `src/easel/`, or add the
  option to each lock yourself.

In a project made before locking worked without errors, each click with a locked mouse prints
`InvalidStateError: Failed to execute 'setPointerCapture'`. It is harmless. To end it, change `capture`
in `mountUi` of `src/ui/index.js`:

```js
const capture = (event) => {
  if (event.pointerType !== 'mouse' || document.pointerLockElement) return;
  canvas.setPointerCapture(event.pointerId);
};
```
