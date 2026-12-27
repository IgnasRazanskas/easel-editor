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
  /** Width or height in pixels, along the axis of the split it is in. */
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
 * along the bottom. The sizes around the Scene do not matter, because it takes the space left.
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

/** The CSS `flex` of each child of a split. The one with the Scene in it takes the space left. */
export function flexOf(children: readonly DockNode[]): string[] {
  const hasScene = children.map((child) => groupWith(child, 'scene') !== undefined);
  if (!hasScene.includes(true)) return children.map((child) => `${child.size} 1 0px`);
  return children.map((child, i) => (hasScene[i] ? '1 1 0px' : `0 1 ${child.size}px`));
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
  return beside === null ? divide(rest) : replaceGroup(rest, beside, divide);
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
