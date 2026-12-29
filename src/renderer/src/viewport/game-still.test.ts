// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { CameraComponent } from '../core/components/camera';
import { gameSettings } from '../../../shared/game-settings';
import type * as CameraShots from './camera-shot';
import type { PreviewedCamera } from './camera-shot';
import { gameCameraObjects, GameStill } from './game-still';

const take = vi.hoisted(() =>
  vi.fn((_camera: unknown, size: { width: number; height: number }) =>
    Promise.resolve({ ...size }),
  ),
);
const takeOverlays = vi.hoisted(() => vi.fn((size: object) => Promise.resolve({ ...size })));
vi.mock('./camera-shot', async (original) => ({
  ...(await original<typeof CameraShots>()),
  CameraShot: class {
    take = take;
    takeOverlays = takeOverlays;
    dispose = vi.fn();
  },
}));

const context = { putImageData: vi.fn(), drawImage: vi.fn() };
let cameras: PreviewedCamera[] | string;
let isVisible: boolean;
let hasOverlays: boolean;
let parent: HTMLElement;
let still: GameStill;

beforeEach(() => {
  vi.clearAllMocks();
  isVisible = true;
  hasOverlays = false;
  Element.prototype.checkVisibility = () => isVisible; // jsdom has none
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  cameras = 'There is no camera in this scene.';
  parent = document.createElement('div');
  still = new GameStill(parent, {
    app: {} as never,
    asGame: () => undefined,
    cameras: () => cameras,
    hasOverlays: () => hasOverlays,
    settings: () => gameSettings(undefined),
  });
});

afterEach(() => {
  still.dispose();
  vi.restoreAllMocks();
});

const camera = (props: object = {}): PreviewedCamera =>
  ({
    camera: { rect: { x: 0, y: 0, z: 1, w: 1 }, clearColorBuffer: true, ...props },
  }) as unknown as PreviewedCamera;

it('finds the cameras that the game draws with, the lowest priority first', () => {
  const editor = new Editor();
  for (const object of [...editor.scene.roots]) editor.scene.remove(object);
  expect(gameCameraObjects(editor.scene)).toBe('There is no camera in this scene.');
  const add = (name: string, props: object) => {
    const object = editor.createEmpty();
    object.setName(name);
    object.addComponent(new CameraComponent(props));
    return object;
  };
  const off = add('Off', { enabled: false });
  expect(gameCameraObjects(editor.scene)).toBe('All cameras in this scene are disabled.');
  add('Over', { priority: 1 });
  add('Main', {});
  add('Disabled object', {}).setEnabled(false);
  const found = gameCameraObjects(editor.scene);
  expect(typeof found === 'string' ? found : found.map((o) => o.name)).toEqual(['Main', 'Over']);
  expect(off.name).toBe('Off');
});

it('says why there is no picture', () => {
  still.update(0);
  const message = parent.querySelector('p')!;
  expect([message.hidden, message.textContent]).toEqual([
    false,
    'There is no camera in this scene.',
  ]);
  expect(parent.querySelector('canvas')!.hidden).toBe(true);
  expect(take).not.toHaveBeenCalled();
});

it('puts a camera that does not clear the color over the one before it', async () => {
  cameras = [
    camera(),
    camera({ clearColorBuffer: false, rect: { x: 0.5, y: 0.5, z: 0.5, w: 0.5 } as never }),
  ];
  still.update(0);
  await vi.waitFor(() => expect(context.drawImage).toHaveBeenCalledOnce());
  expect(take.mock.calls.map(([, size]) => [size.width, size.height])).toEqual([
    [400, 300],
    [200, 150],
  ]);
  expect(context.putImageData).toHaveBeenNthCalledWith(1, expect.anything(), 0, 0);
  expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 200, 0);
  expect(parent.querySelector('p')!.hidden).toBe(true);
});

it('puts the UI that covers the window over all cameras', async () => {
  cameras = [camera({ rect: { x: 0, y: 0, z: 0.5, w: 1 } as never })];
  still.update(0);
  await vi.waitFor(() => expect(context.putImageData).toHaveBeenCalledOnce());
  expect(takeOverlays).not.toHaveBeenCalled();
  hasOverlays = true;
  still.invalidate();
  still.update(100);
  await vi.waitFor(() => expect(context.drawImage).toHaveBeenCalledOnce());
  expect(takeOverlays).toHaveBeenCalledExactlyOnceWith({ width: 400, height: 300 });
  expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0);
});

it('draws only after a change, and only while it can be seen', async () => {
  cameras = [camera()];
  isVisible = false;
  still.update(0);
  expect(take).not.toHaveBeenCalled();
  isVisible = true;
  // At once, and again while files may still be loading.
  for (const now of [1, 2, 300, 1100, 3100, 9000]) {
    still.update(now);
    await new Promise((resolve) => setTimeout(resolve));
  }
  expect(take).toHaveBeenCalledTimes(4);
  still.invalidate();
  still.update(10_000);
  expect(take).toHaveBeenCalledTimes(5);
});
