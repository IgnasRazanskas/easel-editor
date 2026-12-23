// @vitest-environment jsdom
import { Application, NullGraphicsDevice, Script, type AppBase, type Entity } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

interface Loader {
  addScene(app: AppBase, scene: object): Promise<Entity>;
}

const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

class Gun extends Script {
  static override scriptName = 'gun';
  target: Entity | null = null;
  label = 'pistol';
  spares: string[] = [];
}

let app: AppBase;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  app.scripts.add(Gun);
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

it('gives a script a reference to a prefab that its entity attribute names', async () => {
  const prefab = {
    objects: [
      {
        id: 'root',
        name: 'Bullet',
        parent: null,
        components: [{ type: 'transform', position: [0, 0, 0] }],
      },
    ],
  };
  const fetch = vi.fn((_url: string) => Promise.resolve(new Response(JSON.stringify(prefab))));
  vi.stubGlobal('fetch', fetch);
  const attributes = { target: { type: 'entity' } };
  const root = await loader!.addScene(app, {
    name: 'Scene',
    scripts: { gun: { attributes } },
    objects: ['one', 'two'].map((id) => ({
      id,
      name: id,
      parent: null,
      components: [
        { type: 'script:gun', enabled: true, attributes: { target: 'prefabs/Bullet.prefab.json' } },
      ],
    })),
  });
  const [one, two] = root.children.map((child) => (child as Entity).script!.get('gun') as Gun);
  const reference = one!.target as Entity & { instantiate(): Promise<Entity> };
  expect(reference.name).toBe('Bullet');
  expect(reference.parent).toBeNull();
  expect(two!.target).toBe(reference);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('.prefab.json'))).toHaveLength(1);

  const added = await reference.instantiate();
  expect(added.name).toBe('Bullet');
  expect(added.parent).toBe(app.root);
  vi.unstubAllGlobals();
});

it('logs an error for required attributes without a value', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const attributes = {
    target: { type: 'entity', required: true },
    label: { type: 'string', required: true },
    spares: { type: 'string', array: true, required: true },
  };
  const object = (id: string, values: object): object => ({
    id,
    name: id,
    parent: null,
    components: [
      { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { type: 'script:gun', enabled: true, attributes: values },
    ],
  });
  await loader!.addScene(app, {
    name: 'Scene',
    scripts: { gun: { attributes } },
    objects: [
      object('ready', { target: 'ready', spares: ['a'] }), // the script has a label of its own
      object('empty', { target: 'gone', label: '' }),
    ],
  });
  expect(error.mock.calls.map(([message]) => String(message))).toEqual(
    ['target', 'label', 'spares'].map(
      (name) => `"empty": the required attribute "${name}" of the script "gun" is not set`,
    ),
  );
});
