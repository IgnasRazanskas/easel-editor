import { app, BrowserWindow, dialog, shell } from 'electron';
import { join } from 'node:path';
import { IpcChannel } from '../shared/ipc';
import { isBareAltKey } from './alt-key';
import type { ProjectSession } from './projects/session';

/** The editor, with the project that is open in it. */
export class EditorWindow {
  readonly window: BrowserWindow;
  /** While true, a bare Alt press does not reach the menu bar. */
  altMenuSuppressed = false;
  private documentDirty = false;

  constructor(readonly session: ProjectSession | null) {
    const win = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 900,
      minHeight: 600,
      show: false,
      backgroundColor: '#1e1e1e',
      title: 'Easel',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.window = win;

    win.once('ready-to-show', () => win.show());

    // Pressing Alt on its own focuses the menu bar on Windows and Linux, after which letters
    // pick menu items. The scene view uses Alt for navigation, so swallow it there.
    win.webContents.on('before-input-event', (event, input) => {
      if (isBareAltKey(input, this.altMenuSuppressed)) event.preventDefault();
    });

    // Open external links in the user's browser instead of inside the editor.
    win.webContents.setWindowOpenHandler(({ url }) => {
      void shell.openExternal(url);
      return { action: 'deny' };
    });

    // Like in Unity: edit a script elsewhere, come back, and the editor knows about it.
    win.on('focus', () => void this.reloadProject());

    win.on('close', (event) => {
      if (!this.documentDirty) return;
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: ['Discard Changes', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        message: 'The scene has unsaved changes.',
        detail: 'Close the editor and discard them?',
      });
      if (choice !== 0) event.preventDefault();
    });

    const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
    if (!app.isPackaged && devServerUrl) {
      void win.loadURL(devServerUrl);
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'));
    }
  }

  setDocumentState(title: string, dirty: boolean): void {
    this.window.setTitle(title);
    this.documentDirty = dirty;
  }

  /** Asks whether to discard unsaved changes. Resolves to true right away if there are none. */
  async canDiscard(): Promise<boolean> {
    if (!this.documentDirty) return true;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning',
      buttons: ['Discard Changes', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'The scene has unsaved changes.',
      detail: 'Discard them?',
    });
    return response === 0;
  }

  private async reloadProject(): Promise<void> {
    const contents = await this.session?.refresh();
    if (!contents || this.window.isDestroyed()) return;
    this.window.webContents.send(IpcChannel.ProjectChanged, contents);
  }
}
