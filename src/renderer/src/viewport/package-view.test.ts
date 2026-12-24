// @vitest-environment jsdom
import { BoundingBox, Ray, Vec3 as PcVec3, type AppBase, type Layer } from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import type { Vec3 } from '../core/math';
import type { Draw, ToolPointer } from '../extensions/editor-api';
import type { DrawnMeshes } from './drawn-meshes';
import {
  boxEdges,
  colorOf,
  intersectPlane,
  PackageView,
  type PackageToolHandlers,
} from './package-view';
import type { ViewProjection } from './view-projection';

describe('intersectPlane', () => {
  it('finds where a ray meets a plane in front of it', () => {
    expect(intersectPlane([1, 5, 2], [0, -1, 0], [9, 1, 9], [0, 1, 0])).toEqual([1, 1, 2]);
    expect(intersectPlane([1, 5, 2], [0, 1, 0], [0, 1, 0], [0, 1, 0])).toBeNull();
    expect(intersectPlane([1, 5, 2], [1, 0, 0], [0, 1, 0], [0, 1, 0])).toBeNull();
  });
});

describe('boxEdges', () => {
  it('has the two ends of all 12 edges', () => {
    const points = boxEdges([0, 0, 0], [1, 2, 3]);
    const edges = Array.from({ length: 12 }, (_, i) => points.slice(i * 2, i * 2 + 2));
    const lengths = edges.map(([a, b]) => Math.hypot(...a!.map((v, i) => v - b![i]!)));
    expect(points).toHaveLength(24);
    expect(lengths.toSorted()).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    expect(new Set(edges.map(String)).size).toBe(12);
  });
});

describe('colorOf', () => {
  it('reads both ways to write a color, and is white otherwise', () => {
    expect(colorOf('#ff0000').toString(false)).toBe('#ff0000');
    expect(colorOf([0, 1, 0]).toString(false)).toBe('#00ff00');
    expect(colorOf(undefined).toString(false)).toBe('#ffffff');
    expect(colorOf('red').toString(false)).toBe('#ffffff');
  });
});

describe('PackageView', () => {
  const editor = new Editor();
  const container = document.createElement('div');
  const canvas = document.createElement('canvas');
  const drawLines = vi.fn();
  let calls: string[];
  let view: PackageView;
  let last: ToolPointer;

  /** Looks straight down from a height of 10; a pixel is one unit. */
  const projection = {
    near: 0.1,
    ray: (x: number, y: number) => new Ray(new PcVec3(x, 10, y), new PcVec3(0, -1, 0)),
    project: ([x, y, z]: Vec3) => ({ x, y: z, depth: 10 - y }),
  };
  /** A triangle at a height of 2. */
  const mesh = {
    object: { id: 'roof' },
    bounds: new BoundingBox(new PcVec3(5, 2, 5), new PcVec3(5, 0, 5)),
    positions: [0, 2, 0, 10, 2, 0, 0, 2, 10],
    indices: null,
  };

  const tool = (changes: Partial<PackageToolHandlers> = {}): PackageToolHandlers => {
    const note =
      (name: string) =>
      (pointer: ToolPointer): void => {
        last = pointer;
        calls.push(`${name} ${pointer.x},${pointer.y}${pointer.isDown ? ' held' : ''}`);
      };
    return {
      cursor: 'crosshair',
      pointerDown: note('down'),
      pointerMove: note('move'),
      pointerUp: note('up'),
      cancel: () => void calls.push('cancel'),
      keyDown: (e) => e.key === 'q',
      wheel: (steps, pointer) => {
        calls.push(`wheel ${steps}${pointer.isDown ? ' held' : ''}`);
        return pointer.isDown;
      },
      draw: () => undefined,
      ...changes,
    };
  };
  const mouse = (target: EventTarget, type: string, x: number, y: number, button = 0): void => {
    const init = { clientX: x, clientY: y, button, bubbles: true };
    target.dispatchEvent(Object.assign(new MouseEvent(type, init), { pointerId: 1 }));
  };
  const press = (key: string): boolean =>
    !container.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );

  beforeEach(() => {
    calls = [];
    document.body.replaceChildren(container);
    container.replaceChildren(canvas);
    view = new PackageView({
      editor,
      app: { drawLines } as unknown as AppBase,
      view: projection as unknown as ViewProjection,
      meshes: { of: () => [mesh] } as unknown as DrawnMeshes,
      canvas,
      container,
      layer: {} as Layer,
      isNavigating: () => false,
    });
  });
  afterEach(() => view.dispose());

  it('gives the active tool the left button, also when it is released outside', () => {
    mouse(canvas, 'pointerdown', 1, 1);
    view.tool = tool();
    expect(canvas.style.cursor).toBe('crosshair');
    mouse(canvas, 'pointermove', 2, 1);
    mouse(document.body, 'pointermove', 3, 1);
    mouse(canvas, 'pointerdown', 4, 1, 2);
    mouse(canvas, 'pointerdown', 4, 1);
    mouse(document.body, 'pointermove', 5, 1);
    mouse(document.body, 'pointerup', 6, 1);
    mouse(document.body, 'pointerup', 7, 1);
    expect(calls).toEqual(['move 2,1', 'down 4,1 held', 'move 5,1 held', 'up 6,1']);
    view.tool = null;
    expect(canvas.style.cursor).toBe('');
  });

  it('tells a tool where the mouse is', () => {
    view.tool = tool();
    mouse(canvas, 'pointermove', 2, 3);
    expect(last.onGround()).toEqual([2, 0, 3]);
    expect(last.onGround(4)).toEqual([2, 4, 3]);
    expect(last.hit()).toEqual({ id: 'roof', point: [2, 2, 3], normal: [0, 1, 0], distance: 8 });
    expect(last.hit({ filter: (id) => id !== 'roof' })).toBeNull();
    mouse(canvas, 'pointermove', 9, 9);
    expect(last.hit()).toBeNull();
  });

  it('cancels a drag with Escape first, and leaves the tool after that', () => {
    editor.setPackageTool('maps/block');
    view.tool = tool();
    mouse(canvas, 'pointerdown', 1, 1);
    expect(press('Escape')).toBe(true);
    expect(calls).toEqual(['down 1,1 held', 'cancel']);
    expect(editor.packageTool).toBe('maps/block');
    expect(press('Escape')).toBe(true);
    expect(editor.packageTool).toBeNull();
  });

  it('keeps the keys that a tool uses from the editor', () => {
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    view.tool = tool();
    expect(press('q')).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    expect(press('w')).toBe(false);
    expect(heard).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', heard);
  });

  it('draws with every frame until that is stopped', () => {
    const drawing = (draw: Draw): void => {
      draw.path(
        [
          [0, 0, 0],
          [1, 0, 0],
          [1, 0, 1],
        ],
        '#ff0000',
        true,
      );
      draw.label([4, 0, 5], '2 × 3 m');
      draw.label([4, 20, 5], 'behind the camera');
    };
    const stop = view.addDrawing(drawing);
    view.update();
    expect(drawLines).toHaveBeenCalledOnce();
    expect(drawLines.mock.calls[0]![0]).toHaveLength(6);
    const labels = (): (string | null)[] =>
      [...container.querySelectorAll('.scene-label')].map((label) => label.textContent);
    expect(labels()).toEqual(['2 × 3 m']);
    stop();
    view.update();
    expect(labels()).toEqual([]);
  });

  it('gives the wheel to the tool first, and to the camera if the tool does not use it', () => {
    const onCamera = vi.fn();
    canvas.addEventListener('wheel', onCamera);
    const turn = (target: EventTarget, deltaY: number): boolean =>
      !target.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
    turn(canvas, -100);
    view.tool = tool();
    expect(turn(canvas, 50)).toBe(false);
    expect(turn(document.body, 100)).toBe(false);
    expect(calls).toEqual(['wheel -0.5']);
    expect(onCamera).toHaveBeenCalledTimes(2);
    mouse(canvas, 'pointerdown', 3, 4);
    calls = [];
    expect(turn(canvas, -100)).toBe(true);
    expect(turn(document.body, 100)).toBe(true);
    expect(calls).toEqual(['wheel 1 held', 'wheel -1 held']);
    expect(onCamera).toHaveBeenCalledTimes(2);
  });
});
