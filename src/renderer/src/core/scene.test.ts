import { describe, expect, it, vi } from 'vitest';
import { GameObject } from './game-object';
import type { Vec3 } from './math';
import { Scene, type SceneChange } from './scene';
import { worldPosition } from './world-transform';

function expectVec3Close(actual: Readonly<Vec3>, expected: Vec3): void {
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i] ?? NaN, 5));
}

describe('Scene', () => {
  it('adds root objects and children and finds them by id', () => {
    const scene = new Scene();
    const parent = scene.add(new GameObject('Parent'));
    const child = scene.add(new GameObject('Child'), parent);
    expect(scene.roots).toEqual([parent]);
    expect(parent.children).toEqual([child]);
    expect(child.parent).toBe(parent);
    expect(scene.findById(child.id)).toBe(child);
    expect([...scene.objects()].map((o) => o.name)).toEqual(['Parent', 'Child']);
  });

  it('removes a whole subtree', () => {
    const scene = new Scene();
    const parent = scene.add(new GameObject('Parent'));
    const child = scene.add(new GameObject('Child'), parent);
    const changes: SceneChange[] = [];
    scene.events.on('change', (c) => changes.push(c));
    scene.remove(parent);
    expect(scene.roots).toEqual([]);
    expect(scene.size).toBe(0);
    expect(child.scene).toBeNull();
    expect(changes).toEqual([{ kind: 'object-removed', object: parent, parent: null, index: 0 }]);
  });

  it('rejects adding an object twice and parents from another scene', () => {
    const scene = new Scene();
    const object = scene.add(new GameObject());
    expect(() => scene.add(object)).toThrow(/already in a scene/);
    const other = new Scene().add(new GameObject());
    expect(() => scene.add(new GameObject(), other)).toThrow(/not in this scene/);
  });

  it('refuses to parent an object under itself or its descendants', () => {
    const scene = new Scene();
    const a = scene.add(new GameObject('A'));
    const b = scene.add(new GameObject('B'), a);
    expect(() => scene.setParent(a, a)).toThrow(/itself or one of its children/);
    expect(() => scene.setParent(a, b)).toThrow(/itself or one of its children/);
  });

  it('keeps the world position when reparenting by default', () => {
    const scene = new Scene();
    const parent = scene.add(new GameObject('Parent'));
    parent.transform.set({ position: [10, 0, 0], rotation: [0, 90, 0], scale: [2, 2, 2] });
    const child = scene.add(new GameObject('Child'));
    child.transform.setPosition([1, 2, 3]);

    scene.setParent(child, parent);
    expect(child.parent).toBe(parent);
    expectVec3Close(worldPosition(child), [1, 2, 3]);
    expectVec3Close(child.transform.scale, [0.5, 0.5, 0.5]);

    scene.setParent(child, null);
    expectVec3Close(child.transform.position, [1, 2, 3]);
    expectVec3Close(child.transform.rotation, [0, 0, 0]);
    expectVec3Close(child.transform.scale, [1, 1, 1]);
  });

  it('can keep the local transform instead', () => {
    const scene = new Scene();
    const parent = scene.add(new GameObject('Parent'));
    parent.transform.setPosition([5, 0, 0]);
    const child = scene.add(new GameObject('Child'));
    child.transform.setPosition([1, 0, 0]);
    scene.setParent(child, parent, { keepWorldTransform: false });
    expect(child.transform.position).toEqual([1, 0, 0]);
    expectVec3Close(worldPosition(child), [6, 0, 0]);
  });

  it('reorders siblings, accounting for the moved object', () => {
    const scene = new Scene();
    const [a, b, c] = ['A', 'B', 'C'].map((n) => scene.add(new GameObject(n)));
    // Move A to just before C (index 2 before the move).
    scene.setParent(a!, null, { index: 2 });
    expect(scene.roots.map((o) => o.name)).toEqual(['B', 'A', 'C']);
    scene.setParent(c!, null, { index: 0 });
    expect(scene.roots.map((o) => o.name)).toEqual(['C', 'B', 'A']);
    expect(scene.siblingIndex(b!)).toBe(1);
  });

  it('emits object-moved when reparenting', () => {
    const scene = new Scene();
    const a = scene.add(new GameObject('A'));
    const b = scene.add(new GameObject('B'));
    const listener = vi.fn();
    scene.events.on('change', listener);
    scene.setParent(b, a);
    expect(listener).toHaveBeenCalledWith({
      kind: 'object-moved',
      object: b,
      oldParent: null,
      oldIndex: 1,
      newParent: a,
      newIndex: 0,
    });
  });
});
