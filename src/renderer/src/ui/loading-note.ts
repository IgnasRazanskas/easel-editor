import { EASEL_LOADER } from '../../../shared/easel-loader';
import '../../../shared/easel-loader.css';
import { h } from './dom';
import './loading-note.css';

/** The easel that is painted, for places that say themselves what the user waits for. */
export function easelLoader(): HTMLElement {
  const template = document.createElement('template');
  template.innerHTML = EASEL_LOADER;
  return template.content.firstElementChild as HTMLElement;
}

/**
 * Lies over the element that it is put in, which has to be positioned, with the easel in the middle. It
 * shows only after a moment, so that what is done at once does not flicker.
 * @param text What the user waits for, unless something else says it.
 */
export function loadingNote(text = ''): HTMLElement {
  return h('div', { class: 'loading-note' }, easelLoader(), text && h('p', { text }));
}
