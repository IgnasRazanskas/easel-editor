import publicScripts from 'virtual:public-scripts';
import { packageImports, packageScripts } from 'virtual:easel-packages';
import { readGameSettings } from './easel/game-settings.js';
import { mountUi, showLoading } from './ui/index.js';

const modules = import.meta.glob([
  '/src/scripts/**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
  '!**/*.d.{ts,mts,cts}',
]);
// This file holds Vue and the interface, without the engine. PlayCanvas, physics and the
// scene loader download as a separate file while the loading screen shows.
const engine = Promise.all([import('./easel/startup.js'), import('./easel/load-scene.js')]);
engine.catch(() => {}); // reported below, if the settings could be read
// Build Game in Easel sets the scene to start with. Otherwise it is this one.
const startScene = import.meta.env.VITE_EASEL_START_SCENE || 'scenes/Main.scene.json';
try {
  const settings = await readGameSettings();
  Object.assign(settings.importMap.imports, packageImports);
  showLoading(settings.loadingScreen);
  const [{ createApplication, start, loadPublicScript, publicUrl }, { loadScene }] = await engine;
  const scripts = [
    ...packageScripts,
    ...Object.entries(modules).map(([path, load]) => ({ path: path.slice(1), load })),
    ...publicScripts.map((path) => ({ path, load: () => loadPublicScript(publicUrl(path)) })),
  ];
  const app = await createApplication(document.getElementById('app'), settings);
  mountUi(app);
  await start(app, settings, scripts, () => loadScene(app, startScene));
} catch (error) {
  console.error(error);
  const message = document.createElement('p');
  message.style.cssText = 'position:fixed;color:white;padding:16px';
  message.textContent = `Could not start the game: ${error.message}`;
  document.body.append(message);
}
