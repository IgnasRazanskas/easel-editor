// @vitest-environment jsdom
import { Application, Entity, Gizmo, NullGraphicsDevice, Quat, Vec3 } from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OrientedRotateGizmo, OrientedTranslateGizmo, spaceRotation } from './oriented-gizmos';

let app: Application;
let camera: Entity;
let parent: Entity;
let child: Entity;

beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  camera = new Entity('Camera', app);
  camera.addComponent('camera');
  camera.setEulerAngles(-30, 45, 0);
  app.root.addChild(camera);
  parent = new Entity('Parent', app);
  parent.setEulerAngles(0, 90, 0);
  app.root.addChild(parent);
  child = new Entity('Child', app);
  child.setLocalEulerAngles(90, 0, 0);
  parent.addChild(child);
});

afterEach(() => app.destroy());

function expectSameRotation(actual: Quat, expected: Quat): void {
  // q and -q are the same rotation.
  expect(Math.abs(actual.dot(expected))).toBeCloseTo(1, 5);
}

function expectPoint(actual: Vec3, expected: [number, number, number]): void {
  expect(actual.x).toBeCloseTo(expected[0], 5);
  expect(actual.y).toBeCloseTo(expected[1], 5);
  expect(actual.z).toBeCloseTo(expected[2], 5);
}

describe('spaceRotation', () => {
  it('turns the axes as each space says', () => {
    expectSameRotation(spaceRotation('world', [child], camera), new Quat());
    expectSameRotation(spaceRotation('local', [child], camera), child.getRotation());
    expectSameRotation(spaceRotation('normal', [child], camera), child.getRotation());
    expectSameRotation(spaceRotation('view', [child], camera), camera.getRotation());
    expectSameRotation(spaceRotation('parent', [child], camera), parent.getRotation());
  });

  it('uses the active object, which is last', () => {
    expectSameRotation(spaceRotation('normal', [child, parent], camera), parent.getRotation());
  });

  it('has no rotation for Parent without a parent, nor without objects', () => {
    const top = new Entity('Top', app);
    top.setEulerAngles(10, 20, 30);
    expectSameRotation(spaceRotation('parent', [top], camera), new Quat());
    expectSameRotation(spaceRotation('normal', [], camera), new Quat());
  });
});

/** The private parts of the gizmos that a drag uses. */
interface Internals {
  _rootStartRot: Quat;
  _setNodePositions(delta: Vec3): void;
  _storeNodePositions(): void;
  _storeNodeRotations(): void;
  _setNodeRotations(axis: string, angleAxis: Vec3, angleDelta: number): void;
}

describe('OrientedTranslateGizmo', () => {
  it('turns with the space and moves along the turned axes', () => {
    const layer = Gizmo.createLayer(app);
    const gizmo = new OrientedTranslateGizmo(camera.camera!, layer);
    const target = new Entity('Target', app);
    target.setEulerAngles(0, 90, 0);
    app.root.addChild(target);
    gizmo.attach([target]);

    gizmo.setSpace('normal');
    expect(gizmo.coordSpace).toBe('world');
    expectSameRotation(gizmo.root.getRotation(), target.getRotation());

    // A drag of one unit along the gizmo's X axis, which is the world's -Z.
    const drag = gizmo as unknown as Internals;
    drag._rootStartRot.copy(gizmo.root.getRotation());
    drag._storeNodePositions();
    drag._setNodePositions(new Vec3(1, 0, 0));
    expectPoint(target.getPosition(), [0, 0, -1]);

    gizmo.setSpace('view');
    expectSameRotation(gizmo.root.getRotation(), camera.getRotation());
    camera.setEulerAngles(0, 0, 0);
    gizmo.update(); // every frame
    expectSameRotation(gizmo.root.getRotation(), new Quat());

    gizmo.setSpace('local');
    expect(gizmo.coordSpace).toBe('local');
    gizmo.setSpace('world');
    expectSameRotation(gizmo.root.getRotation(), new Quat());
    gizmo.destroy();
  });
});

describe('OrientedRotateGizmo', () => {
  it('rotates about the turned axes', () => {
    const layer = Gizmo.createLayer(app);
    const gizmo = new OrientedRotateGizmo(camera.camera!, layer);
    gizmo.attach([child]);
    gizmo.setSpace('parent');
    expectSameRotation(gizmo.root.getRotation(), parent.getRotation());

    // A quarter turn about the gizmo's X axis, which is the parent's X: the world's -Z.
    const drag = gizmo as unknown as Internals;
    drag._rootStartRot.copy(gizmo.root.getRotation());
    const before = child.getRotation().clone();
    drag._storeNodeRotations();
    drag._setNodeRotations('x', new Vec3(1, 0, 0), 90);
    const turn = new Quat().setFromAxisAngle(new Vec3(0, 0, -1), 90);
    expectSameRotation(child.getRotation(), new Quat().mul2(turn, before));
    gizmo.destroy();
  });

  it('has only the ring around Z for what is flat', () => {
    const gizmo = new OrientedRotateGizmo(camera.camera!, Gizmo.createLayer(app));
    // By itself: `enabled` is also about the gizmo, which is off while nothing is attached.
    const isOn = (entity: Entity): boolean => (entity as unknown as { _enabled: boolean })._enabled;
    const shown = (): string[] =>
      Object.entries(gizmo._shapes).flatMap(([axis, { entity }]) => (isOn(entity) ? axis : []));
    gizmo.setFlat(true);
    expect(shown()).toEqual(['z']);
    gizmo.setFlat(false);
    expect(shown()).toHaveLength(5);
    gizmo.destroy();
  });
});
