// @vitest-environment jsdom
import { Application, Mesh, NullGraphicsDevice } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AttributeSource, ScriptAttribute } from '../../../shared/scripts';
import { ColliderComponent, RigidbodyComponent } from '../core/components/physics';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { ScriptComponent } from '../core/components/script';
import { Editor } from '../core/editor';
import { Emitter } from '../core/events';
import type { GameObject } from '../core/game-object';
import { AttributeFollower } from './attribute-follower';
import type { SceneAssetsEvents } from './scene-assets';
import { SceneSync } from './scene-sync';

const follows = (name: string, from: AttributeSource): ScriptAttribute =>
  from === 'rigidbody.mass'
    ? { name, type: 'number', array: false, default: 5, from }
    : { name, type: 'vec3', array: false, default: [9, 9, 9], from };

let app: Application;
let editor: Editor;
let sync: SceneSync;
let follower: AttributeFollower;
let assets: { events: Emitter<SceneAssetsEvents> };

beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  editor = new Editor();
  editor.library.setContents({
    scripts: [
      {
        name: 'item',
        path: 'src/scripts/item.mjs',
        attributes: [
          follows('size', 'collider.size'),
          follows('middle', 'collider.middle'),
          follows('mass', 'rigidbody.mass'),
          { name: 'speed', type: 'number', array: false, default: 1 },
        ],
      },
    ],
    assets: [],
  });
  sync = new SceneSync(app.root, null);
  sync.setScene(editor.scene);
  assets = { events: new Emitter<SceneAssetsEvents>() };
  follower = new AttributeFollower(editor, sync, assets);
  follower.watch(editor.scene);
});
afterEach(() => {
  follower.dispose();
  sync.dispose();
  app.destroy();
});

const scriptOf = (object: GameObject): ScriptComponent =>
  object.components.find((c) => c instanceof ScriptComponent)!;
const valuesOf = (object: GameObject) => scriptOf(object).attributes;

/** An object with the script Item, once its values were set for the first time. */
async function addItem(
  collider: ConstructorParameters<typeof ColliderComponent>[0] = {},
  parent: GameObject | null = null,
): Promise<GameObject> {
  const object = editor.createEmpty({ parent });
  editor.addComponent(object, new ColliderComponent(collider));
  editor.addScript([object], 'item');
  await vi.waitFor(() => expect(valuesOf(object)['size']).not.toEqual([9, 9, 9]));
  return object;
}

it('sets the size and the middle of every shape, with the scale', async () => {
  const object = await addItem({ size: [1, 2, 3], offset: [0.5, 0, 0] });
  expect(valuesOf(object)).toMatchObject({ size: [1, 2, 3], middle: [0.5, 0, 0], speed: 1 });
  object.transform.setScale([2, 1, 0.7]);
  editor.history.flush();
  expect(valuesOf(object)).toMatchObject({ size: [2, 2, 2.1], middle: [1, 0, 0] });

  const collider = object.getComponent(ColliderComponent)!;
  object.transform.setScale([1, 1, 1]);
  const sizeOf = (shape: 'sphere' | 'capsule' | 'cylinder' | 'cone') => {
    collider.setProperties({ shape, radius: 0.5, height: 3 });
    editor.history.flush();
    return valuesOf(object)['size'];
  };
  expect(sizeOf('sphere')).toEqual([1, 1, 1]);
  for (const shape of ['capsule', 'cylinder', 'cone'] as const)
    expect(sizeOf(shape)).toEqual([1, 3, 1]);
});

it('measures the vertices of meshes, also when they are not around the middle', async () => {
  const object = await addItem();
  editor.addComponent(object, new MeshRendererComponent('builtin:cube'));
  const mesh = new Mesh(app.graphicsDevice);
  mesh.setPositions([0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1]);
  mesh.setIndices([0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]);
  mesh.update();
  sync.entityFor(object)!.render!.meshInstances[0]!.mesh = mesh;
  editor.addComponent(object, new RigidbodyComponent());
  const collider = object.getComponent(ColliderComponent)!;
  for (const shape of ['convex-hull', 'triangle-mesh'] as const) {
    collider.setProperties({ shape: 'box' });
    editor.history.flush();
    expect(valuesOf(object)['size']).toEqual([1, 1, 1]);
    collider.setProperties({ shape });
    editor.history.flush();
    expect(valuesOf(object)).toMatchObject({ size: [2, 3, 1], middle: [1, 1.5, 0.5], mass: 1 });
  }
});

it('takes the mass of the Rigidbody, or that of the shape without one', async () => {
  const object = await addItem({ size: [1, 2, 3], density: 2 });
  expect(valuesOf(object)['mass']).toBe(5);
  editor.addComponent(object, new RigidbodyComponent({ mass: 40 }));
  editor.history.flush();
  expect(valuesOf(object)['mass']).toBe(40);
  object.getComponent(RigidbodyComponent)!.setProperty('mass', 0);
  editor.history.flush();
  expect(valuesOf(object)['mass']).toBeCloseTo(12, 3);
});

it('follows the scale of a parent, and waits for the end of a drag', async () => {
  const parent = editor.createEmpty();
  const object = await addItem({}, parent);
  editor.history.begin('Scale');
  parent.transform.setScale([2, 2, 2]);
  parent.transform.setScale([3, 3, 3]);
  await Promise.resolve();
  expect(valuesOf(object)['size']).toEqual([1, 1, 1]);
  editor.history.end();
  expect(valuesOf(object)['size']).toEqual([3, 3, 3]);

  // One step, which undo takes back as a whole.
  editor.undo();
  expect(valuesOf(object)['size']).toEqual([1, 1, 1]);
  await Promise.resolve();
  expect(editor.history.canRedo).toBe(true);
  editor.redo();
  expect(valuesOf(object)['size']).toEqual([3, 3, 3]);
});

it('leaves values alone that are set by hand until they are linked again', async () => {
  const object = await addItem();
  const script = scriptOf(object);
  editor.history.transact('Unlink', () => script.setManual('size', true));
  script.setAttribute('size', [7, 7, 7]);
  object.transform.setScale([2, 2, 2]);
  editor.history.flush();
  expect(valuesOf(object)).toMatchObject({ size: [7, 7, 7] });
  expect(script.toJSON()).toMatchObject({ manual: ['size'] });
  editor.history.transact('Link', () => script.setManual('size', false));
  expect(valuesOf(object)).toMatchObject({ size: [2, 2, 2] });
  expect(script.toJSON()).not.toHaveProperty('manual');
});

it('corrects old values of an opened scene, which then has to be saved', async () => {
  const object = await addItem();
  const right = editor.serialize();
  const old = right.replace(/"size": \[\s*1,\s*1,\s*1\s*\]/, '"size": [0.7, 0.7, 0.7]');
  expect(old).not.toBe(right);
  const open = (contents: string): void => {
    editor.openScene(contents, 'scenes/Main.scene.json');
    sync.setScene(editor.scene);
    follower.watch(editor.scene);
  };
  open(right);
  await Promise.resolve();
  expect(editor.document.dirty).toBe(false);
  open(old);
  await Promise.resolve();
  expect(valuesOf(editor.scene.findById(object.id)!)['size']).toEqual([1, 1, 1]);
  expect(editor.document.dirty).toBe(true);
  expect(editor.history.canUndo).toBe(false);
});

it('measures again when a mesh of the project was loaded', async () => {
  const object = await addItem();
  editor.addComponent(object, new MeshRendererComponent('models/bear.glb'));
  object.getComponent(ColliderComponent)!.setProperty('shape', 'convex-hull');
  editor.history.flush();
  // It is not there yet.
  expect(valuesOf(object)['size']).toEqual([1, 1, 1]);
  sync.entityFor(object)!.addComponent('render', { type: 'box' });
  sync.entityFor(object)!.setLocalScale(2, 2, 2);
  assets.events.emit('geometry-changed', 'models/other.glb');
  await Promise.resolve();
  expect(valuesOf(object)['size']).toEqual([1, 1, 1]);
  assets.events.emit('geometry-changed', 'models/bear.glb');
  await Promise.resolve();
  expect(valuesOf(object)['size']).toEqual([2, 2, 2]);
});
