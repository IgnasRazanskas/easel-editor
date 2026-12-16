import { describe, expect, it } from 'vitest';
import { dropZoneAt, type GroupBox } from './dock-drag';

// Hierarchy and Inspector share the left 400 pixels, the Scene has the other 600.
const dock = { x: 0, y: 30, width: 1000, height: 620 };
const left: GroupBox = {
  tabs: [
    { panel: 'hierarchy', rect: { x: 0, y: 30, width: 80, height: 20 } },
    { panel: 'inspector', rect: { x: 80, y: 30, width: 80, height: 20 } },
  ],
  bar: { x: 0, y: 30, width: 400, height: 20 },
  content: { x: 0, y: 50, width: 400, height: 600 },
};
const right: GroupBox = {
  tabs: [{ panel: 'scene', rect: { x: 400, y: 30, width: 60, height: 20 } }],
  bar: { x: 400, y: 30, width: 600, height: 20 },
  content: { x: 400, y: 50, width: 600, height: 600 },
};
const zoneAt = (panel: Parameters<typeof dropZoneAt>[0], x: number, y: number) =>
  dropZoneAt(panel, x, y, dock, [left, right]);

describe('dropZoneAt', () => {
  it('inserts a tab where the mouse is in the bar', () => {
    const at = (x: number) => zoneAt('scene', x, 42)?.target;
    expect(at(30)).toEqual({ kind: 'tab', beside: 'inspector', index: 0 });
    expect(at(60)).toEqual({ kind: 'tab', beside: 'inspector', index: 1 });
    expect(at(300)).toEqual({ kind: 'tab', beside: 'inspector', index: 2 });
    expect(zoneAt('scene', 60, 42)?.preview).toMatchObject({ x: 79, width: 2 });
  });

  it('adds a tab in the middle of an area, and splits it near its sides', () => {
    expect(zoneAt('hierarchy', 700, 350)).toEqual({
      target: { kind: 'tab', beside: 'scene', index: 1 },
      preview: right.content,
    });
    expect(zoneAt('hierarchy', 700, 600)).toEqual({
      target: { kind: 'split', beside: 'scene', side: 'bottom', extent: 600 },
      preview: { x: 400, y: 350, width: 600, height: 300 },
    });
  });

  it('goes along the whole window at its sides', () => {
    expect(zoneAt('hierarchy', 995, 350)).toEqual({
      target: { kind: 'split', beside: null, side: 'right', extent: 1000 },
      preview: { x: 750, y: 30, width: 250, height: 620 },
    });
  });

  it('does nothing where the panel is already, or outside', () => {
    expect(zoneAt('scene', 700, 350)).toBeNull();
    expect(zoneAt('scene', 420, 350)).toBeNull();
    expect(zoneAt('hierarchy', 200, 350)).toBeNull();
    expect(zoneAt('hierarchy', 200, 10)).toBeNull();
    // But it can leave the tabs it is in.
    expect(zoneAt('hierarchy', 200, 645)?.target).toMatchObject({
      beside: null,
      side: 'bottom',
    });
    expect(zoneAt('hierarchy', 200, 600)?.target).toMatchObject({
      beside: 'inspector',
      side: 'bottom',
    });
  });
});
