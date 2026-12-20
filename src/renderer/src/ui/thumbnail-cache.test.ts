import { expect, test } from 'vitest';
import { ProjectLibrary } from '../core/project-library';
import { ThumbnailCache, type ThumbnailSource } from './thumbnail-cache';

async function decode(source: ThumbnailSource): Promise<string> {
  const url = source.url('face.png');
  await Promise.resolve();
  return url;
}

function project() {
  const library = new ProjectLibrary();
  const scan = (size = 1, modified = 1) =>
    library.setContents({
      assets: [],
      scripts: [],
      files: size ? [{ path: 'public/face.png', size, modified }] : [],
    });
  scan();
  return { cache: new ThumbnailCache(library), scan };
}

test('reuses previews across scans until an input changes or disappears', async () => {
  const { cache, scan } = project();
  await cache.generate('sky', decode);
  scan();
  expect(cache.get('sky')).toContain('face.png');
  scan(2);
  expect(cache.get('sky')).toBeUndefined();
  await cache.generate('sky', decode);
  scan(0);
  expect(cache.get('sky')).toBeUndefined();
  await cache.generate('sky', decode);
  expect(cache.get('sky')).toBeNull();
  scan();
  expect(cache.get('sky')).toBeUndefined();
});

test('discards a late decode after a replacement', async () => {
  const { cache, scan } = project();
  const old = cache.generate('face', decode);
  scan(1, 2);
  await old;
  expect(cache.get('face')).toBeUndefined();
});

test('bounds memory and keeps recently viewed entries', async () => {
  const { cache } = project();
  for (let i = 0; i < 256; i++) await cache.generate(String(i), decode);
  expect(cache.get('0')).toBeDefined();
  await cache.generate('256', decode);
  expect(cache.get('1')).toBeUndefined();
  expect(cache.get('0')).toBeDefined();
});
