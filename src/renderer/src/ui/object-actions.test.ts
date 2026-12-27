import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LightComponent } from '../core/components/light';
import { Editor } from '../core/editor';
import type { Vec3 } from '../core/math';
import { defaultOrbit, forward, lookingFrom, up } from '../viewport/camera-math';
import { runObjectAction, type ActionView } from './object-actions';

let editor: Editor;
let view: ActionView;
let lookFrom: ReturnType<typeof vi.fn<ActionView['lookFrom']>>;

beforeEach(() => {
  editor = new Editor();
  lookFrom = vi.fn<ActionView['lookFrom']>();
  view = {
    cameraPose: () => ({ position: [1, 2, 3], rotation: [-30, 45, 0] }),
    pivot: [4, 0, 0],
    drawsObjects: true,
    lookFrom,
    lowestPoint: () => -0.5,
  };
});

function expectVector(actual: Readonly<Vec3>, expected: Vec3): void {
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i]!, 4));
}

/** An object below a parent that is moved, turned and scaled. */
function child() {
  const parent = editor.createEmpty();
  parent.transform.set({ position: [10, 0, 0], rotation: [0, 90, 0], scale: [2, 2, 2] });
  return editor.createEmpty({ parent });
}

describe('object actions', () => {
  it('puts an object where the view is, also below a parent', () => {
    const object = child();
    runObjectAction(editor, view, 'set-to-view');
    runObjectAction(editor, view, 'view-to-object');
    const [position, ahead] = lookFrom.mock.calls[0]!;
    expectVector(position, [1, 2, 3]);
    expectVector(ahead, forward(45, -30));
    expect(object.transform.scale).toEqual([1, 1, 1]);
  });

  it('points a spot light where the view looks', () => {
    const object = editor.createEmpty();
    object.addComponent(new LightComponent({ lightType: 'spot' }));
    view.cameraPose = () => ({ position: [0, 0, 0], rotation: [0, 0, 0] });
    runObjectAction(editor, view, 'set-to-view');
    expectVector(object.transform.rotation, [90, 0, 0]);
    runObjectAction(editor, view, 'view-to-object');
    expectVector(lookFrom.mock.calls[0]![1], [0, 0, -1]);
  });

  it('moves several objects to the view center as a group, in one undo step', () => {
    const a = editor.createEmpty({ select: false });
    const b = editor.createEmpty({ select: false });
    b.transform.setPosition([2, 0, 0]);
    editor.setSelection([a, b]);
    runObjectAction(editor, view, 'move-to-view-center');
    expectVector(a.transform.position, [3, 0, 0]);
    expectVector(b.transform.position, [5, 0, 0]);
    editor.undo();
    expectVector(a.transform.position, [0, 0, 0]);
    expectVector(b.transform.position, [2, 0, 0]);
  });

  it('moves to the active object, but never what the active object is inside of', () => {
    const active = child();
    const other = editor.createEmpty({ select: false });
    editor.setSelection([active.parent!, other, active]);
    runObjectAction(editor, view, 'move-to-active');
    expectVector(other.transform.position, [10, 0, 0]);
    expectVector(active.parent!.transform.position, [10, 0, 0]);
  });

  it('snaps to the grid and drops to the ground', () => {
    const object = editor.createEmpty();
    object.transform.setPosition([1.4, 2.6, -0.7]);
    runObjectAction(editor, view, 'snap-to-grid');
    expectVector(object.transform.position, [1, 3, -1]);
    runObjectAction(editor, view, 'drop-to-ground');
    // It draws down to -0.5, which is 3.5 below it.
    expectVector(object.transform.position, [1, 3.5, -1]);
  });

  it('does nothing that needs the view without one', () => {
    const object = editor.createEmpty();
    object.transform.setPosition([1, 1, 1]);
    runObjectAction(editor, null, 'set-to-view');
    expect(object.transform.position).toEqual([1, 1, 1]);
    runObjectAction(editor, null, 'move-to-origin');
    expect(object.transform.position).toEqual([0, 0, 0]);
  });
});

describe('lookingFrom', () => {
  it.each([
    [35, -25],
    [-120, 40],
    [50, -90],
    [-70, 90],
  ])('finds yaw %d and pitch %d again', (yaw, pitch) => {
    const state = lookingFrom(defaultOrbit(), [0, 5, 0], forward(yaw, pitch), up(yaw, pitch));
    expect(state.yaw).toBeCloseTo(yaw, 4);
    expect(state.pitch).toBeCloseTo(pitch, 4);
  });
});
