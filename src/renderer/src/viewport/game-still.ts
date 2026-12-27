import { CameraComponent } from '../core/components/camera';
import type { GameObject } from '../core/game-object';
import type { Scene } from '../core/scene';
import type { GameSettings } from '../../../shared/game-settings';
import { h } from '../ui/dom';
import { areaInPicture, gamePictureSize, type Size } from './camera-preview-size';
import {
  CameraShot,
  RedrawSchedule,
  type CameraShotHost,
  type PreviewedCamera,
} from './camera-shot';

export interface GameStillHost extends CameraShotHost {
  /** The cameras that the game shows, in the order they draw. Or why there is no picture. */
  cameras(): PreviewedCamera[] | string;
  settings(): GameSettings;
}

/**
 * The objects whose cameras the game draws with as it starts, in the order they draw: the lowest
 * priority first. Or what to say if there are none.
 */
export function gameCameraObjects(scene: Scene): GameObject[] | string {
  let hasCamera = false;
  const shown: { object: GameObject; priority: number }[] = [];
  for (const object of scene.objects()) {
    const camera = object.getComponent(CameraComponent);
    if (!camera) continue;
    hasCamera = true;
    if (!camera.enabled || !object.enabledInHierarchy) continue;
    shown.push({ object, priority: camera.priority });
  }
  if (shown.length === 0) {
    return hasCamera
      ? 'All cameras in this scene are disabled.'
      : 'There is no camera in this scene.';
  }
  // Those of the same priority stay in the order of the scene.
  return shown.sort((a, b) => a.priority - b.priority).map(({ object }) => object);
}

/**
 * What the game shows in the Game panel while none runs: a still picture of what the cameras of the
 * scene see, one over the other. It is drawn again only after something changed.
 */
export class GameStill {
  private readonly canvas = h('canvas');
  private readonly message = h('p', { class: 'empty-state' });
  private readonly element = h(
    'div',
    { class: 'game-picture', attrs: { role: 'group', 'aria-label': 'Game picture' } },
    this.canvas,
    this.message,
  );
  /** One for each camera, so that all are drawn in the same frame. */
  private shots: CameraShot[] = [];
  private readonly schedule = new RedrawSchedule();
  /** The cameras and the size of the picture that is shown or on its way. */
  private shown: { cameras: PreviewedCamera['camera'][]; size: Size } | null = null;
  private isReading = false;
  private isDisposed = false;

  constructor(
    parent: HTMLElement,
    private readonly host: GameStillHost,
  ) {
    this.canvas.hidden = true;
    this.message.hidden = true;
    parent.append(this.element);
  }

  /** Draws the picture anew, soon. */
  invalidate(): void {
    this.schedule.invalidate();
  }

  /** Call once per frame. */
  update(now = performance.now()): void {
    // Behind another tab, or while a game runs, there is nothing to draw.
    if (!this.element.checkVisibility({ visibilityProperty: true })) return this.invalidate();
    const cameras = this.host.cameras();
    if (typeof cameras === 'string') return this.say(cameras);
    this.message.hidden = true;
    const { clientWidth, clientHeight } = this.element;
    const size = gamePictureSize(
      clientWidth,
      clientHeight,
      this.host.settings(),
      window.devicePixelRatio,
    );
    this.canvas.hidden = !size;
    if (!size) return;
    const { css, pixels } = size;
    this.canvas.style.width = `${css.width}px`;
    this.canvas.style.height = `${css.height}px`;
    if (!this.isShown(cameras, pixels)) {
      this.shown = { cameras: cameras.map(({ camera }) => camera), size: pixels };
      this.invalidate();
    }
    if (this.schedule.isDue(now, this.isReading)) void this.draw(cameras, this.shown!);
  }

  dispose(): void {
    this.isDisposed = true;
    for (const shot of this.shots) shot.dispose();
    this.element.remove();
  }

  private say(text: string): void {
    this.shown = null;
    this.canvas.hidden = true;
    this.message.hidden = false;
    if (this.message.textContent !== text) this.message.textContent = text;
  }

  private isShown(cameras: readonly PreviewedCamera[], { width, height }: Size): boolean {
    const { shown } = this;
    return (
      shown !== null &&
      shown.size.width === width &&
      shown.size.height === height &&
      shown.cameras.length === cameras.length &&
      cameras.every(({ camera }, i) => shown.cameras[i] === camera)
    );
  }

  /** Draws every camera and puts their pictures on top of each other. */
  private async draw(
    cameras: readonly PreviewedCamera[],
    shown: NonNullable<GameStill['shown']>,
  ): Promise<void> {
    this.isReading = true;
    try {
      while (this.shots.length < cameras.length) {
        this.shots.push(new CameraShot(this.host, 'Game Picture'));
      }
      for (const unused of this.shots.splice(cameras.length)) unused.dispose();
      const parts = cameras.map((previewed, i) => {
        const { camera } = previewed;
        const area = areaInPicture(camera.rect, shown.size);
        const isOverlay = !camera.clearColorBuffer;
        return this.shots[i]!.take(previewed, area, isOverlay).then((image) => ({
          image,
          area,
          isOverlay,
        }));
      });
      const taken = await Promise.all(parts);
      // Other cameras or another size may be shown by now.
      if (this.shown !== shown || this.isDisposed) return;
      this.compose(taken, shown.size);
    } catch (error) {
      if (!this.isDisposed) console.warn('Could not draw the picture of the game', error);
    } finally {
      this.isReading = false;
    }
  }

  private compose(
    parts: readonly { image: ImageData; area: { x: number; y: number }; isOverlay: boolean }[],
    { width, height }: Size,
  ): void {
    // Also clears what was there.
    this.canvas.width = width;
    this.canvas.height = height;
    const context = this.canvas.getContext('2d');
    if (!context) return;
    for (const { image, area, isOverlay } of parts) {
      if (!isOverlay) {
        context.putImageData(image, area.x, area.y);
        continue;
      }
      // putImageData would replace what is under the see-through parts too.
      const layer = h('canvas');
      layer.width = image.width;
      layer.height = image.height;
      layer.getContext('2d')?.putImageData(image, 0, 0);
      context.drawImage(layer, area.x, area.y);
    }
  }
}
