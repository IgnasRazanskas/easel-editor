import { describe, expect, it } from 'vitest';
import {
  assetTagsToJson,
  moveAssetTags,
  parseAssetTags,
  pruneAssetTags,
  updateAssetTags,
} from './asset-tags';
import { commonTags, normalizeTags, parseTagInput } from './tags';

describe('asset tags', () => {
  it('round-trips through the file, with the paths sorted', () => {
    const tags = { 'ui/b.png': ['ui'], 'a.png': ['x', 'y'] };
    const text = assetTagsToJson(tags);
    const file = JSON.parse(text) as { tags: object };
    expect(Object.keys(file.tags)).toEqual(['a.png', 'ui/b.png']);
    expect(file).toMatchObject({ format: 'easel-asset-tags', version: 1 });
    expect(parseAssetTags(text)).toEqual(tags);
  });

  it('reads what is valid and ignores the rest', () => {
    expect(parseAssetTags('not json')).toEqual({});
    expect(parseAssetTags('[]')).toEqual({});
    const text = JSON.stringify({ tags: { a: [' x ', 'x', 1, ''], b: 'no', c: [] } });
    expect(parseAssetTags(text)).toEqual({ a: ['x'] });
  });

  it('changes the tags of several assets, dropping assets that end up with none', () => {
    const before = { a: ['x'], b: ['x', 'y'] };
    const added = updateAssetTags(before, ['a', 'c'], (tags) => [...tags, 'y']);
    expect(added).toEqual({ a: ['x', 'y'], b: ['x', 'y'], c: ['y'] });
    const removed = updateAssetTags(added, ['a', 'b'], (tags) => tags.filter((t) => t !== 'x'));
    expect(removed).toEqual({ a: ['y'], b: ['y'], c: ['y'] });
    expect(updateAssetTags(removed, ['c'], () => [])).toEqual({ a: ['y'], b: ['y'] });
    expect(before).toEqual({ a: ['x'], b: ['x', 'y'] });
  });

  it('follows moved files and forgets deleted ones', () => {
    const tags = { 'old/a.png': ['x'], 'b.png': ['y'] };
    const moved = moveAssetTags(tags, new Map([['old/a.png', 'new/a.png']]));
    expect(moved).toEqual({ 'new/a.png': ['x'], 'b.png': ['y'] });
    expect(pruneAssetTags(moved, (path) => path === 'b.png')).toEqual({ 'b.png': ['y'] });
  });
});

describe('tags', () => {
  it('are cleaned up and split', () => {
    expect(normalizeTags([' a ', '', 'a', 'b'])).toEqual(['a', 'b']);
    expect(parseTagInput('enemy, boss ,, enemy')).toEqual(['enemy', 'boss']);
  });

  it('can be shared by several lists', () => {
    expect(commonTags([['a', 'b'], ['b', 'c'], ['b']])).toEqual(['b']);
    expect(commonTags([])).toEqual([]);
  });
});
