// @vitest-environment jsdom
import {
  Application,
  Asset,
  Color,
  Curve,
  Entity,
  NullGraphicsDevice,
  Script,
  StandardMaterial,
  Vec2,
  Vec3,
  type AppBase,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveObject, LiveReply, LiveRequest } from '../../../shared/live-game';
import type { EaselComponent, EaselObject } from '../../projects/template/src/easel/types';

interface LiveView {
  answer(request: Partial<LiveRequest>): Promise<LiveReply>;
}
interface Runtime {
  LiveView: new (app: AppBase) => LiveView;
}
interface Loader {
  addScene(app: AppBase, scene: object, path?: string): Promise<Entity>;
  addPrefab(app: AppBase, prefab: object, options?: object): Promise<Entity>;
}
interface Watcher {
  watchStatic(app: AppBase, inEditor: boolean): void;
}
interface Physics {
  bodies: Set<object>;
}

// Plain JavaScript without types, as Vite serves it to the game.
const [runtime] = Object.values(import.meta.glob<Runtime>('./live-view.js', { eager: true }));
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

const [watcher] = Object.values(import.meta.glob<Watcher>('./static-watch.js', { eager: true }));

let app: AppBase;
let view: LiveView;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  view = new runtime!.LiveView(app);
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

function object(id: string, ...components: object[]): EaselObject {
  return { id, name: id, parent: null, components: components as EaselComponent[] };
}

function child(parent: string, id: string, ...components: object[]): EaselObject {
  return { ...object(id, ...components), parent };
}

const at = (x: number, y = 0, z = 0): object => ({ type: 'transform', position: [x, y, z] });
const cube = { type: 'mesh-renderer', mesh: 'builtin:cube' };

const start = (objects: EaselObject[], rest: object = {}): Promise<Entity> =>
  loader!.addScene(app, { name: 'Main', objects, settings: { gravity: [0, 0, 0] }, ...rest });

const find = (id: string): Entity => app.getEntityFromIndex(id);

const component = (reply: LiveReply, id: string, type: string): Record<string, unknown> => {
  const found = reply.objects.find((item) => item.id === id);
  return found!.components.find((item) => item['type'] === type)!;
};

/** Reads one object as it is now. */
const read = (id: string): Promise<LiveReply> => view.answer({ watch: [id], resend: [id] });

it('tells what is in the game once, and then what is different', async () => {
  await start([object('a', at(1)), child('a', 'b'), { ...object('c'), tags: ['x'], static: true }]);
  const first = await view.answer({});
  expect(first.name).toBe('Main');
  expect(first.objects.map(({ id, parent }) => [id, parent])).toEqual([
    ['a', null],
    ['b', 'a'],
    ['c', null],
  ]);
  expect(first.objects[2]).toMatchObject({ tags: ['x'], static: true });
  expect(first.orders).toEqual([
    { parent: 'a', children: ['b'] },
    { parent: null, children: ['a', 'c'] },
  ]);
  const nothing = { objects: [], orders: [], removed: [] };
  expect(await view.answer({})).toMatchObject(nothing);

  // Values are only read of the objects that are wanted.
  find('a').setLocalPosition(5, 0, 0);
  expect(await view.answer({ watch: ['c'] })).toMatchObject(nothing);
  expect(component(await view.answer({ watch: ['a'] }), 'a', 'transform')).toMatchObject({
    position: [5, 0, 0],
  });
  expect(await view.answer({ watch: ['a'] })).toMatchObject(nothing);

  // What is in them is read with them.
  find('b').setLocalPosition(0.1 + 0.2, 0, 0);
  expect(component(await view.answer({ watch: ['a'] }), 'b', 'transform')).toMatchObject({
    position: [0.3, 0, 0],
  });

  find('c').enabled = false;
  find('a').name = 'Boss';
  find('b').tags.add('y');
  const changed = await view.answer({});
  expect(changed.objects).toEqual([
    expect.objectContaining({ id: 'a', name: 'Boss' }),
    expect.objectContaining({ id: 'b', tags: ['y'] }),
    expect.objectContaining({ id: 'c', enabled: false }),
  ]);
  expect(changed.orders).toEqual([]);
});

it('follows objects that scripts create, move and destroy', async () => {
  await start([object('a'), object('b')]);
  await view.answer({});
  const made = new Entity('Bullet', app);
  made.addComponent('render', { type: 'sphere' });
  made.addComponent('light', { type: 'omni', color: new Color(1, 0, 0), intensity: 2 });
  app.root.addChild(made);
  find('b').reparent(find('a'));
  const reply = await view.answer({});
  expect(reply.objects.map(({ id, parent }) => [id, parent])).toEqual([
    ['b', 'a'],
    [made.guid, null],
  ]);
  expect(reply.orders).toEqual([
    { parent: 'a', children: ['b'] },
    { parent: null, children: ['a', made.guid] },
  ]);
  expect(component(reply, made.guid, 'mesh-renderer')).toMatchObject({ mesh: 'builtin:sphere' });
  expect(component(reply, made.guid, 'light')).toMatchObject({
    lightType: 'point',
    color: [1, 0, 0],
    intensity: 2,
    enabled: true,
  });

  made.removeComponent('light');
  find('a').destroy();
  const later = await view.answer({});
  expect(later.objects[0]!.components.map(({ type }) => type)).toEqual([
    'transform',
    'mesh-renderer',
  ]);
  expect(later.removed.sort()).toEqual(['a', 'b']);
});

it('shows prefabs that are added and scenes that take the place of others, once they are complete', async () => {
  const first = await start([object('a')]);
  const prefab = { name: 'Enemy', objects: [object('e', { type: 'camera', fov: 40 })] };
  const enemy = await loader!.addPrefab(app, prefab);
  const reply = await view.answer({});
  expect(reply.objects.map(({ name, parent }) => [name, parent])).toEqual([
    ['a', null],
    ['e', null],
  ]);
  expect(component(reply, enemy.guid, 'camera')).toMatchObject({ fov: 40 });

  first.destroy();
  enemy.destroy();
  const holder = new Entity('Loading', app);
  app.fire('entities:prepare', holder);
  app.root.addChild(holder);
  holder.addChild(new Entity('unfinished', app));
  expect(await view.answer({})).toMatchObject({ objects: [], removed: ['a', enemy.guid] });
  holder.destroy();
  await loader!.addScene(app, { name: 'Next', objects: [object('n')] });
  expect(await view.answer({})).toMatchObject({ name: 'Next', objects: [{ id: 'n' }] });
});

it('reads components as in a file, with what the game changed in them', async () => {
  const light = { type: 'light', lightType: 'spot', outerConeAngle: 30, falloff: 'inverseSquared' };
  const camera = { type: 'camera', clearColor: [0, 0, 0, 1], layers: ['World', 'Missing'] };
  const text = {
    type: 'element',
    kind: 'text',
    text: 'Hi',
    color: [1, 1, 1, 0.5],
    outlineThickness: 0.5,
  };
  const fitted = {
    ...{ type: 'element', kind: 'text', text: 'Hi', fontSize: 80 },
    ...{ letterSpacing: 0.1, autoSize: true, minFontSize: 12, maxLines: 2 },
  };
  const wide = {
    type: 'element',
    anchor: [0, 0.5, 1, 0.5],
    margin: [10, 0, 10, 0],
    height: 20,
    ...{ cornerRadius: [4, 4, 0, 0], borderWidth: 1, borderColor: [1, 0, 0, 0.5] },
  };
  const sound = { type: 'sound', slots: { shot: { audio: 'shot.mp3', volume: 0.5 } } };
  const body = [{ type: 'collider' }, { type: 'rigidbody', gravityScale: 0.5 }];
  const objects = [
    object('light', light),
    object('camera', { type: 'transform', rotation: [0, 270, 0] }, camera),
    object('screen', { type: 'screen' }),
    child('screen', 'text', text, { type: 'button', hoverTint: [1, 0, 0, 1] }),
    child('screen', 'fitted', fitted),
    child('screen', 'wide', wide),
    child('screen', 'group', { type: 'element', kind: 'group' }, { type: 'layout-group' }),
    object('sound', sound),
    object('fire', { type: 'particle-system', rate: 0.5, blend: 'normal' }),
    object('mesh', { ...cube, castShadows: false, batchGroup: 'Props' }),
    object('body', cube, ...body),
    object('ears', { type: 'audio-listener', enabled: false }),
    object('odd', { type: 'mesh-renderer', mesh: 'missing.mesh.glb' }, { type: 'some.package' }),
  ];
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // of the missing files
  vi.spyOn(app.assets, 'load').mockImplementation((asset) => void asset.fire('error', 'missing'));
  await start(objects);
  const ids = objects.map(({ id }) => id);
  const same = await view.answer({ watch: ids });
  for (const source of objects) {
    const { components } = same.objects.find(({ id }) => id === source.id)!;
    const others = source.components.filter(({ type }) => type !== 'transform');
    expect(components.slice(1)).toEqual(others);
  }
  expect(component(same, 'camera', 'transform')).toMatchObject({ rotation: [0, 270, 0] });

  find('light').light!.color = new Color(0, 1, 0);
  find('light').light!.type = 'omni';
  find('camera').camera!.fov = 30;
  find('camera').camera!.enabled = false;
  find('text').element!.text = 'Bye';
  find('text').element!.opacity = 1;
  find('text').element!.outlineColor = new Color(1, 0, 0, 0.5);
  find('text').element!.shadowOffset = new Vec2(0, -1);
  find('text').element!.shadowSoftness = 0.5;
  find('fitted').element!.maxFontSize = 60;
  find('text').button!.fadeDuration = 100;
  find('wide').element!.left = 25;
  find('wide').element!.cornerRadius = 6;
  find('wide').element!.gradient = 'vertical';
  find('group').layoutgroup!.spacing.set(3, 4);
  find('sound').sound!.slot('shot')!.volume = 1;
  find('mesh').render!.castShadows = true;
  find('ears').audiolistener!.enabled = true;
  const now = await view.answer({ watch: ids });
  expect(component(now, 'light', 'light')).toEqual({
    ...light,
    lightType: 'point',
    color: [0, 1, 0],
  });
  expect(component(now, 'camera', 'camera')).toEqual({ ...camera, fov: 30, enabled: false });
  expect(component(now, 'text', 'element')).toEqual({
    ...text,
    text: 'Bye',
    color: [1, 1, 1, 1],
    outlineColor: [1, 0, 0, 0.5],
    shadowOffset: [0, -1],
    shadowSoftness: 0.5,
  });
  expect(component(now, 'fitted', 'element')).toEqual({ ...fitted, fontSize: 60 });
  expect(component(now, 'text', 'button')).toMatchObject({ fadeDuration: 100 });
  expect(component(now, 'wide', 'element')).toEqual({
    ...wide,
    margin: [25, 0, 10, 0],
    cornerRadius: [6, 6, 6, 6],
    gradient: 'vertical',
  });
  expect(component(now, 'group', 'layout-group')).toMatchObject({ spacing: [3, 4] });
  expect(component(now, 'sound', 'sound')).toMatchObject({
    slots: { shot: { audio: 'shot.mp3', volume: 1 } },
  });
  expect(component(now, 'mesh', 'mesh-renderer')).toMatchObject({ castShadows: true });
  expect(component(now, 'ears', 'audio-listener')).toMatchObject({ enabled: true });
});

it('tells what a script changed of UI that covers the window', async () => {
  const hud = { type: 'screen', space: 'overlay', resolution: [1280, 720] };
  await start([object('hud', hud), object('sign', { type: 'screen' })]);
  const same = await view.answer({ watch: ['hud', 'sign'] });
  expect(component(same, 'hud', 'screen')).toEqual(hud); // not the size of the window
  find('hud').screen!.scaleBlend = 1;
  find('hud').screen!.screenSpace = false;
  find('sign').screen!.screenSpace = true;
  const now = await view.answer({ watch: ['hud', 'sign'] });
  expect(component(now, 'hud', 'screen')).toMatchObject({ space: 'world' });
  expect(component(now, 'sign', 'screen')).toMatchObject({ space: 'overlay' });
});

it('names the files of meshes and materials, and tells which ones a script made', async () => {
  const load = (path: string, resource: StandardMaterial): Asset => {
    const asset = new Asset(path, 'material', { url: `/${path}` });
    asset.resource = resource;
    asset.loaded = true;
    app.assets.add(asset);
    return asset;
  };
  load('Red.material.json', new StandardMaterial());
  const blue = load('Blue.material.json', new StandardMaterial());
  await start([object('a', { ...cube, materials: ['Red.material.json'] }), object('b', cube)]);
  await view.answer({});
  const material = async (id: string): Promise<unknown> =>
    component(await read(id), id, 'mesh-renderer')['materials'];
  expect(await material('a')).toEqual(['Red.material.json']);
  find('a').render!.meshInstances[0]!.material = blue.resource as StandardMaterial;
  expect(await material('a')).toEqual(['Blue.material.json']);
  find('a').render!.meshInstances[0]!.material = new StandardMaterial();
  expect(await material('a')).toEqual([]);
  expect(await material('b')).toBeUndefined();

  const own = new Entity('own', app);
  own.addComponent('render', { meshInstances: [] });
  app.root.addChild(own);
  expect(component(await read(own.guid), own.guid, 'mesh-renderer')).toMatchObject({
    mesh: 'script:mesh',
  });
});

class Mover extends Script {
  static override scriptName = 'mover';
  speed = 1;
  target: Entity | null = null;
  way = new Vec3();
  tint = new Color();
  ease = new Curve([0, 0, 1, 1]);
  steps: number[] = [];
  limits = { min: 0, max: 1 };
  secret = 'not an attribute';
}
const schemas = {
  mover: {
    attributes: {
      speed: { type: 'number', default: 1 },
      target: { type: 'entity' },
      way: { type: 'vec3', default: [0, 0, 0] },
      tint: { type: 'rgb', default: [0, 0, 0] },
      ease: { type: 'curve' },
      steps: { type: 'number', array: true },
      limits: {
        type: 'json',
        schema: [
          { name: 'min', type: 'number', default: 0 },
          { name: 'max', type: 'number', default: 1 },
        ],
      },
    },
  },
};

it('shows the attributes of scripts, also of those that other scripts added', async () => {
  app.scripts.add(Mover);
  const mover = { type: 'script:mover', attributes: { speed: 3, target: 'b' } };
  const missing = { type: 'script:gone', enabled: true, attributes: { a: 1 } };
  vi.spyOn(console, 'warn').mockImplementation(() => undefined); // of the missing one
  await start([object('a', mover, missing), object('b')], { scripts: schemas });
  const first = await view.answer({ schemas });
  expect(component(first, 'a', 'script:mover')).toMatchObject({
    enabled: true,
    attributes: { speed: 3, target: 'b' },
  });
  expect(component(first, 'a', 'script:gone')).toEqual(missing);

  const script = (find('a').script as unknown as Record<string, Mover>)['mover']!;
  Object.assign(script, { speed: 4, target: find('a'), steps: [1, 2], secret: 'x' });
  script.way.set(1, 2, 3);
  script.limits.max = 9;
  script.enabled = false;
  expect(component(await read('a'), 'a', 'script:mover')).toEqual({
    type: 'script:mover',
    enabled: false,
    attributes: {
      speed: 4,
      target: 'a',
      way: [1, 2, 3],
      ease: { type: 1, keys: [0, 0, 1, 1] },
      steps: [1, 2],
      limits: { min: 0, max: 9 },
    },
  });

  find('b').addComponent('script');
  find('b').script!.create(Mover);
  expect(component(await read('b'), 'b', 'script:mover')).toMatchObject({ enabled: true });
  find('a').script!.destroy('mover');
  expect(component(await read('a'), 'a', 'script:mover')).toBeUndefined();
});

it('changes only what the user edited, from where the game is now', async () => {
  const light = { type: 'light', lightType: 'point', intensity: 1 };
  await start([object('a', at(1, 2, 3), light, cube), object('b')]);
  const first = await view.answer({});
  const a = find('a');
  const { render } = a;
  const own = new StandardMaterial();
  render!.meshInstances[0]!.material = own;
  a.setLocalPosition(1, 7, 3);
  a.light!.range = 50;
  const reply = await view.answer({
    watch: ['a'],
    edits: {
      changed: [
        {
          id: 'a',
          name: 'Lamp',
          tags: ['t'],
          enabled: false,
          static: true,
          components: {
            transform: { set: { position: [4, null, null] } },
            light: { set: { intensity: 3 } },
            'mesh-renderer': { set: { castShadows: false } },
            camera: { set: { fov: 20 } },
          },
        },
      ],
    },
  });
  expect([...a.getLocalPosition().toArray()]).toEqual([4, 7, 3]);
  expect(a.light).toMatchObject({ intensity: 3, range: 50 });
  expect(a.render).toBe(render);
  expect(render!.meshInstances[0]!.material).toBe(own);
  expect(a.camera!.fov).toBe(20);
  expect(a.enabled).toBe(false);
  expect(reply.objects).toEqual([
    expect.objectContaining({ id: 'a', name: 'Lamp', tags: ['t'], enabled: false, static: true }),
  ]);
  expect(first.objects).toHaveLength(2);

  await view.answer({
    edits: {
      changed: [
        { id: 'a', static: null, components: { camera: null, light: { unset: ['intensity'] } } },
      ],
    },
  });
  expect(a.camera).toBeUndefined();
  expect(a.light!.intensity).toBe(1);
  expect((await read('a')).objects[0]).not.toHaveProperty('static');
});

it('warns when a script moves a static object, but not when the user does', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const draw = (): void => {
    for (let i = 0; i < 31; i++) app.fire('frameend');
  };
  watcher!.watchStatic(app, true);
  await start([
    { ...object('wall', at(1), cube), static: true },
    { ...object('door', at(2), cube), static: true },
  ]);
  draw();
  const position = [5, null, null];
  const changed = [{ id: 'wall', components: { transform: { set: { position } } } }];
  await view.answer({ watch: [], edits: { changed } });
  expect(find('wall').getLocalPosition().x).toBe(5);
  draw();
  expect(warn).not.toHaveBeenCalled();
  find('door').translate(0, 1, 0);
  draw();
  expect(warn.mock.calls).toEqual([[expect.stringContaining('"door" is Static, but it moved.')]]);
});

it('adds, deletes, moves and orders objects, between those of the game', async () => {
  await start([object('a'), object('b'), child('b', 'c'), object('d')]);
  await view.answer({});
  const made = new Entity('made', app);
  find('a').parent!.insertChild(made, 1);
  await view.answer({});
  const added = [object('n', at(2), cube), child('n', 'm', { type: 'collider' })];
  const reply = await view.answer({
    edits: {
      added: added as unknown as LiveObject[],
      removed: ['b', 'c'],
      changed: [{ id: 'd', parent: 'a' }],
      orders: [
        { parent: null, children: ['n', 'a'] },
        { parent: 'a', children: ['d'] },
      ],
    },
  });
  expect(find('n').render!.type).toBe('box');
  expect((app as unknown as { physics: Physics }).physics.bodies.size).toBe(1);
  expect(find('b')).toBeUndefined();
  expect(find('d').parent).toBe(find('a'));
  expect(reply.removed.sort()).toEqual(['b', 'c']);
  expect(reply.objects.map(({ id }) => id)).toEqual(['n', 'm', 'd']);
  expect(reply.orders).toContainEqual({ parent: null, children: ['n', made.guid, 'a'] });
  expect(reply.orders).toContainEqual({ parent: 'a', children: ['d'] });
});

it('changes attributes of running scripts and starts new ones', async () => {
  app.scripts.add(Mover);
  await start([object('a', { type: 'script:mover', attributes: { speed: 3 } }), object('b')], {
    scripts: schemas,
  });
  await view.answer({ schemas });
  const script = (find('a').script as unknown as Record<string, Mover>)['mover']!;
  script.steps = [5];
  const heard = vi.fn();
  script.on('attr:way', heard);
  await view.answer({
    edits: {
      changed: [
        {
          id: 'a',
          components: {
            'script:mover': { attributes: { set: { way: [1, 0, 0] }, unset: ['speed'] } },
          },
        },
        { id: 'b', components: { 'script:mover': { set: { attributes: { speed: 8 } } } } },
      ],
    },
  });
  expect(script.way).toMatchObject({ x: 1 });
  expect(script).toMatchObject({ speed: 1, steps: [5] });
  expect(heard).toHaveBeenCalledTimes(1);
  expect((find('b').script as unknown as Record<string, Mover>)['mover']).toMatchObject({
    speed: 8,
  });
});

it('changes materials without their files, also those that load later', async () => {
  const add = (path: string): Asset => {
    const asset = new Asset(path, 'material', { url: `/${path}` });
    app.assets.add(asset);
    return asset;
  };
  const now = add('Now.material.json');
  now.resource = new StandardMaterial();
  now.loaded = true;
  const later = add('Later.material.json');
  await start([object('a')]);
  const contents = { color: [1, 0, 0] };
  await view.answer({
    edits: {
      assets: [
        { path: 'Now.material.json', contents },
        { path: 'Later.material.json', contents },
      ],
    },
  });
  expect((now.resource as StandardMaterial).diffuse).toMatchObject({ r: 1, g: 0 });
  const material = new StandardMaterial();
  later.resource = material;
  later.fire('load', later);
  await vi.waitFor(() => expect(material.diffuse).toMatchObject({ r: 1, g: 0 }));
});
