import type { Asset } from 'playcanvas';

export interface SpriteFrame {
  name: string;
  /** Left, bottom, width and height in pixels. */
  rect: [number, number, number, number];
  pivot: [number, number];
  /** Left, bottom, right and top in pixels. */
  border: [number, number, number, number];
  /** The image below `public` that was packed here. Only frames of packed atlases have it. */
  source?: string;
}

export interface SpriteData {
  texture: string;
  pixelsPerUnit: number;
  mode: 'simple' | 'sliced' | 'tiled';
  frames: SpriteFrame[];
}

export function readSprite(data: unknown): SpriteData;

export type SpriteSettings = {
  asset: string | null;
  animated: boolean;
  /** The index of a frame, or its name. */
  frame: number | string;
  fps: number;
  loop: boolean;
  autoplay: boolean;
  width: number;
  height: number;
  color: [number, number, number, number];
  flipX: boolean;
  flipY: boolean;
};

export const spriteDefaults: SpriteSettings;
export function frameIndex(frame: number | string, names: readonly string[]): number;
export function spriteOptions(data: object, asset: Asset): Record<string, unknown>;
