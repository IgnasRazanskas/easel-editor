import type { Asset } from 'playcanvas';

export interface SpriteFrame {
  name: string;
  /** Left, bottom, width and height in pixels. */
  rect: [number, number, number, number];
  pivot: [number, number];
  /** Left, bottom, right and top in pixels. */
  border: [number, number, number, number];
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
  frame: number;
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
export function spriteOptions(data: object, asset: Asset): Record<string, unknown>;
