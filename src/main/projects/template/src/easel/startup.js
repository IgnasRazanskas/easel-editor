import * as pc from 'playcanvas';
import { gameSettings } from './game-settings.js';

export async function readGameSettings() {
  const response = await fetch(import.meta.env.BASE_URL + 'game-settings.json', {
    cache: 'no-store',
  });
  if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) {
    return gameSettings(); // older projects, including servers with an HTML fallback
  }
  if (!response.ok) throw new Error(`Could not read game-settings.json: ${response.status}`);
  return gameSettings(await response.json());
}

/** @param {HTMLCanvasElement} canvas
 * @param {import('./game-settings.js').GameSettings} settings */
export async function createApplication(canvas, settings) {
  const { graphics, antialias, input, width, height, resolution, fillMode, maxPixelRatio } =
    settings;
  const graphicsDevice = await pc.createGraphicsDevice(canvas, {
    deviceTypes: [graphics],
    antialias,
    alpha: false,
  });
  const app = new pc.Application(canvas, {
    graphicsDevice,
    keyboard: input.keyboard ? new pc.Keyboard(window) : undefined,
    mouse: input.mouse ? new pc.Mouse(canvas) : undefined,
    touch: input.touch && pc.platform.touch ? new pc.TouchDevice(canvas) : undefined,
    gamepads: input.gamepads ? new pc.GamePads() : undefined,
    elementInput: input.elementInput
      ? new pc.ElementInput(canvas, { useMouse: input.mouse, useTouch: input.touch })
      : undefined,
  });
  graphicsDevice.maxPixelRatio = maxPixelRatio;
  // KEEP_ASPECT measures the drawing buffer. Seed it before sizing the canvas in CSS.
  app.setCanvasResolution(pc.RESOLUTION_FIXED, width, height);
  const modes = {
    'fill-window': pc.FILLMODE_FILL_WINDOW,
    'keep-aspect': pc.FILLMODE_KEEP_ASPECT,
    none: pc.FILLMODE_NONE,
  };
  app.setCanvasFillMode(modes[fillMode], width, height);
  if (resolution === 'auto') app.setCanvasResolution(pc.RESOLUTION_AUTO);
  const resize = () => app.resizeCanvas(width, height);
  window.addEventListener('resize', resize);
  app.once('destroy', () => window.removeEventListener('resize', resize));
  return app;
}
