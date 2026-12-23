import { h } from './dom';
import { icon, type IconName } from './icons';

/** The button of a field that refers to something, which shows what that is. */
export function referenceButton(
  label: string,
  title: string,
): {
  button: HTMLButtonElement;
  /**
   * @param text What it refers to, which is also read out after the label of the field.
   * @param more `shown` is a shorter text to show, and `title` more to tell on hover.
   */
  show: (
    text: string,
    iconName: IconName,
    isEmpty?: boolean,
    more?: { shown?: string; title?: string },
  ) => void;
} {
  const name = h('span', { class: 'object-name' });
  const button = h('button', {
    class: 'object-field',
    title,
    attrs: { type: 'button', 'aria-haspopup': 'dialog' },
  });
  return {
    button,
    show: (text, iconName, isEmpty = false, more = {}) => {
      name.textContent = more.shown ?? text;
      button.replaceChildren(icon(iconName), name);
      button.classList.toggle('empty', isEmpty);
      button.title = more.title ?? title;
      button.setAttribute('aria-label', `${label}: ${text}`);
    },
  };
}
