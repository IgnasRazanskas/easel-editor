import {
  readSprite,
  type SpriteData,
  type SpriteFrame,
} from '../main/projects/template/src/easel/sprites.js';

export type { SpriteData, SpriteFrame } from '../main/projects/template/src/easel/sprites.js';

export const SPRITE_FILE_EXTENSION = 'sprite.json';

export function isSpritePath(path: string): boolean {
  return path.endsWith(`.${SPRITE_FILE_EXTENSION}`);
}

/** Whether a component can give a frame of a sprite like this: by its index, or by its name. */
export function isFrameRef(value: unknown): value is number | string {
  if (typeof value === 'string') return value.trim() !== '';
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * How a component gives a frame that was chosen in the editor. The pieces of an atlas are known by
 * their names, which stay the same when it is packed again with more images. The frames of other
 * sprites are known by their place in the sequence.
 */
export function frameRef(frame: SpriteFrame | undefined, index: number): number | string {
  return frame?.source === undefined ? index : frame.name;
}

/** One frame of a sprite, the way a component uses it. */
export interface SpritePiece {
  /** The path of the sprite. */
  sprite: string;
  frame: number | string;
}

/** Tells the frames of all sprites apart where one is chosen: `ui/Atlas.sprite.json#coin`. */
export function pieceKey(sprite: string, name: string): string {
  return `${sprite}#${name}`;
}

export function parseSprite(text: string): SpriteData {
  return readSprite(JSON.parse(text));
}

export function spriteToJson(data: SpriteData): string {
  return JSON.stringify({ format: 'easel-sprite', version: 1, ...data }, null, 2) + '\n';
}
