import type { BrowserWindow, WebContents } from 'electron';
import { createWindow } from './window';
import { initialBounds } from './window-place';

/** The one Settings window of the app, above the window it was opened from. */
export class SettingsWindowHolder {
  private window: BrowserWindow | null = null;

  /** True if a message came from the Settings window. */
  isSender(sender: WebContents): boolean {
    return this.window !== null && !this.window.isDestroyed() && this.window.webContents === sender;
  }

  /** The window, to show dialogs above. Null when it is closed. */
  get current(): BrowserWindow | null {
    return this.window && !this.window.isDestroyed() ? this.window : null;
  }

  /** Shows the Settings window, or brings it to the front if it is open already. */
  open(parent: BrowserWindow | null): void {
    if (this.current) {
      this.current.focus();
      return;
    }
    const win = createWindow('settings', {
      ...initialBounds({ width: 640, height: 480 }),
      minWidth: 520,
      minHeight: 320,
      title: 'Settings',
      minimizable: false,
      maximizable: false,
      ...(parent ? { parent } : {}),
    });
    win.removeMenu(); // its commands are for scenes
    this.window = win;
    win.on('closed', () => {
      if (this.window === win) this.window = null;
    });
  }

  /** Closes it, because the window it shows the settings of is gone. */
  close(): void {
    const win = this.current;
    this.window = null;
    win?.destroy();
  }
}
