/** The steps gizmo drags snap to, and whether they always do. */
export interface SnapSettings {
  /** Snap every drag. Holding `Ctrl` snaps a drag while this is off. */
  enabled: boolean;
  /** Units a move goes in. */
  move: number;
  /** Degrees a rotation goes in. */
  rotate: number;
  /** Steps of the scale factor, such as 0.1 for 1, 1.1, 1.2… */
  scale: number;
}

export type SnapStep = 'move' | 'rotate' | 'scale';

export const SNAP_STEPS: readonly SnapStep[] = ['move', 'rotate', 'scale'];

export const DEFAULT_SNAP: Readonly<SnapSettings> = {
  enabled: false,
  move: 1,
  rotate: 15,
  scale: 0.1,
};

/** The smallest and largest step that can be set. */
export const SNAP_LIMITS: Readonly<Record<SnapStep, { min: number; max: number }>> = {
  move: { min: 0.001, max: 1000 },
  rotate: { min: 0.1, max: 180 },
  scale: { min: 0.001, max: 100 },
};

/** True for a number that can be a step: finite and above 0, before it is kept within limits. */
export function isStep(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Keeps a step within its limits. */
export function clampSnapStep(step: SnapStep, value: number): number {
  const { min, max } = SNAP_LIMITS[step];
  return Math.min(max, Math.max(min, value));
}

/** Reads snap settings from a file. What is missing or not valid gets its default. */
export function parseSnapSettings(value: unknown): SnapSettings {
  const record: Record<string, unknown> =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const step = (name: SnapStep): number => {
    const n = record[name];
    return isStep(n) ? clampSnapStep(name, n) : DEFAULT_SNAP[name];
  };
  const { enabled } = record;
  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_SNAP.enabled,
    move: step('move'),
    rotate: step('rotate'),
    scale: step('scale'),
  };
}
