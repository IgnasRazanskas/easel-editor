import type { Editor } from '../core/editor';
import type { Viewport } from '../viewport/viewport';

/** Twice the size in the list of projects and more, for dense screens. */
const SIZE = { width: 240, height: 150 };
const QUALITY = 0.85;

/**
 * Keeps a picture of the Scene view for the list of projects: one now, and one after each save.
 * @param save Writes a JPEG.
 */
export function keepProjectPicture(
  editor: Editor,
  view: Pick<Viewport, 'takePicture'>,
  save: (picture: Uint8Array) => Promise<void>,
): void {
  const keep = async (): Promise<void> => {
    try {
      const image = await view.takePicture(SIZE);
      if (image) await save(await toJpeg(image));
    } catch (error) {
      // The list shows the one before, which is no reason to disturb the user.
      console.warn('Could not keep a picture of the project', error);
    }
  };
  let wasDirty = editor.document.dirty;
  editor.events.on('document-changed', ({ dirty }) => {
    if (wasDirty && !dirty) void keep();
    wasDirty = dirty;
  });
  void keep();
}

async function toJpeg(image: ImageData): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
  return new Uint8Array(await blob.arrayBuffer());
}
