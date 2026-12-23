import { dialog, type BrowserWindow } from 'electron';
import { showError } from './dialogs';
import { addServer, hasServer } from './projects/add-server';

/** What **File ▸ Add Multiplayer Server…** does. */
export async function addServerFromMenu(window: BrowserWindow, root: string): Promise<void> {
  const isUpdate = hasServer(root);
  if (isUpdate) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      buttons: ['Update', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: 'This project has a multiplayer server already.',
      detail:
        'Replace the files of Easel in server/crates/ with those of this version? Your own code in server/src/ and server.json stay as they are.',
    });
    if (response !== 0) return;
  }
  try {
    await addServer(root);
  } catch (error) {
    await showError(window, 'Could not add the server.', error);
    return;
  }
  if (window.isDestroyed()) return;
  await dialog.showMessageBox(window, {
    type: 'info',
    message: isUpdate ? 'The server is up to date.' : 'The server is in the folder server/.',
    detail:
      'With Rust installed (rustup.rs), start it there with "cargo run". Give shared objects a Network Object component, and connect with app.network.connect() in a script.',
  });
}
