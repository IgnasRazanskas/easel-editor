import { expect, it } from 'vitest';
import { MAX_KEYWORDS, MAX_SCREENSHOTS, readPackageListing } from './package-listing';

it('reads what a package says about itself', () => {
  const listing = readPackageListing({
    name: '@ada/map-prototyper',
    displayName: ' Map Prototyper ',
    description: 'Blocks out maps.',
    version: '1.2.0',
    author: { name: 'Ada', email: 'ada@example.com' },
    license: 'MIT',
    homepage: 'https://example.com/maps',
    keywords: ['Map', 'map', ' blocks ', 5],
    thumbnail: './images/cover.png',
    screenshots: ['images/a.png', { image: 'images\\b.webp', caption: ' Cutting a door ' }],
  });
  expect(listing).toEqual({
    name: '@ada/map-prototyper',
    title: 'Map Prototyper',
    description: 'Blocks out maps.',
    version: '1.2.0',
    author: 'Ada',
    license: 'MIT',
    homepage: 'https://example.com/maps',
    keywords: ['map', 'blocks'],
    thumbnails: ['images/cover.png'],
    screenshots: [{ image: 'images/a.png' }, { image: 'images/b.webp', caption: 'Cutting a door' }],
  });
});

it('leaves out what is missing or wrong', () => {
  const nothing = {
    keywords: [],
    thumbnails: ['thumbnail.png', 'thumbnail.jpg', 'thumbnail.webp'],
    screenshots: [],
  };
  for (const data of [undefined, null, 5, 'text', [], {}]) {
    expect(readPackageListing(data)).toEqual(nothing);
  }
  const wrong = { displayName: 5, author: null, homepage: 'javascript:alert(1)', keywords: 'map' };
  expect(readPackageListing({ ...wrong, license: {}, screenshots: 'a.png' })).toEqual(nothing);
  expect(readPackageListing({ thumbnail: '' }).thumbnails).toEqual([]);
});

it('only lists images inside the package', () => {
  const wrong = [
    '../secret.png',
    'images/../../secret.png',
    '/secret.png',
    'C:\\secret.png',
    'https://example.com/a.png',
    'index.js',
    'images//a.png',
    null,
    { caption: 'No image' },
  ];
  const listing = readPackageListing({ screenshots: [...wrong, 'a.JPG', './a.JPG'] });
  expect(listing.screenshots).toEqual([{ image: 'a.JPG' }]);
});

it('limits how much there is', () => {
  const many = Array.from({ length: 50 }, (_, i) => `${i}.png`);
  const listing = readPackageListing({
    displayName: 'x'.repeat(500),
    keywords: many,
    screenshots: many.map((image) => ({ image, caption: 'x'.repeat(500) })),
  });
  expect(listing.title).toHaveLength(80);
  expect(listing.keywords).toHaveLength(MAX_KEYWORDS);
  expect(listing.screenshots).toHaveLength(MAX_SCREENSHOTS);
  expect(listing.screenshots[0]?.caption).toHaveLength(200);
});
