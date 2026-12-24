import { packageImageUrl } from '../../../shared/asset-url';
import type { LocalPackage, PackageImage, PackageScreenshot } from '../../../shared/packages';
import { h } from './dom';

type Described = Pick<LocalPackage, 'name' | 'info'>;

/** The image of a package. Null if it has none. */
export function packageThumbnail({ name, info }: Described): HTMLImageElement | null {
  if (!info?.thumbnail) return null;
  const image = imageOf(name, info.thumbnail, '');
  image.className = 'package-thumbnail';
  image.addEventListener('error', () => image.remove()); // it is damaged, or was just deleted
  return image;
}

/** The screenshots of a package next to each other. Click one to see it large. Null without any. */
export function packageScreenshots({ name, info }: Described): HTMLElement | null {
  const screenshots = info?.screenshots ?? [];
  if (screenshots.length === 0) return null;
  const strip = h('div', {
    class: 'package-screenshots',
    attrs: { role: 'group', 'aria-label': 'Screenshots' },
  });
  screenshots.forEach((screenshot, index) => {
    const label = labelOf(screenshot, index);
    const image = imageOf(name, screenshot, label);
    const open = h('button', { title: label, attrs: { type: 'button' } }, image);
    open.addEventListener('click', () => showScreenshots(name, screenshots, index));
    image.addEventListener('error', () => open.remove());
    strip.append(open);
  });
  return strip;
}

/** Shows one screenshot over everything else. The arrow keys go to the others. */
function showScreenshots(
  name: string,
  screenshots: readonly PackageScreenshot[],
  first: number,
): void {
  const figure = h('figure');
  const count = h('span', { attrs: { role: 'status' } });
  let shown = first;
  const show = (index: number): void => {
    shown = (index + screenshots.length) % screenshots.length;
    const screenshot = screenshots[shown];
    if (!screenshot) return;
    const image = imageOf(name, screenshot, labelOf(screenshot, shown));
    figure.replaceChildren(
      image,
      ...(screenshot.caption ? [h('figcaption', { text: screenshot.caption })] : []),
    );
    count.textContent = `${shown + 1} of ${screenshots.length}`;
  };
  const step = (text: string, label: string, by: number): HTMLElement => {
    const button = h('button', { text, attrs: { type: 'button', 'aria-label': label } });
    button.addEventListener('click', () => show(shown + by));
    return button;
  };
  const close = h('button', { text: 'Close', attrs: { type: 'button' } });
  const dialog = h(
    'dialog',
    { class: 'screenshot-viewer', attrs: { 'aria-label': 'Screenshot' } },
    figure,
    h(
      'footer',
      {},
      ...(screenshots.length > 1
        ? [step('‹', 'Previous screenshot', -1), count, step('›', 'Next screenshot', 1)]
        : []),
      close,
    ),
  );
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close(); // outside of the picture
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(shown - 1);
    else if (e.key === 'ArrowRight') show(shown + 1);
    else return;
    e.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove());
  show(first);
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
}

function imageOf(name: string, image: PackageImage, alt: string): HTMLImageElement {
  return h('img', { attrs: { alt, src: packageImageUrl(name, image) } });
}

function labelOf({ caption }: PackageScreenshot, index: number): string {
  return caption ?? `Screenshot ${index + 1}`;
}
