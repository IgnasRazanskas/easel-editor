/**
 * What a package says about itself for people to read, from the `package.json` in its folder. The
 * Package Manager shows it, and so can a website that lists packages: this file needs nothing else,
 * so it can be copied there. See docs/package-listing.md.
 */

/** A picture of the package in use. */
export interface ListedScreenshot {
  /** The path of the image inside the package, with forward slashes, such as `images/map.png`. */
  image: string;
  caption?: string;
}

/** Every value is checked and cut to length. What is missing or wrong is left out. */
export interface PackageListing {
  /** The name on npm, which can have a scope. Easel suggests it as the name in code. */
  name?: string;
  /** `displayName` in the file. */
  title?: string;
  description?: string;
  version?: string;
  author?: string;
  license?: string;
  /** An `https` address. */
  homepage?: string;
  /** In lower case, without duplicates. */
  keywords: string[];
  /** Where the image can be, in the order to try. Empty if the package wants none. */
  thumbnails: string[];
  screenshots: ListedScreenshot[];
}

/** The longest texts. The rest is cut off: it is not a title or a caption anymore. */
export const LISTING_LENGTHS = {
  name: 214,
  displayName: 80,
  description: 2000,
  version: 40,
  author: 120,
  license: 60,
  homepage: 500,
  keyword: 40,
  caption: 200,
} as const;

export const MAX_KEYWORDS = 20;
export const MAX_SCREENSHOTS = 8;
/** For each image. A larger one is not shown. */
export const MAX_IMAGE_BYTES = 2_000_000;

/** Used when the file does not name an image. */
const DEFAULT_THUMBNAILS = ['thumbnail.png', 'thumbnail.jpg', 'thumbnail.webp'];
const IMAGE_TYPE = /\.(?:png|jpe?g|webp|avif)$/i;

/** @param data What is in the `package.json`. Anything can be in there. */
export function readPackageListing(data: unknown): PackageListing {
  const file = (data !== null && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  // npm also allows an author with a name, an address and so on.
  const author = file['author'] as { name?: unknown } | null | undefined;
  const homepage = textOf(file['homepage'], LISTING_LENGTHS.homepage);
  const { thumbnail } = file;
  const named = typeof thumbnail === 'string' ? [thumbnail] : DEFAULT_THUMBNAILS;
  const listing: PackageListing = {
    ...only('name', textOf(file['name'], LISTING_LENGTHS.name)),
    ...only('title', textOf(file['displayName'], LISTING_LENGTHS.displayName)),
    ...only('description', textOf(file['description'], LISTING_LENGTHS.description)),
    ...only('version', textOf(file['version'], LISTING_LENGTHS.version)),
    ...only('author', textOf(author?.name ?? author, LISTING_LENGTHS.author)),
    ...only('license', textOf(file['license'], LISTING_LENGTHS.license)),
    ...only('homepage', homepage && /^https:\/\/\S+$/i.test(homepage) ? homepage : undefined),
    keywords: keywordsOf(file['keywords']),
    thumbnails: named.map(imagePath).filter((path) => path !== null),
    screenshots: screenshotsOf(file['screenshots']),
  };
  return listing;
}

/**
 * The path of an image inside the package. Null for anything else: packages can come from anyone,
 * so they only get to show images of their own.
 */
export function imagePath(value: unknown): string | null {
  if (typeof value !== 'string' || !IMAGE_TYPE.test(value)) return null;
  const path = value
    .trim()
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/+)+/, '');
  // A colon is part of a web address or a drive.
  if (path.startsWith('/') || /[:\0]/.test(path)) return null;
  const parts = path.split('/');
  return parts.some((part) => part === '' || part === '.' || part === '..') ? null : path;
}

function screenshotsOf(value: unknown): ListedScreenshot[] {
  if (!Array.isArray(value)) return [];
  const found = new Map<string, ListedScreenshot>();
  for (const entry of value as unknown[]) {
    const { image, caption } =
      typeof entry === 'string'
        ? { image: entry, caption: undefined }
        : ((entry ?? {}) as { image?: unknown; caption?: unknown });
    const path = imagePath(image);
    if (path === null || found.has(path)) continue;
    found.set(path, { image: path, ...only('caption', textOf(caption, LISTING_LENGTHS.caption)) });
    if (found.size === MAX_SCREENSHOTS) break;
  }
  return [...found.values()];
}

function keywordsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const words = value.map((word) => textOf(word, LISTING_LENGTHS.keyword)?.toLowerCase());
  const known = words.filter((word) => word !== undefined);
  return [...new Set(known)].slice(0, MAX_KEYWORDS);
}

function textOf(value: unknown, maxLength: number): string | undefined {
  return (typeof value === 'string' && value.trim().slice(0, maxLength)) || undefined;
}

function only<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
}
