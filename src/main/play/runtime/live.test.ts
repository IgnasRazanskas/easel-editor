// @vitest-environment jsdom
import {
  Application,
  Asset,
  createScript,
  Entity,
  LAYERID_UI,
  NullGraphicsDevice,
  Script,
  StandardMaterial,
  Vec3,
  type AppBase,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EaselComponent, EaselObject } from '../../projects/template/src/easel/types';

interface TestScene {
  name: string;
  objects: EaselObject[];
  scripts?: object;
  settings?: object;
}
interface LiveScene {
  update(scene: TestScene): Promise<void>;
}
interface Runtime {
  LiveScene: new (app: AppBase, root: Entity, scene: TestScene) => LiveScene;
}
interface Loader {
  addScene(app: AppBase, scene: object): Promise<Entity>;
}

// Plain JavaScript without types, as Vite serves it to play windows.
const [runtime] = Object.values(import.meta.glob<Runtime>('./live.js', { eager: true }));
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

let app: AppBase;
let root: Entity;
let live: LiveScene;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  app = createApp();
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

function createApp(): AppBase {
  const canvas = document.createElement('canvas');
  return new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
}

function object(id: string, ...components: object[]): EaselObject {
  return { id, name: id, parent: null, components: components as EaselComponent[] };
}

function child(parent: string, id: string, ...components: object[]): EaselObject {
  return { ...object(id, ...components), parent };
}

const at = (x: number, y = 0, z = 0): object => ({ type: 'transform', position: [x, y, z] });

function scene(objects: EaselObject[], rest: object = {}): TestScene {
  return { name: 'Main', objects, settings: { gravity: [0, 0, 0] }, ...rest };
}

async function start(first: TestScene): Promise<void> {
  root = await loader!.addScene(app, first);
  live = new runtime!.LiveScene(app, root, first);
}

const find = (id: string): Entity => app.getEntityFromIndex(id);

const tick = (steps = 1): void => {
  for (let i = 0; i < steps; i++) app.update(1 / 60);
};

it('changes what was edited and leaves the rest as the game made it', async () => {
  const light = { type: 'light', lightType: 'point', intensity: 1, range: 5 };
  await start(scene([{ ...object('a', at(1), light), tags: ['old', 'kept'] }, object('b', at(2))]));
  const [a, b] = [find('a'), find('b')];
  a.setLocalEulerAngles(0, 90, 0);
  a.light!.range = 7;
  a.tags.add('mine');
  b.setLocalPosition(9, 9, 9);

  const edited = { ...object('a', at(4), { ...light, intensity: 3 }), name: 'Lamp' };
  await live.update(scene([{ ...edited, tags: ['kept', 'new'] }, object('b', at(2))]));
  expect(find('a')).toBe(a);
  expect(a.name).toBe('Lamp');
  expect(a.tags.list().sort()).toEqual(['kept', 'mine', 'new']);
  expect(a.getLocalPosition().x).toBe(4);
  expect(a.getLocalEulerAngles().y).toBeCloseTo(90);
  expect(a.light).toMatchObject({ intensity: 3, range: 7 });
  expect(b.getLocalPosition().x).toBe(9);
});

it('gives cameras the effects of their profile, and follows a change of it', async () => {
  for (const [name, effect] of Object.entries({ A: 'bloom', B: 'vignette' })) {
    const path = `${name}.postprocessing.json`;
    const asset = new Asset(path, 'json', { url: `/${path}` });
    asset.resource = { [effect]: { enabled: true } };
    asset.loaded = true;
    app.assets.add(asset);
  }
  const camera = (postProcessing: string | null): EaselObject =>
    object('a', { type: 'camera', postProcessing });
  const shown = (): string[] =>
    Object.entries(find('a').camera!.postProcessing.settings).flatMap(([name, { enabled }]) =>
      enabled ? [name] : [],
    );
  await start(scene([camera('A.postprocessing.json')]));
  expect(shown()).toEqual(['bloom']);
  await live.update(scene([camera('B.postprocessing.json')]));
  expect(shown()).toEqual(['vignette']);
  await live.update(scene([camera(null)]));
  expect(shown()).toEqual([]);
  await live.update(
    scene([camera(null), object('b', { type: 'camera', postProcessing: 'A.postprocessing.json' })]),
  );
  expect(find('b').camera!.postProcessing.settings.bloom.enabled).toBe(true);
});

it('adds, moves, switches and removes components and objects', async () => {
  const cube = { type: 'mesh-renderer', mesh: 'builtin:cube' };
  await start(scene([object('a', cube), object('b'), child('b', 'c'), object('d')]));
  const c = find('c');
  await live.update(
    scene([
      object('a', { ...cube, castShadows: false }, { type: 'camera', fov: 50 }),
      child('a', 'c'),
      child('c', 'e', at(1), cube),
      { ...object('d'), enabled: false },
    ]),
  );
  expect(find('a').render!.castShadows).toBe(false);
  expect(find('a').camera!.fov).toBe(50);
  expect(find('b')).toBeUndefined();
  expect(find('c')).toBe(c);
  expect(c.parent).toBe(find('a'));
  expect(find('e').parent).toBe(c);
  expect(find('e').enabled).toBe(true);
  expect(find('e').render).toBeDefined();
  expect(find('d').enabled).toBe(false);
  // What was used to build the new objects is gone.
  expect(app.root.children).toEqual([root]);

  await live.update(scene([object('a'), child('a', 'c')]));
  expect(find('a').render).toBeUndefined();
  expect(find('a').camera).toBeUndefined();
  expect(find('e')).toBeUndefined();
});

it('changes meshes in place, with the materials that scripts gave them', async () => {
  const cube = { type: 'mesh-renderer', mesh: 'builtin:cube' };
  await start(scene([object('a', cube)]));
  const { render } = find('a');
  const own = new StandardMaterial();
  render!.meshInstances[0]!.material = own;
  await live.update(scene([object('a', { ...cube, castShadows: false, layers: ['UI'] })]));
  expect(find('a').render).toBe(render);
  expect(render).toMatchObject({ castShadows: false, layers: [LAYERID_UI] });
  expect(render!.meshInstances[0]!.material).toBe(own);
  await live.update(scene([object('a', { ...cube, mesh: 'builtin:sphere' })]));
  expect(find('a').render).toMatchObject({ type: 'sphere', castShadows: true });
});

it('keeps the order of children, around those of the game', async () => {
  await start(scene([object('a'), object('b'), object('c')]));
  root.insertChild(new Entity('game', app), 1);
  await live.update(scene([object('c'), object('new'), object('a'), object('b')]));
  expect(root.children.map(({ name }) => name).filter((name) => name !== 'game')).toEqual([
    'c',
    'new',
    'a',
    'b',
  ]);
  expect(root.children[1]!.name).toBe('game');
});

it('ignores objects that the game destroyed, and scenes that it left', async () => {
  await start(scene([object('coin'), object('a')]));
  find('coin').destroy();
  await live.update(scene([object('coin', at(3)), child('coin', 'shine'), object('a', at(1))]));
  expect(find('coin')).toBeUndefined();
  expect(find('shine')).toBeUndefined();
  expect(find('a').getLocalPosition().x).toBe(1);

  root.destroy();
  await live.update(scene([object('b')]));
  expect(find('b')).toBeUndefined();
});

it('changes attributes of scripts, tells them, and starts new scripts when all is there', async () => {
  const events: unknown[] = [];
  const found: unknown[] = [];
  class Mover extends Script {
    static override scriptName = 'mover';
    speed = 1;
    direction = new Vec3();
    target: Entity | null = null;
    count = 0;
    initialize(): void {
      this.count = 5;
      found.push(this.app.root.findByName('friend') !== null);
      this.on('attr:speed', (value, old) => events.push([value, old]));
      this.on('attr', (name) => events.push(name));
    }
  }
  app.scripts.add(Mover);
  const Old = createScript('old', app)!;
  Old.attributes.add('size', { type: 'vec3' });
  const resized = vi.fn();
  (Old.prototype as unknown as { initialize: () => void }).initialize = function (this: Script) {
    this.on('attr:size', resized);
  };
  const scripts = {
    mover: {
      attributes: {
        speed: { type: 'number', default: 1 },
        direction: { type: 'vec3' },
        target: { type: 'entity' },
      },
    },
    old: { attributes: { size: { type: 'vec3' } } },
  };
  const mover = (attributes: object, enabled = true): object => ({
    type: 'script:mover',
    enabled,
    attributes,
  });
  const old = (size: number): object => ({
    type: 'script:old',
    attributes: { size: [size, size, size] },
  });
  const values = { speed: 2, direction: [0, 1, 0], target: 'b' };
  await start(scene([object('a', mover(values), old(1)), object('b')], { scripts }));
  const script = find('a').script!.get('mover') as Mover;
  expect(script.speed).toBe(2);
  expect(script.target).toBe(find('b'));

  const next = { ...values, speed: 6, direction: [1, 0, 0] };
  await live.update(scene([object('a', old(4), mover(next)), object('b')], { scripts }));
  expect(find('a').script!.get('mover')).toBe(script);
  expect(script).toMatchObject({ speed: 6, count: 5 });
  expect(script.direction).toEqual(new Vec3(1, 0, 0));
  expect(events).toEqual(['speed', [6, 2], 'direction']);
  expect(resized).toHaveBeenCalledOnce();
  expect((find('a').script!.get('old') as unknown as { size: Vec3 }).size.x).toBe(4);
  expect(find('a').script!.scripts.indexOf(script)).toBe(1);

  // Gone and back, as after Delete and Undo. The script gets the new object.
  await live.update(scene([object('a', old(4), mover(next))], { scripts }));
  await live.update(scene([object('a', old(4), mover(next)), object('b')], { scripts }));
  expect(find('b')).toBeDefined();
  expect(script.target).toBe(find('b'));

  found.length = 0;
  const added = [object('new', mover(values)), object('friend')];
  await live.update(scene([object('a', old(4), mover(next, false)), ...added], { scripts }));
  expect(found).toEqual([true]);
  expect(find('new').script!.get('mover')).toMatchObject({ speed: 2, count: 5 });
  expect(script.enabled).toBe(false);
  await live.update(scene([object('a', old(4)), ...added], { scripts }));
  expect(find('a').script!.has('mover')).toBe(false);
});

it('puts UI elements where a new game would have them, and keeps their listeners', async () => {
  const ui = (panel: object, label: object, group: object, x: number): EaselObject[] => [
    object('screen', { type: 'screen', resolution: [x, 200] }),
    child('screen', 'panel', at(x, 5), { type: 'element', kind: 'group', ...panel }),
    child(
      'panel',
      'row',
      { type: 'element', kind: 'image', width: 90, height: 30 },
      { type: 'layout-group', ...group },
      { type: 'button', hoverTint: [1, 0, 0, 1] },
    ),
    child('row', 'icon', { type: 'element', kind: 'image', width: 10, height: 10 }),
    child('row', 'other', { type: 'element', kind: 'image', width: x / 10, height: 10 }),
    child('panel', 'label', at(3, 4), { type: 'element', kind: 'text', ...label }),
  ];
  const before = ui({ width: 50 }, { text: 'Hi' }, {}, 300);
  const after = ui(
    { anchor: [0, 0.5, 1, 0.5], pivot: [0, 1], margin: [10, 0, 20, 0], height: 60 },
    {
      ...{ text: 'Bye', color: [1, 0, 0, 0.5], fontSize: 40, anchor: [0, 0, 1, 1] },
      ...{ alignment: [1, 0], outlineColor: [0, 0, 1, 0.5], outlineThickness: 1 },
      ...{ shadowOffset: [0.5, -1], shadowSoftness: 0.4, letterSpacing: 0.1 },
    },
    { spacing: [7, 0], padding: [2, 2, 2, 2] },
    400,
  );
  await start(scene(before));
  const element = find('row').element!;
  const clicked = vi.fn();
  element.on('click', clicked);
  tick();
  await live.update(scene(after));
  tick();
  element.fire('click');
  expect(find('row').element).toBe(element);
  expect(clicked).toHaveBeenCalledOnce();
  expect(element.useInput).toBe(true);
  expect(find('label').element).toMatchObject({ text: 'Bye', fontSize: 40, opacity: 0.5 });
  expect(find('label').element!.color.g).toBe(0);
  expect(find('label').element!.outlineColor).toMatchObject({ r: 0, b: 1, a: 0.5 });
  expect(find('label').element!.shadowOffset).toMatchObject({ x: 0.5, y: -1 });
  expect(find('label').element!.shadowSoftness).toBe(0.4);
  expect(find('label').element!.letterSpacing).toBe(0.1);

  const other = createApp();
  await loader!.addScene(other, scene(after));
  other.update(1 / 60);
  for (const { id } of after) {
    const [mine, fresh] = [find(id), other.getEntityFromIndex(id)];
    const place = (entity: Entity): object => ({
      id,
      position: entity.getPosition().toArray(),
      size: [entity.element?.calculatedWidth, entity.element?.calculatedHeight],
      margin: entity.element?.margin.toArray(),
    });
    expect(place(mine)).toEqual(place(fresh));
  }
  other.destroy();

  // Another kind needs another element, which is still the target of the button.
  const image = after.map((it) =>
    it.id === 'label' ? child('panel', 'label', { type: 'element', kind: 'image' }) : it,
  );
  await live.update(scene(image));
  expect(find('label').element!.type).toBe('image');

  const round = { cornerRadius: [5, 5, 5, 5], borderWidth: 1, borderColor: [1, 1, 1, 1] };
  await live.update(scene(ui({ kind: 'image', ...round }, { gradient: 'vertical' }, {}, 300)));
  expect(find('panel').element).toMatchObject({ cornerRadius: [5, 5, 5, 5], borderWidth: 1 });
  expect(find('label').element!.gradient).toBe('vertical');
  await live.update(scene(ui({ kind: 'image', color: [1, 1, 1, 0.5] }, {}, {}, 300)));
  expect(find('panel').element).toMatchObject({ cornerRadius: [0, 0, 0, 0], borderWidth: 0 });

  const small = { autoSize: true, minFontSize: 10, maxLines: 2, wrapLines: true, fontSize: 60 };
  await live.update(scene(ui({}, { text: 'Hi', ...small }, {}, 300)));
  const fitted = { autoFitWidth: true, autoFitHeight: true, minFontSize: 10, maxFontSize: 60 };
  expect(find('label').element).toMatchObject({ ...fitted, maxLines: 2 });
  await live.update(scene(ui({}, { text: 'Hi', fontSize: 30 }, {}, 300)));
  const plain = { autoFitWidth: false, autoFitHeight: false, fontSize: 30, maxLines: -1 };
  expect(find('label').element).toMatchObject(plain);
});

it('moves UI between the world and the window as a new game would have it', async () => {
  const world = { type: 'screen', resolution: [300, 200] };
  const overlay = { type: 'screen', space: 'overlay', resolution: [100, 50], scaleBlend: 1 };
  const ui = (screen: object): TestScene =>
    scene([
      object('screen', screen),
      child('screen', 'bar', { type: 'element', anchor: [0, 0, 1, 0], margin: [5, 0, 5, 0] }),
      child('bar', 'icon', at(2, 3), { type: 'element', width: 10, height: 10 }),
    ]);
  const look = (game: AppBase): object => {
    game.fire('prerender');
    game.root.syncHierarchy();
    const [screen, ...elements] = ['screen', 'bar', 'icon'].map((id) =>
      game.getEntityFromIndex(id),
    );
    const { screenSpace, scale, cull, resolution } = screen!.screen!;
    return {
      screen: { screenSpace, scale, cull, resolution: resolution.toArray() },
      elements: elements.map((entity) => ({
        size: [entity.element!.calculatedWidth, entity.element!.calculatedHeight],
        layer: game.scene.layers.getLayerById(entity.element!.layers[0]!)!.name,
        place: entity.getPosition().toArray(),
      })),
    };
  };
  await start(ui(world));
  const { screen } = find('screen');
  for (const [next, layer] of [
    [overlay, 'Overlay UI'],
    [{ ...overlay, resolution: [80, 60], scaleBlend: 0.5 }, 'Overlay UI'],
    [world, 'UI'],
  ] as const) {
    await live.update(ui(next));
    const other = createApp();
    await loader!.addScene(other, ui(next));
    expect(look(app)).toEqual(look(other));
    expect(look(app)).toMatchObject({ elements: [{ layer }, { layer }] });
    other.destroy();
  }
  expect(find('screen').screen).toBe(screen);
});

it('moves platforms and bodies, and only rebuilds what has another shape', async () => {
  const box = { type: 'collider' };
  const falling = { type: 'rigidbody' };
  const objects = (floor: object, size: object, mass = 1): EaselObject[] => [
    object('floor', floor, { ...box, size: [10, 1, 10] }),
    object('crate', { type: 'transform', position: [0, 5, 0] }, box, { ...falling, mass }),
    object('ball', at(20, 0, 0), { type: 'collider', shape: 'sphere', ...size }, falling),
  ];
  const settings = { gravity: [0, -10, 0] };
  await start(scene(objects(at(0), { radius: 1 }), { settings }));
  tick(15);
  const { body } = find('crate').physics!;
  const [floor, ball] = [find('floor').physics!.body, find('ball').physics!.body];
  const speed = body.linvel().y;
  const height = body.translation().y;
  expect(speed).toBeLessThan(-1);

  await live.update(scene(objects(at(0, 1), { radius: 2 }), { settings }));
  expect(find('floor').physics!.body).toBe(floor);
  expect(floor.translation().y).toBe(1);
  expect(find('crate').physics!.body).toBe(body);
  expect(body.linvel().y).toBe(speed);
  expect(body.translation().y).toBe(height);
  const bigger = find('ball').physics!;
  expect(bigger.body).not.toBe(ball);
  expect(bigger.collider!.radius()).toBe(2);
  expect(bigger.body.linvel().y).toBeCloseTo(speed);
  expect(app.physics.world.bodies.len()).toBe(3);
  tick(120);
  expect(find('crate').getPosition().y).toBeCloseTo(2, 1);

  // It slept on the floor that is taken away.
  tick(240);
  const [, crate, last] = objects(at(0, 1), { radius: 2 });
  await live.update(scene([crate!, last!], { settings }));
  tick(30);
  expect(find('crate').getPosition().y).toBeLessThan(1);

  // Moving a body puts it there, at rest.
  const lifted = object('crate', at(0, 8), box, falling);
  await live.update(scene([lifted, last!], { settings: { gravity: [0, 0, 0] } }));
  tick(10);
  expect(find('crate').getPosition().y).toBeCloseTo(8);
});

it('puts all of the transform of a moved body and those below it back to the scene', async () => {
  const body = [{ type: 'collider' }, { type: 'rigidbody', gravityScale: 0 }];
  const objects = (x: number): EaselObject[] => [
    object('parent', at(x), ...body),
    child('parent', 'child', at(0, 5), ...body),
    object('other', at(20), ...body),
  ];
  await start(scene(objects(0)));
  // As physics or scripts would.
  for (const id of ['parent', 'child', 'other']) {
    const entity = find(id);
    entity.setLocalEulerAngles(0, 0, 45);
    entity.setLocalScale(2, 2, 2);
    entity.physics!.body.setTranslation({ x: 7, y: 7, z: 7 }, true);
    entity.physics!.body.setRotation(entity.getRotation(), true);
  }

  await live.update(scene(objects(1)));
  for (const [id, y] of [
    ['parent', 0],
    ['child', 5],
  ] as const) {
    const entity = find(id);
    expect(entity.getLocalEulerAngles().z).toBeCloseTo(0);
    expect(entity.getLocalScale().x).toBe(1);
    expect(entity.physics!.body.translation().x).toBeCloseTo(1);
    expect(entity.physics!.body.translation().y).toBeCloseTo(y);
    expect(entity.physics!.body.rotation().z).toBeCloseTo(0);
  }
  expect(find('other').getLocalScale().x).toBe(2);
  expect(find('other').physics!.body.translation().x).toBe(7);
});

it('scales the bodies of children and makes their joints again', async () => {
  const body = [{ type: 'collider' }, { type: 'rigidbody', gravityScale: 0 }];
  const objects = (scale: number, jointType = 'ball'): EaselObject[] => [
    object('parent', { type: 'transform', scale: [scale, scale, scale] }),
    child('parent', 'a', at(1), ...body, { type: 'joint', connectedBody: 'b', jointType }),
    object('b', at(5), ...body),
  ];
  await start(scene(objects(1)));
  const first = find('a').physics!.joint;
  expect(first).not.toBeNull();
  await live.update(scene(objects(2)));
  const entry = find('a').physics!;
  expect(entry.body.translation().x).toBe(2);
  expect(entry.collider!.halfExtents()?.x).toBe(1);
  expect(entry.joint).not.toBeNull();
  expect(app.physics.world.impulseJoints.len()).toBe(1);

  await live.update(scene(objects(2, 'hinge')));
  expect(find('a').physics!.body).toBe(entry.body);
  expect(find('a').physics!.joint!.type()).toBe(app.physics.rapier.JointType.Revolute);
  expect(app.physics.world.impulseJoints.len()).toBe(1);

  // An object that was deleted and is back is connected again.
  await live.update(scene(objects(2, 'hinge').slice(0, 2)));
  expect(app.physics.world.impulseJoints.len()).toBe(0);
  await live.update(scene(objects(2, 'hinge')));
  expect(find('a').physics!.joint).not.toBeNull();
});

it('applies the scene settings that changed', async () => {
  const objects = [object('a', { type: 'camera' })];
  await start(scene(objects));
  app.scene.exposure = 5; // by the game
  await live.update(scene(objects, { settings: { gravity: [0, -2, 0] } }));
  expect(app.physics.world.gravity.y).toBe(-2);
  expect(app.scene.exposure).toBe(5);
  const settings = { gravity: [0, -2, 0], ambientLight: [1, 0, 0], exposure: 2 };
  await live.update(scene(objects, { settings }));
  expect(app.scene.ambientLight.r).toBe(1);
  expect(app.scene.exposure).toBe(2);
});
