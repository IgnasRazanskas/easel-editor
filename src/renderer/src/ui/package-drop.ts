import { packageInLink } from '../../../shared/package-site';
import { h, isTyping } from './dom';
import { DESKTOP_DRAG_TYPE } from './drag-types';

/** What browsers call a link that is dragged. */
const LINK_DRAG_TYPE = 'text/uri-list';

/**
 * Takes the packages that are dragged from their page on the website to anywhere in the window.
 * What a link says is only known once it is dropped, so every link from outside shows the hint.
 * @param offer Asks the user whether to add the package from this repository.
 */
export function acceptPackageLinks(
  target: Window,
  offer: (repository: string) => unknown,
  notify: (message: string) => void,
): void {
  const hint = h(
    'div',
    { class: 'package-drop', attrs: { popover: 'manual' } },
    h('strong', { text: 'Drop to add the package' }),
    h('span', { text: 'Easel shows what it is before anything is downloaded.' }),
  );
  /** True while something of the editor itself is dragged, which can be a link too. */
  let isOwnDrag = false;

  const isLink = (e: DragEvent): boolean => {
    const types = e.dataTransfer?.types ?? [];
    // An image from a website is a link and a file.
    return !isOwnDrag && types.includes(LINK_DRAG_TYPE) && !types.includes(DESKTOP_DRAG_TYPE);
  };
  const show = (): void => {
    if (hint.isConnected) return;
    document.body.append(hint);
    hint.showPopover(); // also above open dialogs
  };
  const hide = (): void => hint.remove();

  const options = { capture: true };
  target.addEventListener('dragstart', () => (isOwnDrag = true), options);
  target.addEventListener('dragend', () => (isOwnDrag = false), options);
  target.addEventListener(
    'dragover',
    (e) => {
      if (!isLink(e)) return;
      // A text field takes the address itself.
      if (isTyping(e.target)) return hide();
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer!.dropEffect = 'copy';
      show();
    },
    options,
  );
  target.addEventListener(
    'dragleave',
    (e) => {
      if (e.relatedTarget === null) hide();
    },
    options,
  );
  target.addEventListener(
    'drop',
    (e) => {
      hide();
      if (!isLink(e)) return;
      const links = e.dataTransfer!.getData(LINK_DRAG_TYPE).split(/\r?\n/);
      const repository = links.map(packageInLink).find((found) => found !== null);
      if (!repository && isTyping(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (repository) offer(repository);
      else notify('This link is not a package. Drag “Add to Easel” from the page of a package.');
    },
    options,
  );
}
