import {
  lightSettings,
  sceneSettings,
} from '../../../main/projects/template/src/easel/lighting.js';
import type { ProjectLibrary } from '../core/project-library';
import type { GameObjectData, SceneData } from '../core/serialization';
import { h } from './dom';
import { easelFile, type ProjectEntry } from './project-entries';
import { ThumbnailCache, type ThumbnailSource } from './thumbnail-cache';

const SIZE = 192;
const PHOTO = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;

/** Only visible tiles compete for decoding time. Rebuilding the grid drops queued work. */
export class AssetThumbnails {
  private readonly cache: ThumbnailCache;
  private readonly tiles = new Map<Element, ProjectEntry>();
  private readonly pending = new Set<Element>();
  private busy = false;
  private readonly observer = new IntersectionObserver((changes) => {
    for (const { target, isIntersecting } of changes) {
      if (!this.tiles.has(target)) continue;
      if (isIntersecting) this.pending.add(target);
      else this.pending.delete(target);
    }
    void this.process();
  });

  constructor(library: ProjectLibrary) {
    this.cache = new ThumbnailCache(library);
  }

  clear(): void {
    this.observer.disconnect();
    this.tiles.clear();
    this.pending.clear();
  }

  watch(tile: HTMLElement, entry: ProjectEntry): void {
    if (
      entry.kind !== 'prefab' &&
      !(
        entry.kind === 'file' &&
        (PHOTO.test(entry.path) || easelFile(entry.path)?.type === 'Scene')
      )
    )
      return;
    this.tiles.set(tile, entry);
    this.observer.observe(tile);
  }

  private async process(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const tile of this.pending) {
        this.pending.delete(tile);
        const entry = this.tiles.get(tile)!;
        if (this.cache.get(entry.key) === undefined) {
          await this.cache.generate(entry.key, (source) => draw(entry, source));
          if (!this.tiles.has(tile)) continue;
        }
        const src = this.cache.get(entry.key);
        if (src) tile.replaceChildren(h('img', { attrs: { src, alt: '', draggable: 'false' } }));
      }
    } finally {
      this.busy = false;
    }
  }
}

async function draw(entry: ProjectEntry, source: ThumbnailSource): Promise<string | null> {
  if (entry.kind === 'prefab') {
    const prefab = source.track(() => source.library.prefabs.find(entry.prefab.id));
    return prefab ? cubemap(source, prefab.objects) : null;
  }
  if (entry.kind !== 'file') return null;
  const url = source.url(entry.path);
  if (PHOTO.test(entry.path)) {
    const image = await decode(url);
    const scale = SIZE / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const ctx = canvas();
    ctx.drawImage(image, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
    return ctx.canvas.toDataURL();
  }
  const scene = (await (await fetch(url)).json()) as SceneData;
  return cubemap(source, scene.objects, sceneSettings(scene.settings).skybox);
}

function canvas(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

async function decode(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/** A horizontal cross in the same +X, -X, +Y, -Y, +Z, -Z order as Scene Settings. */
const FACE_POSITIONS = [
  [2, 1],
  [0, 1],
  [1, 0],
  [1, 2],
  [1, 1],
  [3, 1],
] as const;

async function cubemap(
  source: ThumbnailSource,
  objects: readonly GameObjectData[],
  skybox?: (string | null)[],
): Promise<string | null> {
  const faces = skybox?.every(Boolean)
    ? skybox
    : objects
        .flatMap((object) => object.components)
        .filter((component) => component.type === 'light')
        .map(lightSettings)
        .find((light) => light.lightType === 'point' && light.cookieFaces.every(Boolean))
        ?.cookieFaces;
  if (!faces) return null;
  const urls = faces.map((path) => source.url(path!));
  const images = await Promise.all(urls.map(decode));
  const size = images[0]!.naturalWidth;
  if (!images.every((image) => image.naturalWidth === size && image.naturalHeight === size))
    return null;
  const ctx = canvas();
  const side = SIZE / 4;
  FACE_POSITIONS.forEach(([x, y], i) =>
    ctx.drawImage(images[i]!, x * side, (y + 0.5) * side, side, side),
  );
  return ctx.canvas.toDataURL();
}
