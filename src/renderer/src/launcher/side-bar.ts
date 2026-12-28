import logo from '../assets/logo.png';
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';

/** A page of the first window. */
export interface LauncherPage {
  title: string;
  icon: IconName;
  element: HTMLElement;
  /** Beside the title, such as how many there are. */
  badge: HTMLElement;
}

/**
 * The left side of the first window, which switches between its pages. It shows the first one.
 * @param openSettings Opens the Settings window. Without it, there is no Settings button.
 * @param footer What is at the bottom, on every page.
 */
export function sideBar(
  pages: readonly LauncherPage[],
  openSettings?: () => void,
  footer?: HTMLElement,
): HTMLElement {
  const buttons = pages.map(({ title, icon: name, badge }) => navButton(name, title, badge));
  const show = (shown: number): void => {
    pages.forEach(({ element }, i) => {
      element.hidden = i !== shown;
      if (i === shown) buttons[i]!.setAttribute('aria-current', 'page');
      else buttons[i]!.removeAttribute('aria-current');
    });
  };
  buttons.forEach((button, i) => button.addEventListener('click', () => show(i)));
  show(0);

  const settings = openSettings && navButton('sliders', 'Settings…');
  settings?.addEventListener('click', () => openSettings?.());
  return h(
    'aside',
    { class: 'launcher-side' },
    h(
      'div',
      { class: 'launcher-brand' },
      h('img', { class: 'launcher-logo', attrs: { src: logo, alt: '' } }),
      'Easel',
    ),
    h('nav', { attrs: { 'aria-label': 'Pages' } }, ...buttons, settings),
    footer,
  );
}

function navButton(name: IconName, title: string, badge?: HTMLElement): HTMLButtonElement {
  return h(
    'button',
    { class: 'launcher-nav', attrs: { type: 'button' } },
    icon(name),
    title,
    badge,
  );
}
