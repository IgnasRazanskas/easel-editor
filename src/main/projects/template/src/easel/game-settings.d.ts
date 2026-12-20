export interface GameSettings {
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
