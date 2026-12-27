import type { EditorGame } from '../../../shared/ipc';
import { h } from './dom';

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the two pictures of a game are, or null for one that cannot be seen. */
export interface PictureAreas {
  game: Area | null;
  scene: Area | null;
}

/** In `runtime/in-editor.html`. */
const PLACE = 'easelPictures.place';

/** What Electron makes of a `<webview>`. */
interface PageElement extends HTMLElement {
  executeJavaScript(code: string): Promise<unknown>;
}

/**
 * Shows the game of Play in Editor in the Game panel, and what it draws for the Scene view under that one.
 * The game is in a `<webview>`, a page with a process of its own, so it cannot take the editor down. That
 * page starts over when its element is moved in the document, which happens to panels. So it is in a frame
 * of its own instead, which is kept on top of the panels.
 */
export class GamePanel {
  /** What the panel has in it while there is no game. */
  readonly note = h('div', { class: 'empty-state' });
  /** Belongs after the panels, in the element with all of them. */
  readonly frame = h('div', { class: 'game-frame', dataset: { panel: 'game' } });
  private shown: AbortController | null = null;
  /** Whether the user started the game, or clicked it, after everything else. */
  private isInUse = false;
  /** What the Scene view shows the game in, or null while it does not. */
  private scene: HTMLElement | null = null;

  /**
   * @param panel What the game goes over.
   * @param onRestart The user wants a game that crashed to start over.
   */
  constructor(
    private readonly panel: HTMLElement,
    private readonly onRestart: () => void,
  ) {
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
    const page = document.createElement('webview') as PageElement;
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
    this.follow(page, signal);
  }

  /**
   * Shows what the game draws for the Scene view.
   * @param area What it goes under, which has to be see-through. Null to stop.
   */
  showScene(area: HTMLElement | null): void {
    this.scene = area;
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
    this.frame.classList.remove('crashed');
    this.note.textContent = 'Play in Editor runs the game here.';
  }

  /** Keeps the frame where the panels are. They move without telling, for example with the splitters. */
  private follow(page: PageElement, signal: AbortSignal): void {
    let known = '';
    let isReady = false;
    const setReady = (ready: boolean): void => {
      isReady = ready;
      known = ''; // the page is another one after a crash
    };
    page.addEventListener('dom-ready', () => setReady(true), { signal });
    page.addEventListener('render-process-gone', () => setReady(false), { signal });
    const update = (): void => {
      if (signal.aborted) return;
      requestAnimationFrame(update);
      const areas = { game: areaOf(this.panel), scene: this.scene && areaOf(this.scene) };
      const text = JSON.stringify(areas);
      if (text === known) return;
      known = text;
      const inside = placeFrame(this.frame, areas);
      if (!isReady) return;
      page.executeJavaScript(`${PLACE}(${JSON.stringify(inside)})`).catch(() => undefined);
    };
    update();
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
      this.frame.classList.remove('crashed');
      this.onRestart();
    });
    this.frame.querySelector('.game-crash')?.remove();
    this.frame.classList.add('crashed');
    this.frame.append(crash);
  }
}

/** Where an element is in the window, without its border. Null if its panel is not in front. */
function areaOf(element: HTMLElement): Area | null {
  if (!element.checkVisibility({ visibilityProperty: true })) return null;
  const { left, top } = element.getBoundingClientRect();
  const { clientLeft, clientTop, clientWidth: width, clientHeight: height } = element;
  if (width === 0 || height === 0) return null;
  return { x: left + clientLeft, y: top + clientTop, width, height };
}

/**
 * Puts the frame over the pictures that can be seen, and cuts out what is between them.
 * @returns Where the pictures are in the frame.
 */
export function placeFrame(frame: HTMLElement, { game, scene }: PictureAreas): PictureAreas {
  const areas = [game, scene].filter((area) => area !== null);
  frame.classList.toggle('is-away', areas.length === 0);
  if (areas.length === 0) {
    frame.style.clipPath = ''; // the style sheet has another one for it
    return { game: null, scene: null };
  }
  const x = Math.min(...areas.map((area) => area.x));
  const y = Math.min(...areas.map((area) => area.y));
  const right = Math.max(...areas.map((area) => area.x + area.width));
  const bottom = Math.max(...areas.map((area) => area.y + area.height));
  const inside = (area: Area | null): Area | null =>
    area && { ...area, x: area.x - x, y: area.y - y };
  const pictures = { game: inside(game), scene: inside(scene) };
  const outlines = [pictures.game, pictures.scene].flatMap((area) =>
    area ? `M${area.x} ${area.y}h${area.width}v${area.height}h${-area.width}z` : [],
  );
  Object.assign(frame.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${right - x}px`,
    height: `${bottom - y}px`,
    clipPath: areas.length > 1 ? `path("${outlines.join('')}")` : '',
  });
  return pictures;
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
