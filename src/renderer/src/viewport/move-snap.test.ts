// @vitest-environment jsdom
import {
  Application,
  ASPECT_MANUAL,
  Entity,
  Gizmo,
  NullGraphicsDevice,
  type MeshInstance,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { DEFAULT_SNAP, type SnapSettings } from '../core/snapping';
import { DrawnMeshes } from './drawn-meshes';
import { MoveSnap } from './move-snap';
import { OrientedTranslateGizmo } from './oriented-gizmos';
import { SceneSync } from './scene-sync';
import type { Constraint } from './snap-math';
import { ViewProjection } from './view-projection';

let app: Application;
let camera: Entity;
let editor: Editor;
let sync: SceneSync;
let view: ViewProjection;
let snap: MoveSnap;
let container: HTMLElement;
const drawLine = vi.fn();

/** A cube at the origin that is moved, and one 3 units to its right. */
let moved: GameObject;
let other: GameObject;

const FREE: Constraint = { kind: 'free' };
/** Where the pointer takes the selection without snapping. */
const OFFSET: Vec3 = [1.9, 0.3, 0.2];

beforeEach(() => {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  camera = new Entity('Camera', app);
  camera.addComponent('camera', { aspectRatioMode: ASPECT_MANUAL, aspectRatio: 800 / 600 });
  camera.setPosition(1.5, 4, 8);
  camera.lookAt(1.5, 0, 0);
  app.root.addChild(camera);
  const root = new Entity('Scene', app);
  app.root.addChild(root);

  editor = new Editor();
  sync = new SceneSync(root, null);
  sync.setScene(editor.scene);
  moved = editor.createMesh('builtin:cube');
  other = editor.createMesh('builtin:cube', { worldPosition: [3, 0, 0] });

  container = document.createElement('div');
  drawLine.mockReset();
  view = new ViewProjection(camera.camera!);
  snap = new MoveSnap({ sync, meshes: new DrawnMeshes(sync), view, container, drawLine });
});

afterEach(() => {
  snap.dispose();
  sync.dispose();
  app.destroy();
});

function start(...objects: GameObject[]): void {
  const moving = objects.length > 0 ? objects : [moved];
  snap.start({ moving, together: moving, active: moving.at(-1)! });
}

/** Snaps with the pointer `aside` pixels to the right of where a point of the world is seen. */
function snapAt(
  point: Vec3,
  settings: Partial<SnapSettings>,
  { constraint = FREE, aside = 0 } = {},
): Vec3 {
  const { x, y } = view.project(point);
  return snap.snap({ ...DEFAULT_SNAP, ...settings }, OFFSET, constraint, x + aside, y);
}

function expectPoint(actual: Readonly<Vec3>, expected: Vec3): void {
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 3));
}

const marker = (): HTMLElement => container.querySelector<HTMLElement>('.snap-target')!;

describe('vertex', () => {
  const corner: Vec3 = [2.5, 0.5, 0.5];

  it('puts the closest corner of the selection on the vertex near the pointer', () => {
    start();
    expectPoint(snapAt(corner, { mode: 'vertex' }, { aside: 6 }), [2, 0, 0]);
    expectPoint(snapAt(corner, { mode: 'vertex' }, { aside: -23 }), [2, 0, 0]);
    snap.update();
    expect(marker().hidden).toBe(false);
    expect(marker().dataset['mode']).toBe('vertex');
  });

  it('follows the pointer away from vertices, by the distance that is set', () => {
    start();
    expect(snapAt(corner, { mode: 'vertex' }, { aside: -30 })).toEqual(OFFSET);
    snap.update();
    expect(marker().hidden).toBe(true);
    expectPoint(snapAt(corner, { mode: 'vertex', distance: 40 }, { aside: -30 }), [2, 0, 0]);
  });

  it('puts another base of the selection there', () => {
    const child = editor.createMesh('builtin:cube', { parent: moved, worldPosition: [0, 2, 0] });
    editor.scene.setParent(child, moved);
    const lamp = editor.createLight('point', { worldPosition: [0, 0, 2] });
    start(moved, lamp);
    // Bounds from -0.5 to 2.5 along Y; the lamp has none.
    expectPoint(snapAt(corner, { mode: 'vertex', base: 'center' }), [2.5, -0.5, 0.5]);
    expectPoint(snapAt(corner, { mode: 'vertex', base: 'median' }), [2.5, 0.5, -0.5]);
    expectPoint(snapAt(corner, { mode: 'vertex', base: 'active' }), [2.5, 0.5, -1.5]);
  });

  it('uses the position of objects without a mesh as the closest point', () => {
    const lamp = editor.createLight('point', { worldPosition: [0, 1, 0] });
    start(lamp);
    expectPoint(snapAt(corner, { mode: 'vertex' }), [2.5, -0.5, 0.5]);
  });

  it('leaves out vertices behind the surface under the pointer', () => {
    start();
    expect(snapAt([3.5, -0.5, -0.5], { mode: 'vertex' }, { aside: -1 })).toEqual(OFFSET);
  });

  it('does not snap to what moves, nor to hidden objects', () => {
    start(moved, other);
    expect(snapAt(corner, { mode: 'vertex' })).toEqual(OFFSET);
    start();
    editor.setEnabled([other], false);
    expect(snapAt(corner, { mode: 'vertex' })).toEqual(OFFSET);
  });

  it('goes only where the dragged handle allows', () => {
    start();
    const line: Constraint = { kind: 'line', direction: [1, 0, 0] };
    const plane: Constraint = { kind: 'plane', normal: [0, 1, 0] };
    const active = { mode: 'vertex', base: 'active' } as const;
    expectPoint(snapAt(corner, active, { constraint: line }), [2.5, 0, 0]);
    expectPoint(snapAt(corner, active, { constraint: plane }), [2.5, 0, 0.5]);
  });

  it('counts from the start of the drag when snapping begins in the middle of it', () => {
    start();
    sync.entityFor(moved)!.setPosition(...OFFSET);
    expectPoint(snapAt(corner, { mode: 'vertex' }), [2, 0, 0]);
    expectPoint(snapAt(corner, { mode: 'vertex', base: 'active' }), corner);
  });
});

describe('edges', () => {
  /** On the top front edge of the other cube, from (2.5, 0.5, 0.5) to (3.5, 0.5, 0.5). */
  const onEdge: Vec3 = [3.3, 0.5, 0.5];

  it('puts the base on the edge, where the pointer is', () => {
    start();
    expectPoint(snapAt(onEdge, { mode: 'edge', base: 'active' }), onEdge);
    snap.update();
    expect(marker().dataset['mode']).toBe('edge');
    const [from, to] = drawLine.mock.lastCall as [Vec3, Vec3];
    expect([from[0], to[0]].sort()).toEqual([2.5, 3.5]);
  });

  it('puts it in the middle of the edge', () => {
    start();
    expectPoint(snapAt(onEdge, { mode: 'edge-center', base: 'active' }), [3, 0.5, 0.5]);
  });

  it('moves straight across to the edge', () => {
    start();
    // The left front edge stands up; the way there from the origin meets it at its middle.
    const upright: Vec3 = [2.5, 0.4, 0.5];
    const settings = { mode: 'edge-perpendicular', base: 'active' } as const;
    expectPoint(snapAt(upright, settings, { aside: -3 }), [2.5, 0, 0.5]);
    // The top front edge is all to the right of the origin, so it goes to the next one near by.
    expectPoint(snapAt(onEdge, settings), [3.5, 0, 0.5]);
    expect(snapAt(onEdge, { ...settings, distance: 5 })).toEqual(OFFSET);
  });
});

describe('faces and volumes', () => {
  const onTop: Vec3 = [3.2, 0.5, 0.1];

  it('puts the base on the surface under the pointer', () => {
    start();
    expectPoint(snapAt(onTop, { mode: 'face', base: 'active' }), onTop);
    // Beside the cube there is nothing.
    expect(snapAt([5, 0, 0], { mode: 'face', base: 'active' })).toEqual(OFFSET);
  });

  it('puts it in the middle of the face', () => {
    start();
    expectPoint(snapAt(onTop, { mode: 'face-center', base: 'active' }), [3, 0.5, 0]);
  });

  it('puts it halfway through the object', () => {
    start();
    expectPoint(snapAt([3, 0, 0], { mode: 'volume', base: 'active' }), [3, 0, 0]);
  });

  it('puts it on the surface of a mesh that has no back', () => {
    const plane = editor.createMesh('builtin:plane', { worldPosition: [0, 0, 3] });
    start();
    expect(plane.name).toBe('Plane');
    expectPoint(snapAt([0.2, 0, 3.1], { mode: 'volume', base: 'active' }), [0.2, 0, 3.1]);
  });
});

describe('grid', () => {
  it('puts the nearer sides of the selection on the grid, or its position', () => {
    start();
    expectPoint(snapAt([0, 0, 0], { mode: 'grid' }), [1.5, 0.5, 0.5]);
    expectPoint(snapAt([0, 0, 0], { mode: 'grid', base: 'active' }), [2, 0, 0]);
    expectPoint(snapAt([0, 0, 0], { mode: 'grid', base: 'active', grid: 0.25 }), [2, 0.25, 0.25]);
    snap.update();
    expect(marker().hidden).toBe(true);
  });
});

describe('the marker', () => {
  it('goes away when the drag stops snapping, and when it ends', () => {
    start();
    snapAt([3, 0.5, 0], { mode: 'face' });
    snap.release();
    snap.update();
    expect(marker().hidden).toBe(true);
    snapAt([3, 0.5, 0], { mode: 'face' });
    snap.update();
    expect(marker().hidden).toBe(false);
    snap.end();
    snap.update();
    expect(marker().hidden).toBe(true);
    expect(snapAt([3, 0.5, 0], { mode: 'face' })).toEqual(OFFSET);
  });
});

describe('a drag of the Move gizmo', () => {
  it('goes through the snapper, in the axes of the gizmo', () => {
    const layer = Gizmo.createLayer(app);
    const gizmo = new OrientedTranslateGizmo(camera.camera!, layer);
    const entity = sync.entityFor(moved)!;
    entity.setEulerAngles(0, 90, 0);
    gizmo.attach([entity]);
    gizmo.setSpace('local');
    gizmo.update();
    const snapper = vi.fn((_offset: Vec3, _constraint: Constraint): Vec3 => [0, 0, -2]);
    gizmo.snap = true;
    gizmo.snapper = snapper;

    const { _shapes: shapes } = gizmo as unknown as {
      _shapes: Record<string, { meshInstances: MeshInstance[] }>;
    };
    const drag = (shape: string): void => {
      const handle = shapes[shape]!.meshInstances[0];
      const { x, y } = view.project([0, 0, 0]);
      gizmo.fire(Gizmo.EVENT_POINTERDOWN, x, y, handle);
      gizmo.fire(Gizmo.EVENT_POINTERMOVE, x + 30, y - 20, handle);
      gizmo.fire(Gizmo.EVENT_POINTERUP, x + 30, y - 20, handle);
    };

    // Turned by a quarter, the X arrow points along the world's -Z.
    drag('x');
    const [offset, constraint] = snapper.mock.lastCall!;
    expect(constraint.kind).toBe('line');
    if (constraint.kind === 'line') expectPoint(constraint.direction, [0, 0, -1]);
    expectPoint([offset[0], offset[1], 0], [0, 0, 0]);
    const { x, y, z } = entity.getPosition();
    expectPoint([x, y, z], [0, 0, -2]);

    drag('yz');
    const [, across] = snapper.mock.lastCall!;
    expect(across.kind).toBe('plane');
    if (across.kind === 'plane') expectPoint(across.normal, [0, 0, -1]);
    drag('xyz');
    expect(snapper.mock.lastCall![1]).toEqual({ kind: 'free' });

    // Without a snapper, or while it does not snap, PlayCanvas does what it always did.
    const calls = snapper.mock.calls.length;
    gizmo.snap = false;
    drag('x');
    gizmo.snap = true;
    gizmo.snapper = null;
    drag('x');
    expect(snapper).toHaveBeenCalledTimes(calls);
    gizmo.destroy();
  });
});
