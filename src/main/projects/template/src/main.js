import { Color, Entity, Script } from 'playcanvas';
import { loadScene } from './easel/load-scene.js';
import { readGameSettings, createApplication } from './easel/startup.js';

const settings = await readGameSettings();
const app = await createApplication(document.getElementById('app'), settings);

// Register every script in src/scripts, so scenes can use them by name.
const modules = import.meta.glob('./scripts/**/*.{js,mjs,ts}', { eager: true });
for (const module of Object.values(modules)) {
  for (const value of Object.values(module)) {
    if (value?.prototype instanceof Script) app.scripts.add(value);
  }
}

app.scene.ambientLight = new Color(0.3, 0.3, 0.3);
const sun = new Entity('Sun');
sun.addComponent('light', { type: 'directional' });
sun.setEulerAngles(45, 30, 0);
app.root.addChild(sun);

app.start();
loadScene(app, 'scenes/Main.scene.json').catch(console.error);
