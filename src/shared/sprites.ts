import { readSprite, type SpriteData } from '../main/projects/template/src/easel/sprites.js';

export type { SpriteData, SpriteFrame } from '../main/projects/template/src/easel/sprites.js';

export const SPRITE_FILE_EXTENSION = 'sprite.json';

export function isSpritePath(path: string): boolean {
  return path.endsWith(`.${SPRITE_FILE_EXTENSION}`);
}

export function parseSprite(text: string): SpriteData {
  return readSprite(JSON.parse(text));
}

export function spriteToJson(data: SpriteData): string {
  return JSON.stringify({ format: 'easel-sprite', version: 1, ...data }, null, 2) + '\n';
}
