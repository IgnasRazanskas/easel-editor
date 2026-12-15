import {
  dialog,
  type BrowserWindow,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';

/** Shows an open dialog. Resolves to the chosen path, or null when cancelled. */
export async function askToOpen(
  parent: BrowserWindow | null,
  options: OpenDialogOptions,
): Promise<string | null> {
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

/** Shows a save dialog. Resolves to the chosen path, or null when cancelled. */
export async function askToSave(
  parent: BrowserWindow | null,
  options: SaveDialogOptions,
): Promise<string | null> {
  const result = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : result.filePath;
}

/** Tells the user that something did not work and why. */
export async function showError(
  parent: BrowserWindow | null,
  message: string,
  error: unknown,
): Promise<void> {
  const detail = error instanceof Error ? error.message : String(error);
  const options = { type: 'error' as const, message, detail };
  await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
}
