import { readonly, ref, shallowRef, triggerRef } from 'vue';
import translations from './locales.js';
import { game } from './stores/game.js';

// Scripts write the store. Screens read state and call the actions below.
export { game };
export const state = readonly(game);

export function startGame() {
  game.turns = 0;
  game.playing = true;
}

export function backToMenu() {
  game.playing = false;
}

const current = ref('en-US');
export const locale = readonly(current);
const options = shallowRef([]);
export const languages = readonly(options);
let i18n;

export function setLocale(code) {
  i18n.locale = code;
}

export function t(key) {
  return i18n.getText(key, current.value);
}

// Scripts and text Elements also use app.i18n. Follow locale changes from either side.
export function connectTranslations(app) {
  i18n = app.i18n;
  const sync = () => {
    current.value = i18n.findAvailableLocale(i18n.locale);
    document.documentElement.lang = current.value;
  };
  let resource;
  function load(next) {
    if (resource) i18n.removeData(resource);
    resource = next;
    i18n.addData(resource);
    options.value = resource.data.map(({ info, messages }) => ({
      code: info.locale,
      name: messages.languageName,
    }));
    sync();
    triggerRef(current); // Text can change on save while the locale stays the same.
  }
  load(translations);
  i18n.on('change', sync);
  if (import.meta.hot) {
    import.meta.hot.accept('./locales.js', (updated) => {
      if (updated && app.i18n) load(updated.default);
    });
  }
}
