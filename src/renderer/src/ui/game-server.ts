import type { GameServerState } from '../../../shared/game-server';
import type { GameServerBridge } from '../../../shared/ipc';
import { h } from './dom';
import { icon } from './icons';
import { reasonOf } from './reason-of';

/**
 * The buttons next to Play for the multiplayer server of the project: one starts and stops it, the
 * other opens the console with what it prints. They are hidden while the project has no server.
 */
export class GameServerControls {
  readonly element: HTMLElement;
  /** What the server prints, for the Server Console panel. */
  readonly console = h('pre', { class: 'server-console', attrs: { tabindex: '0' } });
  private readonly toggleButton: HTMLButtonElement;
  /** Whether the console follows what is new. Not while the user has scrolled up to read. */
  private isFollowing = true;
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
    showConsole: () => void,
  ) {
    this.toggleButton = h('button', { class: 'split-main', attrs: { type: 'button' } });
    this.toggleButton.append(icon('server'));
    this.toggleButton.addEventListener('click', () => void this.toggle());
    const consoleButton = h('button', {
      class: 'split-main',
      title: 'Show the server console, with what the server prints',
      attrs: { type: 'button', 'aria-label': 'Show Server Console' },
    });
    consoleButton.append(icon('output'));
    consoleButton.addEventListener('click', showConsole);
    this.element = h(
      'div',
      { class: 'split-button server-controls' },
      this.toggleButton,
      consoleButton,
    );
    this.console.addEventListener('scroll', () => {
      const { scrollHeight, scrollTop, clientHeight } = this.console;
      this.isFollowing = scrollHeight - scrollTop - clientHeight < 20;
    });

    this.update();
    bridge?.onChange((state) => this.show(state));
    // It can run already when the editor was reloaded.
    bridge
      ?.read()
      .then((state) => this.show(state))
      .catch((error: unknown) => console.error(error));
  }

  /**
   * Scrolls the console to what is newest, unless the user scrolled up. Needed when its panel is
   * opened again: a closed one cannot be scrolled.
   */
  followOutput(): void {
    if (this.isFollowing) this.console.scrollTop = this.console.scrollHeight;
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

  private update(): void {
    const { toggleButton } = this;
    const { exists, status, port, output } = this.state;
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

    const text =
      output ||
      (exists || isOn
        ? 'The server has not printed anything yet.'
        : 'This project has no multiplayer server. File ▸ Add Multiplayer Server… adds one.');
    if (this.console.textContent === text) return;
    this.console.textContent = text;
    this.followOutput();
  }
}
