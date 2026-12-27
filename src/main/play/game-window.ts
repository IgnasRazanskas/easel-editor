import {
  BaseWindow,
  BrowserWindow,
  Menu,
  WebContentsView,
  type Input,
  type WebContents,
  type WebPreferences,
} from 'electron';
import type { ProjectSettings } from '../projects/settings';
import { APP_ICON, openLinksInBrowser } from '../window';
import type { ServedGame } from './play-server';
import { gameShortcut } from './shortcuts';

/** How far a window is from the one opened before it, so it does not hide it. */
const CASCADE_OFFSET = 32;
const DIVIDER_WIDTH = 6;
const CENTER_SNAP_DISTANCE = 12;

const dividerPage = `<!doctype html><style>
  html { height: 100%; overflow: hidden; background: #2a2d32; cursor: col-resize; user-select: none }
  html:hover, html:active { background: #3b82f6 }
</style>`;

/** Game code comes from the project. Never give it the editor's preload or access to Node. */
export function gamePreferences(player: ServedGame): WebPreferences {
  return {
    partition: player.partition,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    // Every instance keeps running while another window covers it, like players in one match.
    backgroundThrottling: false,
  };
}

/** A window with the page of each player in it, in the order of the players. */
export interface GameWindow {
  win: BaseWindow;
  pages: WebContents[];
}

/** Where the split of a window with two players is remembered. */
export type SplitSettings = Pick<ProjectSettings, 'readPlaySplit' | 'savePlaySplit'>;

export function createGameWindow(
  players: readonly ServedGame[],
  previous: BaseWindow | undefined,
  settings: SplitSettings,
): GameWindow {
  const options = {
    width: 1280,
    height: 720,
    useContentSize: true,
    ...(previous && !previous.isMinimized() ? nextTo(previous) : {}),
    title: 'Easel',
    icon: APP_ICON,
    backgroundColor: '#000000',
  };
  if (players.length === 1) {
    const player = players[0]!;
    const win = new BrowserWindow({ ...options, webPreferences: gamePreferences(player) });
    win.removeMenu();
    loadPlayer(win, win.webContents, player.url);
    return { win, pages: [win.webContents] };
  }

  // Each player owns a complete browser page, with its own focus, storage and developer tools.
  const win = new BaseWindow(options);
  win.removeMenu();
  try {
    const views = players.map((player) => {
      const view = addView(win, gamePreferences(player));
      const { webContents } = view;
      webContents.on('input-event', (_event, input) => {
        if (input.type === 'mouseDown' || input.type === 'touchStart') webContents.focus();
      });
      loadPlayer(win, webContents, player.url);
      return view;
    });
    splitPlayers(win, views[0]!, views[1]!, settings);
    const first = views[0]!.webContents;
    first.on('page-title-updated', (_event, title) => win.setTitle(title));
    first.focus();
    return { win, pages: views.map((view) => view.webContents) };
  } catch (error) {
    win.destroy();
    throw error;
  }
}

function addView(win: BaseWindow, webPreferences: WebPreferences): WebContentsView {
  const view = new WebContentsView({ webPreferences });
  // BaseWindow does not dispose its child WebContents.
  win.once('closed', () => {
    if (!view.webContents.isDestroyed()) view.webContents.close();
  });
  win.contentView.addChildView(view);
  return view;
}

function splitPlayers(
  win: BaseWindow,
  left: WebContentsView,
  right: WebContentsView,
  settings: SplitSettings,
): void {
  // A separate view keeps the resize cursor and drag events out of both games.
  const divider = addView(win, { sandbox: true });
  const contents = divider.webContents;
  contents.loadURL(`data:text/html,${encodeURIComponent(dividerPage)}`).catch((error: unknown) => {
    if (!contents.isDestroyed()) console.error('Could not load the Play divider:', error);
  });

  let ratio = settings.readPlaySplit();
  const layout = (): void => {
    const { width, height } = win.contentView.getBounds();
    const available = Math.max(0, width - DIVIDER_WIDTH);
    const split = Math.round(available * ratio);
    left.setBounds({ x: 0, y: 0, width: split, height });
    divider.setBounds({ x: split, y: 0, width: DIVIDER_WIDTH, height });
    right.setBounds({ x: split + DIVIDER_WIDTH, y: 0, width: available - split, height });
  };
  win.contentView.on('bounds-changed', layout);
  layout();

  // Return keyboard shortcuts to the last focused game after dragging.
  let active = left.webContents;
  for (const player of [left, right]) {
    player.webContents.on('focus', () => {
      active = player.webContents;
    });
  }
  let grabOffset: number | undefined;
  win.on('blur', () => {
    grabOffset = undefined;
  });
  contents.on('before-mouse-event', (_event, mouse) => {
    if (mouse.type === 'mouseDown' && mouse.button === 'right') {
      // Also ends a drag, or the next move would take the divider away from the middle again.
      grabOffset = undefined;
      ratio = 0.5;
      settings.savePlaySplit(ratio);
      layout();
    } else if (mouse.type === 'mouseUp' && mouse.button === 'right') {
      active.focus();
    } else if (mouse.type === 'mouseDown' && mouse.button === 'left') {
      grabOffset = mouse.x;
    } else if (mouse.type === 'mouseMove' && grabOffset !== undefined && mouse.x !== grabOffset) {
      const available = win.contentView.getBounds().width - DIVIDER_WIDTH;
      if (available <= 0) return;
      // Mouse coordinates are relative to the moving divider.
      const x = divider.getBounds().x + mouse.x - grabOffset;
      ratio =
        Math.abs(x - available / 2) <= CENTER_SNAP_DISTANCE
          ? 0.5
          : Math.max(0.1, Math.min(0.9, x / available));
      settings.savePlaySplit(ratio);
      layout();
    } else if (mouse.type === 'mouseUp' && mouse.button === 'left' && grabOffset !== undefined) {
      grabOffset = undefined;
      active.focus();
    }
  });
}

function nextTo(previous: BaseWindow): { x: number; y: number } {
  const { x, y } = previous.getBounds();
  return { x: x + CASCADE_OFFSET, y: y + CASCADE_OFFSET };
}

function loadPlayer(win: BaseWindow, contents: WebContents, url: string): void {
  setUpPlayer(win, contents);
  contents.loadURL(url).catch((error: unknown) => {
    if (!contents.isDestroyed()) console.error('Could not load the game:', error);
  });
}

/** Gives the page of a game the keys and the menu that it has in every window. */
export function setUpPlayer(win: BaseWindow, contents: WebContents): void {
  openLinksInBrowser(contents);
  contents.on('before-input-event', (event, input) => {
    if (runShortcut(win, contents, input)) event.preventDefault();
  });
  contents.on('context-menu', (_event, { x, y }) => {
    Menu.buildFromTemplate([
      {
        label: 'Inspect',
        click: () => {
          if (!contents.isDestroyed()) contents.inspectElement(x, y);
        },
      },
    ]).popup({ window: win });
  });
  // The page has a console of its own, which hides while the developer tools show theirs.
  contents.on('devtools-opened', () => markDevTools(contents, true));
  contents.on('devtools-closed', () => markDevTools(contents, false));
  contents.on('dom-ready', () => markDevTools(contents, contents.isDevToolsOpened()));
  contents.on('will-prevent-unload', (event) => event.preventDefault());
}

/**
 * Tells the page whether the developer tools are open so it can hide its console. A game that runs
 * in the editor is in a frame of the page.
 */
function markDevTools(contents: WebContents, isOpen: boolean): void {
  if (contents.isDestroyed()) return;
  const script = `for (const page of [document, ...Array.from(document.querySelectorAll('iframe'), (frame) => frame.contentDocument)])
    page?.documentElement.toggleAttribute('data-devtools', ${isOpen})`;
  contents.executeJavaScript(script).catch(() => undefined); // the page may be loading
}

function runShortcut(win: BaseWindow, contents: WebContents, input: Input): boolean {
  switch (gameShortcut(input, process.platform)) {
    case 'reload':
      contents.reload();
      return true;
    case 'fullScreen':
      win.setFullScreen(!win.isFullScreen());
      return true;
    case 'devTools':
      contents.toggleDevTools();
      return true;
    default:
      return false;
  }
}
