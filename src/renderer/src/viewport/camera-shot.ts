import {
  Color,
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
import { overlayUi, settleUi } from '../../../main/projects/template/src/easel/world-ui.js';
import type { PostProcessingSettings } from '../../../shared/post-processing';
import { flipRows, type Size } from './camera-preview-size';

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

export interface CameraShotHost {
  readonly app: Application;
  /**
   * Calls `render` while the scene looks as the game shows it to a camera of these layers.
   * @param window If given, the overlay UI covers a window of this size. Else it is not there.
   */
  asGame(layers: ReadonlySet<string>, render: () => void, window?: Size): void;
}

/** The least time between two pictures, so a drag does not draw the scene twice a frame. */
const MIN_INTERVAL_MS = 66;
/** Drawn again this long after a change, when files that load on demand have arrived. */
const SETTLE_MS = [0, 250, 1000, 3000];

/** When a still picture is drawn: soon after a change, and again when files may have loaded. */
export class RedrawSchedule {
  /** When the picture is due to be drawn, the soonest first. */
  private due: number[] = [];
  private isStale = true;
  private lastDrawn = -Infinity;

  invalidate(): void {
    this.isStale = true;
  }

  /**
   * Whether to draw now. Call once per frame.
   * @param isBusy The last picture is not finished yet.
   */
  isDue(now: number, isBusy: boolean): boolean {
    if (this.isStale) {
      this.isStale = false;
      this.due = SETTLE_MS.map((delay) => now + delay);
    }
    const next = this.due[0];
    if (next === undefined || next > now || isBusy) return false;
    if (now - this.lastDrawn < MIN_INTERVAL_MS) return false;
    this.due = this.due.filter((time) => time > now);
    this.lastDrawn = now;
    return true;
  }
}

/** Draws what one camera of the scene shows in the game, away from the view, and reads it. */
export class CameraShot {
  private readonly entity: Entity;
  private readonly effects: ManualPostProcessing;
  private target: { texture: Texture; renderTarget: RenderTarget; size: Size } | null = null;

  constructor(
    private readonly host: CameraShotHost,
    private readonly name: string,
  ) {
    this.entity = new Entity(name);
    // Created after the editor's own layers, which it therefore does not draw.
    this.entity.addComponent('camera', { enabled: false });
    host.app.root.addChild(this.entity);
    this.effects = this.entity.camera!.postProcessing as ManualPostProcessing;
    this.effects.isManual = true; // the picture is not drawn along with the view
  }

  /**
   * Draws at once.
   * @param isOverlay Leave see-through what the camera does not draw, if it does not clear the color
   *   in the game, to put the picture over that of the cameras before it.
   * @returns The pixels, the top row first, once the graphics card gave them.
   */
  take(previewed: PreviewedCamera, size: Size, isOverlay = false): Promise<ImageData> {
    const { app } = this.host;
    const source = previewed.camera;
    const camera = this.entity.camera!;
    this.entity.setPosition(source.entity.getPosition());
    this.entity.setRotation(source.entity.getRotation());
    // A sky that keeps the depth fills only what nothing else does, which a picture alone cannot.
    const hasSky = !isOverlay || source.clearDepthBuffer;
    Object.assign(camera, {
      ...cameraSettings(app),
      layers: [
        LAYERID_WORLD,
        LAYERID_DEPTH,
        ...(hasSky ? [LAYERID_SKYBOX] : []),
        LAYERID_IMMEDIATE,
        LAYERID_UI,
      ],
      fov: source.fov,
      nearClip: source.nearClip,
      farClip: source.farClip,
      projection: source.projection,
      orthoHeight: source.orthoHeight,
      clearColor: isOverlay ? new Color(0, 0, 0, 0) : source.clearColor,
      // Alone in its picture, so there is nothing to draw over.
      clearColorBuffer: true,
      clearDepthBuffer: true,
      frustumCulling: source.frustumCulling,
    });
    // A camera that draws over another one has no effects in the game either.
    const profile = source.clearColorBuffer ? previewed.profile : null;
    if (profile !== this.effects.profile) this.effects.use(profile);
    return this.draw(size, !isOverlay, (render) =>
      this.host.asGame(new Set(previewed.layers), render),
    );
  }

  /** Draws the UI that covers a window of this size, with nothing behind it. */
  takeOverlays(size: Size): Promise<ImageData> {
    const { app } = this.host;
    Object.assign(this.entity.camera!, {
      ...cameraSettings(app),
      layers: overlayUi(app).camera.layers,
      clearColor: new Color(0, 0, 0, 0),
      clearColorBuffer: true,
      clearDepthBuffer: true,
    });
    if (this.effects.profile) this.effects.use(null);
    return this.draw(size, false, (render) => this.host.asGame(new Set(), render, size));
  }

  /** @param show Calls what it gets while the scene looks as it should in the picture. */
  private async draw(
    size: Size,
    isOpaque: boolean,
    show: (render: () => void) => void,
  ): Promise<ImageData> {
    const { app } = this.host;
    const camera = this.entity.camera!;
    const { texture, renderTarget } = this.targetOf(size);
    Object.assign(camera, { rect: new Vec4(0, 0, 1, 1), renderTarget });
    show(() => {
      const device = app.graphicsDevice;
      camera.enabled = true;
      this.effects.prepare();
      try {
        // Not app.render(), whose events would draw the editor's lines and icons once more.
        settleUi(app);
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
    // Not through the render target that drew it: that one is multisampled and cannot be read.
    const data = await texture.read(0, 0, size.width, size.height, { immediate: true });
    const pixels = flipRows(data as Uint8Array, size.width, size.height, isOpaque);
    return new ImageData(pixels, size.width, size.height);
  }

  dispose(): void {
    this.destroyTarget();
    this.entity.destroy();
  }

  private targetOf(size: Size): { texture: Texture; renderTarget: RenderTarget } {
    const current = this.target;
    if (current?.size.width === size.width && current.size.height === size.height) return current;
    this.destroyTarget();
    const device = this.host.app.graphicsDevice;
    const texture = new Texture(device, {
      name: this.name,
      ...size,
      format: PIXELFORMAT_RGBA8,
      mipmaps: false,
    });
    const renderTarget = new RenderTarget({
      colorBuffer: texture,
      depth: true,
      stencil: true, // for masks of UI
      samples: 4,
    });
    this.target = { texture, renderTarget, size };
    return this.target;
  }

  private destroyTarget(): void {
    this.target?.renderTarget.destroy();
    this.target?.texture.destroy();
    this.target = null;
  }
}
