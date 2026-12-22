import { packageThumbnailUrl } from '../../../shared/asset-url';
import type { LocalPackage } from '../../../shared/packages';
import { h } from './dom';

/** The image of a package. Null if it has none. */
export function packageThumbnail({
  name,
  info,
}: Pick<LocalPackage, 'name' | 'info'>): HTMLImageElement | null {
  if (info?.thumbnail === undefined) return null;
  const image = h('img', { class: 'package-thumbnail', attrs: { alt: '' } });
  image.addEventListener('error', () => image.remove()); // it is damaged, or was just deleted
  image.src = packageThumbnailUrl(name, info.thumbnail);
  return image;
}
