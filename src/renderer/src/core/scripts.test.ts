// @vitest-environment jsdom
import { Application, Color, Curve, CurveSet, NullGraphicsDevice, Script, Vec3 } from 'playcanvas';
import type { AppBase, Entity } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import type { ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import { ScriptComponent } from './components/script';
import { Editor } from './editor';
import type { GameObject } from './game-object';
import type { SceneData } from './serialization';

const attribute = (
  name: string,
  type: ScriptAttribute['type'],
  value: ScriptAttribute['default'],
): ScriptAttribute => ({ name, type, array: false, default: value });

const follow: ScriptInfo = {
  name: 'follow',
  path: 'src/scripts/follow.mjs',
  attributes: [
    attribute('target', 'entity', null),
    attribute('offset', 'vec3', [0, 2, 0]),
    attribute('tint', 'rgba', [1, 1, 1, 1]),
    attribute('distance', 'number', 5),
    attribute('easing', 'curve', null),
    attribute('tracks', 'curve', {
      type: 0,
      keys: [
        [0, 1, 1, 3],
        [0, -1],
      ],
    }),
    {
      ...attribute('stops', 'json', []),
      array: true,
      schema: [attribute('at', 'vec3', [0, 0, 0]), attribute('object', 'entity', null)],
    },
  ],
};

function createEditor(): Editor {
  const editor = new Editor();
  editor.library.setContents({ scripts: [follow], assets: [] });
  return editor;
}

const scriptOf = (object: GameObject): ScriptComponent => object.getComponent(ScriptComponent)!;

describe('script components', () => {
  it('start with the values the script declares', () => {
    const editor = createEditor();
    const object = editor.createEmpty();
    editor.addScript([object], 'follow');
    editor.addScript([object], 'follow'); // only once per object
    expect(object.components.map((c) => c.type)).toEqual(['transform', 'script:follow']);
    expect(scriptOf(object).attributes).toEqual({
      target: null,
      offset: [0, 2, 0],
      tint: [1, 1, 1, 1],
      distance: 5,
      tracks: {
        type: 0,
        keys: [
          [0, 1, 1, 3],
          [0, -1],
        ],
      },
      stops: [],
    });
  });

  it('undo and redo attribute changes', () => {
    const editor = createEditor();
    const object = editor.createEmpty();
    editor.addScript([object], 'follow');
    editor.history.transact('Edit', () => scriptOf(object).setAttribute('distance', 8));
    editor.undo();
    expect(scriptOf(object).attributes['distance']).toBe(5);
    editor.redo();
    expect(scriptOf(object).attributes['distance']).toBe(8);
  });

  it('are saved with the types the game needs, and loaded without the script', () => {
    const editor = createEditor();
    editor.addScript([editor.createEmpty()], 'follow');
    const contents = editor.serialize();
    const { scripts } = JSON.parse(contents) as SceneData;
    expect(scripts?.['follow']?.attributes).toMatchObject({
      offset: { type: 'vec3' },
      stops: { type: 'json', array: true, schema: [{ name: 'at', type: 'vec3' }, {}] },
    });

    // The script may be missing or broken at the moment; the values must survive that.
    const other = new Editor();
    other.openScene(contents, null);
    const [object] = other.scene.roots;
    expect(scriptOf(object!).attributes['offset']).toEqual([0, 2, 0]);
    expect(other.serialize()).not.toContain('"schema"');
  });

  it('refer to the copies when objects are duplicated together', () => {
    const editor = createEditor();
    const rig = editor.createEmpty();
    const inside = editor.createEmpty({ parent: rig });
    const outside = editor.createEmpty();
    editor.addScript([inside], 'follow');
    scriptOf(inside).setAttribute('target', rig.id);
    const stops = [{ at: [0, 0, 0], object: outside.id }];
    scriptOf(inside).setAttribute('stops', stops);

    const [copy] = editor.duplicate([rig]);
    const { attributes } = scriptOf(copy!.children[0]!);
    expect(attributes['target']).toBe(copy!.id);
    expect(attributes['stops']).toEqual(stops);
  });
});

interface Loader {
  addScene: (app: AppBase, scene: SceneData) => Promise<Entity>;
  addPrefab: (
    app: AppBase,
    prefab: unknown,
    options?: { parent?: Entity; position?: Vec3 },
  ) => Promise<Entity>;
}

describe('the scene loader of new projects', () => {
  const template = '../../../main/projects/template';
  const loaders = import.meta.glob<Loader>(
    '../../../main/projects/template/src/easel/load-scene.js',
    { eager: true },
  );
  const { addScene, addPrefab } = loaders[`${template}/src/easel/load-scene.js`]!;

  function createApp(): AppBase {
    const canvas = document.createElement('canvas');
    const app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
    app.scripts.add(Follow);
    return app;
  }

  class Follow extends Script {
    static override scriptName = 'follow';
    target: Entity | null = null;
    offset = new Vec3();
    tint = new Color();
    distance = 1;
    easing = new Curve();
    tracks = new CurveSet();
    stops: { at: Vec3; object: Entity }[] = [];
    targetAtStart: Entity | null = null;
    initialize(): void {
      this.targetAtStart = this.target;
    }
  }

  it('builds what the editor saved, with converted attributes', async () => {
    const editor = createEditor();
    const camera = editor.createCamera();
    const player = editor.createMesh('builtin:cube', { parent: editor.createEmpty() });
    player.parent?.transform.setPosition([5, 0, 0]);
    player.transform.setPosition([1, 0, 0]);
    editor.addScript([camera], 'follow');
    scriptOf(camera).setAttribute('target', player.id);
    scriptOf(camera).setAttribute('tint', [1, 0, 0, 0.5]);
    scriptOf(camera).setAttribute('easing', { type: 5, keys: [0, 3, 1, 0] });
    scriptOf(camera).setAttribute('stops', [{ at: [4, 5, 6], object: player.id }]);

    const app = createApp();
    const root = await addScene(app, JSON.parse(editor.serialize()) as SceneData);

    const cameraEntity = root.findByName('Camera') as Entity;
    const playerEntity = root.findByName('Cube') as Entity;
    expect(cameraEntity.camera?.fov).toBe(60);
    expect(playerEntity.render?.type).toBe('box');
    expect(playerEntity.getPosition().x).toBe(6);

    const script = cameraEntity.script?.get('follow') as unknown as Follow;
    expect(script.target).toBe(playerEntity);
    expect(script.targetAtStart).toBe(playerEntity); // known before initialize runs
    expect(script.offset).toBeInstanceOf(Vec3);
    expect(script.offset.y).toBe(2);
    expect(script.tint).toBeInstanceOf(Color);
    expect(script.tint.a).toBe(0.5);
    expect(script.distance).toBe(5);
    expect(script.easing).toBeInstanceOf(Curve);
    expect(script.easing.value(0.75)).toBe(3);
    expect(script.tracks).toBeInstanceOf(CurveSet);
    expect(script.tracks.value(0.5)).toEqual([2, -1]);
    expect(script.stops[0]?.at.z).toBe(6);
    expect(script.stops[0]?.object).toBe(playerEntity);
    app.destroy();
  });

  it('adds a prefab several times, each with its own entities', async () => {
    const editor = createEditor();
    const enemy = editor.createEmpty();
    const eye = editor.createMesh('builtin:sphere', { parent: enemy });
    editor.addScript([enemy], 'follow');
    scriptOf(enemy).setAttribute('target', eye.id);
    const prefab = editor.prefabs.create(enemy, 'prefabs');
    const file = JSON.parse(editor.library.prefabFile(prefab).contents) as unknown;

    const app = createApp();
    const first = await addPrefab(app, file);
    const position = new Vec3(1, 2, 3);
    const second = await addPrefab(app, file, { parent: first, position });
    expect(app.root.children.length).toBe(1); // nothing is left of loading them
    expect(first.parent).toBe(app.root);
    expect(second.parent).toBe(first);
    expect(second.getPosition().equals(position)).toBe(true);
    for (const entity of [first, second]) {
      const script = entity.script?.get('follow') as unknown as Follow;
      expect(script.offset.y).toBe(2);
      expect(script.targetAtStart?.name).toBe('Sphere');
      expect(script.targetAtStart?.parent).toBe(entity);
    }
    app.destroy();
  });

  it('comes with a starter scene the editor can open', () => {
    const scenes = import.meta.glob<string>('../../../main/projects/template/public/scenes/*', {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    const editor = new Editor();
    editor.openScene(scenes[`${template}/public/scenes/Main.scene.json`]!, null);
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Camera', 'Ground', 'Cube', 'Sun']);
    expect(scriptOf(editor.scene.roots[2]!).attributes).toEqual({ speed: 45, axis: [0, 1, 0] });
  });
});
