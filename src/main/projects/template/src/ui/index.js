import { createApp } from 'vue';
import App from './App.vue';
import { connectTranslations } from './game.js';

export function mountUi(app) {
  connectTranslations(app);
  const host = document.createElement('div');
  host.id = 'game-ui';
  document.body.append(host);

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

  const ui = createApp(App);
  ui.mount(host);
  app.once('destroy', () => {
    ui.unmount();
    host.remove();
  });
}
