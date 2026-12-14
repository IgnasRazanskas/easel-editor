import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { IpcChannel, SCENE_FILE_EXTENSION, type OpenedFile } from '../shared/ipc';
import { isBareAltKey } from './alt-key';
import { buildMenu } from './menu';

let mainWindow: BrowserWindow | null = null;
let documentDirty = false;
let altMenuSuppressed = false;

const sceneFilters = [
  { name: 'Easel Scene', extensions: [SCENE_FILE_EXTENSION, 'json'] },
  { name: 'All Files', extensions: ['*'] },
];

function createWindow(): void {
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
  mainWindow = win;

  win.once('ready-to-show', () => win.show());

  // Pressing Alt on its own focuses the menu bar on Windows and Linux, after which letters
  // pick menu items. The scene view uses Alt for navigation, so swallow it there.
  win.webContents.on('before-input-event', (event, input) => {
    if (isBareAltKey(input, altMenuSuppressed)) event.preventDefault();
  });

  // Open external links in the user's browser instead of inside the editor.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('close', (event) => {
    if (!documentDirty) return;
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

  win.on('closed', () => {
    mainWindow = null;
  });

  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

function registerIpc(): void {
  ipcMain.handle(IpcChannel.OpenScene, async (): Promise<OpenedFile | null> => {
    const options = { properties: ['openFile' as const], filters: sceneFilters };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    return { path, contents: await readFile(path, 'utf8') };
  });

  ipcMain.handle(IpcChannel.SaveScene, async (_event, path: unknown, contents: unknown) => {
    if (typeof path !== 'string' || typeof contents !== 'string') {
      throw new TypeError('saveScene expects a path and contents');
    }
    await writeFile(path, contents, 'utf8');
  });

  ipcMain.handle(
    IpcChannel.SaveSceneAs,
    async (_event, suggestedName: unknown, contents: unknown): Promise<string | null> => {
      if (typeof suggestedName !== 'string' || typeof contents !== 'string') {
        throw new TypeError('saveSceneAs expects a name and contents');
      }
      const options = {
        defaultPath: `${basename(suggestedName)}.${SCENE_FILE_EXTENSION}`,
        filters: sceneFilters,
      };
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      await writeFile(result.filePath, contents, 'utf8');
      return result.filePath;
    },
  );

  ipcMain.on(IpcChannel.SetDocumentState, (_event, state: unknown) => {
    if (typeof state !== 'object' || state === null) return;
    const { title, dirty } = state as { title?: unknown; dirty?: unknown };
    documentDirty = dirty === true;
    if (typeof title === 'string') mainWindow?.setTitle(title);
  });

  ipcMain.on(IpcChannel.SetAltMenuSuppressed, (_event, suppressed: unknown) => {
    altMenuSuppressed = suppressed === true;
  });

  ipcMain.handle(IpcChannel.ConfirmDiscard, async (): Promise<boolean> => {
    if (!mainWindow) return true;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Discard Changes', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'The scene has unsaved changes.',
      detail: 'Discard them?',
    });
    return response === 0;
  });
}

void app.whenReady().then(() => {
  registerIpc();
  Menu.setApplicationMenu(buildMenu(() => mainWindow));
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
