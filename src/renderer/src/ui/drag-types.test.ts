// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { hideDragImages } from './drag-types';

describe('hideDragImages', () => {
  it('replaces the dragged element with a transparent image', () => {
    const target = new EventTarget() as Window;
    hideDragImages(target);
    const setDragImage = vi.fn();
    const event = new Event('dragstart');
    Object.defineProperty(event, 'dataTransfer', { value: { setDragImage } });
    target.dispatchEvent(event);
    expect(setDragImage).toHaveBeenCalledOnce();
    const [image, x, y] = setDragImage.mock.calls[0] as [HTMLImageElement, number, number];
    expect(image.src).toMatch(/^data:image\/gif/);
    expect([x, y]).toEqual([0, 0]);
  });
});
