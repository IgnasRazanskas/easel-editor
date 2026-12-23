import type { SpriteFrame } from '../../../shared/sprites';
import { h } from './dom';

const SVG = 'http://www.w3.org/2000/svg';

/**
 * A picture of one frame of an atlas, as large as what it is put in.
 * @param src The address of the texture. All pictures of an atlas share it.
 */
export function piecePicture(src: string, { rect }: SpriteFrame): SVGSVGElement {
  const [x, y, width, height] = rect;
  // Frames are counted from the bottom left, which works here before the size of the image is known.
  const place = `background: url("${src}") left ${-x}px bottom ${-y}px no-repeat`;
  const style = `width: ${width}px; height: ${height}px; ${place}`;
  const inside = document.createElementNS(SVG, 'foreignObject');
  inside.setAttribute('width', String(width));
  inside.setAttribute('height', String(height));
  inside.append(h('div', { attrs: { style } }));
  const picture = document.createElementNS(SVG, 'svg');
  picture.classList.add('piece-picture');
  picture.setAttribute('viewBox', `0 0 ${width} ${height}`);
  picture.setAttribute('aria-hidden', 'true');
  picture.append(inside);
  return picture;
}
