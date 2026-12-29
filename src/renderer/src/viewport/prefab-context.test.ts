import { Mat4, Quat, Vec3 } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import { GameObject } from '../core/game-object';
import type { Vec3 as Point } from '../core/math';
import { Scene } from '../core/scene';
import { worldMatrix } from '../core/world-transform';
import { placementAround } from './prefab-context';

/** Where a point of the scene is drawn around the prefab. */
function drawnAt(placement: ReturnType<typeof placementAround>, point: Point): Point {
  const { position, rotation, scale } = placement;
  const matrix = new Mat4().setTRS(
    new Vec3(...position),
    new Quat().setFromEulerAngles(...rotation),
    new Vec3(...scale),
  );
  const drawn = matrix.transformPoint(new Vec3(...point));
  return [drawn.x, drawn.y, drawn.z].map((n) => Math.round(n * 1e6) / 1e6 || 0) as Point;
}

const inScene = (object: GameObject, point: Point): Point => {
  const p = worldMatrix(object).transformPoint(new Vec3(...point));
  return [p.x, p.y, p.z];
};

describe('the scene around a prefab', () => {
  it('moves so that the instance is where the prefab is drawn', () => {
    const scene = new Scene();
    const instance = scene.add(new GameObject('Lamp'));
    instance.transform.setPosition([5, 0, 2]);
    instance.transform.setRotation([0, 90, 0]);
    const root = new GameObject('Lamp');

    const placement = placementAround(instance, root);
    expect(drawnAt(placement, inScene(instance, [0, 0, 0]))).toEqual([0, 0, 0]);
    // What is one unit in front of the instance is one unit in front of the prefab.
    expect(drawnAt(placement, inScene(instance, [0, 0, 1]))).toEqual([0, 0, 1]);
  });

  it('follows the parent of the instance, and the turn of the prefab root', () => {
    const scene = new Scene();
    const table = scene.add(new GameObject('Table'));
    table.transform.setPosition([0, 1, 0]);
    const instance = scene.add(new GameObject('Lamp'), table);
    instance.transform.setPosition([2, 0, 0]);
    const root = new GameObject('Lamp');
    root.transform.setRotation([0, 90, 0]);

    const placement = placementAround(instance, root);
    expect(drawnAt(placement, [2, 1, 0])).toEqual([0, 0, 0]);
    // The prefab's root faces along x, so what is in front of the instance is drawn there.
    expect(drawnAt(placement, [2, 1, 1])).toEqual([1, 0, 0]);
  });

  it('goes by where UI is drawn, with its anchors', () => {
    const scene = new Scene();
    const instance = scene.add(new GameObject('Jump'), scene.add(new GameObject('Hud')));
    const placement = placementAround(instance, new GameObject('Jump'), {
      parent: new Mat4().setTRS(new Vec3(1, 0, 0), new Quat(), new Vec3(0.01, 0.01, 0.01)),
      instance: [600, -300, 0],
      root: [640, -360, 0],
    });
    expect(drawnAt(placement, [7, -3, 0])).toEqual([640, -360, 0]);
    expect(drawnAt(placement, [7, -2, 0])).toEqual([640, -260, 0]);
  });
});
