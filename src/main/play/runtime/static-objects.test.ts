// @vitest-environment jsdom
import {
  Application,
  BLEND_NORMAL,
  type Entity,
  NullGraphicsDevice,
  StandardMaterial,
  type AppBase,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gameSettings } from '../../../shared/game-settings';
import type { EaselComponent, EaselObject } from '../../projects/template/src/easel/types';

interface TestScene {
  name: string;
  objects: EaselObject[];
}
interface Loader {
  addScene: (app: AppBase, scene: object) => Promise<Entity>;
  addPrefab(app: AppBase, prefab: object, options?: object): Promise<Entity>;
}
interface Runtime {
  startGame(
    app: AppBase,
    game: object,
    message: HTMLElement,
  ): Promise<{ live: { update: (scene: TestScene) => Promise<void> } }>;
}

// Plain JavaScript without types, as Vite serves it to play windows.
const [runtime] = Object.values(import.meta.glob<Runtime>('./play.js', { eager: true }));
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

let app: AppBase;
let live: { update: (scene: TestScene) => Promise<void> };
let warnings: string[];

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  warnings = [];
  vi.spyOn(console, 'warn').mockImplementation((text: string) => void warnings.push(text));
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

const CUBE = { type: 'mesh-renderer', mesh: 'builtin:cube' };
const at = (x: number, y = 0, z = 0): object => ({ type: 'transform', position: [x, y, z] });

function object(id: string, fields: object, ...components: object[]): EaselObject {
  const all = components as EaselComponent[];
  return { id, name: id, parent: null, components: all, ...fields };
}
const wall = (id: string, x: number, fields: object = {}, mesh: object = CUBE): EaselObject =>
  object(id, { static: true, ...fields }, at(x), mesh);
const scene = (...objects: EaselObject[]): TestScene => ({ name: 'Main', objects });

async function start(first: TestScene, more: object = {}): Promise<void> {
  const settings = gameSettings({ batchGroups: [{ name: 'Mine' }] });
  const game = { addScene: loader!.addScene, scene: first, scripts: [], settings, ...more };
  ({ live } = await runtime!.startGame(app, game, document.createElement('div')));
}
const find = (id: string): Entity => app.getEntityFromIndex(id);
const groupOf = (id: string): number => find(id).render!.batchGroupId;
/** How many meshes are drawn in the World layer. */
function drawn(): number {
  app.batcher.updateAll();
  return app.scene.layers.getLayerByName('World')!.meshInstances.length;
}
const frames = (count: number): void => {
  for (let i = 0; i < count; i++) app.fire('frameend');
};

it('draws static meshes that are near each other together, with what is in them', async () => {
  await start(
    scene(
      object('map', { static: true }, at(0)),
      wall('a', 1, { parent: 'map', static: undefined }),
      wall('b', 2, { parent: 'map', static: undefined }),
      wall('door', 3, { parent: 'map', static: false }),
      wall('far', 1000),
      wall('normal', 4, { static: undefined }),
    ),
  );
  expect(groupOf('a')).toBeGreaterThanOrEqual(0);
  expect(groupOf('b')).toBe(groupOf('a'));
  expect(['door', 'far', 'normal'].map(groupOf)).toEqual([-1, -1, -1]);
  expect(drawn()).toBe(4);

  // The others of its group stay, and one that is off is not drawn.
  find('a').enabled = false;
  expect(drawn()).toBe(4);
  find('a').enabled = true;
  find('b').destroy();
  expect(drawn()).toBe(4);
});

it('leaves out what moves by itself, and what has to be drawn by itself', async () => {
  const pair = (id: string, mesh: object, ...components: object[]): EaselObject[] => [
    object(id, { static: true }, at(0), { ...CUBE, ...mesh }, ...components),
    wall(`${id} 2`, 1, { parent: id, static: undefined }, { ...CUBE, ...mesh }),
  ];
  await start(
    scene(
      ...pair('crate', {}, { type: 'collider' }, { type: 'rigidbody' }),
      ...pair('player', {}, { type: 'character-controller' }),
      ...pair('windmill', {}, { type: 'anim' }),
      ...pair('baked', { lightmapped: true }),
      ...pair('waving', { bounds: { center: [0, 0, 0], halfExtents: [2, 2, 2] } }),
      ...pair('grouped', { batchGroup: 'Mine' }),
      ...pair('ground', {}, { type: 'collider' }, { type: 'rigidbody', bodyType: 'static' }),
    ),
  );
  for (const id of ['crate', 'player', 'windmill', 'baked', 'waving']) {
    expect([id, groupOf(id), groupOf(`${id} 2`)]).toEqual([id, -1, -1]);
  }
  expect(app.batcher.getGroupById(groupOf('grouped'))!.name).toBe('Mine');
  expect(app.batcher.getGroupById(groupOf('ground'))!.name).toBe('Static');
});

it('keeps glass and other materials apart', async () => {
  const glass = new StandardMaterial();
  glass.blendType = BLEND_NORMAL;
  const other = new StandardMaterial();
  const materials: Record<string, StandardMaterial> = { g1: glass, g2: glass, o1: other };
  // The engine makes its default material for meshes without one, so these are given to it here.
  const makeEntity = app.systems.render!.addComponent.bind(app.systems.render);
  vi.spyOn(app.systems.render!, 'addComponent').mockImplementation((entity, data) => {
    const render = makeEntity(entity, data);
    const material = materials[entity.name];
    if (material) entity.render!.material = material;
    return render;
  });
  await loader!.addScene(app, scene(...['a', 'b', 'g1', 'g2', 'o1'].map((id, i) => wall(id, i))));
  expect(groupOf('a')).toBe(groupOf('b'));
  expect(groupOf('a')).toBeGreaterThanOrEqual(0);
  expect(['g1', 'g2', 'o1'].map(groupOf)).toEqual([-1, -1, -1]);
});

it('does not copy a detailed mesh hundreds of times, but does so with boxes', async () => {
  const forest = (mesh: string, count: number): EaselObject[] =>
    Array.from({ length: count }, (_, i) =>
      wall(`${mesh} ${i}`, i % 20, {}, { type: 'mesh-renderer', mesh }),
    );
  await start(scene(...forest('builtin:sphere', 700), ...forest('builtin:cube', 700)));
  expect(groupOf('builtin:sphere 0')).toBe(-1);
  // In groups that are small enough to be made again when one of them changes.
  const cubes = Array.from({ length: 700 }, (_, i) => groupOf(`builtin:cube ${i}`));
  expect(new Set(cubes).size).toBe(6);
  expect(drawn()).toBe(706);
});

it('merges prefabs that are added while the game runs, and uses their groups again', async () => {
  await start(scene(wall('a', 0), wall('b', 1)));
  const prefab = {
    objects: [object('house', { static: true }, at(0)), ...['p', 'q'].map((id) => wall(id, 1))].map(
      (o, i) => (i === 0 ? o : { ...o, parent: 'house', static: undefined }),
    ),
  };
  const add = async (): Promise<number> => {
    const house = await loader!.addPrefab(app, prefab);
    const [p, q] = house.children as Entity[];
    expect(p!.render!.batchGroupId).toBe(q!.render!.batchGroupId);
    expect(drawn()).toBe(2);
    house.destroy();
    expect(drawn()).toBe(1);
    return p!.name === 'p' ? groups() : -1;
  };
  const groups = (): number => app.batcher.addGroup('count', false, 1).id;
  const first = await add();
  expect(await add()).toBe(first + 1); // only the one made here
});

it('warns once when something static moves', async () => {
  await start(
    scene(
      object('house', { static: true }, at(0)),
      wall('roof', 1, { parent: 'house', static: undefined }),
      wall('gate', 5),
      wall('late', 6, { enabled: false }),
    ),
  );
  frames(100);
  expect(warnings).toEqual([]);
  find('late').setPosition(0, 0, 9);
  find('late').enabled = true;
  frames(100);
  expect(warnings).toEqual([]);

  find('house').translate(1, 0, 0);
  frames(100);
  expect(warnings).toEqual([expect.stringContaining('"house" is Static, but it moved.')]);
  find('house').translate(1, 0, 0);
  find('gate').rotate(0, 90, 0);
  frames(100);
  expect(warnings).toHaveLength(2);
  expect(warnings[1]).toContain('"gate" is Static');
});

it('draws them one by one in Play in Editor, and still warns when one moves', async () => {
  await start(scene(wall('a', 0), wall('b', 1)), { inEditor: { paused: false } });
  expect(['a', 'b'].map(groupOf)).toEqual([-1, -1]);
  expect(drawn()).toBe(2);
  frames(30);
  find('b').translate(1, 0, 0);
  frames(100);
  expect(warnings).toEqual([
    expect.stringContaining(
      'This works in Play in Editor, but the finished game can still draw it',
    ),
  ]);
});

it('follows edits while the game runs', async () => {
  const before = [wall('a', 0), wall('b', 1), wall('c', 2)];
  await start(scene(...before));
  frames(30);
  expect(drawn()).toBe(1);

  // Moved in the editor, which is fine.
  await live.update(scene(wall('a', 0, {}), wall('b', 7), wall('c', 2)));
  expect(find('b').getPosition().x).toBe(7);
  frames(100);
  expect(warnings).toEqual([]);

  await live.update(scene(wall('a', 0), wall('b', 7, { static: undefined }), wall('c', 2)));
  expect(groupOf('b')).toBe(-1);
  expect(drawn()).toBe(2);
  find('b').translate(1, 0, 0);
  frames(100);
  expect(warnings).toEqual([]);
});
