export interface GameSettings {
  preload: string[];
  loadingScreen: { title: string; image: string; background: string; accent: string };
  scriptOrder: string[];
  importMap: { imports: Record<string, string> };
  width: number;
  height: number;
  resolution: 'auto' | 'fixed';
  fillMode: 'none' | 'keep-aspect' | 'fill-window';
  antialias: boolean;
  maxPixelRatio: number;
  graphics: 'webgl2' | 'webgpu';
  input: {
    keyboard: boolean;
    mouse: boolean;
    touch: boolean;
    gamepads: boolean;
    elementInput: boolean;
  };
}

export function gameSettings(file?: unknown): GameSettings;
export function validImports(value: unknown): value is Record<string, string>;
export function paths(value: unknown): string[];
