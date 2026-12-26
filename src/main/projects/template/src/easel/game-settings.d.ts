export const RESERVED_LAYERS: readonly string[];
export const TRANSPARENT_SORTS: readonly ['back-to-front', 'front-to-back', 'manual', 'none'];
export const TICK_RATES: readonly [60, 30];
export type TransparentSort = (typeof TRANSPARENT_SORTS)[number];

export interface GameSettings {
  /** Image below `public` that stands for the game, or empty. Build Game makes its favicon of it. */
  icon: string;
  batchGroups: { name: string; dynamic: boolean; maxAabbSize: number }[];
  layers: { name: string; transparentSort: TransparentSort }[];
  preload: string[];
  loadingScreen: { title: string; image: string; background: string; accent: string };
  scriptOrder: string[];
  /** Named groups of scripts, shown by the editor. `before` places a group with no scripts. */
  scriptGroups: { name: string; scripts: string[]; before?: string }[];
  importMap: { imports: Record<string, string> };
  width: number;
  height: number;
  resolution: 'auto' | 'fixed';
  fillMode: 'none' | 'keep-aspect' | 'fill-window';
  antialias: boolean;
  maxPixelRatio: number;
  graphics: 'webgl2' | 'webgpu';
  /** Steps of physics, rules and prediction in a second. The server of the game reads it too. */
  tickRate: (typeof TICK_RATES)[number];
  input: {
    keyboard: boolean;
    mouse: boolean;
    touch: boolean;
    gamepads: boolean;
    elementInput: boolean;
  };
}

export function gameSettings(file?: unknown): GameSettings;
/** Reads `public/game-settings.json` in the game, with defaults for what is missing. */
export function readGameSettings(): Promise<GameSettings>;
export function validImports(value: unknown): value is Record<string, string>;
export function paths(value: unknown): string[];
