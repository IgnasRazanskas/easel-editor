import { assetUrl } from '../../../shared/asset-url';
import { isSpritePath, type SpriteData } from '../../../shared/sprites';
import { isFontPath } from '../../../shared/font-settings';
import { isImagePath } from '../../../shared/texture-settings';
import { isClipPath } from '../../../shared/models/model-files';
import { prefabFor } from '../core/animated-objects';
import type { ProjectLibrary } from '../core/project-library';
import type { GameObjectData } from '../core/serialization';
import { cubemap, PHOTO } from './asset-thumbnails';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { OpenClip } from './open-clip';
import { startPointerDrag } from './pointer-drag';
import { isAudioPath, type ProjectEntry } from './project-entries';
import { ThumbnailSource } from './thumbnail-cache';
import {
  DEFAULT_VIEW,
  ThumbnailRenderer,
  type PreviewClip,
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
  /** What moves the objects. */
  clip?: PreviewClip;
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
  private library: ProjectLibrary | undefined;
  private readonly followed = new WeakSet<ProjectLibrary>();
  /** The moment at which an animation clip is shown. */
  readonly clip = new OpenClip();

  constructor(private readonly renderer?: PreviewRenderer) {
    this.clip.onMoved = () => this.shown?.model?.paint();
  }

  /**
   * @param library Where the files of the entry are. That of a running game can have other materials.
   * @returns The preview of an entry, or undefined if it has none.
   */
  show(library: ProjectLibrary, entry: ProjectEntry | undefined): HTMLElement | undefined {
    const isSame = library === this.library;
    this.library = library;
    this.follow(library);
    const wanted = entry && this.wanted(library, entry);
    if (!isSame || this.shown?.id !== wanted?.id) {
      this.shown?.model?.close();
      this.shown = wanted && { id: wanted.id, ...wanted.create() };
    }
    this.shown?.model?.update(); // a file it uses may have changed
    return this.shown?.element;
  }

  /** These changes do not render the Inspector again. */
  private follow(library: ProjectLibrary): void {
    if (this.followed.has(library)) return;
    this.followed.add(library);
    const update = (): void => this.shown?.model?.update();
    library.materials.events.on('changed', update);
    library.events.on('texture-settings-changed', update);
    library.events.on('font-settings-changed', update);
  }

  private wanted(library: ProjectLibrary, entry: ProjectEntry): Wanted | undefined {
    const { key, name } = entry;
    if (entry.kind === 'prefab') {
      const { id } = entry.prefab;
      return this.model(library, key, name, (source) => {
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
    // Materials, fonts, and the textures that browsers cannot show.
    const isDrawn = isFontPath(path) || (isImagePath(path) && !PHOTO.test(path));
    if (library.materials.get(path) || isDrawn) {
      return this.model(library, key, name, () => ({ path }));
    }
    if (isClipPath(path) && prefabFor(library, path)) {
      return this.model(library, key, name, (source) => {
        const prefab = source.track(() => prefabFor(source.library, path)?.prefab);
        const object = source.track(() => prefabFor(source.library, path)?.object);
        if (!prefab || !object) return undefined;
        return { path: prefab.path, objects: prefab.objects, clip: { path, object: object.id } };
      });
    }
    const version = library.modifiedAt(path);
    if (version === undefined) return undefined;
    const src = assetUrl(path, version);
    const id = `${key}:${version}`;
    if (PHOTO.test(path)) return { id, create: () => ({ element: image(src) }) };
    if (isAudioPath(path)) return { id, create: () => ({ element: player(src, name) }) };
    return undefined;
  }

  private model(
    library: ProjectLibrary,
    key: string,
    name: string,
    find: FindTarget,
  ): Wanted | undefined {
    const { renderer } = this;
    if (!renderer) return undefined;
    const schedule = (job: () => Promise<void>): void => {
      this.queue = this.queue.then(job).catch((error) => console.warn('Preview failed', error));
    };
    return {
      id: `${key}:3d`,
      create: () => {
        const model = new ModelPreview(library, renderer, name, find, schedule, this.clip);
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
    private readonly clip: Readonly<Pick<OpenClip, 'time'>>,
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
        model = await this.renderer.open(source, target.path, target.objects, target.clip);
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

  paint(): void {
    if (!this.model) return;
    this.model.pose?.(this.clip.time);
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

/** A player in the style of the editor, over an audio element that has no controls of its own. */
function player(src: string, name: string): HTMLElement {
  const audio = h('audio', { attrs: { src, preload: 'metadata' } });
  const play = h('button', { class: 'icon-button', attrs: { type: 'button' } });
  const repeat = h('button', { class: 'icon-button', attrs: { type: 'button' } });
  const mute = h('button', { class: 'icon-button', attrs: { type: 'button' } });
  const seek = range('details-audio-seek', 'Seek');
  const volume = range('details-audio-volume', 'Volume');
  const time = h('span', { class: 'details-audio-time' });
  let failed = false;
  let frame = 0;

  const showButton = (button: HTMLButtonElement, label: string, name: IconName): void => {
    if (button.title === label) return;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.replaceChildren(icon(name));
  };
  const showPosition = (): void => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    seek.disabled = failed || duration === 0;
    seek.max = String(duration);
    fill(seek, audio.currentTime);
    const text = failed ? 'Cannot play' : `${clock(audio.currentTime)} / ${clock(duration)}`;
    time.textContent = text;
    seek.setAttribute('aria-valuetext', text);
  };
  const showVolume = (): void => {
    const level = audio.muted ? 0 : audio.volume;
    showButton(mute, level ? 'Mute' : 'Unmute', level ? 'sound' : 'soundOff');
    fill(volume, level);
  };
  const showRepeat = (): void => {
    showButton(repeat, 'Repeat', 'repeat');
    repeat.setAttribute('aria-pressed', String(audio.loop));
  };
  // The events of the element are too far apart to move the bar smoothly.
  const follow = (): void => {
    showPosition();
    if (!audio.paused) frame = requestAnimationFrame(follow);
  };
  const showState = (): void => {
    showButton(play, audio.paused ? 'Play' : 'Pause', audio.paused ? 'play' : 'pause');
    cancelAnimationFrame(frame);
    follow();
  };

  play.addEventListener('click', () => {
    if (!audio.paused) audio.pause();
    else audio.play().catch((error) => console.warn('Cannot play', error));
  });
  repeat.addEventListener('click', () => {
    audio.loop = !audio.loop;
    showRepeat();
  });
  mute.addEventListener('click', () => {
    const silent = audio.muted || audio.volume === 0;
    if (silent && audio.volume === 0) audio.volume = 1;
    audio.muted = !silent;
  });
  seek.addEventListener('input', () => {
    audio.currentTime = Number(seek.value);
    showPosition();
  });
  volume.addEventListener('input', () => {
    audio.volume = Number(volume.value);
    audio.muted = false;
  });
  for (const type of ['play', 'pause', 'ended']) audio.addEventListener(type, showState);
  for (const type of ['durationchange', 'timeupdate']) audio.addEventListener(type, showPosition);
  audio.addEventListener('volumechange', showVolume);
  audio.addEventListener('error', () => {
    failed = true;
    play.disabled = repeat.disabled = mute.disabled = volume.disabled = true;
    showPosition();
  });
  showState();
  showRepeat();
  showVolume();

  const attrs = { role: 'group', 'aria-label': `Preview of ${name}` };
  const bar = h('div', { class: 'details-audio-bar' }, play, time, repeat, mute, volume);
  return h('div', { class: 'details-audio', attrs }, audio, seek, bar);
}

/** A slider from 0 to 1, until its `max` is set. */
function range(className: string, label: string): HTMLInputElement {
  const attrs = { type: 'range', min: '0', max: '1', step: 'any', 'aria-label': label };
  return h('input', { class: className, attrs });
}

/** Moves a slider, and colors its track up to there. */
function fill(slider: HTMLInputElement, value: number): void {
  slider.value = String(value);
  const part = Number(slider.value) / Number(slider.max) || 0;
  slider.style.setProperty('--fill', `${part * 100}%`);
}

/** Seconds as minutes and seconds, such as `1:05`. */
function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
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
