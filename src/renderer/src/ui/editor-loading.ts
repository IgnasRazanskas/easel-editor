import logo from '../assets/logo.png';
import { h } from './dom';

/**
 * Covers the window while a project opens, because the panels are still empty then. Nothing below
 * it can be used until it is closed.
 */
export class EditorLoading {
  private readonly text = h('div', { text: 'Reading the project…' });
  private readonly element = h(
    'div',
    { class: 'editor-loading', attrs: { role: 'status' } },
    h('img', { class: 'editor-loading-logo', attrs: { src: logo, alt: '' } }),
    h('div', { class: 'editor-loading-bar' }),
    this.text,
  );

  constructor(private readonly root: HTMLElement) {
    root.inert = true;
    document.body.append(this.element);
  }

  get isOpen(): boolean {
    return this.element.isConnected;
  }

  /** Says what the user is waiting for now. */
  show(text: string): void {
    this.text.textContent = text;
  }

  close(): void {
    this.root.inert = false;
    this.element.remove();
  }
}
