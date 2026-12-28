// @vitest-environment jsdom
import { Application, Entity, Mesh, NullGraphicsDevice } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CharacterControllerComponent, ColliderComponent } from '../core/components/physics';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { createColliderLines } from './collider-lines';
import { SceneSync } from './scene-sync';

let app: Application;
beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
});
afterEach(() => app.destroy());

it('draws the scaled and rotated offset and updates the outline after edits', async () => {
  const lines = await createColliderLines();
  const entity = new Entity('Shape', app);
  app.root.addChild(entity);
  entity.setLocalScale(2, 1, 1);
  entity.setLocalEulerAngles(0, 0, 90);
  entity.setPosition(0, 4, 0);
  const collider = new ColliderComponent({ offset: [1, 0, 0] });
  const ys = () => lines(entity, collider).filter((_, i) => i % 3 === 1);
  expect(ys()).toHaveLength(24);
  expect(Math.min(...ys())).toBeCloseTo(5);
  expect(Math.max(...ys())).toBeCloseTo(7);
  entity.translate(0, 1, 0);
  expect(Math.max(...ys())).toBeCloseTo(8);
  collider.setProperty('size', [2, 1, 1]);
  expect(Math.max(...ys())).toBeCloseTo(9);
  entity.setLocalScale(1, 1, 1);
  expect(Math.max(...ys())).toBeCloseTo(7);
});

it('uses Rapier edges for every primitive and refreshes mesh shapes when geometry arrives', async () => {
  const lines = await createColliderLines();
  const entity = new Entity('Shape', app);
  app.root.addChild(entity);
  const collider = new ColliderComponent({ shape: 'convex-hull' });
  expect(lines(entity, collider)).toEqual([]);
  entity.addComponent('render', { type: 'box' });
  for (const shape of [
    'convex-hull',
    'triangle-mesh',
    'cone',
    'cylinder',
    'sphere',
    'capsule',
    'box',
  ] as const) {
    collider.setProperty('shape', shape);
    const points = lines(entity, collider);
    expect(points.length).toBeGreaterThan(0);
    expect(points.length % 6).toBe(0);
    expect(points.every(Number.isFinite)).toBe(true);
  }
  expect(lines(entity)).toEqual(lines(entity, new ColliderComponent({ shape: 'capsule' })));
});

it('skips a collapsed hull but accepts a mesh with a single triangle', async () => {
  const lines = await createColliderLines();
  const collider = new ColliderComponent({ shape: 'convex-hull' });
  function hull(positions: number[]): number[] {
    const entity = new Entity('Shape', app);
    app.root.addChild(entity);
    entity.addComponent('render', { type: 'box' });
    const mesh = new Mesh(app.graphicsDevice);
    mesh.setPositions(positions);
    mesh.update();
    entity.render!.meshInstances[0]!.mesh = mesh;
    return lines(entity, collider);
  }
  expect(hull([0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0])).toEqual([]);
  expect(hull([0, 0, 0, 1, 0, 0, 0, 1, 0])).toHaveLength(18);
});

it('respects disabled and hidden objects and only draws one shape for a character', () => {
  const editor = new Editor();
  const parent = editor.createEmpty();
  const object = editor.createEmpty({ parent });
  let hidden = false;
  const sync = new SceneSync(app.root, {}, () => hidden);
  sync.setScene(editor.scene);
  editor.addComponent(object, new CharacterControllerComponent());
  expect([...sync.colliders([object], true)]).toHaveLength(1);
  const collider = new ColliderComponent();
  editor.addComponent(object, collider);
  expect([...sync.colliders([object], true)].map(([, c]) => c)).toEqual([collider]);
  hidden = true;
  expect([...sync.colliders([object], true)]).toEqual([]);
  hidden = false;
  parent.setEnabled(false);
  expect([...sync.colliders([object], true)]).toEqual([]);
  parent.setEnabled(true);
  collider.setProperty('enabled', false);
  expect([...sync.colliders([object], true)]).toEqual([]);
  sync.dispose();
});

it('finds colliders at any depth inside the selection, once each and the selected ones last', () => {
  const editor = new Editor();
  const root = editor.createEmpty();
  const child = editor.createEmpty({ parent: root });
  const grandchild = editor.createEmpty({ parent: child });
  const other = editor.createEmpty();
  const sync = new SceneSync(app.root, {}, () => false);
  sync.setScene(editor.scene);
  for (const object of [root, child, grandchild, other]) {
    editor.addComponent(object, new ColliderComponent());
  }
  const found = (...selection: GameObject[]) =>
    [...sync.colliders(selection, true)].map(([entity, , own]) => [sync.objectFor(entity), own]);
  expect(found()).toEqual([]);
  expect(found(root)).toEqual([
    [child, false],
    [grandchild, false],
    [root, true],
  ]);
  expect(found(root, child)).toEqual([
    [grandchild, false],
    [root, true],
    [child, true],
  ]);
  const walk = vi.spyOn(root, 'walk');
  const own = [...sync.colliders([root], false)].map(([entity]) => sync.objectFor(entity));
  expect(own).toEqual([root]);
  expect(walk).not.toHaveBeenCalled();
  sync.dispose();
});
