import { describe, expect, it } from 'vitest';
import { MeshRendererComponent } from './components/mesh-renderer';
import { GameObject } from './game-object';
import { Scene } from './scene';
import {
  deserializeScene,
  instantiate,
  SceneFormatError,
  sceneToJSON,
  serializeScene,
  serializeSubtree,
} from './serialization';

function sampleScene(): Scene {
  const scene = new Scene('Sample');
  const root = scene.add(new GameObject('Root', { id: 'root' }));
  root.transform.set({ position: [1, 2, 3], rotation: [0, 45, 0], scale: [2, 2, 2] });
  const cube = new GameObject('Cube', { id: 'cube' });
  cube.addComponent(new MeshRendererComponent('builtin:cube'));
  scene.add(cube, root);
  scene.add(new GameObject('Empty', { id: 'empty' }));
  return scene;
}

describe('scene serialization', () => {
  it('saves controls and rejects invalid UI references, choices and tints', () => {
    const data = serializeScene(sampleScene());
    const controls = data.objects[0]!.components;
    data.objects[1]!.components.push({ type: 'element', kind: 'text', key: 'cube' });
    controls.push(
      { type: 'button', active: false, imageEntity: 'cube', pressedTint: [0, 1, 1, 1] },
      { type: 'layout-group', orientation: 'vertical', spacing: [0, 5], widthFitting: 'stretch' },
      {
        type: 'scroll-view',
        viewport: 'cube',
        content: 'empty',
        horizontal: true,
        scrollMode: 'bounce',
      },
    );
    expect(serializeScene(deserializeScene(data))).toEqual(data);
    const [copy] = instantiate(data.objects, { newIds: true });
    const child = copy!.children[0]!;
    expect(copy!.getComponentByType('button')?.getProperty('imageEntity')).toBe(child.id);
    expect(child.getComponentByType('element')?.getProperty('key')).toBe('cube');
    for (const change of [
      { type: 'button', pressedTint: [1, 1, 1, 2] },
      { type: 'layout-group', spacing: [5] },
      { type: 'scroll-view', content: 3 },
      { type: 'scroll-view', scrollMode: 'slide' },
    ]) {
      controls[controls.length - 1] = change;
      expect(() => deserializeScene(data)).toThrow(/Invalid/);
    }
  });

  it('round-trips world UI and checks the shape and limits of its fields', () => {
    const data = serializeScene(sampleScene());
    data.objects[0]!.components.push({ type: 'screen', resolution: [640, 480], priority: 2 });
    const components = data.objects[1]!.components;
    components.push({
      type: 'element',
      kind: 'text',
      font: 'fonts/Label.ttf',
      key: 'menu',
      anchor: [0, 1, 1, 1],
      margin: [4, 0, 4, 0],
      alignment: [0, 0.5],
      enabled: false,
    });
    expect(serializeScene(deserializeScene(data))).toEqual(data);
    const image = 'ui/icons.sprite.json';
    components[components.length - 1] = { type: 'element', image, spriteFrame: 'star' };
    expect(serializeScene(deserializeScene(data))).toEqual(data);
    for (const change of [
      { kind: 'label' },
      { image: '../x.png' },
      { font: 'x.png' },
      { spriteFrame: -1 },
      { spriteFrame: ' ' },
      { width: -1 },
      { anchor: [0, 0] },
      { color: [1, 1, 2, 1] },
      { useInput: 1 },
    ]) {
      components[components.length - 1] = { type: 'element', ...change };
      expect(() => deserializeScene(data)).toThrow(/element\./);
    }
  });

  it('round-trips sprite settings and rejects invalid animation and slicing fields', () => {
    const data = serializeScene(sampleScene());
    const component = {
      type: 'sprite',
      asset: 'ui/icons.sprite.json',
      animated: true,
      loop: false,
      autoplay: false,
      frame: 1,
      fps: 24,
      flipY: true,
      width: 3,
      height: 2,
      color: [1, 0, 1, 0.5],
      layers: [],
      enabled: false,
    };
    const components = data.objects[1]!.components;
    components.push(component);
    expect(serializeScene(deserializeScene(data))).toEqual(data);
    components[components.length - 1] = { ...component, frame: 'star' };
    expect(serializeScene(deserializeScene(data))).toEqual(data);
    for (const change of [
      { asset: 'icons.png' },
      { animated: 0 },
      { frame: 1.5 },
      { frame: '' },
      { fps: 0 },
      { height: -2 },
      { color: [0, 1, 2, 1] },
    ]) {
      components[components.length - 1] = { ...component, ...change };
      expect(() => deserializeScene(data)).toThrow(/sprite\./);
    }
  });
  it('preserves explicit layer selections and rejects malformed layer lists', () => {
    const data = serializeScene(sampleScene());
    const components = data.objects[1]!.components;
    components.push(
      { type: 'light', layers: ['Sky'], enabled: false },
      { type: 'camera', fov: 60, near: 0.1, far: 1000, layers: [] },
    );
    components[1]!['layers'] = ['World', 'Sky'];
    components[1]!['batchGroup'] = 'Trees';
    expect(serializeScene(deserializeScene(data))).toEqual(data);
    components[1]!['batchGroup'] = 1;
    expect(() => deserializeScene(data)).toThrow(/batchGroup/);
    components[1]!['batchGroup'] = null;
    components[1]!['layers'] = [1];
    expect(() => deserializeScene(data)).toThrow(/layers/);
  });
  it('writes objects parents-first with their components', () => {
    const data = serializeScene(sampleScene());
    expect(data.format).toBe('easel-scene');
    expect(data.version).toBe(1);
    expect(data.objects.map((o) => [o.id, o.parent])).toEqual([
      ['root', null],
      ['cube', 'root'],
      ['empty', null],
    ]);
    expect(data.objects[1]?.components).toEqual([
      { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { type: 'mesh-renderer', mesh: 'builtin:cube' },
    ]);
  });

  it('round-trips through JSON', () => {
    const original = sampleScene();
    const loaded = deserializeScene(sceneToJSON(original));
    expect(serializeScene(loaded)).toEqual(serializeScene(original));
    const cube = loaded.findById('cube');
    expect(cube?.parent?.id).toBe('root');
    expect(cube?.getComponent(MeshRendererComponent)?.mesh).toBe('builtin:cube');
  });

  it('saves what is switched off, and leaves out what is on', () => {
    const scene = sampleScene();
    const cube = scene.findById('cube');
    cube?.setEnabled(false);
    cube?.getComponent(MeshRendererComponent)?.setProperties({ enabled: false });
    const [root, saved] = serializeScene(scene).objects;
    expect(root).not.toHaveProperty('enabled');
    expect(saved?.enabled).toBe(false);
    expect(saved?.components[1]).toEqual({
      type: 'mesh-renderer',
      mesh: 'builtin:cube',
      enabled: false,
    });

    const loaded = deserializeScene(sceneToJSON(scene));
    expect(loaded.findById('cube')?.enabled).toBe(false);
    expect(loaded.findById('cube')?.getComponent(MeshRendererComponent)?.enabled).toBe(false);
    expect(loaded.findById('root')?.enabled).toBe(true);
  });

  it('saves tags, and leaves the key out when there are none', () => {
    const scene = sampleScene();
    scene.findById('cube')?.setTags(['enemy', 'ui']);
    const [root, cube] = serializeScene(scene).objects;
    expect(root).not.toHaveProperty('tags');
    expect(cube?.tags).toEqual(['enemy', 'ui']);
    const loaded = deserializeScene(sceneToJSON(scene));
    expect(loaded.findById('cube')?.tags).toEqual(['enemy', 'ui']);
    expect(loaded.findById('root')?.tags).toEqual([]);
  });

  it('saves what was said about being static, and objects are else like their parent', () => {
    const scene = sampleScene();
    const [root, cube] = [scene.findById('root')!, scene.findById('cube')!];
    root.setStatic(true);
    expect(cube.isStatic).toBe(true);
    let saved = serializeScene(scene).objects;
    expect(saved[0]?.static).toBe(true);
    expect(saved[1]).not.toHaveProperty('static');
    cube.makeStatic(false);
    saved = serializeScene(scene).objects;
    expect(saved[1]?.static).toBe(false);
    const loaded = deserializeScene(sceneToJSON(scene));
    expect(loaded.findById('root')?.isStatic).toBe(true);
    expect(loaded.findById('cube')?.isStatic).toBe(false);
    cube.makeStatic(true); // like the parent again
    expect(cube.static).toBe(null);

    const data = { id: 'a', name: 'A', parent: null, components: [], static: 'yes' };
    expect(() => deserializeScene({ format: 'easel-scene', version: 1, objects: [data] })).toThrow(
      /static must be true or false/,
    );
  });

  it('refuses tags that are not a list of strings', () => {
    const load = (tags: unknown): unknown =>
      deserializeScene({
        format: 'easel-scene',
        version: 1,
        objects: [{ id: 'a', name: 'A', parent: null, components: [], tags }],
      });
    expect(() => load('enemy')).toThrow(/tags must be a list of strings/);
    expect(() => load([1])).toThrow(SceneFormatError);
  });

  it('refuses an enabled that is not a boolean', () => {
    const load = (object: object): unknown =>
      deserializeScene({
        format: 'easel-scene',
        version: 1,
        objects: [{ id: 'a', name: 'A', parent: null, components: [], ...object }],
      });
    expect(() => load({ enabled: 'no' })).toThrow(SceneFormatError);
    expect(() => load({ components: [{ type: 'camera', enabled: 0 }] })).toThrow(
      /camera.enabled must be a boolean/,
    );
  });

  it('gives a Transform to objects saved without one', () => {
    const scene = deserializeScene({
      format: 'easel-scene',
      version: 1,
      name: 'S',
      objects: [{ id: 'a', name: 'A', parent: null, components: [] }],
    });
    expect(scene.findById('a')?.transform.scale).toEqual([1, 1, 1]);
  });

  it.each([
    ['not JSON', '{', /Not valid JSON/],
    ['wrong format', { format: 'other', version: 1, objects: [] }, /Not an Easel scene/],
    ['future version', { format: 'easel-scene', version: 99, objects: [] }, /Unsupported/],
    [
      'unknown component',
      {
        format: 'easel-scene',
        version: 1,
        objects: [{ id: 'a', name: 'A', parent: null, components: [{ type: 'laser' }] }],
      },
      /unknown component type "laser"/,
    ],
    [
      'child before parent',
      {
        format: 'easel-scene',
        version: 1,
        objects: [
          { id: 'b', name: 'B', parent: 'a', components: [] },
          { id: 'a', name: 'A', parent: null, components: [] },
        ],
      },
      /parent "a" was not found/,
    ],
    [
      'duplicate id',
      {
        format: 'easel-scene',
        version: 1,
        objects: [
          { id: 'a', name: 'A', parent: null, components: [] },
          { id: 'a', name: 'B', parent: null, components: [] },
        ],
      },
      /used twice/,
    ],
    [
      'bad vector',
      {
        format: 'easel-scene',
        version: 1,
        objects: [
          {
            id: 'a',
            name: 'A',
            parent: null,
            components: [{ type: 'transform', position: [0, 'x', 0] }],
          },
        ],
      },
      /position must be an array of 3 numbers/,
    ],
  ])('rejects %s', (_label, input, message) => {
    expect(() => deserializeScene(input)).toThrow(SceneFormatError);
    expect(() => deserializeScene(input)).toThrow(message);
  });

  it('instantiates a copy of a subtree with fresh ids', () => {
    const scene = sampleScene();
    const root = scene.findById('root')!;
    const [copy] = instantiate(serializeSubtree(root), { newIds: true });
    expect(copy).toBeDefined();
    expect(copy!.id).not.toBe('root');
    expect(copy!.parent).toBeNull();
    expect(copy!.children[0]?.name).toBe('Cube');
    expect(copy!.children[0]?.id).not.toBe('cube');
    expect(copy!.transform.position).toEqual([1, 2, 3]);
  });
});
