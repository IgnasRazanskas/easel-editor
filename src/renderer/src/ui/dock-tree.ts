/** How the panels are arranged: areas with tabs, next to and above each other. No DOM in here. */

import { FORMER_PARTS } from '../../../shared/former-parts';

export const PANEL_IDS = [
  'hierarchy',
  'scene',
  'inspector',
  'project',
  'animGraph',
  'versionControl',
  'claude',
  'console',
  'game',
] as const;
export type EaselPanelId = (typeof PANEL_IDS)[number];

/** A panel of a package, by the name of the package and its own: `package:maps/library`. */
export type PackagePanelId = `package:${string}`;
export type PanelId = EaselPanelId | PackagePanelId;

export function isPanelId(value: unknown): value is PanelId {
  if ((PANEL_IDS as readonly unknown[]).includes(value)) return true;
  return typeof value === 'string' && /^package:[a-z][a-z0-9_-]*\/[\w-]+$/.test(value);
}

/** `x` puts things next to each other, `y` above each other. */
export type Axis = 'x' | 'y';
export type Side = 'left' | 'right' | 'top' | 'bottom';

/** Panels that share one area; their tabs switch between them. */
export interface DockGroup {
  kind: 'group';
  tabs: PanelId[];
  active: PanelId;
  /**
   * Width or height in pixels, along the axis of the split it is in, as last written down. An area
   * that shares space only keeps its proportion to the others (see {@link sizingOf}).
   */
  size: number;
}

/** Two or more areas next to or above each other. None of them is a split along the same axis. */
export interface DockSplit {
  kind: 'split';
  axis: Axis;
  children: DockNode[];
  size: number;
}

export type DockNode = DockGroup | DockSplit;

/** Where a panel can be moved to. `beside` is a panel that stays in the area that is meant. */
export type DockTarget =
  | { kind: 'tab'; beside: PanelId; /** Among the other tabs. */ index: number }
  | {
      kind: 'split';
      /** Null to put the panel along a whole side of the window. */
      beside: PanelId | null;
      side: Side;
      /** Width or height of what is split, in pixels. */
      extent: number;
    };

export function group(size: number, ...tabs: [PanelId, ...PanelId[]]): DockGroup {
  return { kind: 'group', tabs, active: tabs[0], size };
}

export function split(axis: Axis, size: number, ...children: DockNode[]): DockSplit {
  return { kind: 'split', axis, children, size };
}

/**
 * Unity's default layout: Hierarchy left, Scene centre, Inspector right (full height), Project
 * along the bottom. The sizes of the Scene and of what it is in do not matter, because they take
 * the space left.
 */
export function defaultTree(): DockNode {
  const top = split('x', 600, group(260, 'hierarchy'), group(800, 'scene'));
  return split('x', 0, split('y', 1000, top, group(220, 'project')), group(320, 'inspector'));
}

export function axisOf(side: Side): Axis {
  return side === 'left' || side === 'right' ? 'x' : 'y';
}

export function groupsOf(node: DockNode): DockGroup[] {
  return node.kind === 'group' ? [node] : node.children.flatMap(groupsOf);
}

export function groupWith(node: DockNode, panel: PanelId): DockGroup | undefined {
  return groupsOf(node).find((g) => g.tabs.includes(panel));
}

/** How much of `extent` a panel gets that is put next to an area, or along a side of the window. */
export function sizeAfterSplit(beside: PanelId | null, extent: number): number {
  return Math.round(extent * (beside === null ? 0.25 : 0.5));
}

/** The width of the bar between two areas. The style sheet has the same. */
const SPLITTER_PX = 3;

/** How an area takes part when its split gets more or less space. */
export interface AreaSizing {
  /** Shares what is left with the others that do, in proportion. Otherwise it keeps its size. */
  shares: boolean;
  /** Pixels of it, along the axis of its split, that are areas and bars inside it that keep theirs. */
  kept: number;
}

/** Which sides of the window an area reaches. */
type Edges = Record<Side, boolean>;

/**
 * How every area below the root is sized. Panels along the sides of the window keep their size in
 * pixels. The areas in the middle, which reach neither side of the window along the axis of their
 * split, and the ones with the Scene share the rest. If none in a split does, all of them do.
 *
 * @param childrenOf The children that are shown.
 */
export function sizingOf(
  root: DockNode,
  childrenOf = (split: DockSplit): readonly DockNode[] => split.children,
): Map<DockNode, AreaSizing> {
  const sizing = new Map<DockNode, AreaSizing>();
  /** Sizes what is in a node. Returns how much of its width and height is kept. */
  const visit = (node: DockNode, edges: Edges): Record<Axis, number> => {
    if (node.kind === 'group') return { x: 0, y: 0 };
    const children = childrenOf(node);
    const [start, end] =
      node.axis === 'x' ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
    const parts = children.map((child, i) => {
      const own = {
        ...edges,
        [start]: edges[start] && i === 0,
        [end]: edges[end] && i === children.length - 1,
      };
      const hasScene = groupWith(child, 'scene') !== undefined;
      return { child, hasScene, inMiddle: !own[start] && !own[end], own };
    });
    const noneShares = parts.every((part) => !part.hasScene && !part.inMiddle);

    const cross: Axis = node.axis === 'x' ? 'y' : 'x';
    let along = SPLITTER_PX * (children.length - 1);
    let across = 0;
    let sceneAcross: number | undefined;
    for (const { child, hasScene, inMiddle, own } of parts) {
      const kept = visit(child, own);
      const shares = hasScene || inMiddle || noneShares;
      sizing.set(child, { shares, kept: kept[node.axis] });
      along += shares ? kept[node.axis] : child.size;
      across = Math.max(across, kept[cross]);
      if (hasScene) sceneAcross = kept[cross];
    }
    // Of rows above each other, or columns next to each other, the one with the Scene counts.
    const total = { x: 0, y: 0 };
    total[node.axis] = along;
    total[cross] = sceneAcross ?? across;
    return total;
  };
  visit(root, { left: true, right: true, top: true, bottom: true });
  return sizing;
}

/**
 * The CSS `flex` of an area. What is kept inside one that shares is no part of the proportion. So
 * two areas of the same width in the middle of the window stay the same, also if one of them is in
 * a split with a side panel.
 */
export function flexOf(size: number, { shares, kept }: AreaSizing): string {
  if (!shares) return `0 1 ${size}px`;
  const basis = Math.min(kept, size);
  return `${Math.max(1, size - basis)} 1 ${basis}px`;
}

/** The arrangement after moving or reopening a panel. The one passed in stays as it is. */
export function movePanel(root: DockNode, panel: PanelId, target: DockTarget): DockNode {
  if (target.beside === panel) return root;
  const rest = closePanel(root, panel);
  if (!rest) return root;

  if (target.kind === 'tab') {
    return replaceGroup(rest, target.beside, (g) => ({
      ...g,
      tabs: [...g.tabs.slice(0, target.index), panel, ...g.tabs.slice(target.index)],
      active: panel,
    }));
  }

  const { beside, side, extent } = target;
  const size = sizeAfterSplit(beside, extent);
  const divide = (node: DockNode): DockNode => {
    const added = group(size, panel);
    const kept = { ...node, size: extent - size };
    const isFirst = side === 'left' || side === 'top';
    return tidy(split(axisOf(side), node.size, ...(isFirst ? [added, kept] : [kept, added])));
  };
  if (beside !== null) return replaceGroup(rest, beside, divide);
  return divide(takeFromScene(rest, axisOf(side), size));
}

/**
 * Makes what has the Scene narrower or lower, for a panel that goes along a whole side of the
 * window. So that panel takes its space from the Scene, and the others keep their size.
 */
function takeFromScene(node: DockNode, axis: Axis, amount: number): DockNode {
  if (node.kind === 'group') return node;
  const children = node.children.map((child) => {
    if (!groupWith(child, 'scene')) return child;
    const size = node.axis === axis ? Math.max(0, child.size - amount) : child.size;
    return takeFromScene({ ...child, size }, axis, amount);
  });
  return { ...node, children };
}

/** Removes a panel and any area it leaves empty. Null if this was the last panel. */
export function closePanel(node: DockNode, panel: PanelId): DockNode | null {
  if (node.kind === 'split') {
    return tidy({ ...node, children: node.children.flatMap((c) => closePanel(c, panel) ?? []) });
  }
  const index = node.tabs.indexOf(panel);
  if (index < 0) return node;
  const tabs = node.tabs.filter((tab) => tab !== panel);
  const next = tabs[Math.min(index, tabs.length - 1)];
  if (!next) return null;
  return { ...node, tabs, active: node.active === panel ? next : node.active };
}

function replaceGroup(
  node: DockNode,
  panel: PanelId,
  replace: (group: DockGroup) => DockNode,
): DockNode {
  if (node.kind === 'group') return node.tabs.includes(panel) ? replace(node) : node;
  return tidy({ ...node, children: node.children.map((c) => replaceGroup(c, panel, replace)) });
}

/** Removes splits that have become pointless: with one child, or inside one along the same axis. */
function tidy(node: DockSplit): DockNode {
  const children = node.children.flatMap((child) =>
    child.kind === 'split' && child.axis === node.axis ? child.children : [child],
  );
  const [only, ...others] = children;
  if (only && others.length === 0) return { ...only, size: node.size };
  return { ...node, children };
}

/**
 * Closed panels are absent from the saved arrangement. Each open panel can occur only once. It can
 * have panels of packages that are not there now, which get their places back when they are.
 */
export function parseTree(value: unknown): DockNode | null {
  const root = parseNode(withPackagePanels(value));
  if (!root) return null;
  const panels = groupsOf(root).flatMap((g) => g.tabs);
  return new Set(panels).size === panels.length ? root : null;
}

/** Gives panels that Easel had itself the names that they have in packages now. */
function withPackagePanels(value: unknown): unknown {
  if (typeof value === 'string') {
    const former = FORMER_PARTS.find(({ panel }) => panel.was === value);
    return former ? `package:${former.package}/${former.panel.is}` : value;
  }
  if (Array.isArray(value)) return value.map(withPackagePanels);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, withPackagePanels(item)]),
  );
}

function parseNode(value: unknown): DockNode | null {
  if (typeof value !== 'object' || value === null) return null;
  const { kind, size, tabs, active, axis, children } = value as Record<string, unknown>;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;

  if (kind === 'group' && Array.isArray(tabs) && tabs.every(isPanelId)) {
    return isPanelId(active) && tabs.includes(active) ? { kind, tabs, active, size } : null;
  }
  if (kind === 'split' && (axis === 'x' || axis === 'y') && Array.isArray(children)) {
    const nodes = children.flatMap((child) => parseNode(child) ?? []);
    const isValid = nodes.length === children.length && nodes.length > 1;
    return isValid ? tidy({ kind, axis, children: nodes, size }) : null;
  }
  return null;
}
