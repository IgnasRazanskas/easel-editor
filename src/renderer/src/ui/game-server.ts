import type { GameServerState } from '../../../shared/game-server';
import type { GameServerBridge } from '../../../shared/ipc';
import { h } from './dom';
import { icon } from './icons';
import { reasonOf } from './reason-of';
import { button } from './settings-dialog';

/**
 * The buttons next to Play for the multiplayer server of the project: one starts and stops it, the
 * other shows what it prints. They are hidden while the project has no server.
 */
export class GameServerControls {
  readonly element: HTMLElement;
  private readonly toggleButton: HTMLButtonElement;
  private readonly output = h('pre', { attrs: { tabindex: '0' } });
  private readonly dialog: HTMLDialogElement;
  private state: GameServerState = {
    exists: false,
    status: 'stopped',
    port: null,
    problem: null,
    output: '',
  };
  /** Whether a click is being handled. Others are ignored meanwhile. */
  private isBusy = false;

  constructor(
    private readonly bridge: GameServerBridge | undefined,
    private readonly notify: (message: string) => void,
  ) {
    this.toggleButton = h('button', { class: 'split-main', attrs: { type: 'button' } });
    this.toggleButton.append(icon('server'));
    this.toggleButton.addEventListener('click', () => void this.toggle());
    const outputButton = h('button', {
      class: 'split-main',
      title: 'Show what the server prints',
      attrs: { type: 'button', 'aria-label': 'Show server output' },
    });
    outputButton.append(icon('output'));
    outputButton.addEventListener('click', () => this.showOutput());
    this.element = h(
      'div',
      { class: 'split-button server-controls' },
      this.toggleButton,
      outputButton,
    );

    const close = button('Close', () => this.dialog.close());
    close.className = 'primary';
    this.dialog = h(
      'dialog',
      { class: 'game-settings server-dialog', attrs: { 'aria-label': 'Server Output' } },
      h('h2', { text: 'Server Output' }),
      this.output,
      h('footer', {}, close),
    );
    this.dialog.addEventListener('close', () => this.dialog.remove());

    this.update();
    bridge?.onChange((state) => this.show(state));
    // It can run already when the editor was reloaded.
    bridge
      ?.read()
      .then((state) => this.show(state))
      .catch((error: unknown) => console.error(error));
  }

  private async toggle(): Promise<void> {
    if (!this.bridge || this.isBusy) return;
    const isStart = this.state.status === 'stopped';
    this.isBusy = true;
    this.update();
    try {
      await (isStart ? this.bridge.start() : this.bridge.stop());
    } catch (error) {
      this.notify(`Could not ${isStart ? 'start' : 'stop'} the server. ${reasonOf(error)}`);
    } finally {
      this.isBusy = false;
      this.update();
    }
  }

  private show(state: GameServerState): void {
    const { status } = this.state;
    this.state = state;
    if (status === 'starting' && state.status === 'running') {
      this.notify(`The server is running on port ${state.port}.`);
    }
    if (status !== 'stopped' && state.problem !== null) {
      this.notify(`The server stopped. ${state.problem}`);
    }
    this.update();
  }

  private showOutput(): void {
    document.body.append(this.dialog);
    this.dialog.showModal();
    this.output.scrollTop = this.output.scrollHeight;
  }

  private update(): void {
    const { toggleButton, output } = this;
    const { exists, status, port } = this.state;
    const isOn = status !== 'stopped';
    this.element.hidden = !exists && !isOn;
    const label = isOn ? 'Stop Server' : 'Start Server';
    toggleButton.setAttribute('aria-label', label);
    toggleButton.title = {
      stopped: `${label}. It runs the scene that server/server.json names, as it was saved.`,
      starting: `${label}. It is being built, which takes a few minutes the first time.`,
      running: `${label}. It is running on port ${port}.`,
    }[status];
    toggleButton.setAttribute('aria-pressed', String(isOn));
    toggleButton.setAttribute('aria-busy', String(this.isBusy || status === 'starting'));
    toggleButton.classList.toggle('active', isOn);

    const text = this.state.output || 'The server has not printed anything yet.';
    if (output.textContent === text) return;
    // Follows what is new, unless the user scrolled up to read something.
    const isAtEnd = output.scrollHeight - output.scrollTop - output.clientHeight < 20;
    output.textContent = text;
    if (isAtEnd) output.scrollTop = output.scrollHeight;
  }
}
