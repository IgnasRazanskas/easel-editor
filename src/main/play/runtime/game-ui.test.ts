// @vitest-environment jsdom
import { Application, NullGraphicsDevice, type AppBase, type Entity } from 'playcanvas';
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { gameSettings, type GameSettings } from '../../../shared/game-settings';

/** `src/ui/index.js` of a new project. */
interface Ui {
  showLoading: (screen: GameSettings['loadingScreen']) => void;
  mountUi: (app: AppBase) => void;
}

/** `src/ui/game.js` of a new project. */
interface Game {
  t: (key: string) => string;
  setLocale: (code: string) => void;
  locale: { value: string };
  loading: { active: boolean; stage: string; error: string };
}

interface Startup {
  start: (
    app: AppBase,
    settings: GameSettings,
    scripts: { path: string; load: () => Promise<object> }[],
    loadScene: () => Promise<Entity>,
  ) => Promise<void>;
}

const TEMPLATE = '../../projects/template/src/';
// Plain JavaScript and Vue, as Vite serves them to play windows.
const uiFiles = import.meta.glob<Ui | Game>('../../projects/template/src/ui/{index,game}.js');
const [startup] = Object.values(
  import.meta.glob<Startup>('../../projects/template/src/easel/startup.js', { eager: true }),
);
const [loader] = Object.values(
  import.meta.glob<{ addScene: (app: AppBase, scene: object) => Promise<Entity> }>(
    '../../projects/template/src/easel/load-scene.js',
    { eager: true },
  ),
);

let app: AppBase | undefined;

afterEach(() => {
  app?.destroy();
  app = undefined;
  vi.restoreAllMocks();
});

/** The interface as a page loads it, with state of its own. */
async function loadUi(): Promise<{ ui: Ui; game: Game }> {
  vi.resetModules();
  const ui = (await uiFiles[`${TEMPLATE}ui/index.js`]!()) as Ui;
  const game = (await uiFiles[`${TEMPLATE}ui/game.js`]!()) as Game;
  return { ui, game };
}

function createApp(): AppBase {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  return app;
}

const screen = {
  title: 'Wait',
  image: 'menu/my logo.png',
  background: '#102030',
  accent: '#ff0000',
};

it('shows the loading screen before the engine, follows startup and then shows the menu', async () => {
  const { ui } = await loadUi();
  ui.showLoading(screen);
  await nextTick();
  const host = document.getElementById('game-ui')!;
  expect(host.querySelector('img')?.getAttribute('src')).toBe('/menu/my%20logo.png');
  expect(host.querySelector<HTMLElement>('.loading')?.style.background).toBe('rgb(16, 32, 48)');
  expect(host.textContent.trim()).toBe('Wait');
  // Nothing can be counted while the engine downloads.
  expect(host.querySelector('[role="progressbar"]')?.hasAttribute('aria-valuenow')).toBe(false);

  const game = createApp();
  ui.mountUi(game);
  const seen: string[] = [];
  const load = async () => {
    await nextTick();
    seen.push(host.textContent.replace(/\s+/g, ' ').trim());
    if (document.getElementById('loading-screen')) seen.push('Easel screen');
    return {};
  };
  await startup!.start(
    game,
    gameSettings({ loadingScreen: screen }),
    [{ path: 'a.js', load }],
    () => loader!.addScene(game, { name: 'Main', objects: [] }),
  );
  expect(seen).toEqual(['Wait 0%']);
  await vi.waitFor(() => expect(host.querySelector('.loading')).toBeNull());
  expect(host.querySelector('button')?.textContent).toBe('Start game');
});

it('shows neither the loading screen nor the menu after an error', async () => {
  const { ui, game } = await loadUi();
  ui.mountUi(createApp());
  app!.fire('loading:end', new Error('No scene'));
  expect(game.loading).toMatchObject({ active: false, error: 'No scene' });
  await vi.waitFor(() => expect(document.getElementById('game-ui')?.textContent).toBe(''));
});

it('translates before the engine has loaded and keeps a language chosen meanwhile', async () => {
  const { ui, game } = await loadUi();
  ui.showLoading(screen);
  expect(game.t('startGame')).toBe('Start game');
  game.setLocale('fr-FR'); // not in the project
  game.setLocale('es-ES');
  expect(game.t('startGame')).toBe('Empezar');
  expect(document.documentElement.lang).toBe('es-ES');

  ui.mountUi(createApp());
  expect(app!.i18n.locale).toBe('es-ES');
  app!.i18n.locale = 'en-US';
  expect(game.locale.value).toBe('en-US');
  expect(game.t('startGame')).toBe('Start game');
});
