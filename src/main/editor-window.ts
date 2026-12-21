import { app, dialog, type BaseWindow, type BrowserWindow } from 'electron';
import { basename, join } from 'node:path';
import { IpcChannel, type PlayInstances, type PrefabChangesChoice } from '../shared/ipc';
import { scriptPaths } from '../shared/game-settings';
import { isBareAltKey } from './alt-key';
import { createGameWindow } from './play/game-window';
import { PlayServer } from './play/play-server';
import type { ProjectSession } from './projects/session';
import { createWindow } from './window';

/** The editor, with the project that is open in it. */
export class EditorWindow {
  readonly window: BrowserWindow;
  /** While true, a bare Alt press does not reach the menu bar. */
  altMenuSuppressed = false;
  private documentDirty = false;
  private readonly playServer: PlayServer;
  /** Windows that play the game, in the order they were opened. */
  private readonly games = new Set<BaseWindow>();

  constructor(readonly session: ProjectSession) {
    const { path } = session.project;
    this.playServer = new PlayServer(path, join(app.getPath('userData'), 'play-cache'));

    const size = { width: 1440, height: 900, minWidth: 900, minHeight: 600 };
    const win = createWindow('editor', size);
    this.window = win;

    // Pressing Alt on its own focuses the menu bar on Windows and Linux, after which letters
    // pick menu items. The scene view uses Alt for navigation, so swallow it there.
    win.webContents.on('before-input-event', (event, input) => {
      if (isBareAltKey(input, this.altMenuSuppressed)) event.preventDefault();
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
        // The scene, or the prefab open in prefab mode.
        message: 'There are unsaved changes.',
        detail: 'Close the editor and discard them?',
      });
      if (choice !== 0) event.preventDefault();
    });

    win.on('closed', () => {
      session.settings.flush();
      for (const game of [...this.games]) game.destroy();
      this.playServer.close().catch(console.error);
    });
  }

  /**
   * Plays a scene in a window of its own, next to the ones that are open already.
   * @param scene Contents of the scene file, which may not be saved yet.
   */
  async play(scene: string, instances: PlayInstances): Promise<void> {
    const { scripts, files } = await this.session.contents();
    if (this.window.isDestroyed()) return;
    const snapshot = {
      project: this.session.project.name,
      scene,
      scripts: scriptPaths(
        files.map((file) => file.path),
        scripts.map((script) => script.path),
      ),
    };
    const players = await Promise.all(
      Array.from({ length: instances }, () => this.playServer.add(snapshot)),
    );
    const remove = (): void => players.forEach((player) => player.remove());
    if (this.window.isDestroyed()) {
      remove();
      return;
    }
    let win: BaseWindow;
    try {
      win = createGameWindow(players, [...this.games].at(-1));
    } catch (error) {
      remove();
      throw error;
    }
    this.games.add(win);
    win.on('closed', () => {
      this.games.delete(win);
      remove();
    });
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
      // Opening another project in prefab mode can also drop the prefab's changes.
      message: 'There are unsaved changes.',
      detail: 'Discard them?',
    });
    return response === 0;
  }

  /** Asks what to do with the unsaved changes of the prefab open in prefab mode. */
  async askAboutPrefabChanges(name: string): Promise<PrefabChangesChoice> {
    const choices = ['save', 'discard', 'cancel'] as const;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning',
      buttons: ['Save', 'Discard Changes', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      message: `${name} has unsaved changes.`,
      detail: 'Save them to the prefab before leaving prefab mode?',
    });
    return choices[response] ?? 'cancel';
  }

  /** Asks whether to delete files and folders of the project. */
  async confirmDelete(paths: readonly string[]): Promise<boolean> {
    const trash = process.platform === 'win32' ? 'Recycle Bin' : 'Trash';
    const count = await this.session.countFiles(paths);
    const what = paths.length === 1 ? `"${basename(paths[0]!)}"` : `these ${paths.length} items`;
    const files = count === 1 ? '1 file' : `${count} files`;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning',
      buttons: [`Move to ${trash}`, 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: `Delete ${what}?`,
      detail: `This moves ${files} to the ${trash}. Undo in the editor does not bring them back.`,
    });
    return response === 0;
  }

  async reloadProject(): Promise<void> {
    const contents = await this.session.refresh();
    if (!contents || this.window.isDestroyed()) return;
    this.window.webContents.send(IpcChannel.ProjectChanged, contents);
  }
}
