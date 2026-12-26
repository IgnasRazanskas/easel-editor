import { createApp } from 'vue';
import App from './App.vue';
import { connectTranslations } from './game.js';
import { loading } from './stores/loading.js';

let shown = null; // The Vue app and its element. One per page.

/**
 * Shows the interface, which starts with its loading screen, before the engine has loaded.
 * `screen` is `loadingScreen` of the game settings: title, image, background and accent.
 */
export function showLoading(screen) {
  useScreen(screen);
  show();
}

/**
 * Connects the interface to the PlayCanvas Application, and shows it unless `showLoading` did.
 * Call it before `start` in `src/easel/startup.js`, which reports loading as events on the app.
 */
export function mountUi(app) {
  const { host, ui } = show();
  followLoading(app);
  connectTranslations(app);

  // Finish canvas drags (including world Scroll Views) even over a Vue control.
  const canvas = app.graphicsDevice.canvas;
  // A locked mouse only talks to the canvas anyway, and browsers then refuse this with an error.
  const capture = (event) => {
    if (event.pointerType !== 'mouse' || document.pointerLockElement) return;
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.addEventListener('pointerdown', capture);

  // Mouse, keyboard and ElementInput listen on window, even over the canvas.
  // Let a press that started in the game finish there if focus or the pointer moved.
  const keepInUi = (event) => {
    if (event.type === 'mouseup' && app.mouse?.isPressed(event.button)) return;
    if (event.type === 'keyup' && app.keyboard?.isPressed(event.keyCode)) return;
    event.stopPropagation();
  };
  for (const type of [
    'click',
    'dblclick',
    'contextmenu',
    'wheel',
    'mousedown',
    'mousemove',
    'mouseup',
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'keydown',
    'keypress',
    'keyup',
  ]) {
    host.addEventListener(type, keepInUi);
  }

  app.once('destroy', () => {
    canvas.removeEventListener('pointerdown', capture);
    ui.unmount();
    host.remove();
    shown = null;
  });
}

function show() {
  if (!shown) {
    const host = document.createElement('div');
    host.id = 'game-ui';
    document.body.append(host);
    const ui = createApp(App);
    ui.mount(host);
    shown = { host, ui };
  }
  return shown;
}

// The events come from src/easel/loading.js, at the start and when the game goes to
// another scene. Listening to them also tells it not to draw its own loading screen.
function followLoading(app) {
  app.on('loading:start', (status, screen) => {
    if (screen) useScreen(screen);
    Object.assign(loading, status, { active: true, error: '' });
  });
  app.on('loading:progress', (status) => Object.assign(loading, status));
  app.on('loading:end', (error) => {
    loading.error = error ? String(error.message ?? error) : '';
    loading.active = false;
    if (!error) loading.started = true;
  });
}

// `image` is a path below public/, like the other files of the game.
function useScreen({ title, image, background, accent }) {
  const path = image.split('/').map(encodeURIComponent).join('/');
  const url = image ? import.meta.env.BASE_URL + path : '';
  Object.assign(loading, { title, image: url, background, accent });
}
