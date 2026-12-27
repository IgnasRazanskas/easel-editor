import type { EditorGame } from '../../../shared/ipc';
import { h } from './dom';

/**
 * Shows the game of Play in Editor in the Game panel. The game is in a `<webview>`, a page with a
 * process of its own, so it cannot take the editor down. That page starts over when its element is
 * moved in the document, which happens to panels. So it is in a frame of its own instead, which the
 * style sheet keeps on top of the panel.
 */
export class GamePanel {
  /** What the panel has in it while there is no game. */
  readonly note = h('div', { class: 'empty-state' });
  /** Belongs after the panels, in the element with all of them. */
  readonly frame = h('div', { class: 'game-frame', dataset: { panel: 'game' } });
  private shown: AbortController | null = null;
  /** Whether the user started the game, or clicked it, after everything else. */
  private isInUse = false;

  /** @param onRestart The user wants a game that crashed to start over. */
  constructor(private readonly onRestart: () => void) {
    this.clear();
  }

  /** Says that a game is on its way. */
  showStarting(): void {
    this.clear();
    this.note.textContent = 'Starting…';
  }

  show({ url, partition }: EditorGame): void {
    this.clear();
    const shown = new AbortController();
    const { signal } = shown;
    this.shown = shown;
    const page = document.createElement('webview');
    // Tab goes through the editor only. Links open in the browser, like those in Play windows.
    const attributes = { partition, allowpopups: '', tabindex: '-1', src: url };
    for (const [name, value] of Object.entries(attributes)) page.setAttribute(name, value);
    page.addEventListener('render-process-gone', () => this.showCrash(), { signal });
    page.addEventListener('focus', () => closeMenus(this.frame), { signal });
    this.isInUse = true;
    const use = ({ target }: Event): void => {
      this.isInUse = target instanceof Node && this.frame.contains(target);
    };
    window.addEventListener('pointerdown', use, { signal, capture: true });
    // Otherwise Space would press the button that started the game.
    page.addEventListener('dom-ready', () => this.isInUse && document.hasFocus() && page.focus(), {
      signal,
    });
    letDragsPass(this.frame, signal);
    this.frame.append(page);
    this.frame.hidden = false;
  }

  /** Has the keys go to the editor again, for something that opens in it without a click. */
  returnKeys(): void {
    this.isInUse = false;
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && this.frame.contains(activeElement)) {
      activeElement.blur();
    }
  }

  /** Ends the game, also one that does not respond. */
  clear(): void {
    this.shown?.abort();
    this.shown = null;
    this.frame.replaceChildren();
    this.frame.hidden = true;
    this.note.textContent = 'Play in Editor runs the game here.';
  }

  private showCrash(): void {
    const restart = h('button', {
      class: 'space-button',
      text: 'Restart',
      attrs: { type: 'button' },
    });
    const crash = h('div', { class: 'game-crash', attrs: { role: 'alert' } });
    crash.append(h('p', { text: 'The game crashed.' }), restart);
    restart.addEventListener('click', () => {
      crash.remove();
      this.onRestart();
    });
    this.frame.querySelector('.game-crash')?.remove();
    this.frame.append(crash);
  }
}

/** A click in the game does not reach the editor, so nothing there would know that it has to close. */
function closeMenus(frame: HTMLElement): void {
  for (const menu of document.querySelectorAll<HTMLElement>('[popover="auto"]:popover-open')) {
    menu.hidePopover();
  }
  frame.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
}

/** Otherwise the game takes the mouse from what is dragged over it, such as a tab or a file. */
function letDragsPass(frame: HTMLElement, signal: AbortSignal): void {
  const options = { signal, capture: true };
  let isFile = false;
  const pass = (passes: boolean): void => void frame.classList.toggle('lets-pass', passes);
  const release = (): void => {
    isFile = false;
    pass(false);
  };
  window.addEventListener(
    'pointerdown',
    ({ target }) => pass(!(target instanceof Node && frame.contains(target))),
    options,
  );
  window.addEventListener('pointerup', release, options);
  // The browser takes over then, and cancels the pointer.
  window.addEventListener('dragstart', () => (isFile = true), options);
  window.addEventListener('pointercancel', () => isFile || release(), options);
  window.addEventListener('dragend', release, options);
  window.addEventListener('blur', ({ target }) => target === window && release(), options);
  signal.addEventListener('abort', release);
}
