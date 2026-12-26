// @vitest-environment jsdom
import {
  Application,
  Color,
  Curve,
  Entity,
  NullGraphicsDevice,
  Script,
  Vec3,
  type AppBase,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { readComponentTypes, type ComponentType } from '../../../shared/component-types';
import { gameSettings, type GameSettings } from '../../../shared/game-settings';

type Data = Record<string, unknown>;
interface Hooks {
  add: (entity: Entity, data: Data) => unknown;
  update?: (component: unknown, data: Data) => void;
  remove?: (component: unknown) => void;
}
interface Added {
  kind: 'scene' | 'prefab';
  path: string | null;
  root: Entity;
  objects: { id: string }[];
  entities: Map<string, Entity>;
}
interface PackageGame {
  package: { name: string; title: string; version: string };
  settings: GameSettings;
  addToApp: (name: string, value: unknown) => void;
  detach: (entity: Entity, type: string) => void;
  onEntities: (listener: (added: Added) => unknown) => void;
  loadPrefab: (path: string) => Promise<object>;
  addPrefab: (prefab: object, options?: { prepare: (entity: Entity) => void }) => Promise<Entity>;
  loadScene: (path: string) => Promise<object>;
  addScene: (scene: object, options?: { prepare: (root: Entity) => unknown }) => Promise<Entity>;
  findScene: (path: string) => Promise<Entity> | null;
  onLoadScene: (listener: (path: string) => unknown) => void;
  assetUrl: (path: string) => string;
  addComponent: (type: string, hooks: Hooks) => void;
  attach: (entity: Entity, type: string, data?: Data) => Promise<unknown>;
}
type Setup = (app: AppBase, game: PackageGame) => unknown;
interface Entry {
  path: string;
  package?: { name: string; title: string; version: string };
  needs?: string[];
  components?: ComponentType[];
  load?: () => Promise<object>;
}
interface Runtime {
  startGame(
    app: AppBase,
    game: {
      addScene: Loader['addScene'];
      scene: object;
      path: string;
      scripts: Entry[];
      settings: GameSettings;
    },
    message: HTMLElement,
  ): Promise<{ live: { update(scene: object): Promise<void> } }>;
}
interface Loader {
  loadScene: (app: AppBase, path: string) => Promise<Entity>;
  addScene: (app: AppBase, scene: object) => Promise<Entity>;
  addPrefab: (app: AppBase, prefab: object) => Promise<Entity>;
}

// Plain JavaScript without types, as Vite serves it to play windows.
const [runtime] = Object.values(import.meta.glob<Runtime>('./play.js', { eager: true }));
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

const CONTAINER = {
  type: 'inventory:container',
  title: 'Container',
  property: 'container',
  fields: [
    { name: 'slots', type: 'number', default: 12 },
    { name: 'items', type: 'string', array: true, was: ['loot'] },
    { name: 'offset', type: 'vec3', default: [0, 1, 0] },
    { name: 'tint', type: 'rgba' },
    { name: 'fade', type: 'curve' },
    { name: 'owner', type: 'entity' },
    { name: 'group', type: 'json', schema: [{ name: 'targets', type: 'entity', array: true }] },
  ],
};
const simple = (type: string, ...fields: object[]) => ({
  ...{ type, title: 'Test', property: type.split(':')[1], fields },
});

let app: AppBase;
let error: Mock<typeof console.error>;
let warn: Mock<typeof console.warn>;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
});

afterEach(() => {
  app.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What the Vite plugin gives to the game for a package. */
function entry(name: string, components: object[], setup?: Setup, needs: string[] = []): Entry {
  const files = components.map((data, i) => ({ path: `${i}`, contents: JSON.stringify(data) }));
  const { types, problems } = readComponentTypes(name, files);
  expect(problems).toEqual([]);
  return {
    path: `public/__packages/${name}/game/index.js`,
    package: { name, title: name.toUpperCase(), version: '1.0.0' },
    ...{ needs, components: types },
    ...(setup ? { load: () => Promise.resolve({ setup }) } : {}),
  };
}

function thing(id: string, ...components: object[]): object {
  return { id, name: id, parent: null, components: [{ type: 'transform' }, ...components] };
}
const sceneOf = (...objects: object[]): object => ({
  ...{ name: 'Main', objects },
  scripts: { look: { attributes: {} } },
});

const start = (scene: object, ...scripts: Entry[]) =>
  runtime!.startGame(
    app,
    {
      addScene: loader!.addScene,
      ...{ scene, path: 'scenes/Main.scene.json', scripts, settings: gameSettings() },
    },
    document.createElement('div'),
  );
const find = (name: string) => app.root.findByName(name) as Entity & Record<string, unknown>;
const messages = (spy: Mock<(...parts: unknown[]) => void>): string[] =>
  spy.mock.calls.map((call) => call.map((part) => (part as Error).message ?? part).join(' '));

it('gives components their fields as objects, before the scripts start', async () => {
  let seen: unknown;
  class Look extends Script {
    static override scriptName = 'look';
    initialize(): void {
      seen = (this.entity as unknown as Data)['container'];
    }
  }
  const progress = vi.fn();
  app.on('loading:progress', progress);
  const setup: Setup = (_app, game) => {
    game.addComponent('inventory:container', { add: (entity, data) => ({ entity, ...data }) });
  };
  await start(
    sceneOf(
      thing(
        'chest',
        { type: 'script:look' },
        {
          ...{ type: 'inventory:container', loot: ['key'], owner: 'player', tint: [1, 0, 0, 1] },
          ...{ group: { targets: ['player', 'gone'] }, unknown: 1 },
        },
      ),
      thing('box', { type: 'inventory:container' }),
      thing('off', { type: 'inventory:container', enabled: false }),
      thing('player'),
    ),
    entry('inventory', [CONTAINER], setup),
    { path: 'src/look.js', load: () => Promise.resolve({ Look }) },
  );
  const player = find('player');
  const chest = find('chest')['container'] as Data;
  expect(chest).toEqual({
    ...{ entity: find('chest'), slots: 12, items: ['key'], offset: new Vec3(0, 1, 0) },
    ...{ tint: new Color(1, 0, 0, 1), fade: expect.any(Curve) as Curve, owner: player },
    group: { targets: [player, null] },
  });
  expect(seen).toBe(chest);
  const box = find('box')['container'] as Data;
  expect(box).toMatchObject({ items: [], owner: null, group: { targets: [] } });
  expect(box['offset']).not.toBe(chest['offset']);
  expect('container' in find('off')).toBe(false);
  // Only the script and the scene are steps of the loading screen.
  expect(progress.mock.calls.at(-1)![0]).toMatchObject({ total: 2, done: 2, progress: 1 });
  expect(error).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

it('starts one package after the other, and stops them in reverse', async () => {
  const log: string[] = [];
  const logs = (name: string): Setup => {
    return async (_app, game) => {
      await Promise.resolve();
      log.push(`setup ${name}`);
      game.addComponent(`${name}:${name}`, {
        add: (entity) => log.push(`add ${name} ${entity.name}`),
        remove: () => log.push(`remove ${name}`),
      });
      return () => log.push(`stop ${name}`);
    };
  };
  const [b, a] = [{ type: 'b:b' }, { type: 'a:a' }];
  await start(
    sceneOf(thing('one', b, a), thing('two', b)),
    entry('a', [simple('a:a')], logs('a')),
    entry('b', [simple('b:b')], logs('b'), ['a']),
  );
  expect(log.splice(0)).toEqual(['setup a', 'setup b', 'add a one', 'add b one', 'add b two']);
  find('two').destroy();
  expect(log.splice(0)).toEqual(['remove b']);
  app.destroy();
  expect(log).toEqual(['remove b', 'stop b', 'remove a', 'stop a']);
  const canvas = document.createElement('canvas'); // for afterEach
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
});

it('starts the game without a package that fails, and without those that need it', async () => {
  const dependent = vi.fn();
  await start(
    sceneOf(
      thing('one', { type: 'a:a' }, { type: 'cat:cat' }, { type: 'gone:x' }),
      thing('two', { type: 'gone:x' }, { type: 'quiet:quiet' }),
    ),
    entry('a', [simple('a:a')], (_app, game) => {
      game.addComponent('a:a', { add: () => 1 });
      throw new Error('No license');
    }),
    entry('b', [], dependent, ['a']),
    entry('cat', [simple('cat:cat')], (_app, game) => {
      game.addComponent('cat:cat', { add: () => 'here' });
    }),
    entry('quiet', [simple('quiet:quiet')]),
  );
  expect(dependent).not.toHaveBeenCalled();
  expect(find('one')['cat']).toBe('here');
  expect('a' in find('one')).toBe(false);
  expect(messages(error)).toEqual([
    'A could not start, so the game runs without it: No license',
    'B did not start, because it needs A.',
  ]);
  expect(messages(warn)).toEqual([
    'Components of the type "gone:x" are left out, because the package "gone" is not in this game.',
    expect.stringContaining(`QUIET does not call game.addComponent('quiet:quiet', …)`),
  ]);
});

it('leaves out only the component that cannot be used', async () => {
  const number = { name: 'size', type: 'number', default: 1 };
  const setup: Setup = (_app, game) => {
    game.addComponent('a:a', {
      add: (_entity, { size }) => {
        if (size === 3) throw new Error('Too large');
        return size;
      },
    });
  };
  await start(
    sceneOf(
      thing('wrong', { type: 'a:a', size: 'big' }),
      thing('throws', { type: 'a:a', size: 3 }),
      thing('fine', { type: 'a:a', size: 2 }),
    ),
    entry('a', [simple('a:a', number)], setup),
  );
  expect(find('fine')['a']).toBe(2);
  expect(messages(error)).toEqual([
    '"wrong" is without its component "a:a": "size" has to be a number.',
    'A could not add "a:a" to "throws": Too large',
  ]);
});

it('refuses components that are not described, or have a name that is taken', async () => {
  const add =
    (type: string): Setup =>
    (_app, game) =>
      game.addComponent(type, { add: () => 1 });
  await start(
    sceneOf(),
    entry('a', [simple('a:a')], add('a:other')),
    entry('b', [{ ...simple('b:b'), property: 'camera' }], add('b:b')),
    entry('c', [{ ...simple('c:c'), property: 'bag' }], add('c:c')),
    entry('d', [{ ...simple('d:d'), property: 'bag' }], add('d:d')),
    entry('e', [], add('c:c')),
  );
  expect(messages(error).map((text) => text.split('without it: ')[1])).toEqual([
    'No file in components/ of A has the type "a:other".',
    'The component "b:b" cannot be entity.camera, as entities have that already.',
    'The component "d:d" cannot be entity.bag, as C uses that name.',
    'No file in components/ of E has the type "c:c".',
  ]);
});

it('adds components from code, and with prefabs', async () => {
  let game!: PackageGame;
  const remove = vi.fn();
  const setup: Setup = (_app, given) => {
    game = given;
    game.addComponent('inventory:container', { add: (_entity, data) => data, remove });
  };
  await start(sceneOf(), entry('inventory', [CONTAINER], setup));
  const entity = new Entity('Made', app) as Entity & Data;
  app.root.addChild(entity);
  const data = { owner: entity, offset: new Vec3(1, 2, 3), slots: 3 };
  const component = await game.attach(entity, 'inventory:container', data);
  // Comparing entities by what is in them takes seconds.
  const { owner, ...others } = component as Data;
  expect(owner).toBe(entity);
  expect(others).toMatchObject({ offset: data.offset, slots: 3, items: [] });
  expect(entity['container']).toBe(component);
  await expect(game.attach(entity, 'inventory:container')).rejects.toThrow('already');
  await expect(game.attach(entity, 'inventory:bag')).rejects.toThrow('No package');
  entity.destroy();
  expect(remove).toHaveBeenCalledExactlyOnceWith(component);
  const gone = new Entity('Gone', app);
  const attached = game.attach(gone, 'inventory:container');
  gone.destroy();
  expect(await attached).toBeNull();

  const prefab = { objects: [thing('door', { type: 'inventory:container', owner: 'door' })] };
  const door = (await loader!.addPrefab(app, prefab)) as Entity & Data;
  expect((door['container'] as Data)['owner']).toBe(door);
});

it('follows changes in the editor while the game runs', async () => {
  const update = vi.fn((component: unknown, data: Data) => Object.assign(component as Data, data));
  const size = { name: 'size', type: 'number', default: 1 };
  const { live } = await start(
    sceneOf(thing('one', { type: 'a:a' }, { type: 'a:b' }), thing('two')),
    entry('a', [simple('a:a', size), simple('a:b', size)], (_app, game) => {
      game.addComponent('a:a', { add: (_entity, data) => data, update });
      game.addComponent('a:b', { add: (_entity, data) => data });
    }),
  );
  const { a, b } = find('one');
  await live.update(
    sceneOf(thing('one', { type: 'a:a', size: 2 }, { type: 'a:b', size: 2 }), thing('two')),
  );
  expect(find('one')['a']).toBe(a);
  expect(a).toEqual({ size: 2 });
  expect(find('one')['b']).not.toBe(b);
  expect(find('one')['b']).toEqual({ size: 2 });
  await live.update(
    sceneOf(
      thing('one', { type: 'a:a', enabled: false }),
      thing('two', { type: 'a:a', size: 5 }),
      thing('three', { type: 'a:b' }),
    ),
  );
  expect('a' in find('one') || 'b' in find('one')).toBe(false);
  expect(find('two')['a']).toEqual({ size: 5 });
  expect(find('three')['b']).toEqual({ size: 1 });
  expect(error).not.toHaveBeenCalled();
});

it('starts packages before physics, with their settings, files and names on the app', async () => {
  let seen: unknown;
  class Look extends Script {
    static override scriptName = 'look';
    initialize(): void {
      seen = (this.app as unknown as Data)['bag'];
    }
  }
  const bag = { size: 3 };
  const refused: string[] = [];
  const setup: Setup = async (_app, game) => {
    expect(app.physics).toBeUndefined();
    expect(game.package).toEqual({ name: 'a', title: 'A', version: '1.0.0' });
    expect(game.settings.preload).toEqual([]);
    game.settings.preload.push('changed.png'); // reaches nobody else
    expect(game.assetUrl('maps/Level 1.wasm')).toBe(
      'http://localhost:3000/__packages/a/assets/maps/Level%201.wasm',
    );
    game.addToApp('bag', bag);
    for (const name of ['bag', 'physics', 'root']) {
      try {
        game.addToApp(name, 1);
      } catch (error) {
        refused.push((error as Error).message);
      }
    }
    await expect(game.addPrefab({ objects: [] })).rejects.toThrow('after setup');
  };
  await start(
    sceneOf(thing('one', { type: 'script:look' })),
    entry('a', [], setup),
    entry('b', [], (_app, game) => {
      expect(game.settings.preload).toEqual([]);
      game.addToApp('half', 1);
      throw new Error('No license');
    }),
    { path: 'src/look.js', load: () => Promise.resolve({ Look }) },
  );
  expect(seen).toBe(bag);
  expect('half' in app).toBe(false);
  expect(refused).toEqual([
    'Cannot add app.bag, as A uses that name.',
    ...['physics', 'root'].map((name) => `Cannot add app.${name}, as the app has that already.`),
  ]);
  expect(messages(error)).toEqual(['B could not start, so the game runs without it: No license']);
});

it('tells packages when a scene or prefab is there and when it is gone', async () => {
  const log: string[] = [];
  class Look extends Script {
    static override scriptName = 'look';
    initialize(): void {
      log.push(`script ${this.entity.name}`);
    }
  }
  const prefab = { objects: [thing('door', { type: 'a:a' }, { type: 'script:look' })] };
  const fetched = () => Promise.resolve(new Response(JSON.stringify(prefab)));
  vi.stubGlobal('fetch', vi.fn(fetched));
  let game!: PackageGame;
  const added: Added[] = [];
  const listen =
    (name: string): Setup =>
    (_app, given) => {
      given.onEntities((entities) => {
        const { kind, path, root } = entities;
        if (name === 'a') added.push(entities);
        log.push(`${name}: ${kind} ${path} ${root.name}`);
        return () => log.push(`${name}: ${root.name} is gone`);
      });
      return () => log.push(`${name}: stop`);
    };
  const setup: Setup = (given, ...rest) => {
    [game] = rest;
    game.addComponent('a:a', {
      add: (entity) => log.push(`add ${entity.name}`),
      remove: () => log.push('remove'),
    });
    return listen('a')(given, ...rest);
  };
  const look = { path: 'src/look.js', load: () => Promise.resolve({ Look }) };
  const one = thing('one', { type: 'a:a' }, { type: 'script:look' });
  const { live } = await start(
    sceneOf(one),
    entry('a', [simple('a:a')], setup),
    entry('b', [], listen('b'), ['a']),
    look,
  );
  const scene = 'scenes/Main.scene.json';
  expect(log.splice(0)).toEqual([
    'add one',
    `a: scene ${scene} Main`,
    `b: scene ${scene} Main`,
    'script one',
  ]);
  expect(added[0]!.objects).toEqual([one]);
  expect(added[0]!.entities.get('one')).toBe(find('one'));

  const door = await game.addPrefab(await game.loadPrefab('Door.prefab.json'), {
    prepare: () => log.push('prepare'),
  });
  expect(log.splice(0)).toEqual([
    'add door',
    'prepare',
    'a: prefab Door.prefab.json door',
    'b: prefab Door.prefab.json door',
    'script door',
  ]);
  const { objects, entities, root } = added[1]!;
  expect(root).toBe(door);
  expect(entities.get(objects[0]!.id)).toBe(door);
  door.destroy();
  expect(log.splice(0)).toEqual(['remove', 'b: door is gone', 'a: door is gone']);
  await loader!.addPrefab(app, prefab);
  expect(log.splice(0)).toContain('a: prefab null door');

  // Someone adds an object in Easel during Play.
  await live.update(sceneOf(one, thing('two')));
  expect(log.splice(0)).toEqual([`a: scene ${scene} Main`, `b: scene ${scene} Main`]);
  expect([...added.at(-1)!.entities]).toEqual([['two', find('two')]]);
  expect(added.at(-1)!.root).toBe(added[0]!.root);

  added[0]!.root.destroy();
  const gone = ['b: Main is gone', 'a: Main is gone'];
  expect(log.splice(0).sort()).toEqual(['remove', ...gone, ...gone].sort());
  app.destroy();
  expect(log).toEqual(['b: door is gone', 'b: stop', 'remove', 'a: door is gone', 'a: stop']);
  const canvas = document.createElement('canvas'); // for afterEach
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  expect(error).not.toHaveBeenCalled();
});

it('lets packages load scenes, and gives those to the game instead of a second one', async () => {
  const log: string[] = [];
  class Look extends Script {
    static override scriptName = 'look';
    initialize(): void {
      log.push(`script ${this.entity.name}`);
    }
  }
  let game!: PackageGame;
  let provided: string | null = null;
  const setup: Setup = (_app, given) => {
    game = given;
    given.onEntities(({ kind, path }) => void log.push(`${kind} ${path}`));
    given.onLoadScene((path) => (path === provided ? given.findScene(path) : null));
    given.addComponent('a:a', { add: (entity) => log.push(`add ${entity.name}`) });
  };
  const look = { path: 'src/look.js', load: () => Promise.resolve({ Look }) };
  await start(sceneOf(), entry('a', [simple('a:a')], setup), look);
  await expect(game.findScene('scenes/Main.scene.json')).resolves.toBe(app.root.findByName('Main'));

  const arena = 'scenes/Arena.scene.json';
  const file = {
    ...sceneOf(thing('one', { type: 'a:a' }, { type: 'script:look' })),
    name: 'Arena',
  };
  const fetched = vi.fn(() => Promise.resolve(new Response(JSON.stringify(file))));
  vi.stubGlobal('fetch', fetched);
  log.length = 0;
  let go!: () => void;
  const scene = await game.loadScene(arena);
  const adding = game.addScene(scene, {
    prepare: async (root) => {
      log.push(`prepare ${root.name}`);
      await new Promise<void>((resolve) => (go = resolve));
    },
  });
  expect(game.findScene(arena)).not.toBeNull(); // while it loads
  await vi.waitFor(() => expect(log).toEqual(['add one', 'prepare Arena']));
  go();
  const root = await adding;
  expect(log.splice(0)).toEqual(['add one', 'prepare Arena', `scene ${arena}`, 'script one']);

  // Scripts of a project have a copy of these files of their own in Play.
  vi.resetModules();
  const [copy] = Object.values(
    import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js'),
  );
  const own = await copy!();
  expect(own.loadScene).not.toBe(loader!.loadScene);
  provided = arena;
  await expect(own.loadScene(app, arena)).resolves.toBe(root);
  expect(fetched).toHaveBeenCalledOnce();
  provided = null;
  root.destroy();
  expect(game.findScene(arena)).toBeNull();
  const second = await own.loadScene(app, arena);
  expect(second).not.toBe(root);
  expect(log.splice(0)).toEqual(['add one', `scene ${arena}`, 'script one']);
  await expect(game.findScene(arena)).resolves.toBe(second);
  second.destroy();

  const prepare = (): Promise<never> => Promise.reject(new Error('Too late'));
  await expect(game.addScene(scene, { prepare })).rejects.toThrow('Too late');
  expect(app.root.findByName('Arena')).toBeNull();
  expect(game.findScene(arena)).toBeNull();
  expect(log).toEqual(['add one']);
  expect(error).not.toHaveBeenCalled();
});

it('goes on when a package cannot handle a scene, and removes components from code', async () => {
  let game!: PackageGame;
  const remove = vi.fn();
  await start(
    sceneOf(thing('one', { type: 'cat:cat' })),
    entry('a', [], (_app, { onEntities }) => {
      onEntities(() => {
        throw new Error('No map');
      });
    }),
    entry('b', [], (_app, { onEntities }) => onEntities(() => Promise.resolve())),
    entry('cat', [simple('cat:cat')], (_app, given) => {
      game = given;
      game.addComponent('cat:cat', { add: () => 'here', remove });
    }),
  );
  expect(messages(error)).toEqual([
    'A could not handle a new scene: No map',
    expect.stringContaining('B could not handle a new scene: What onEntities calls has to return'),
  ]);
  const one = find('one');
  expect(one['cat']).toBe('here');
  game.detach(one, 'cat:cat');
  game.detach(one, 'cat:cat'); // it is gone already
  expect('cat' in one).toBe(false);
  expect(remove).toHaveBeenCalledExactlyOnceWith('here');
  await game.attach(one, 'cat:cat');
  expect(one['cat']).toBe('here');
});
