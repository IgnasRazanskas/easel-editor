import { assetUrl } from '../../../shared/asset-url';
import type { SpriteData } from '../../../shared/sprites';
import { frame, packAtlas } from '../core/atlas';
import type { ProjectLibrary } from '../core/project-library';
import { nameOf } from './project-entries';

export function spriteSource(path: string): boolean {
  return /\.(png|jpe?g|webp|avif)$/i.test(path);
}

export function imageName(path: string): string {
  return (
    nameOf(path)
      .replace(/\.[^.]+$/, '')
      .trim() || 'Frame'
  );
}

/** Single images are already sheets. Multiple images get a new PNG with extruded edges. */
export async function packSprite(
  library: ProjectLibrary,
  paths: string[],
  png: string,
): Promise<{ data: SpriteData; atlas?: Uint8Array }> {
  const images = await Promise.all(
    paths.map(async (path) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = assetUrl(path, library.fileVersion(path) ?? 0);
      try {
        await image.decode();
      } catch {
        throw new Error('Could not read ' + path);
      }
      return {
        image,
        name: imageName(path),
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
    }),
  );
  const defaults = { pixelsPerUnit: 100, mode: 'simple' } as const;
  if (images.length === 1) {
    const { name, width, height } = images[0]!;
    return {
      data: { ...defaults, texture: paths[0]!, frames: [frame(name, [0, 0, width, height])] },
    };
  }
  const { width, height, frames } = packAtlas(images);
  // Tells the editor which pieces to use where these images are chosen.
  frames.forEach((packed, i) => (packed.source = paths[i]!));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  frames.forEach(({ rect: [x, bottom, w, h] }, i) => {
    const { image } = images[i]!;
    // PlayCanvas measures up from the bottom. Canvas measures down from the top.
    const y = height - bottom - h;
    // Include a copy of the outermost pixels on all four sides and corners.
    for (const [sx, dx, sw] of [
      [0, x - 1, 1],
      [0, x, w],
      [w - 1, x + w, 1],
    ] as const) {
      for (const [sy, dy, sh] of [
        [0, y - 1, 1],
        [0, y, h],
        [h - 1, y + h, 1],
      ] as const) {
        ctx.drawImage(image, sx, sy, sw, sh, dx, dy, sw, sh);
      }
    }
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (!blob) throw new Error('Could not encode the atlas PNG.');
  return {
    data: { ...defaults, texture: png, frames },
    atlas: new Uint8Array(await blob.arrayBuffer()),
  };
}
