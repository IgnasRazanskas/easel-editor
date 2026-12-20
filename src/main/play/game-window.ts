import {
  BaseWindow,
  BrowserWindow,
  Menu,
  WebContentsView,
  type Input,
  type WebContents,
  type WebPreferences,
} from 'electron';
import { APP_ICON, openLinksInBrowser } from '../window';
import type { ServedGame } from './play-server';
import { gameShortcut } from './shortcuts';

/** How far a window is from the one opened before it, so it does not hide it. */
const CASCADE_OFFSET = 32;

/** Game code comes from the project. Never give it the editor's preload or access to Node. */
function preferences(player: ServedGame): WebPreferences {
  return {
    partition: player.partition,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    // Every instance keeps running while another window covers it, like players in one match.
    backgroundThrottling: false,
  };
}

export function createGameWindow(
  players: readonly ServedGame[],
  previous: BaseWindow | undefined,
): BaseWindow {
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
    const win = new BrowserWindow({ ...options, webPreferences: preferences(player) });
    win.removeMenu();
    loadPlayer(win, win.webContents, player.url);
    return win;
  }

  // Each half owns a complete browser page, with its own focus, storage and developer tools.
  const win = new BaseWindow(options);
  win.removeMenu();
  try {
    const views = players.map((player) => {
      const view = new WebContentsView({ webPreferences: preferences(player) });
      const { webContents } = view;
      // BaseWindow does not dispose its child WebContents.
      win.once('closed', () => {
        if (!webContents.isDestroyed()) webContents.close();
      });
      win.contentView.addChildView(view);
      webContents.on('input-event', (_event, input) => {
        if (input.type === 'mouseDown' || input.type === 'touchStart') webContents.focus();
      });
      loadPlayer(win, webContents, player.url);
      return view;
    });
    win.contentView.setLayout({
      calculateProposedLayout: (size) => {
        const middle = Math.floor(size.width / 2);
        return {
          size,
          layouts: views.map((view, i) => ({
            view,
            visible: true,
            bounds: {
              x: i === 0 ? 0 : middle,
              y: 0,
              width: i === 0 ? middle : size.width - middle,
              height: size.height,
            },
          })),
        };
      },
    });
    const first = views[0]!.webContents;
    first.on('page-title-updated', (_event, title) => win.setTitle(title));
    first.focus();
    return win;
  } catch (error) {
    win.destroy();
    throw error;
  }
}

function nextTo(previous: BaseWindow): { x: number; y: number } {
  const { x, y } = previous.getBounds();
  return { x: x + CASCADE_OFFSET, y: y + CASCADE_OFFSET };
}

function loadPlayer(win: BaseWindow, contents: WebContents, url: string): void {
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
  contents.loadURL(url).catch((error: unknown) => {
    if (!contents.isDestroyed()) console.error('Could not load the game:', error);
  });
}

/** Tells the page whether the developer tools are open so it can hide its console. */
function markDevTools(contents: WebContents, isOpen: boolean): void {
  if (contents.isDestroyed()) return;
  const script = `document.documentElement.toggleAttribute('data-devtools', ${isOpen})`;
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
