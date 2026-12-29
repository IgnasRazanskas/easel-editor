// @vitest-environment jsdom
import {
  Application,
  MeshInstance,
  LIGHTSHAPE_DISK,
  LIGHTFALLOFF_INVERSESQUARED,
  MASK_AFFECT_DYNAMIC,
  NullGraphicsDevice,
  Script,
  SORTMODE_FRONT2BACK,
  SORTMODE_NONE,
  TONEMAP_ACES,
  GAMMA_NONE,
  StandardMaterial,
  Vec3,
  type AppBase,
  type Entity,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { gameSettings, type GameSettings } from '../../../shared/game-settings';
import type { Physics } from '../../projects/template/src/easel/physics.js';

interface ScriptFile {
  path: string;
  load: () => Promise<object>;
}

type AddScene = (app: AppBase, scene: object) => Promise<Entity>;

interface Runtime {
  waitForEditor: (
    link: {
      id: string;
      packagesUrl: string;
      listen: (event: string, listener: () => void) => void;
      send: (event: string, data: object) => void;
    },
    gameConsole: { showPackages: (consoles: object[]) => void },
    message: HTMLElement,
    button: HTMLElement,
  ) => Promise<void>;
  startGame: (
    app: AppBase,
    game: { addScene: AddScene; scene: object; scripts: ScriptFile[]; settings: GameSettings },
    message: HTMLElement,
  ) => Promise<void>;
}

// Plain JavaScript without types, as Vite serves it to play windows.
const [runtime] = Object.values(import.meta.glob<Runtime>('./play.js', { eager: true }));
const [loader] = Object.values(
  import.meta.glob<{ addScene: AddScene }>('../../projects/template/src/easel/load-scene.js', {
    eager: true,
  }),
);

class Spin extends Script {
  static override scriptName = 'spin';
  speed = 1;
  started = false;
  initialize(): void {
    this.started = true;
  }
}

const transform = { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
const camera = { type: 'camera', fov: 60, near: 0.1, far: 1000 };
const spin = { type: 'script:spin', enabled: true, attributes: { speed: 4 } };

function sceneWith(...components: object[]): object {
  return {
    name: 'Main',
    objects: [{ id: 'a', name: 'Thing', parent: null, components: [transform, ...components] }],
    scripts: { spin: { attributes: { speed: { type: 'number' } } } },
  };
}

let app: AppBase;
let message: HTMLElement;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  message = document.createElement('div');
  message.textContent = 'Loading…';
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

async function start(
  scene: object,
  scripts: ScriptFile[] = [],
  settings = gameSettings(),
): Promise<Entity> {
  await runtime!.startGame(app, { addScene: loader!.addScene, scene, scripts, settings }, message);
  return app.root.findByName('Thing') as Entity;
}

it('registers the scripts and starts the scene', async () => {
  // The same class exported twice should not be registered twice.
  const load = () => Promise.resolve({ Spin, default: Spin });
  const thing = await start(sceneWith(camera, spin), [{ path: 'src/spin.ts', load }]);
  expect(thing.script?.get('spin')).toMatchObject({ speed: 4, started: true });
  expect(app.scripts.list()).toEqual([Spin]);
  expect(app.root.findComponent('light')).toBeNull();
  expect(message.textContent).toBe('');
  expect((window as unknown as { pc: { app: AppBase } }).pc.app).toBe(app);
});

it('keeps asking WebGL while it loads, as splats wait for an answer of it', async () => {
  const getError = vi.fn();
  Object.assign(app.graphicsDevice, { gl: { getError } });
  const load = async () => {
    await vi.waitFor(() => expect(getError).toHaveBeenCalled());
    return {};
  };
  await start(sceneWith(camera), [{ path: 'src/splats.ts', load }]);
  expect(message.textContent).toBe('');
  getError.mockClear();
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(getError).not.toHaveBeenCalled();
});

it('initializes one Rapier world before scripts, steps it at 60 Hz and uses the latest scene gravity', async () => {
  let atLoad: Physics | undefined;
  const load = () => {
    atLoad = app.physics;
    return Promise.resolve({});
  };
  await start({ ...sceneWith(camera), settings: { gravity: [0, -3, 0] } }, [
    { path: 'init.js', load },
  ]);
  const { physics } = app;
  expect(atLoad).toBe(physics);
  expect(physics.world.gravity.y).toBe(-3);
  const { world, rapier } = physics;
  world.createCollider(rapier.ColliderDesc.ball(1));
  const steps = vi.fn();
  app.on('physics:step', steps);
  app.fire('update', 1 / 120);
  expect(steps).not.toHaveBeenCalled();
  app.fire('update', 3 / 120);
  expect(steps).toHaveBeenCalledTimes(2);
  expect(steps.mock.calls[0]?.[0]).toBe(1 / 60);
  const origin = new Vec3(0, 3, 0);
  expect(physics.raycast(origin, Vec3.DOWN, 1)).toBeNull();
  expect(physics.raycast(origin, new Vec3(0, -2, 0))).toMatchObject({
    distance: 2,
    point: new Vec3(0, 1, 0),
    normal: new Vec3(0, 1, 0),
  });
  await loader!.addScene(app, sceneWith());
  expect(app.physics).toBe(physics);
  expect(world.gravity.y).toBe(-9.81);
  app.fire('update', 5);
  expect(steps).toHaveBeenCalledTimes(10);
});

it('takes as many steps as the game settings say, or 60', async () => {
  for (const wrong of [undefined, '30', 0, 45]) {
    expect(gameSettings({ tickRate: wrong }).tickRate).toBe(60);
  }
  await start(sceneWith(camera), [], gameSettings({ tickRate: 30 }));
  const steps = vi.fn();
  app.on('physics:step', steps);
  app.fire('update', 3 / 60);
  expect(steps.mock.calls.map(([dt]) => dt as number)).toEqual([1 / 30]);
});

it('loads spot, shadow and mesh options before drawing', async () => {
  const thing = await start(
    sceneWith(
      camera,
      {
        type: 'light',
        lightType: 'spot',
        color: [1, 0.2, 0.1],
        intensity: 3,
        shape: 'disk',
        range: 8,
        innerConeAngle: 12,
        outerConeAngle: 26,
        castShadows: true,
        shadowResolution: 512,
        shadowBias: 0.1,
      },
      { type: 'mesh-renderer', mesh: 'builtin:cube', castShadows: false, receiveShadows: false },
    ),
  );
  expect(thing.light).toMatchObject({
    type: 'spot',
    intensity: 3,
    range: 8,
    innerConeAngle: 12,
    outerConeAngle: 26,
    castShadows: true,
    shadowResolution: 512,
    shadowBias: 0.1,
  });
  expect(thing.light!.color.g).toBeCloseTo(0.2);
  expect(thing.light!.shape).toBe(LIGHTSHAPE_DISK);
  expect(thing.render).toMatchObject({ castShadows: false, receiveShadows: false });
});

it('applies scene settings to the world and its cameras, resetting them for a new scene', async () => {
  const thing = await start({
    ...sceneWith(camera),
    settings: {
      ambientLight: [0.1, 0.2, 0.4],
      exposure: 2,
      toneMapping: 'aces',
      gamma: 'none',
      fog: 'exp2',
      fogDensity: 0.23,
      cells: [8, 4, 8],
      maxLightsPerCell: 22,
      skyboxIntensity: 0.7,
      gsplatMinPixelSize: 3.5,
    },
  });
  expect(thing.camera).toMatchObject({ toneMapping: TONEMAP_ACES, gammaCorrection: GAMMA_NONE });
  expect(app.scene.ambientLight.b).toBeCloseTo(0.4);
  expect(app.scene.fog).toMatchObject({ type: 'exp2', density: 0.23 });
  expect(app.scene.lighting.cells.x).toBe(8);
  expect(app.scene.lighting.maxLightsPerCell).toBe(22);
  expect(app.scene.exposure).toBe(2);
  expect(app.scene.skyboxIntensity).toBe(0.7);
  expect(app.scene.gsplat.minPixelSize).toBe(3.5);
  await loader!.addScene(app, { name: 'Next', objects: [] });
  expect(app.scene.exposure).toBe(1);
  expect(app.scene.fog.type).toBe('none');
  expect(app.scene.gsplat.minPixelSize).toBe(2);
});

it('keeps unbaked meshes dynamic and lets other lights illuminate baked surfaces', async () => {
  const thing = await start(
    sceneWith(
      camera,
      { type: 'light', lightType: 'point', falloff: 'inverseSquared' },
      { type: 'mesh-renderer', mesh: 'builtin:cube', lightmapped: true },
    ),
  );
  expect(thing.light).toMatchObject({
    type: 'point',
    falloffMode: LIGHTFALLOFF_INVERSESQUARED,
    affectLightmapped: true,
  });
  const mesh = thing.render!.meshInstances[0]!;
  expect(mesh.getParameter(MeshInstance.lightmapParamNames[0]!)).toBeUndefined();
  expect(mesh.mask).toBe(MASK_AFFECT_DYNAMIC);
});

it('gives a camera the defaults of what its scene leaves out', async () => {
  const thing = await start(sceneWith({ type: 'camera' }));
  expect(thing.camera).toMatchObject({ fov: 60, nearClip: 0.1, farClip: 1000 });
});

it('says so while no camera is rendering', async () => {
  const thing = await start(sceneWith());
  expect(message.textContent).toContain('No camera');
  thing.addComponent('camera');
  app.fire('update', 0);
  expect(message.textContent).toBe('');
});

it('orders layers around World and assigns cameras, lights and renderers by name', async () => {
  const settings = gameSettings({
    layers: [
      { name: 'Rear' },
      { name: 'World', transparentSort: 'none' },
      { name: 'Effects', transparentSort: 'front-to-back' },
    ],
  });
  const thing = await start(
    sceneWith(
      { ...camera, layers: ['Rear', 'Effects'] },
      { type: 'light', layers: ['Rear'] },
      { type: 'mesh-renderer', mesh: 'builtin:cube', layers: ['Effects'] },
    ),
    [],
    settings,
  );
  const composition = app.scene.layers;
  const rear = composition.getLayerByName('Rear')!;
  const world = composition.getLayerByName('World')!;
  const effects = composition.getLayerByName('Effects')!;
  expect(composition.getTransparentIndex(rear)).toBeLessThan(composition.getOpaqueIndex(world));
  expect(composition.getTransparentIndex(world)).toBeLessThan(composition.getOpaqueIndex(effects));
  expect(world.transparentSortMode).toBe(SORTMODE_NONE);
  expect(effects.transparentSortMode).toBe(SORTMODE_FRONT2BACK);
  expect(thing.camera?.layers).toEqual(expect.arrayContaining([rear.id, effects.id]));
  expect(thing.camera?.layers).not.toContain(world.id);
  expect(thing.light?.layers).toEqual([rear.id]);
  expect(thing.render?.layers).toEqual([effects.id]);
  expect(app.root.findByName('Sun')).toBeNull();
});

it('merges compatible meshes and keeps different materials and layers separate', async () => {
  const settings = gameSettings({
    layers: [{ name: 'Backdrop' }],
    batchGroups: [{ name: 'Terrain' }],
  });
  const objects = ['Thing', 'Second', 'Other', 'Behind'].map((name) => ({
    id: name,
    name,
    parent: null,
    components: [
      transform,
      {
        type: 'mesh-renderer',
        mesh: 'builtin:cube',
        batchGroup: 'Terrain',
        layers: name === 'Behind' ? ['Backdrop'] : ['World'],
      },
    ],
  }));
  const first = await start({ name: 'Map', objects }, [], settings);
  const other = app.root.findByName('Other') as Entity;
  const behind = app.root.findByName('Behind') as Entity;
  const material = new StandardMaterial();
  other.render!.material = material;
  expect(first.render!.batchGroupId).toBeGreaterThanOrEqual(0);
  expect(behind.render!.batchGroupId).not.toBe(first.render!.batchGroupId);
  const world = app.scene.layers.getLayerByName('World')!;
  expect(world.meshInstances).toHaveLength(3);
  app.batcher.generate();
  expect(world.meshInstances).toHaveLength(2);
  expect(world.meshInstances.map((instance) => instance.material)).toContain(material);
  expect(app.scene.layers.getLayerByName('Backdrop')!.meshInstances).toHaveLength(1);
});

it('waits for helpers, honors explicit order and loads each file only once', async () => {
  const calls: string[] = [];
  const scripts = ['a', 'b', 'c'].map((path) => ({
    path,
    load: async () => {
      calls.push(path);
      await Promise.resolve();
      calls.push(path + ' done');
      return {};
    },
  }));
  await start(sceneWith(camera), scripts, gameSettings({ scriptOrder: ['c', 'a', 'c'] }));
  expect(calls).toEqual(['c', 'c done', 'a', 'a done', 'b', 'b done']);
});

it('reports loading to listeners on the app instead of drawing its own screen', async () => {
  const events: unknown[][] = [];
  app.on('loading:start', (status, screen) => events.push(['start', status, screen]));
  app.on('loading:progress', (status) => events.push(['progress', status]));
  app.on('loading:end', (error) => events.push(['end', error]));
  let screen: Element | null = null;
  const load = () => {
    screen = document.getElementById('loading-screen');
    return Promise.resolve({ Spin });
  };
  const settings = gameSettings({ loadingScreen: { title: 'Wait', image: 'logo.png' } });
  await start(sceneWith(camera, spin), [{ path: 'src/spin.ts', load }], settings);
  expect(screen).toBeNull();
  const at = (stage: string, done: number, file = 'src/spin.ts') => ({
    stage,
    progress: done / 2,
    done,
    total: 2,
    file,
    scene: '',
  });
  expect(events).toEqual([
    ['start', at('assets', 0, ''), { ...settings.loadingScreen }],
    ['progress', at('scripts', 0, '')],
    ['progress', at('scripts', 1)],
    ['progress', at('scene', 1)],
    ['progress', at('scene', 2)],
    ['end', undefined],
  ]);
});

it('draws its own loading screen when nothing listens, until the scene is ready', async () => {
  let shown: string | null | undefined;
  const load = () => {
    shown = document.getElementById('loading-screen')?.textContent;
    return Promise.resolve({});
  };
  await start(
    sceneWith(camera),
    [{ path: 'a.js', load }],
    gameSettings({ loadingScreen: { title: 'Wait' } }),
  );
  expect(shown).toBe('Wait 0%');
  expect(document.getElementById('loading-screen')).toBeNull();
});

it('ends loading with the error that stopped the game', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const end = vi.fn();
  app.on('loading:end', end);
  const error = new Error('broken scene');
  const game = {
    addScene: () => Promise.reject(error),
    scene: {},
    scripts: [],
    settings: gameSettings(),
  };
  await expect(runtime!.startGame(app, game, message)).rejects.toBe(error);
  expect(end.mock.calls.map(([first]: unknown[]) => first)).toEqual([error]);
  expect(document.getElementById('loading-screen')).toBeNull();
});

describe('waiting for the editor', () => {
  const files: Record<string, object> = {};
  const listeners = new Map<string, () => void>();
  const send = vi.fn();
  const showPackages = vi.fn();
  const button = document.createElement('button');
  const error = vi.fn();
  let isReady: boolean;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(files[url]) }),
    );
    vi.spyOn(console, 'error').mockImplementation(error);
    isReady = false;
    return () => vi.unstubAllGlobals();
  });

  const wait = (): void => {
    const link = {
      ...{ id: 'a', packagesUrl: '/packages', send },
      listen: (event: string, listener: () => void) => void listeners.set(event, listener),
    };
    void runtime!
      .waitForEditor(link, { showPackages }, message, button)
      .then(() => (isReady = true));
  };
  const change = (state: object): void => {
    files['/packages'] = { ...files['/packages'], ...state };
    listeners.get('easel:packages')!();
  };

  it('starts when the packages are ready', async () => {
    const consoles = [{ key: 'trees/bake' }];
    files['/packages'] = { waiting: 'Waiting for Trees…', problems: [], consoles };
    wait();
    await expect.poll(() => message.textContent).toBe('Waiting for Trees…');
    expect([button.hidden, isReady]).toEqual([false, false]);
    expect(showPackages).toHaveBeenLastCalledWith(consoles);
    change({ waiting: null, problems: ['Trees: No oven'] });
    await expect.poll(() => isReady).toBe(true);
    expect([message.textContent, button.hidden]).toEqual(['Loading…', true]);

    // What packages do for the next window does not matter to this one, but their problems do.
    change({ waiting: 'Waiting for Trees…', problems: ['Trees: No oven', 'No sun'] });
    await expect.poll(() => error.mock.calls).toEqual([['Trees: No oven'], ['No sun']]);
    expect(message.textContent).toBe('Loading…');
    change({ waiting: null }); // so it does not ask anymore
  });

  it('starts without waiting for packages if the user wants to', async () => {
    files['/packages'] = { waiting: 'Waiting for Trees…', problems: [], consoles: [] };
    wait();
    await expect.poll(() => button.hidden).toBe(false);
    button.click();
    await expect.poll(() => isReady).toBe(true);
    expect([message.textContent, button.hidden]).toEqual(['Loading…', true]);
    expect(send).toHaveBeenCalledWith('easel:skip', { id: 'a' });
    change({ waiting: null });
  });
});

it('keeps going when a script cannot be loaded', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const thing = await start(sceneWith(spin), [
    { path: 'src/broken.ts', load: () => Promise.reject(new Error('syntax')) },
    { path: 'src/spin.ts', load: () => Promise.resolve({ Spin }) },
  ]);
  expect(thing.script?.has('spin')).toBe(true);
  expect(error).toHaveBeenCalledWith('Could not load src/broken.ts:', expect.any(Error));
});
