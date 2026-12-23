import { describe, expect, it } from 'vitest';
import {
  closePanel,
  defaultTree,
  flexOf,
  group,
  groupWith,
  movePanel,
  parseTree,
  split,
  type DockNode,
} from './dock-tree';

/** A short way to write an arrangement: `x(…)` side by side, `y(…)` stacked, `[…]` tabs. */
function outline(node: DockNode): string {
  if (node.kind === 'split') return `${node.axis}(${node.children.map(outline).join(' ')})`;
  return `[${node.tabs.map((tab) => (tab === node.active ? tab.toUpperCase() : tab)).join(' ')}]`;
}

describe('closePanel', () => {
  it('keeps the active tab or selects its next neighbour, then the previous one', () => {
    const root = group(0, 'hierarchy', 'scene', 'inspector');
    root.active = 'scene';
    expect(outline(closePanel(root, 'hierarchy')!)).toBe('[SCENE inspector]');
    const two = closePanel(root, 'scene')!;
    expect(outline(two)).toBe('[hierarchy INSPECTOR]');
    const last = closePanel(two, 'inspector')!;
    expect(outline(last)).toBe('[HIERARCHY]');
    expect(closePanel(last, 'hierarchy')).toBeNull();
    expect(outline(root)).toBe('[hierarchy SCENE inspector]');
  });

  it('collapses empty areas and allows the panel to reopen in another area', () => {
    const closed = closePanel(defaultTree(), 'project')!;
    expect(outline(closed)).toBe('x([HIERARCHY] [SCENE] [INSPECTOR])');
    const reopened = movePanel(closed, 'project', { kind: 'tab', beside: 'scene', index: 1 });
    expect(outline(reopened)).toBe('x([HIERARCHY] [scene PROJECT] [INSPECTOR])');
  });
});

describe('movePanel', () => {
  it('puts a panel in the tabs of another, in front, and closes the area it leaves', () => {
    const root = defaultTree();
    const moved = movePanel(root, 'inspector', { kind: 'tab', beside: 'hierarchy', index: 1 });
    expect(outline(moved)).toBe('y(x([hierarchy INSPECTOR] [SCENE]) [PROJECT])');
    expect(outline(root)).toBe('x(y(x([HIERARCHY] [SCENE]) [PROJECT]) [INSPECTOR])');
  });

  it('inserts between tabs and reorders them', () => {
    const root = split(
      'x',
      0,
      group(300, 'hierarchy', 'inspector', 'project'),
      group(800, 'scene'),
    );
    const first = movePanel(root, 'project', { kind: 'tab', beside: 'hierarchy', index: 0 });
    expect(outline(first)).toBe('x([PROJECT hierarchy inspector] [SCENE])');
    const middle = movePanel(root, 'scene', { kind: 'tab', beside: 'project', index: 1 });
    expect(outline(middle)).toBe('[hierarchy SCENE inspector project]');
  });

  it('puts a panel next to another and divides its space', () => {
    const moved = movePanel(defaultTree(), 'project', {
      kind: 'split',
      beside: 'inspector',
      side: 'bottom',
      extent: 800,
    });
    expect(outline(moved)).toBe('x([HIERARCHY] [SCENE] y([INSPECTOR] [PROJECT]))');
    expect(groupWith(moved, 'project')?.size).toBe(400);
    expect(groupWith(moved, 'inspector')?.size).toBe(400);
    // The two keep the width the Inspector had.
    expect(moved.kind === 'split' && moved.children.map((c) => c.size)[2]).toBe(320);
  });

  it('takes a tab out of an area to put it next to the others', () => {
    const root = split(
      'x',
      0,
      group(300, 'hierarchy', 'inspector'),
      group(800, 'scene', 'project'),
    );
    const moved = movePanel(root, 'hierarchy', {
      kind: 'split',
      beside: 'inspector',
      side: 'left',
      extent: 300,
    });
    expect(outline(moved)).toBe('x([HIERARCHY] [INSPECTOR] [SCENE project])');
  });

  it('puts a panel along a whole side of the window', () => {
    const moved = movePanel(defaultTree(), 'project', {
      kind: 'split',
      beside: null,
      side: 'bottom',
      extent: 800,
    });
    expect(outline(moved)).toBe('y(x([HIERARCHY] [SCENE] [INSPECTOR]) [PROJECT])');
    expect(groupWith(moved, 'project')?.size).toBe(200);
  });
});

it('gives the space that is left to the part with the Scene', () => {
  expect(flexOf([group(260, 'hierarchy'), group(800, 'scene')])).toEqual(['0 1 260px', '1 1 0px']);
  // Without it they share the space in proportion.
  expect(flexOf([group(100, 'hierarchy'), group(300, 'project')])).toEqual([
    '100 1 0px',
    '300 1 0px',
  ]);
});

describe('parseTree', () => {
  it('reads what was saved', () => {
    const tree = defaultTree();
    expect(parseTree(JSON.parse(JSON.stringify(tree)))).toEqual(tree);
  });

  it.each<[string, unknown]>([
    ['nothing', null],
    ['an empty area', { ...group(0, 'scene'), tabs: [] }],
    ['a panel twice', split('x', 0, group(100, 'scene'), group(200, 'scene'))],
    ['an unknown panel', { ...group(0, 'scene'), tabs: ['scene', 'timeline'] }],
    ['an active tab that is not there', { ...group(0, 'scene'), active: 'project' }],
    ['a size that is no number', { ...defaultTree(), size: '10' }],
  ])('refuses %s', (_, value) => {
    expect(parseTree(value)).toBeNull();
  });
});
