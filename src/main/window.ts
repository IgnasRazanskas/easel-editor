import {
  app,
  BrowserWindow,
  shell,
  type BrowserWindowConstructorOptions,
  type WebContents,
} from 'electron';
import { join } from 'node:path';
import { initialBounds, type WindowPlacer } from './window-place';
import icon from '../../resources/icon.png?asset';

/** The icon of every window, in the taskbar and the corner of the title bar. */
export const APP_ICON = icon;

/** What a window shows. The page reads this from the address, see `renderer/src/main.ts`. */
export type Page = 'editor' | 'launcher' | 'settings';

/**
 * Creates a window that appears once its page is ready to be shown.
 * @param placer Remembers where the window is.
 */
export function createWindow(
  page: Page,
  options: BrowserWindowConstructorOptions,
  placer?: WindowPlacer,
): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    backgroundColor: '#1e1e1e',
    title: 'Easel',
    icon: APP_ICON,
    ...options,
    ...placer?.options,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // For the Game panel. What it can show is decided in `play/game-view.ts`.
      webviewTag: page === 'editor',
    },
  });
  win.once('ready-to-show', () => {
    placer?.attach(win); // maximizing it would show it before
    win.show();
  });

  openLinksInBrowser(win.webContents);

  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devServerUrl) {
    void win.loadURL(`${devServerUrl}#${page}`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: page });
  }
  return win;
}

/** Opens external links in the user's browser instead of inside the app. */
export function openLinksInBrowser(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    // Other kinds of address could start programs, and games run code the editor did not write.
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}

/** The window the app starts with: the list of projects. */
export function createLauncherWindow(): BrowserWindow {
  const win = createWindow('launcher', {
    ...initialBounds({ width: 1040, height: 600 }),
    minWidth: 840,
    minHeight: 360,
  });
  win.removeMenu(); // its commands are for scenes
  return win;
}
