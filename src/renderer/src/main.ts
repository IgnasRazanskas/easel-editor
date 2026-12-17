import './styles.css';

/** The main process opens this page for both windows and says in the address which one it is. */
async function start(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app element');

  // Loaded separately, so the launcher does not have to wait for PlayCanvas.
  if (window.location.hash === '#launcher') {
    const { startLauncher } = await import('./launcher/launcher');
    startLauncher(root);
  } else if (window.location.hash === '#settings') {
    const { startSettings } = await import('./settings/settings-page');
    startSettings(root);
  } else {
    const { startEditor } = await import('./start-editor');
    startEditor(root);
  }
}

void start();
