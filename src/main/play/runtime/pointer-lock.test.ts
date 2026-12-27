// @vitest-environment jsdom
import { NullGraphicsDevice, platform, type AppBase } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { gameSettings, type GameSettings } from '../../../shared/game-settings';

vi.mock('playcanvas', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createGraphicsDevice: (canvas: HTMLCanvasElement) =>
    Promise.resolve(new NullGraphicsDevice(canvas)),
}));

// Plain JavaScript, as Vite serves it to play windows and new projects have it.
const [startup] = Object.values(
  import.meta.glob<{
    createApplication: (canvas: HTMLCanvasElement, settings: GameSettings) => Promise<AppBase>;
  }>('../../projects/template/src/easel/startup.js', { eager: true }),
);

const system = platform.name;
const request = vi.fn<(options?: PointerLockOptions) => Promise<void>>();
let app: AppBase | undefined;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  request.mockReset().mockResolvedValue();
  Element.prototype.requestPointerLock = request; // jsdom has none
});

afterEach(() => {
  app?.destroy();
  app = undefined;
  Object.assign(platform, { name: system });
  Reflect.deleteProperty(Element.prototype, 'requestPointerLock');
  vi.restoreAllMocks();
});

async function startOn(name: string): Promise<HTMLCanvasElement> {
  Object.assign(platform, { name });
  const canvas = document.createElement('canvas');
  app = await startup!.createApplication(canvas, gameSettings({}));
  return canvas;
}

it('reads the mouse itself while it is locked on Windows, so that the view does not jump', async () => {
  const canvas = await startOn('windows');
  await canvas.requestPointerLock();
  app!.mouse!.enablePointerLock();
  expect(request.mock.calls).toEqual([
    [{ unadjustedMovement: true }],
    [{ unadjustedMovement: true }],
  ]);
  expect(request.mock.contexts).toEqual([canvas, document.body]);

  app!.destroy();
  app = undefined;
  await canvas.requestPointerLock();
  expect(request).toHaveBeenLastCalledWith();
});

it('leaves the choice to games that make it, and to other systems', async () => {
  const canvas = await startOn('windows');
  await canvas.requestPointerLock({ unadjustedMovement: false });
  expect(request).toHaveBeenLastCalledWith({ unadjustedMovement: false });
  app!.destroy();
  await (await startOn('osx')).requestPointerLock();
  expect(request).toHaveBeenLastCalledWith();
});

it('locks the usual way where the mouse cannot be read, and passes on other errors', async () => {
  const canvas = await startOn('windows');
  request.mockRejectedValueOnce(new DOMException('', 'NotSupportedError'));
  await canvas.requestPointerLock();
  expect(request.mock.calls).toEqual([[{ unadjustedMovement: true }], [undefined]]);

  request.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
  await expect(canvas.requestPointerLock()).rejects.toThrow(
    expect.objectContaining({ name: 'NotAllowedError' }),
  );
  expect(request).toHaveBeenCalledTimes(3);
});
