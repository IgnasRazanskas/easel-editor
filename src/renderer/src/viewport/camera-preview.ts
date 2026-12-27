import {
  Entity,
  LAYERID_DEPTH,
  LAYERID_IMMEDIATE,
  LAYERID_SKYBOX,
  LAYERID_UI,
  LAYERID_WORLD,
  PIXELFORMAT_RGBA8,
  RenderTarget,
  Texture,
  Vec4,
  type Application,
  type CameraComponent,
} from 'playcanvas';
import { cameraSettings } from '../../../main/projects/template/src/easel/lighting.js';
import type { ManualPostProcessing } from '../../../main/projects/template/src/easel/post-processing.js';
import type { PostProcessingSettings } from '../../../shared/post-processing';
import { h } from '../ui/dom';
import { flipRows, previewSize, type Size } from './camera-preview-size';

/** The camera whose picture is shown. */
export interface PreviewedCamera {
  name: string;
  /** The camera component of its entity in the scene view, which is disabled. */
  camera: CameraComponent;
  /** Which part of the window it draws in, as width over height. */
  aspect: number;
  /** The names of the layers it draws. */
  layers: readonly string[];
  /** Its post-processing, or null for none. */
  profile: Readonly<PostProcessingSettings> | null;
}

export interface CameraPreviewHost {
  readonly app: Application;
  /** Where the size of the box is measured. */
  readonly container: HTMLElement;
  /** Calls `render` while the scene looks as the game shows it to a camera of these layers. */
  asGame(layers: ReadonlySet<string>, render: () => void): void;
}

/** The least time between two pictures, so a drag does not draw the scene twice a frame. */
const MIN_INTERVAL_MS = 66;
/** Drawn again this long after a change, when files that load on demand have arrived. */
const SETTLE_MS = [0, 250, 1000, 3000];

/**
 * A still picture of what the selected camera shows in the game, in the corner of the scene view.
 * It is drawn again only after something changed.
 */
export class CameraPreview {
  readonly element: HTMLElement;
  private readonly name = h('div', { class: 'camera-preview-name' });
  private readonly canvas = h('canvas');
  private readonly entity = new Entity('Camera Preview');
  private readonly effects: ManualPostProcessing;
  private target: { texture: Texture; renderTarget: RenderTarget; size: Size } | null = null;
  private shown: PreviewedCamera['camera'] | null = null;
  /** When the picture is due to be drawn, the soonest first. */
  private due: number[] = [];
  private isStale = true;
  private lastDrawn = -Infinity;
  private isReading = false;
  private isDisposed = false;

  constructor(
    parent: HTMLElement,
    private readonly host: CameraPreviewHost,
  ) {
    this.element = h(
      'div',
      { class: 'camera-preview', attrs: { role: 'group', 'aria-label': 'Camera preview' } },
      this.name,
      this.canvas,
    );
    this.element.hidden = true;
    // A press on the box does not select in the scene behind it.
    this.element.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !e.altKey) e.stopPropagation();
    });
    parent.prepend(this.element);
    // Created after the editor's own layers, which it therefore does not draw.
    this.entity.addComponent('camera', {
      enabled: false,
      layers: [LAYERID_WORLD, LAYERID_DEPTH, LAYERID_SKYBOX, LAYERID_IMMEDIATE, LAYERID_UI],
    });
    host.app.root.addChild(this.entity);
    this.effects = this.entity.camera!.postProcessing as ManualPostProcessing;
    this.effects.isManual = true; // the picture is not drawn along with the view
  }

  /** Draws the picture anew, soon. */
  invalidate(): void {
    this.isStale = true;
  }

  /** Call once per frame, before the view is drawn. */
  update(previewed: PreviewedCamera | null, now = performance.now()): void {
    if (!previewed) {
      this.element.hidden = true;
      this.shown = null;
      return;
    }
    const { container, app } = this.host;
    const size = previewSize(container.clientWidth, container.clientHeight, previewed.aspect);
    this.element.hidden = !size;
    if (!size) return;
    if (this.name.textContent !== previewed.name) this.name.textContent = previewed.name;
    const ratio = app.graphicsDevice.maxPixelRatio;
    const pixels = {
      width: Math.max(1, Math.round(size.width * ratio)),
      height: Math.max(1, Math.round(size.height * ratio)),
    };
    const isOtherCamera = this.shown !== previewed.camera;
    const isResized =
      this.canvas.width !== pixels.width || this.canvas.height !== pixels.height || isOtherCamera;
    if (isResized) {
      this.shown = previewed.camera;
      // Setting the size also clears the picture, which was of another camera or shape.
      this.canvas.width = pixels.width;
      this.canvas.height = pixels.height;
      this.canvas.style.width = `${size.width}px`;
      this.canvas.style.height = `${size.height}px`;
      this.isStale = true;
    }
    if (this.isStale) {
      this.isStale = false;
      this.due = SETTLE_MS.map((delay) => now + delay);
    }
    const next = this.due[0];
    if (next === undefined || next > now || this.isReading) return;
    if (now - this.lastDrawn < MIN_INTERVAL_MS) return;
    this.due = this.due.filter((time) => time > now);
    this.lastDrawn = now;
    this.draw(previewed, pixels);
  }

  dispose(): void {
    this.isDisposed = true;
    this.destroyTarget();
    this.entity.destroy();
    this.element.remove();
  }

  private draw(previewed: PreviewedCamera, size: Size): void {
    const { app } = this.host;
    const { texture, renderTarget } = this.targetOf(size);
    const source = previewed.camera;
    const camera = this.entity.camera!;
    this.entity.setPosition(source.entity.getPosition());
    this.entity.setRotation(source.entity.getRotation());
    Object.assign(camera, {
      ...cameraSettings(app),
      fov: source.fov,
      nearClip: source.nearClip,
      farClip: source.farClip,
      projection: source.projection,
      orthoHeight: source.orthoHeight,
      clearColor: source.clearColor,
      // Alone in its picture, so there is nothing to draw over.
      clearColorBuffer: true,
      clearDepthBuffer: true,
      frustumCulling: source.frustumCulling,
      rect: new Vec4(0, 0, 1, 1),
      renderTarget,
    });
    // A camera that draws over another one has no effects in the game either.
    const profile = source.clearColorBuffer ? previewed.profile : null;
    if (profile !== this.effects.profile) this.effects.use(profile);
    this.host.asGame(new Set(previewed.layers), () => {
      const device = app.graphicsDevice;
      camera.enabled = true;
      this.effects.prepare();
      try {
        // Not app.render(), whose events would draw the editor's lines and icons once more.
        device.frameStart();
        app.root.syncHierarchy();
        app.batcher?.updateAll();
        app.renderComposition(app.scene.layers);
        device.frameEnd();
      } finally {
        this.effects.finish();
        camera.enabled = false;
      }
    });
    void this.copy(texture, size, source);
  }

  /** Puts what was drawn into the box. */
  private async copy(
    texture: Texture,
    { width, height }: Size,
    source: PreviewedCamera['camera'],
  ): Promise<void> {
    this.isReading = true;
    try {
      // Not through the render target that drew it: that one is multisampled and cannot be read.
      const data = await texture.read(0, 0, width, height, { immediate: true });
      // Another camera or size may be shown by now.
      if (this.shown !== source || this.canvas.width !== width || this.canvas.height !== height)
        return;
      const image = new ImageData(flipRows(data as Uint8Array, width, height), width, height);
      this.canvas.getContext('2d')?.putImageData(image, 0, 0);
    } catch (error) {
      if (!this.isDisposed) console.warn('Could not read the camera preview', error);
    } finally {
      this.isReading = false;
    }
  }

  private targetOf(size: Size): { texture: Texture; renderTarget: RenderTarget } {
    const current = this.target;
    if (current?.size.width === size.width && current.size.height === size.height) return current;
    this.destroyTarget();
    const device = this.host.app.graphicsDevice;
    const texture = new Texture(device, {
      name: 'Camera Preview',
      ...size,
      format: PIXELFORMAT_RGBA8,
      mipmaps: false,
    });
    const renderTarget = new RenderTarget({ colorBuffer: texture, depth: true, samples: 4 });
    this.target = { texture, renderTarget, size };
    return this.target;
  }

  private destroyTarget(): void {
    this.target?.renderTarget.destroy();
    this.target?.texture.destroy();
    this.target = null;
  }
}
