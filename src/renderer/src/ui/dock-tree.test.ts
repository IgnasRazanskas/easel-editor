import { describe, expect, it } from 'vitest';
import {
  closePanel,
  defaultTree,
  flexOf,
  group,
  groupsOf,
  groupWith,
  movePanel,
  parseTree,
  sizingOf,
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

describe('sizingOf', () => {
  /** The `flex` of every area below the root, by the panels in it. */
  function flexes(root: DockNode): Record<string, string> {
    const panels = (node: DockNode): string =>
      groupsOf(node)
        .flatMap((g) => g.tabs)
        .join(' ');
    return Object.fromEntries(
      [...sizingOf(root)].map(([node, sizing]) => [panels(node), flexOf(node.size, sizing)]),
    );
  }

  it('keeps the panels along the sides, and gives the space left to the Scene', () => {
    expect(flexes(defaultTree())).toEqual({
      // The Hierarchy and its bar are 263 of the 1000, which are not shared.
      'hierarchy scene project': '737 1 263px',
      'hierarchy scene': '600 1 0px',
      hierarchy: '0 1 260px',
      scene: '800 1 0px',
      project: '0 1 220px',
      inspector: '0 1 320px',
    });
  });

  it('shares the space between the areas in the middle, in proportion', () => {
    const root = split(
      'x',
      0,
      group(200, 'hierarchy'),
      group(500, 'scene'),
      group(400, 'game'),
      group(300, 'inspector'),
    );
    expect(flexes(root)).toEqual({
      hierarchy: '0 1 200px',
      scene: '500 1 0px',
      game: '400 1 0px',
      inspector: '0 1 300px',
    });
  });

  it('leaves side panels in a split in the middle out of the proportion', () => {
    const row = split('x', 700, group(200, 'hierarchy'), group(497, 'scene'));
    const column = split('y', 700, row, group(220, 'project'));
    const root = split('x', 0, column, group(497, 'game'), group(300, 'inspector'));
    expect(flexes(root)).toMatchObject({
      'hierarchy scene project': '497 1 203px',
      game: '497 1 0px',
      scene: '497 1 0px',
      hierarchy: '0 1 200px',
      project: '0 1 220px',
    });
  });

  it('shares in the middle without the Scene too, and everything if nothing is there', () => {
    const [left, middle, right] = [
      group(100, 'hierarchy'),
      group(300, 'project'),
      group(200, 'console'),
    ];
    expect(flexes(split('x', 0, left, middle, right))).toEqual({
      hierarchy: '0 1 100px',
      project: '300 1 0px',
      console: '0 1 200px',
    });
    expect(flexes(split('x', 0, left, middle))).toEqual({
      hierarchy: '100 1 0px',
      project: '300 1 0px',
    });
  });

  it('takes the space of a panel along a whole side from the Scene', () => {
    const moved = movePanel(defaultTree(), 'console', {
      kind: 'split',
      beside: null,
      side: 'right',
      extent: 1600,
    });
    // The Inspector is in the middle now, and shares with the column, as wide as it was.
    expect(flexes(moved)).toMatchObject({
      'hierarchy scene project': '337 1 263px',
      scene: '400 1 0px',
      inspector: '320 1 0px',
      console: '0 1 400px',
    });
  });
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
