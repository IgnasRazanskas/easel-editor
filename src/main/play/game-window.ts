import { BrowserWindow, type Input } from 'electron';
import { APP_ICON, openLinksInBrowser } from '../window';
import { gameShortcut } from './shortcuts';

/** How far a window is from the one opened before it, so it does not hide it. */
const CASCADE_OFFSET = 32;

/**
 * Creates a window that plays a game. Its code comes from the project, so unlike the editor's own
 * windows it has no preload script, which could write files.
 */
export function createGameWindow(
  url: string,
  partition: string,
  previous: BrowserWindow | undefined,
): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    ...(previous && !previous.isMinimized() ? nextTo(previous) : {}),
    title: 'Easel',
    icon: APP_ICON,
    backgroundColor: '#000000',
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Every instance keeps running while another window covers it, like players in one match.
      backgroundThrottling: false,
    },
  });
  win.removeMenu(); // its commands are for the editor, and their shortcuts belong to the game
  openLinksInBrowser(win);
  win.webContents.on('before-input-event', (event, input) => {
    if (runShortcut(win, input)) event.preventDefault();
  });
  // The page has a console of its own, which hides while the developer tools show theirs.
  win.webContents.on('devtools-opened', () => markDevTools(win, true));
  win.webContents.on('devtools-closed', () => markDevTools(win, false));
  win.webContents.on('dom-ready', () => markDevTools(win, win.webContents.isDevToolsOpened()));
  // Close the window even if the game would ask in a browser whether to leave the page.
  win.webContents.on('will-prevent-unload', (event) => event.preventDefault());
  win.loadURL(url).catch((error: unknown) => {
    if (!win.isDestroyed()) console.error('Could not load the game:', error);
  });
  return win;
}

function nextTo(previous: BrowserWindow): { x: number; y: number } {
  const { x, y } = previous.getBounds();
  return { x: x + CASCADE_OFFSET, y: y + CASCADE_OFFSET };
}

/** Tells the page whether the developer tools are open; `console.js` hides its console then. */
function markDevTools(win: BrowserWindow, isOpen: boolean): void {
  if (win.isDestroyed()) return;
  const script = `document.documentElement.toggleAttribute('data-devtools', ${isOpen})`;
  win.webContents.executeJavaScript(script).catch(() => undefined); // the page may be loading
}

function runShortcut(win: BrowserWindow, input: Input): boolean {
  switch (gameShortcut(input, process.platform)) {
    case 'reload':
      win.webContents.reload();
      return true;
    case 'fullScreen':
      win.setFullScreen(!win.isFullScreen());
      return true;
    case 'devTools':
      win.webContents.toggleDevTools();
      return true;
    default:
      return false;
  }
}
