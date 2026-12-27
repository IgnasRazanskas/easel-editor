import { h } from '../ui/dom';
import { previewSize, type Size } from './camera-preview-size';
import {
  CameraShot,
  RedrawSchedule,
  type CameraShotHost,
  type PreviewedCamera,
} from './camera-shot';

export type { PreviewedCamera };

export interface CameraPreviewHost extends CameraShotHost {
  /** Where the size of the box is measured. */
  readonly container: HTMLElement;
}

/**
 * A still picture of what the selected camera shows in the game, in the corner of the scene view.
 * It is drawn again only after something changed.
 */
export class CameraPreview {
  readonly element: HTMLElement;
  private readonly name = h('div', { class: 'camera-preview-name' });
  private readonly canvas = h('canvas');
  private readonly shot: CameraShot;
  private readonly schedule = new RedrawSchedule();
  private shown: PreviewedCamera['camera'] | null = null;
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
    this.shot = new CameraShot(host, 'Camera Preview');
  }

  /** Draws the picture anew, soon. */
  invalidate(): void {
    this.schedule.invalidate();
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
      this.invalidate();
    }
    if (this.schedule.isDue(now, this.isReading)) void this.draw(previewed, pixels);
  }

  dispose(): void {
    this.isDisposed = true;
    this.shot.dispose();
    this.element.remove();
  }

  /** Draws the camera and puts that into the box. */
  private async draw(previewed: PreviewedCamera, size: Size): Promise<void> {
    this.isReading = true;
    try {
      const image = await this.shot.take(previewed, size);
      // Another camera or size may be shown by now.
      const { width, height } = this.canvas;
      if (this.shown !== previewed.camera || width !== size.width || height !== size.height) return;
      this.canvas.getContext('2d')?.putImageData(image, 0, 0);
    } catch (error) {
      if (!this.isDisposed) console.warn('Could not read the camera preview', error);
    } finally {
      this.isReading = false;
    }
  }
}
