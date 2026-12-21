import { assetUrl } from '../../../shared/asset-url';
import { isSpritePath, type SpriteData } from '../../../shared/sprites';
import { isImagePath } from '../../../shared/texture-settings';
import type { ProjectLibrary } from '../core/project-library';
import type { GameObjectData } from '../core/serialization';
import { cubemap, PHOTO } from './asset-thumbnails';
import { h } from './dom';
import { startPointerDrag } from './pointer-drag';
import { isAudioPath, type ProjectEntry } from './project-entries';
import { ThumbnailSource } from './thumbnail-cache';
import {
  DEFAULT_VIEW,
  ThumbnailRenderer,
  type PreviewModel,
  type PreviewView,
} from './thumbnail-renderer';

/** How big 3D previews are drawn, in pixels. The panel shows them no bigger than half of that. */
const SIZE = 512;
/** Degrees turned for each pixel dragged. */
const TURN = 0.6;
const MAX_PITCH = 89;

export type PreviewRenderer = Pick<ThumbnailRenderer, 'open'>;

/** Undefined without WebGL. Call it before the viewport is made, see {@link ThumbnailRenderer}. */
export function createPreviewRenderer(): PreviewRenderer | undefined {
  if (typeof WebGL2RenderingContext === 'undefined') return undefined;
  try {
    return new ThumbnailRenderer(SIZE, 'inspector-preview');
  } catch (error) {
    console.warn('3D previews unavailable', error);
    return undefined;
  }
}

/** What a preview in 3D shows: a file, or the objects of a prefab. */
interface ModelTarget {
  path: string;
  objects?: readonly GameObjectData[];
}

/** Gets what to show, and records what that depends on. */
type FindTarget = (source: ThumbnailSource) => ModelTarget | undefined;

interface Shown {
  element: HTMLElement;
  model?: ModelPreview;
}

interface Wanted {
  /** Changes when the preview has to be made again. */
  id: string;
  create: () => Shown;
}

/**
 * The picture or player at the top of the Inspector for one file or prefab of the Project panel.
 * It keeps its element while the same thing is shown, so that audio goes on playing and a turned
 * model stays turned when the Inspector is rendered again.
 */
export class AssetPreview {
  private shown: (Shown & { id: string }) | undefined;
  /** Models are built one after the other, because they share the renderer. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly library: ProjectLibrary,
    private readonly renderer?: PreviewRenderer,
  ) {
    // These do not render the Inspector again.
    const update = (): void => this.shown?.model?.update();
    library.materials.events.on('changed', update);
    library.events.on('texture-settings-changed', update);
  }

  /** @returns The preview of an entry, or undefined if it has none. */
  show(entry: ProjectEntry | undefined): HTMLElement | undefined {
    const wanted = entry && this.wanted(entry);
    if (this.shown?.id !== wanted?.id) {
      this.shown?.model?.close();
      this.shown = wanted && { id: wanted.id, ...wanted.create() };
    }
    this.shown?.model?.update(); // a file it uses may have changed
    return this.shown?.element;
  }

  private wanted(entry: ProjectEntry): Wanted | undefined {
    const { library } = this;
    const { key, name } = entry;
    if (entry.kind === 'prefab') {
      const { id } = entry.prefab;
      return this.model(key, name, (source) => {
        const prefab = source.track(() => source.library.prefabs.find(id));
        return prefab && { path: prefab.path, objects: prefab.objects };
      });
    }
    if (entry.kind !== 'file') return undefined;
    const { path } = entry;
    if (isSpritePath(path)) {
      const sprite = library.sprites.get(path);
      const version = sprite && library.modifiedAt(sprite.texture);
      if (!sprite || version === undefined) return undefined;
      return {
        id: `${key}:${version}:${JSON.stringify(sprite)}`,
        create: () => ({ element: atlas(assetUrl(sprite.texture, version), sprite) }),
      };
    }
    // Materials, and the textures that browsers cannot show.
    if (library.materials.get(path) || (isImagePath(path) && !PHOTO.test(path))) {
      return this.model(key, name, () => ({ path }));
    }
    const version = library.modifiedAt(path);
    if (version === undefined) return undefined;
    const src = assetUrl(path, version);
    const id = `${key}:${version}`;
    if (PHOTO.test(path)) return { id, create: () => ({ element: image(src) }) };
    if (isAudioPath(path)) return { id, create: () => ({ element: player(src, name) }) };
    return undefined;
  }

  private model(key: string, name: string, find: FindTarget): Wanted | undefined {
    const { library, renderer } = this;
    if (!renderer) return undefined;
    const schedule = (job: () => Promise<void>): void => {
      this.queue = this.queue.then(job).catch((error) => console.warn('Preview failed', error));
    };
    return {
      id: `${key}:3d`,
      create: () => {
        const model = new ModelPreview(library, renderer, name, find, schedule);
        return { element: model.element, model };
      },
    };
  }
}

/** A canvas with something in 3D, which dragging with the left button turns. */
class ModelPreview {
  private readonly canvas: HTMLCanvasElement;
  readonly element = h('div', { class: 'details-model' });
  private readonly view: PreviewView = { ...DEFAULT_VIEW };
  private model: PreviewModel | null = null;
  /** What the model was built from. */
  private source: ThumbnailSource | undefined;
  private closed = false;

  constructor(
    private readonly library: ProjectLibrary,
    private readonly renderer: PreviewRenderer,
    name: string,
    private readonly find: FindTarget,
    private readonly schedule: (job: () => Promise<void>) => void,
  ) {
    const size = String(SIZE);
    const attrs = { width: size, height: size, role: 'img', 'aria-label': `Preview of ${name}` };
    this.canvas = h('canvas', { attrs });
    this.element.append(this.canvas);
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.model?.turnable) return;
      e.preventDefault();
      startPointerDrag(this.canvas, e, { move: (dx, dy) => this.turn(dx, dy) });
    });
  }

  /** Builds the model, again if a file of it has changed. The angle stays. */
  update(): void {
    this.schedule(() => this.build());
  }

  close(): void {
    this.closed = true;
    this.release();
  }

  private async build(): Promise<void> {
    if (this.closed || this.source?.current()) return;
    this.release();
    const source = new ThumbnailSource(this.library);
    let model: PreviewModel | null = null;
    let picture: string | null = null;
    try {
      const target = this.find(source);
      if (target) {
        model = await this.renderer.open(source, target.path, target.objects);
        // A prefab without meshes may still have a cubemap, as its thumbnail shows.
        if (!model && target.objects) picture = await cubemap(source, target.objects);
      }
    } catch (error) {
      console.warn('Cannot preview', error);
    }
    if (this.closed) {
      model?.close();
      return;
    }
    this.source = source;
    this.model = model;
    const shown = model
      ? this.canvas
      : picture
        ? image(picture)
        : h('div', { class: 'details-note', text: 'Nothing to preview' });
    if (this.element.firstChild !== shown) this.element.replaceChildren(shown);
    this.canvas.classList.toggle('turnable', model?.turnable === true);
    this.paint();
  }

  private turn(dx: number, dy: number): void {
    this.view.yaw -= dx * TURN;
    this.view.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.view.pitch + dy * TURN));
    this.paint();
  }

  private paint(): void {
    if (!this.model) return;
    const drawn = this.model.draw(this.model.turnable ? this.view : undefined);
    const ctx = this.canvas.getContext('2d');
    ctx?.clearRect(0, 0, SIZE, SIZE);
    ctx?.drawImage(drawn, 0, 0);
  }

  private release(): void {
    this.model?.close();
    this.model = null;
  }
}

function image(src: string): HTMLElement {
  return h('img', { class: 'details-preview', attrs: { src, alt: '', draggable: 'false' } });
}

function player(src: string, name: string): HTMLElement {
  return h('audio', {
    class: 'details-audio',
    attrs: {
      src,
      controls: '',
      controlslist: 'nodownload',
      preload: 'metadata',
      'aria-label': `Preview of ${name}`,
    },
  });
}

/** The image of a sprite or texture atlas, with a box around each of its frames. */
function atlas(src: string, { frames }: SpriteData): HTMLElement {
  const picture = h('img', { attrs: { src, alt: '', draggable: 'false' } });
  const ns = 'http://www.w3.org/2000/svg';
  const boxes = document.createElementNS(ns, 'svg');
  picture.addEventListener('load', () => {
    const { naturalWidth, naturalHeight } = picture;
    boxes.setAttribute('viewBox', `0 0 ${naturalWidth} ${naturalHeight}`);
    boxes.replaceChildren(
      ...frames.map(({ rect: [x, y, width, height] }) => {
        const box = document.createElementNS(ns, 'rect');
        // Frames are counted from the bottom left of the image.
        const top = naturalHeight - y - height;
        for (const [key, value] of Object.entries({ x, y: top, width, height })) {
          box.setAttribute(key, String(value));
        }
        return box;
      }),
    );
  });
  const sheet = h('div', { class: 'details-atlas-sheet' }, picture);
  sheet.append(boxes);
  return h('div', { class: 'details-atlas' }, sheet);
}
