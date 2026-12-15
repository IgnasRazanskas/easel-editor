import {
  Application,
  Color,
  Entity,
  FILLMODE_FILL_WINDOW,
  Keyboard,
  Mouse,
  RESOLUTION_AUTO,
  Script,
} from 'playcanvas';
import { loadScene } from './easel/load-scene.js';

const canvas = document.getElementById('app');
const app = new Application(canvas, {
  keyboard: new Keyboard(window),
  mouse: new Mouse(canvas),
});
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);
window.addEventListener('resize', () => app.resizeCanvas());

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
