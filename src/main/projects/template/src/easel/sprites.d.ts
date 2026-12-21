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
