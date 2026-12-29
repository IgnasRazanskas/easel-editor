// @vitest-environment jsdom
import {
  Application,
  Asset,
  BLEND_NONE,
  BLEND_NORMAL,
  FILTER_LINEAR_MIPMAP_LINEAR,
  FILTER_NEAREST,
  LAYERID_UI,
  NullGraphicsDevice,
  SPRITE_RENDERMODE_SLICED,
  type Sprite,
  type AnimTrack,
  type AppBase,
  type CameraComponent,
  type Entity,
  type StandardMaterial,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  animGraphToJson,
  EMPTY_ANIM_GRAPH,
  type AnimGraph,
  type AnimLayer,
  type AnimTransition,
  type BlendTree,
} from '../../../shared/anim-graph';
import { materialToJson } from '../../../shared/materials';
import { readModel } from '../../../shared/models/gltf';
import { splitModel } from '../../../shared/models/split-model';
import { robotGlb } from '../../../shared/models/test-model';
import { textureSettingsToJson } from '../../../shared/texture-settings';
import { projectAssets } from '../../../main/projects/template/src/easel/load-assets.js';
import type { EaselAnimEvent } from '../../../main/projects/template/src/easel/types';
import { posesOf } from '../ui/clip-pose';

interface Loader {
  addScene: (app: AppBase, scene: unknown) => Promise<Entity>;
  addPrefab: (app: AppBase, prefab: unknown) => Promise<Entity>;
}

const path = '../../../main/projects/template/src/easel/load-scene.js';
const { addScene, addPrefab } = import.meta.glob<Loader>(
  '../../../main/projects/template/src/easel/load-scene.js',
  { eager: true },
)[path]!;

/** What is in the `public` folder of the game. */
const files = new Map<string, string | Uint8Array>();
let app: AppBase;

beforeEach(async () => {
  files.clear();
  let ids = 0;
  const model = await readModel(robotGlb(), () => Promise.reject(new Error('no files')));
  const createId = (): string => `id-${++ids}`;
  const split = splitModel(model, { name: 'Robot', folder: 'models', createId });
  for (const file of split.files) files.set(file.path, file.contents);
  files.set('texture-settings.json', textureSettingsToJson(split.textures));

  const read = (url: string): string | Uint8Array | undefined =>
    files.get(decodeURIComponent(url.replace(/^\//, '')));
  vi.stubGlobal('fetch', (url: string) => {
    const contents = read(url);
    const status = contents === undefined ? 404 : 200;
    return Promise.resolve(new Response(contents as string | undefined, { status }));
  });
  vi.spyOn(Asset, 'fetchArrayBuffer').mockImplementation((url, callback) => {
    const contents = read(url) as Uint8Array | undefined;
    if (contents) callback(null, contents.slice().buffer);
    else callback('404');
  });

  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  const textures = app.loader.getHandler('texture')!;
  textures.load = (url, callback) => {
    const { original } = url as unknown as { original: string };
    if (!read(original)) return callback('404', null);
    const image = document.createElement('canvas');
    callback(null, Object.assign(image, { width: 4, height: 4 }));
  };
});

afterEach(() => {
  app.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const prefab = (): unknown => JSON.parse(files.get('models/Robot.prefab.json') as string);

const scene = (...components: object[]): unknown => ({
  name: 'Main',
  objects: [{ id: 'a', name: 'Thing', parent: null, components }],
});

const render = (entity: Entity, name = entity.name) => (entity.findByName(name) as Entity).render!;

describe('the loader of games, with an imported model', () => {
  it('shares an atlas texture and exposes native sprite assets to image Elements', async () => {
    files.set('buttons.png', new Uint8Array(1));
    const data = {
      format: 'easel-sprite',
      version: 1,
      texture: 'buttons.png',
      frames: [
        { name: 'b', rect: [0, 0, 4, 2], pivot: [1, 0], border: [1, 0, 1, 0] },
        { name: 'a', rect: [0, 2, 4, 2] },
      ],
    };
    files.set('buttons.sprite.json', JSON.stringify({ ...data, mode: 'sliced' }));
    files.set('plain.sprite.json', JSON.stringify(data));
    const assets = projectAssets(app);
    const asset = await assets.load('buttons.sprite.json');
    const sprite = asset.resource as Sprite;
    expect(asset.type).toBe('sprite');
    expect(sprite.frameKeys).toEqual(['b', 'a']);
    expect(sprite.renderMode).toBe(SPRITE_RENDERMODE_SLICED);
    expect(sprite.atlas.frames).toMatchObject({
      b: { border: { x: 1, y: 0, z: 1, w: 0 }, pivot: { x: 1, y: 0 } },
    });
    const plain = (await assets.load('plain.sprite.json')).resource as Sprite;
    expect(plain.atlas.texture).toBe(sprite.atlas.texture);
    expect(plain.meshes[0]!.aabb.center.x).toBeCloseTo(-0.02);
    const root = await addScene(app, scene());
    root.addComponent('element', { type: 'image', spriteAsset: asset, spriteFrame: 1 });
    expect(root.element?.sprite).toBe(sprite);
    expect(root.element?.spriteFrame).toBe(1);
    files.set(
      'bad.sprite.json',
      JSON.stringify({ ...data, frames: [{ name: 'x', rect: [1, 1, 4, 4] }] }),
    );
    await expect(assets.load('bad.sprite.json')).rejects.toThrow(/beyond the texture/);
  });

  it('loads textured particles and converts their graphs for the game and prefabs', async () => {
    files.set('puff.png', new Uint8Array(1));
    const data = scene({
      type: 'particle-system',
      colorMap: 'puff.png',
      autoplay: false,
      blend: 'alpha',
      layers: [],
      scaleGraph: { type: 0, keys: [0, 1, 1, 3] },
    });
    const root = await addScene(app, data);
    const first = (root.findByName('Thing') as Entity).particlesystem!;
    expect(first.colorMap?.width).toBe(4);
    expect(first.autoPlay).toBe(false);
    expect(first.layers).toEqual([]);
    expect(first.blendType).toBe(BLEND_NORMAL);
    expect(first.scaleGraph?.value(0.5)).toBe(2);
    expect(first.colorGraph?.value(0)).toEqual([1, 0.8, 0.2]);
    const copy = await addPrefab(app, data);
    expect(copy.particlesystem?.scaleGraph).not.toBe(first.scaleGraph);
    expect(copy.particlesystem?.velocityGraph?.value(0)).toEqual([0, 1, 0]);
  });

  it('resolves control references within each prefab copy and lays out its buttons', async () => {
    const data = {
      objects: [
        { id: 'root', name: 'Menu', components: [{ type: 'screen' }] },
        {
          id: 'view',
          name: 'View',
          parent: 'root',
          components: [
            { type: 'scroll-view', content: 'list', viewport: 'view' },
            { type: 'element', mask: true, height: 50 },
          ],
        },
        {
          id: 'list',
          name: 'List',
          parent: 'view',
          components: [
            { type: 'element', kind: 'group', height: 200, anchor: [0, 1, 0, 1], pivot: [0, 1] },
            { type: 'layout-group', orientation: 'vertical', spacing: [0, 8] },
          ],
        },
        ...['A', 'B'].map((name) => ({
          id: name,
          name,
          parent: 'list',
          components: [
            { type: 'button', imageEntity: name, active: name === 'A', hoverTint: [1, 0, 0, 1] },
            { type: 'element', height: 50 },
          ],
        })),
      ],
    };
    for (const root of [await addPrefab(app, data), await addPrefab(app, data)]) {
      const get = (name: string) => root.findByName(name) as Entity;
      app.systems.fire('postUpdate');
      const scroll = get('View').scrollview!;
      expect(scroll.viewportEntity).toBe(get('View'));
      expect(scroll.contentEntity).toBe(get('List'));
      expect(get('List').element?.useInput).toBe(true);
      expect(get('A').getLocalPosition().y - get('B').getLocalPosition().y).toBe(58);
      expect(get('A').button?.imageEntity).toBe(get('A'));
      const click = vi.fn();
      for (const name of ['A', 'B']) {
        const button = get(name);
        button.button!.on('click', click);
        button.element!.fire('click', {});
      }
      expect(click).toHaveBeenCalledTimes(1);
      get('View').element!.fire('mousewheel', { event: { deltaX: 0, deltaY: 50 } });
      expect(scroll.scroll.y).toBe(0.25);
      expect(get('List').getLocalPosition().y).toBe(37.5);
    }
  });

  it('anchors images and groups on world screens in scenes and prefabs', async () => {
    files.set('bar.png', new Uint8Array(1));
    const data = {
      objects: [
        { id: 'root', name: 'Panel', components: [{ type: 'screen', resolution: [400, 200] }] },
        {
          id: 'box',
          name: 'Box',
          parent: 'root',
          components: [{ type: 'element', kind: 'group', width: 200 }],
        },
        {
          id: 'bar',
          name: 'Bar',
          parent: 'box',
          components: [
            {
              type: 'element',
              image: 'bar.png',
              anchor: [0, 0.5, 1, 0.5],
              margin: [8, 0, 12, 0],
              useInput: true,
              color: [1, 0, 0, 0.4],
            },
          ],
        },
      ],
    };
    for (const root of [await addScene(app, data), await addPrefab(app, data)]) {
      const bar = (root.findByName('Bar') as Entity).element!;
      expect(bar.screen?.screen?.screenSpace).toBe(false);
      expect(bar.screen?.screen?.resolution.x).toBe(400);
      expect(bar.texture?.width).toBe(4);
      expect(bar.useInput).toBe(true);
      expect(bar.opacity).toBe(0.4);
      expect(bar.calculatedWidth).toBe(180);
    }
  });

  it('covers the window with UI that a camera of its own draws last', async () => {
    const element = { type: 'element', anchor: [0, 0, 1, 0], margin: [10, 0, 10, 0] };
    const hud = {
      objects: [
        {
          id: 'hud',
          name: 'Hud',
          components: [{ type: 'screen', space: 'overlay', resolution: [600, 300], scaleBlend: 0 }],
        },
        { id: 'bar', name: 'Bar', parent: 'hud', components: [element] },
        { id: 'eye', name: 'Eye', components: [{ type: 'camera', priority: 7 }] },
      ],
    };
    const { width, height } = Object.assign(app.graphicsDevice.canvas, {
      width: 1200,
      height: 900,
    });
    app.graphicsDevice.fire('resizecanvas', width, height);
    const root = await addScene(app, hud);
    const screen = (root.findByName('Hud') as Entity).screen!;
    const bar = (root.findByName('Bar') as Entity).element!;
    expect(screen.screenSpace).toBe(true);
    expect(screen.resolution.toArray()).toEqual([1200, 900]);
    expect([screen.scale, bar.calculatedWidth]).toEqual([2, 580]);

    const { cameras } = app.systems.camera as unknown as { cameras: CameraComponent[] };
    const eye = (root.findByName('Eye') as Entity).camera!;
    const overlay = cameras.at(-1)!;
    expect(cameras).toEqual([eye, overlay]);
    const [layer] = overlay.layers; // the other one has what is drawn together
    expect(bar.layers).toEqual([layer]);
    expect(eye.layers).not.toContain(bar.layers[0]);
    expect(app.root.findByName(overlay.entity.name)).toBeNull();
    app.fire('prerender');
    expect(overlay.clearColorBuffer).toBe(false);
    eye.enabled = false;
    app.fire('prerender');
    expect(overlay.clearColorBuffer).toBe(true); // nothing else draws

    // A script puts more into it.
    const item = await addPrefab(app, {
      objects: [{ id: 'item', name: 'Item', components: [{ type: 'element' }] }],
    });
    expect(item.element!.layers).toEqual([LAYERID_UI]);
    item.reparent(root.findByName('Hud')!);
    expect(item.element!.layers).toEqual([layer]);
  });

  it('displays a sprite frame and plays the native animation in scenes and prefabs', async () => {
    files.set('sheet.png', new Uint8Array(1));
    const asset = 'sheet.sprite.json';
    files.set(
      asset,
      JSON.stringify({
        format: 'easel-sprite',
        version: 1,
        texture: 'sheet.png',
        frames: [
          { name: 'idle', rect: [0, 0, 2, 4] },
          { name: 'run', rect: [2, 0, 2, 4] },
        ],
      }),
    );
    const still = await addPrefab(
      app,
      scene({ type: 'sprite', asset, frame: 5, color: [1, 0, 0, 0.4], flipX: true, layers: [] }),
    );
    expect(still.sprite).toMatchObject({ frame: 1, opacity: 0.4, flipX: true, layers: [] });
    const image = await addPrefab(app, scene({ type: 'element', image: asset, spriteFrame: 1 }));
    expect(image.element?.sprite).toBe(still.sprite?.sprite);
    expect(image.element?.spriteFrame).toBe(1);

    const named = await addPrefab(app, scene({ type: 'sprite', asset, frame: 'run' }));
    expect(named.sprite?.frame).toBe(1);
    const icon = await addPrefab(app, scene({ type: 'element', image: asset, spriteFrame: 'run' }));
    expect(icon.element?.spriteFrame).toBe(1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const gone = await addPrefab(app, scene({ type: 'sprite', asset, frame: 'jump' }));
    expect(gone.sprite?.frame).toBe(0);
    expect(warn).toHaveBeenCalledWith('There is no sprite frame named "jump".');
    warn.mockRestore();

    const animation = { type: 'sprite', asset, animated: true, fps: 4, loop: false };
    const root = await addScene(app, scene(animation));
    const playing = (root.findByName('Thing') as Entity).sprite!;
    const waiting = (await addPrefab(app, scene({ ...animation, autoplay: false }))).sprite!;
    expect(playing.sprite).toBe(still.sprite?.sprite);
    expect(playing.currentClip.isPlaying).toBe(true);
    app.systems.fire('update', 0.3);
    expect(playing.frame).toBe(1);
    expect(waiting.frame).toBe(0);
    waiting.play('default');
    app.systems.fire('update', 0.3);
    expect(waiting.frame).toBe(1);
    expect(playing.currentClip.isPlaying).toBe(false);
    const missing = await addPrefab(app, scene({ type: 'sprite' }));
    expect(missing.sprite).toBeUndefined();
  });

  it('builds its meshes with their materials and images', async () => {
    const robot = await addPrefab(app, prefab());
    const { meshInstances } = render(robot, 'Body');
    expect(meshInstances.length).toBe(2);
    const [metal, glass] = meshInstances.map((m) => m.material as StandardMaterial);
    expect(metal?.diffuseMap?.width).toBe(4);
    expect(metal?.diffuseMap?.minFilter).toBe(FILTER_NEAREST);
    expect(metal?.diffuseMap?.srgb).toBe(true);
    expect(metal?.normalMap?.minFilter).toBe(FILTER_LINEAR_MIPMAP_LINEAR);
    expect(metal?.normalMap?.srgb).toBe(false); // it holds directions
    expect(metal).toMatchObject({ metalness: 1, gloss: 0.75, bumpiness: 0.5, depthWrite: true });
    expect(metal?.blendType).toBe(BLEND_NONE);
    expect(glass).toMatchObject({ opacity: 0.5, blendType: BLEND_NORMAL, depthWrite: false });
    expect(render(robot, 'Lamp').meshInstances.length).toBe(1);
    // The engine's own parts of the files are not left behind as assets.
    expect(app.assets.filter((asset) => asset.name.includes('/render/'))).toEqual([]);
  });

  it('deforms skinned meshes with the bones of each copy', async () => {
    const copies = [await addPrefab(app, prefab()), await addPrefab(app, prefab())];
    for (const robot of copies) {
      const { skinInstance } = render(robot, 'Body').meshInstances[0]!;
      const { bones } = skinInstance as unknown as { bones: Entity[] };
      expect(bones.map((bone) => bone.name)).toEqual(['Hip', 'Leg']);
      expect(bones[1]).toBe(robot.findByName('Leg'));
    }
  });

  it('finds the bones without a root bone, and uses own bounds', async () => {
    const data = prefab() as { objects: { components: Record<string, unknown>[] }[] };
    const body = data.objects[4]!.components[1]!;
    delete body['rootBone'];
    body['bounds'] = { center: [0, 1, 0], halfExtents: [2, 3, 4] };
    const robot = await addPrefab(app, data);
    const component = render(robot, 'Body');
    expect(component.rootBone?.name).toBe('Armature'); // the closest object they are all in
    expect(component.customAabb?.halfExtents.y).toBe(3);
  });

  it('plays a clip from the start, or when a script says so', async () => {
    const robot = await addPrefab(app, prefab());
    const leg = robot.findByName('Leg') as Entity;
    app.systems.fire('animationUpdate', 0.25);
    app.systems.fire('animationUpdate', 0.1);
    expect(robot.anim?.baseLayer?.activeState).toBe('Idle');
    expect(leg.getLocalPosition().y).toBeGreaterThan(0.2);

    const clip = 'models/Walk.anim.glb';
    const waiting = await addScene(app, scene({ type: 'anim', clip, autoplay: false, speed: 2 }));
    const { anim } = waiting.findByName('Thing') as Entity;
    expect(anim).toMatchObject({ playing: false, speed: 2 });
    expect(anim?.baseLayer?.states).toContain('Walk');
  });

  it('is posed at a time of a clip in the preview of the editor', async () => {
    const data = prefab() as { objects: { components: { type: string }[] }[] };
    for (const object of data.objects) {
      object.components = object.components.filter(({ type }) => type !== 'anim');
    }
    const robot = await addPrefab(app, data);
    render(robot, 'Body').rootBone = null;
    const { resource } = await projectAssets(app).load('models/Walk.anim.glb');
    const track = resource as AnimTrack;
    const pose = posesOf(robot, track);
    expect(render(robot, 'Body').rootBone?.name).toBe('Armature');
    const positions = (): number[] =>
      ['Hip', 'Leg'].map((name) => (robot.findByName(name) as Entity).getLocalPosition().y);
    pose(track.duration);
    const end = positions();
    pose(0);
    const start = positions();
    expect(end).not.toEqual(start);
    pose(track.duration);
    expect(positions()).toEqual(end); // also after going back
  });

  it('lets a graph decide which clip plays', async () => {
    const graph: AnimGraph = {
      parameters: { moving: { type: 'boolean', value: false } },
      start: 'Idle',
      states: [
        { name: 'Idle', clip: 'models/Idle.anim.glb', speed: 1, loop: true, position: [0, 0] },
        { name: 'Walk', clip: 'models/Walk.anim.glb', speed: 2, loop: true, position: [0, 0] },
        { name: 'Rest', clip: null, speed: 1, loop: true, position: [0, 0] },
      ],
      transitions: [
        {
          from: 'Idle',
          to: 'Walk',
          duration: 0.1,
          exitTime: null,
          conditions: [{ parameter: 'moving', is: '==', value: true }],
        },
        {
          from: 'Any',
          to: 'Idle',
          duration: 0,
          exitTime: null,
          conditions: [{ parameter: 'moving', is: '==', value: false }],
        },
      ],
      anyPosition: [0, 0],
      layers: [],
    };
    files.set('Robot.animgraph.json', animGraphToJson(graph));
    const root = await addScene(app, scene({ type: 'anim', graph: 'Robot.animgraph.json' }));
    const anim = (root.findByName('Thing') as Entity).anim!;
    const step = (): string => {
      for (let i = 0; i < 4; i++) app.systems.fire('animationUpdate', 0.05);
      return anim.baseLayer!.activeState;
    };
    expect(step()).toBe('Idle');
    anim.setBoolean('moving', true);
    expect(step()).toBe('Walk');
    anim.setBoolean('moving', false);
    expect(step()).toBe('Idle');
  });

  describe('with a graph that plays several clips at once', () => {
    const state = { clip: null, speed: 1, loop: true, position: [0, 0] as [number, number] };
    const walk: AnimGraph = {
      ...EMPTY_ANIM_GRAPH,
      start: 'Walk',
      states: [{ ...state, name: 'Walk', clip: 'both/Stride.anim.glb' }],
    };

    /** The robot with a graph, and a clip that moves its hip and leg by 1 in 0.5 s. */
    async function robotWith(graph: AnimGraph): Promise<Entity> {
      const glb = robotGlb((json) => {
        const [first] = json.animations!;
        const { sampler, target } = first!.channels[0]!;
        const channels = [1, 2].map((node) => ({ sampler, target: { ...target, node } }));
        json.animations = [{ ...first!, name: 'Stride', channels }];
      });
      const model = await readModel(glb, () => Promise.reject(new Error('no files')));
      const split = splitModel(model, { name: 'Both', folder: 'both', createId: () => 'id' });
      for (const file of split.files) files.set(file.path, file.contents);
      files.set('Robot.animgraph.json', animGraphToJson(graph));
      const data = prefab() as { objects: { components: { type: string }[] }[] };
      for (const { components } of data.objects) {
        const anim = components.find(({ type }) => type === 'anim');
        if (anim) Object.assign(anim, { graph: 'Robot.animgraph.json' });
      }
      return addPrefab(app, data);
    }

    const play = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds / 0.05); i++) {
        app.systems.fire('animationUpdate', 0.05);
      }
    };
    const height = (robot: Entity, name: string): number =>
      (robot.findByName(name) as Entity).getLocalPosition().y;

    it('runs and shoots at the same time, and so does a copy', async () => {
      const go = (from: string, to: string, value: boolean): AnimTransition => ({
        ...{ from, to, duration: 0.1, exitTime: null },
        conditions: [{ parameter: 'shooting', is: '==', value }],
      });
      const arms: AnimLayer = {
        ...{ name: 'Arms', weight: 1, mode: 'override', mask: ['Leg'], anyPosition: [0, 0] },
        start: 'Rest',
        states: [
          { ...state, name: 'Rest' },
          { ...state, name: 'Shoot', clip: 'both/Stride.anim.glb', speed: 0 },
        ],
        transitions: [go('Rest', 'Shoot', true), go('Shoot', 'Rest', false)],
      };
      const parameters = { shooting: { type: 'boolean', value: false } } as const;
      const original = await robotWith({ ...walk, parameters, layers: [arms] });
      const copy = original.clone();
      app.root.addChild(copy);
      for (const robot of [original, copy]) {
        const step = (seconds: number): number[] => {
          play(seconds);
          return ['Hip', 'Leg'].map((name) => height(robot, name));
        };
        let [hip, leg] = step(0.2);
        expect(hip).toBeGreaterThan(0);
        expect(leg).toBeCloseTo(hip!);
        robot.anim!.setBoolean('shooting', true);
        [hip, leg] = step(0.2);
        expect(hip).toBeGreaterThan(0.05);
        expect(leg).toBeCloseTo(0); // it is held where the clip begins
        robot.anim!.setBoolean('shooting', false);
        step(0.2);
        [hip, leg] = step(0.05);
        expect(leg).toBeCloseTo(hip!);
      }
    });

    it('adds layers to the ones below, by their weight', async () => {
      const lean: AnimLayer = {
        ...{ name: 'Lean', weight: 0.5, mode: 'additive', mask: ['Armature/Hip/Leg'] },
        ...{ ...walk, name: 'Lean' },
      };
      const robot = await robotWith({ ...walk, layers: [lean] });
      play(0.2);
      const hip = height(robot, 'Hip');
      expect(height(robot, 'Leg')).toBeCloseTo(hip * 1.5);
    });

    it('tells scripts about the events in its clips, once each', async () => {
      const at = (time: number, name: string) => ({ time, name });
      const clips = {
        'both/Stride.anim.glb': [at(0, 'left'), at(0.25, 'right'), at(0.5, 'end')],
        'models/Idle.anim.glb': [at(0.25, 'right')],
      };
      files.set('anim-events.json', JSON.stringify({ clips }));
      const parameters = { speed: { type: 'number', value: 1 } } as const;
      const blend: BlendTree = {
        ...{ x: 'speed', y: null },
        clips: [
          { clip: 'models/Idle.anim.glb', x: 0, y: 0, speed: 1 },
          { clip: 'both/Stride.anim.glb', x: 2, y: 0, speed: 1 },
        ],
      };
      const stride = { ...state, clip: 'both/Stride.anim.glb' };
      const once: AnimLayer = {
        ...{ name: 'Once', weight: 1, mode: 'override', mask: [], start: 'Strike' },
        ...{ anyPosition: [0, 0], transitions: [] },
        states: [{ ...stride, name: 'Strike', loop: false }],
      };
      const robot = await robotWith({
        ...{ ...walk, parameters, states: [{ ...state, name: 'Walk', blend }] },
        layers: [once, { ...once, name: 'Off', weight: 0 }],
      });
      const heard: string[] = [];
      for (const name of ['left', 'right', 'end']) {
        robot.anim!.on(name, (event: EaselAnimEvent) => {
          heard.push(`${event.layer} ${event.state} ${event.name} ${event.time}`);
        });
      }
      play(0.6);
      // Both clips of the tree have the same weight, and only one of them counts.
      expect(heard.filter((text) => text.startsWith('Base'))).toEqual(['Base Walk right 0.25']);
      const strike = ['left 0', 'right 0.25', 'end 0.5'].map((text) => `Once Strike ${text}`);
      expect(heard.filter((text) => text.startsWith('Once'))).toEqual(strike);

      heard.length = 0;
      robot.anim!.setFloat('speed', 5);
      play(1); // two rounds
      const count = (name: string): number => heard.filter((text) => text.includes(name)).length;
      expect(heard).toHaveLength(6);
      expect(['left', 'right', 'end'].map(count)).toEqual([2, 2, 2]);

      robot.anim!.once('left', () => robot.destroy());
      expect(() => play(1)).not.toThrow();
    });

    it('tells about the end of a clip that a transition cuts off', async () => {
      const clips = { 'both/Stride.anim.glb': [{ time: 0.5, name: 'end' }] };
      files.set('anim-events.json', JSON.stringify({ clips }));
      const transition = { from: 'Walk', to: 'Rest', duration: 0, exitTime: 1, conditions: [] };
      const robot = await robotWith({
        ...walk,
        states: [
          { ...walk.states[0]!, loop: false },
          { ...state, name: 'Rest' },
        ],
        transitions: [transition],
      });
      const ended = vi.fn();
      robot.anim!.on('end', ended);
      play(1);
      expect(robot.anim!.baseLayer!.activeState).toBe('Rest');
      expect(ended).toHaveBeenCalledTimes(1);
    });

    it('mixes the clips of a blend tree by its parameters', async () => {
      const clip = { clip: 'both/Stride.anim.glb', y: 0, speed: 1 };
      const blend: BlendTree = {
        ...{ x: 'speed', y: null },
        clips: [
          { ...clip, clip: 'models/Idle.anim.glb', x: 0 }, // moves only the leg
          { ...clip, x: 2 },
          { ...clip, x: 4, speed: 2 },
        ],
      };
      const robot = await robotWith({
        ...{ ...walk, parameters: { speed: { type: 'number', value: 0 } } },
        states: [{ ...state, name: 'Walk', blend }],
      });
      play(0.1);
      const start = height(robot, 'Leg');
      expect(start).toBeCloseTo(0.2, 1);
      robot.anim!.setFloat('speed', 4);
      play(0.1);
      // Twice as fast as before, from where it was.
      const fast = height(robot, 'Leg') - start;
      expect(fast).toBeCloseTo(0.4);
      expect(height(robot, 'Hip')).toBeCloseTo(height(robot, 'Leg'));
      robot.anim!.setFloat('speed', 100);
      play(0.05);
      expect(height(robot, 'Leg')).toBeCloseTo(start + fast * 1.5);
    });
  });

  it('runs without the files that are missing, and says which ones', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    files.delete('models/Glass.material.json');
    files.delete('models/Lamp.mesh.glb');
    files.delete('models/skin.png');
    const robot = await addPrefab(app, prefab());
    expect(render(robot, 'Body').meshInstances[1]?.material).toBeTruthy();
    expect((robot.findByName('Lamp') as Entity).render).toBeUndefined();
    const messages = error.mock.calls.map(([message]) => String(message));
    for (const file of ['Glass.material.json', 'Lamp.mesh.glb', 'skin.png']) {
      expect(messages).toContainEqual(expect.stringContaining(`Could not load models/${file}`));
    }
  });

  it('gives built-in shapes a material, which scripts can also load', async () => {
    const unlit = { color: [1, 0, 0] as [number, number, number], unlit: true, twoSided: true };
    files.set('Red 1.material.json', materialToJson(unlit));
    const cube = { type: 'mesh-renderer', mesh: 'builtin:cube' };
    const root = await addScene(app, scene({ ...cube, materials: ['Red 1.material.json'] }));
    const material = render(root, 'Thing').meshInstances[0]?.material as StandardMaterial;
    expect(material.emissive.r).toBe(1);
    expect(material).toMatchObject({ useLighting: false, twoSidedLighting: true });
    expect(app.assets.find('Red 1.material.json')?.resource).toBe(material);
  });
});
