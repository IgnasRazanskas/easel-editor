import { describe, expect, it } from 'vitest';
import type { Quad } from '../core/ui-anchors';
import { ANCHOR_DOTS, dragAnchor, hasDot, type AnchorStops } from './anchor-gizmo';

const centre: Quad = [0.5, 0.5, 0.5, 0.5];
const free: AnchorStops = { magnets: [[], []], reach: [0, 0], steps: false };

describe('dragAnchor', () => {
  it('moves all of it by the dot, and stays inside', () => {
    const dot = { x: 0, y: 0 } as const;
    expect(dragAnchor(centre, dot, [0.1234, -0.2], free)).toEqual([0.623, 0.3, 0.623, 0.3]);
    expect(dragAnchor(centre, dot, [3, -3], free)).toEqual([1, 0, 1, 0]);
  });

  it('moves one corner by an arrow, which never crosses the others', () => {
    const topRight = { x: 1, y: 1 } as const;
    expect(dragAnchor(centre, topRight, [0.25, 0.5], free)).toEqual([0.5, 0.5, 0.75, 1]);
    expect(dragAnchor(centre, topRight, [-0.25, 0.1], free)).toEqual([0.5, 0.5, 0.5, 0.6]);
    expect(dragAnchor([0, 0, 1, 1], { x: -1, y: -1 }, [0.2, 0], free)).toEqual([0.2, 0, 1, 1]);
  });

  it('stops at magnets and at the other side', () => {
    const near: AnchorStops = { magnets: [[0, 0.3125], [0]], reach: [0.02, 0.02], steps: false };
    const dot = { x: 0, y: 0 } as const;
    expect(dragAnchor(centre, dot, [-0.2, -0.49], near)).toEqual([0.3125, 0, 0.3125, 0]);
    const right = { x: 1, y: 0 } as const;
    expect(dragAnchor([0.4, 0, 1, 0], right, [-0.59, 0], near)).toEqual([0.4, 0, 0.4, 0]);
    const steps: AnchorStops = { ...near, steps: true };
    expect(dragAnchor(centre, dot, [-0.19, 0.06], steps)).toEqual([0.3, 0.55, 0.3, 0.55]);
  });
});

it('has a dot where arrows meet', () => {
  const dots = (anchor: Quad) => ANCHOR_DOTS.filter((dot) => hasDot(anchor, dot));
  expect(dots(centre)).toEqual([{ x: 0, y: 0 }]);
  expect(dots([0, 1, 1, 1])).toEqual([
    { x: 1, y: 0 },
    { x: -1, y: 0 },
  ]);
  expect(dots([0, 0, 1, 1])).toEqual([]);
});
