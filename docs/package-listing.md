# Listing packages on a website

A [package](packages.md) describes itself in the `package.json` at the top of its repository:
title, text, keywords, images and screenshots. The Package Manager of Easel shows it, and a website
that lists packages can read the same file. Nothing has to be uploaded or registered for it.

```json
{
  "name": "map-prototyper",
  "displayName": "Map Prototyper",
  "description": "Blocks out maps in the Scene view.\nDrag boxes, then cut doors and windows.",
  "version": "1.2.0",
  "author": "Ada",
  "license": "MIT",
  "homepage": "https://ada.example/map-prototyper",
  "keywords": ["map", "level design", "blockout"],
  "thumbnail": "images/cover.png",
  "screenshots": [
    "images/blocks.png",
    { "image": "images/door.png", "caption": "Cutting a door in a wall" }
  ]
}
```

## Fields

Every field is optional. The names are those of npm, except `displayName`, `thumbnail` and
`screenshots`. A value of another type than the one below counts as missing.

| Field         | Type                        | Meaning                                                                | Limit                |
| ------------- | --------------------------- | ---------------------------------------------------------------------- | -------------------- |
| `name`        | text                        | The suggested name in code. A scope such as `@ada/` is not part of it. | 214 characters       |
| `displayName` | text                        | The title. Without it, show `name` or the name of the repository.      | 80 characters        |
| `description` | text                        | What it is for, as plain text. `\n` starts a new line.                 | 2000 characters      |
| `version`     | text                        | For people to read. The [tag](packages.md#online-packages) decides.    | 40 characters        |
| `author`      | text, or `{ "name": text }` | Who made it. Other fields of the object are ignored.                   | 120 characters       |
| `license`     | text                        | Such as `MIT`                                                          | 60 characters        |
| `homepage`    | text                        | An address that starts with `https://`. Others are ignored.            | 500 characters       |
| `keywords`    | list of texts               | For searching. Compared in lower case, without duplicates.             | 20, of 40 characters |
| `thumbnail`   | path                        | The image next to the title. `""` for none.                            | 2 MB                 |
| `screenshots` | list                        | Pictures of the package in use, in the order to show them              | 8 images, 2 MB each  |

Longer text is cut off, and more keywords and screenshots than that are left out.

### Images

- A path is relative to `package.json` and stays inside the package: `images/cover.png` or
  `./images/cover.png`. Paths that start with `/`, have `..` in them, and web addresses are ignored.
- The types are `.png`, `.jpg`, `.jpeg`, `.webp` and `.avif`. Others are ignored, also `.gif`, `.svg`
  and videos.
- Without `thumbnail`, it is `thumbnail.png`, `thumbnail.jpg` or `thumbnail.webp` next to
  `package.json`, the first that exists.
- A screenshot is a path, or an object with `image` (the path) and `caption` (plain text of at most
  200 characters, optional). An image that is listed twice is shown once.
- Any size in pixels works. Screenshots of 1600 × 900 and a square thumbnail of 256 × 256 look
  sharp and stay small. Easel crops them to fit in lists and shows a screenshot whole when it is
  clicked.
- Keep images outside `assets/`, so that they do not become part of games.

Easel has no command that takes screenshots. Use that of the system: **Win+Shift+S** on Windows,
**Shift+Cmd+4** on macOS.

## Reading it on a website

The repository of a package has one package, with `package.json` at the top. For a public
repository on GitHub:

1. Get the tags, newest version first, and take the one that Easel suggests: the highest number
   without a suffix such as `-beta.1`. Tags that are not
   [a version](packages.md#online-packages) do not count. Without any, take the default branch.
2. Read `package.json` at that tag, and check it with the [reader](#the-reader).
3. The address of an image is its path at the same tag.

```js
import { readPackageListing } from './package-listing.js';

/** @param repository Such as `ada/map-prototyper`. @param tag Such as `v1.2.0`, or a branch. */
export async function loadPackage(repository, tag) {
  const base = `https://raw.githubusercontent.com/${repository}/${encodeURIComponent(tag)}/`;
  const urlOf = (path) => base + path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(urlOf('package.json'));
  const listing = readPackageListing(response.ok ? await response.json() : {});
  return {
    ...listing,
    title: listing.title ?? listing.name ?? repository.split('/')[1],
    // Try them in this order: the first that loads is the image.
    thumbnails: listing.thumbnails.map(urlOf),
    screenshots: listing.screenshots.map(({ image, caption }) => ({ url: urlOf(image), caption })),
    // What a user pastes in Packages ▸ Add from Git… of Easel.
    address: `https://github.com/${repository}`,
  };
}
```

A package that [extends the editor](editor-packages.md) has a file `editor/index.js`, or `index` with
[another ending for code](editor-packages.md#files-and-imports). Tell visitors, because its code runs
in Easel itself, and Easel asks them whether to allow it. `package.json` does not say it, so look at
the files of the repository:

```js
/** @param tag Such as `v1.2.0`, or a branch. */
export async function extendsEditor(repository, tag) {
  const address = `https://api.github.com/repos/${repository}/contents/editor?ref=${encodeURIComponent(tag)}`;
  const response = await fetch(address);
  const files = response.ok ? await response.json() : [];
  return (
    Array.isArray(files) && files.some(({ name }) => /^index\.([cm]?[jt]s|[jt]sx)$/.test(name))
  );
}
```

To find packages by themselves, give repositories the topic `easel-package` on GitHub and search
for it: `https://api.github.com/search/repositories?q=topic:easel-package`. This is an agreement for
websites. Easel does not look at topics, and has no list of all packages.

Show every text as text and not as HTML: it is written by the author of the package.

### The reader

[`src/shared/package-listing.ts`](../src/shared/package-listing.ts) is what Easel itself reads the
file with. It depends on nothing else, so a website can copy it and always agree with Easel. It has
`readPackageListing(data)`, which takes the parsed `package.json`, whatever is in it, and never
throws. The result has the fields that are there and valid, cut to the limits above:

```json
{
  "name": "map-prototyper",
  "title": "Map Prototyper",
  "description": "Blocks out maps in the Scene view.\nDrag boxes, then cut doors and windows.",
  "version": "1.2.0",
  "author": "Ada",
  "license": "MIT",
  "homepage": "https://ada.example/map-prototyper",
  "keywords": ["map", "level design", "blockout"],
  "thumbnails": ["images/cover.png"],
  "screenshots": [
    { "image": "images/blocks.png" },
    { "image": "images/door.png", "caption": "Cutting a door in a wall" }
  ]
}
```

`keywords`, `thumbnails` and `screenshots` are always lists, which can be empty. The limits are
exported too: `LISTING_LENGTHS`, `MAX_KEYWORDS`, `MAX_SCREENSHOTS` and `MAX_IMAGE_BYTES`. The size of
an image is not known from the file, so a website that wants to keep to `MAX_IMAGE_BYTES` has to look
at the image itself.
