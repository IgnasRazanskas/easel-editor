import { describe, expect, it } from 'vitest';
import { dragRect, resizeCursor, resizeScreen, type RectState } from './rect-gizmo';

const centered: RectState = {
  width: 160,
  height: 48,
  anchor: [0.5, 0.5, 0.5, 0.5],
  pivot: [0.5, 0.5],
  margin: [0, 0, 0, 0],
};

describe('dragRect', () => {
  it('moves the whole rectangle from the inside', () => {
    expect(dragRect(centered, { x: 0, y: 0 }, [10, -4])).toEqual({
      width: 160,
      height: 48,
      margin: [0, 0, 0, 0],
      shift: [10, -4],
    });
  });

  it('keeps the opposite corner in place when a corner is dragged', () => {
    const edit = dragRect(centered, { x: 1, y: 1 }, [20, 10]);
    expect(edit.width).toBe(180);
    expect(edit.height).toBe(58);
    // The centered pivot goes half the way, so the bottom left corner stays at (-80, -24).
    expect(edit.shift).toEqual([10, 5]);
    expect(edit.shift[0] - edit.width / 2).toBe(-80);
    expect(edit.shift[1] - edit.height / 2).toBe(-24);
  });

  it('moves the left edge by the drag and keeps the right one', () => {
    const state: RectState = { ...centered, pivot: [0, 0.5] };
    const edit = dragRect(state, { x: -1, y: 0 }, [30, 99]);
    expect(edit.width).toBe(130);
    expect(edit.height).toBe(48);
    // The pivot is on the left edge, so it follows it all the way.
    expect(edit.shift).toEqual([30, 0]);
  });

  it('keeps the pivot when it is on the edge that stays', () => {
    const state: RectState = { ...centered, pivot: [0, 0] };
    expect(dragRect(state, { x: 1, y: 1 }, [40, 2]).shift).toEqual([0, 0]);
  });

  it('never makes the size negative', () => {
    const shrunk = dragRect(centered, { x: 1, y: -1 }, [-500, 500]);
    expect(shrunk.width).toBe(0);
    expect(shrunk.height).toBe(0);
    // The left and top edges stayed where they were.
    expect(shrunk.shift[0] - shrunk.width / 2).toBe(-80);
    expect(shrunk.shift[1] + shrunk.height / 2).toBe(24);
  });

  it('changes the margins on a stretched axis instead of the size and position', () => {
    const stretched: RectState = {
      width: 300,
      height: 48,
      anchor: [0, 0.5, 1, 0.5],
      pivot: [0.5, 0.5],
      margin: [10, 0, 10, 0],
    };
    expect(dragRect(stretched, { x: 1, y: 1 }, [5, 6])).toEqual({
      width: 305,
      height: 54,
      margin: [10, 0, 5, 0],
      shift: [0, 3],
    });
    expect(dragRect(stretched, { x: -1, y: 0 }, [5, 0]).margin).toEqual([15, 0, 10, 0]);
    expect(dragRect(stretched, { x: 0, y: 0 }, [5, 2])).toEqual({
      width: 300,
      height: 48,
      margin: [15, 0, 5, 0],
      shift: [0, 2],
    });
  });
});

describe('resizeScreen', () => {
  const screen = { width: 320, height: 180 };

  it('goes in whole units and keeps the opposite side in place', () => {
    const edit = resizeScreen(screen, { x: -1, y: 1 }, [-10.4, 20.6]);
    expect([edit.width, edit.height]).toEqual([330, 201]);
    expect(edit.shift).toEqual([-5, 10.5]);
  });

  it('keeps the axis the handle does not touch and stops at 1', () => {
    const edit = resizeScreen(screen, { x: 1, y: 0 }, [-500, 99]);
    expect([edit.width, edit.height]).toEqual([1, 180]);
    expect(edit.shift).toEqual([-159.5, 0]);
    expect(resizeScreen(screen, { x: -1, y: -1 }, [500, 500])).toMatchObject({
      width: 1,
      height: 1,
    });
  });
});

describe('resizeCursor', () => {
  it('points along the direction of the handle', () => {
    expect(resizeCursor(1, 0)).toBe('ew-resize');
    expect(resizeCursor(-1, 0)).toBe('ew-resize');
    expect(resizeCursor(0, 1)).toBe('ns-resize');
    expect(resizeCursor(1, 1)).toBe('nwse-resize');
    expect(resizeCursor(-1, -1)).toBe('nwse-resize');
    expect(resizeCursor(1, -1)).toBe('nesw-resize');
  });
});
