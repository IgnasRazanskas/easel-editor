import { BrowserWindow, type Input } from 'electron';
import { openLinksInBrowser } from '../window';
import { gameShortcut } from './shortcuts';

/** How far a window is from the one opened before it, so it does not hide it. */
const CASCADE_OFFSET = 32;

/**
 * Creates a window that plays a game. Its code comes from the project, so unlike the editor's own
 * windows it has no preload script, which could write files.
 */
export function createGameWindow(url: string, previous: BrowserWindow | undefined): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    ...(previous && !previous.isMinimized() ? nextTo(previous) : {}),
    title: 'Easel',
    backgroundColor: '#000000',
    webPreferences: {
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
