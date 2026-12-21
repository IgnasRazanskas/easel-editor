/**
 * What moves snap to: whole steps from where the drag started (`increment`), the points of a world
 * grid (`grid`), or a part of another mesh near the pointer.
 */
export type SnapMode =
  | 'increment'
  | 'grid'
  | 'vertex'
  | 'edge'
  | 'face'
  | 'volume'
  | 'edge-center'
  | 'edge-perpendicular'
  | 'face-center';

/** Every snap mode, in the order of the toolbar's menu. */
export const SNAP_MODES: readonly SnapMode[] = [
  'increment',
  'grid',
  'vertex',
  'edge',
  'face',
  'volume',
  'edge-center',
  'edge-perpendicular',
  'face-center',
];

/**
 * The point of the selection that lands on what a move snaps to: its point closest to that
 * (`closest`), the middle of its bounds (`center`), the average position of the selected objects
 * (`median`) or the position of the active one (`active`).
 */
export type SnapBase = 'closest' | 'center' | 'median' | 'active';

/** Every snap base, in the order of the toolbar's menu. */
export const SNAP_BASES: readonly SnapBase[] = ['closest', 'center', 'median', 'active'];

/** How gizmo drags snap, and whether they always do. */
export interface SnapSettings {
  /** Snap every drag. Holding `Ctrl` snaps a drag while this is off. */
  enabled: boolean;
  /** What moves snap to. Rotations and scale go in steps in every mode. */
  mode: SnapMode;
  /** What of the selection snaps, in every mode but `increment`. */
  base: SnapBase;
  /** Units a move goes in, in the `increment` mode. */
  move: number;
  /** Degrees a rotation goes in. */
  rotate: number;
  /** Steps of the scale factor, such as 0.1 for 1, 1.1, 1.2… */
  scale: number;
  /** Units between the points of the grid, in the `grid` mode. */
  grid: number;
  /** How near the pointer, in CSS pixels, a vertex or an edge has to be to snap to it. */
  distance: number;
}

/** The settings that are numbers. */
export type SnapAmount = 'move' | 'rotate' | 'scale' | 'grid' | 'distance';

export const SNAP_AMOUNTS: readonly SnapAmount[] = ['move', 'rotate', 'scale', 'grid', 'distance'];

export const DEFAULT_SNAP: Readonly<SnapSettings> = {
  enabled: false,
  mode: 'increment',
  base: 'closest',
  move: 1,
  rotate: 15,
  scale: 0.1,
  grid: 1,
  distance: 24,
};

/** The smallest and largest amount that can be set. */
export const SNAP_LIMITS: Readonly<Record<SnapAmount, { min: number; max: number }>> = {
  move: { min: 0.001, max: 1000 },
  rotate: { min: 0.1, max: 180 },
  scale: { min: 0.001, max: 100 },
  grid: { min: 0.001, max: 1000 },
  distance: { min: 1, max: 500 },
};

/** True for a number that can be an amount: finite and above 0, before it is kept within limits. */
export function isSnapAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Keeps an amount within its limits. */
export function clampSnapAmount(amount: SnapAmount, value: number): number {
  const { min, max } = SNAP_LIMITS[amount];
  return Math.min(max, Math.max(min, value));
}

/** Reads snap settings from a file. What is missing or not valid gets its default. */
export function parseSnapSettings(value: unknown): SnapSettings {
  const record: Record<string, unknown> =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const { enabled, mode, base } = record;
  const settings: SnapSettings = {
    ...DEFAULT_SNAP,
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_SNAP.enabled,
    mode: SNAP_MODES.find((m) => m === mode) ?? DEFAULT_SNAP.mode,
    base: SNAP_BASES.find((b) => b === base) ?? DEFAULT_SNAP.base,
  };
  for (const amount of SNAP_AMOUNTS) {
    const n = record[amount];
    if (isSnapAmount(n)) settings[amount] = clampSnapAmount(amount, n);
  }
  return settings;
}
