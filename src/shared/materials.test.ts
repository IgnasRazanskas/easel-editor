import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATERIAL,
  isMaterialPath,
  materialName,
  materialToJson,
  parseMaterial,
  type MaterialData,
} from './materials';

const file = (fields: object): string =>
  JSON.stringify({ format: 'easel-material', version: 1, ...fields });

describe('material files', () => {
  it('hold only what differs from the defaults', () => {
    expect(JSON.parse(materialToJson(DEFAULT_MATERIAL))).toEqual({
      format: 'easel-material',
      version: 1,
    });
    const material: MaterialData = {
      ...DEFAULT_MATERIAL,
      color: [1, 0.5, 0],
      colorMap: 'textures/wood.png',
      blend: 'alpha',
      secondUv: ['occlusionMap'],
    };
    const text = materialToJson(material);
    expect(JSON.parse(text)).toEqual({
      format: 'easel-material',
      version: 1,
      color: [1, 0.5, 0],
      colorMap: 'textures/wood.png',
      blend: 'alpha',
      secondUv: ['occlusionMap'],
    });
    expect(parseMaterial(text)).toEqual(material);
  });

  it('say what is wrong with them', () => {
    expect(() => parseMaterial('{')).toThrow(/Not valid JSON/);
    expect(() => parseMaterial('{}')).toThrow(/Not an Easel material/);
    expect(() => parseMaterial(file({ version: 2 }))).toThrow(/version 2/);
    expect(() => parseMaterial(file({ gloss: 2 }))).toThrow('gloss must be a number from 0 to 1');
    expect(() => parseMaterial(file({ color: [1, 1] }))).toThrow(/color must be a list of 3/);
    expect(() => parseMaterial(file({ blend: 'glass' }))).toThrow(/blend must be one of opaque/);
    expect(() => parseMaterial(file({ colorMap: 4 }))).toThrow(/colorMap must be the path/);
  });

  it('are named after their file', () => {
    expect(isMaterialPath('a/Red.material.json')).toBe(true);
    expect(isMaterialPath('a/Red.json')).toBe(false);
    expect(materialName('a/Red.material.json')).toBe('Red');
  });
});
