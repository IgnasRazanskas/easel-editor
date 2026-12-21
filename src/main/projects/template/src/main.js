import publicScripts from 'virtual:public-scripts';
import { mountUi } from './ui/index.js';
import { loadScene } from './easel/load-scene.js';
import {
  readGameSettings,
  createApplication,
  start,
  loadPublicScript,
  publicUrl,
} from './easel/startup.js';

const modules = import.meta.glob([
  '/src/scripts/**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
  '!**/*.d.{ts,mts,cts}',
]);
const scripts = [
  ...Object.entries(modules).map(([path, load]) => ({ path: path.slice(1), load })),
  ...publicScripts.map((path) => ({ path, load: () => loadPublicScript(publicUrl(path)) })),
];
try {
  const settings = await readGameSettings();
  const app = await createApplication(document.getElementById('app'), settings);
  mountUi(app);
  await start(app, settings, scripts, () => loadScene(app, 'scenes/Main.scene.json'));
} catch (error) {
  console.error(error);
  const message = document.createElement('p');
  message.style.cssText = 'position:fixed;color:white;padding:16px';
  message.textContent = `Could not start the game: ${error.message}`;
  document.body.append(message);
}
