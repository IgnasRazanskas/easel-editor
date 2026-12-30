import { readonly, ref, shallowRef, triggerRef } from 'vue';
import translations from './locales.js';
import { game, newGame } from './stores/game.js';
import { loading as progress } from './stores/loading.js';

// Scripts write the store. Screens read state and call the actions below.
export { game };
export const state = readonly(game);

// How far the game has loaded, for screens/Loading.vue. See stores/loading.js.
export const loading = readonly(progress);

export function startGame() {
  Object.assign(game, newGame());
  game.playing = true;
}

export function backToMenu() {
  game.playing = false;
}

const current = ref('en-US');
export const locale = readonly(current);
const options = shallowRef([]);
export const languages = readonly(options);
let resource;
let i18n = null; // app.i18n, once the engine has loaded
let chosen = null; // a language picked before that

export function setLocale(code) {
  if (i18n) i18n.locale = code;
  else if (options.value.some((option) => option.code === code)) {
    chosen = code;
    setCurrent(code);
  }
}

export function t(key) {
  if (i18n) return i18n.getText(key, current.value);
  // The loading screen can show text before the engine has loaded.
  const entry = resource.data.find(({ info }) => info.locale === current.value);
  return entry?.messages[key] ?? key;
}

function setCurrent(code) {
  current.value = code;
  document.documentElement.lang = code;
}

function sync() {
  setCurrent(i18n.findAvailableLocale(i18n.locale));
}

function useTranslations(next) {
  if (i18n) i18n.removeData(resource);
  resource = next;
  options.value = resource.data.map(({ info, messages }) => ({
    code: info.locale,
    name: messages.languageName,
  }));
  if (i18n) {
    i18n.addData(resource);
    sync();
  }
  triggerRef(current); // Text can change on save while the locale stays the same.
}

useTranslations(translations);
if (import.meta.hot) {
  import.meta.hot.accept('./locales.js', (updated) => {
    if (updated) useTranslations(updated.default);
  });
}

// Scripts and text Elements also use app.i18n. Follow locale changes from either side.
export function connectTranslations(app) {
  i18n = app.i18n;
  i18n.addData(resource);
  if (chosen) i18n.locale = chosen;
  sync();
  i18n.on('change', sync);
  app.once('destroy', () => (i18n = null));
}
