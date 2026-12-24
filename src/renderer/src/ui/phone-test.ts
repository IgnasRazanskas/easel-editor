import type { EaselBridge } from '../../../shared/ipc';
import { h, svg } from './dom';
import { icon } from './icons';
import { qrCode } from './qr-code';
import { reasonOf } from './reason-of';
import { button } from './settings-dialog';

/** Light squares around a QR code, without which many cameras do not find it. */
const QR_MARGIN = 4;

/**
 * The buttons next to Play that serve the game to a phone: one starts and stops the server, the
 * other shows the QR code of the game again.
 */
export class PhoneTest {
  readonly element: HTMLElement;
  private readonly toggleButton: HTMLButtonElement;
  private readonly codeButton: HTMLButtonElement;
  private readonly code = h('div', { class: 'phone-code' });
  private readonly link = h('a', { attrs: { target: '_blank' } });
  private readonly addresses = h('select', { attrs: { 'aria-label': 'Address' } });
  private readonly otherAddresses = h(
    'label',
    {},
    'If the page does not open, try another address of this computer:',
    this.addresses,
  );
  private readonly dialog: HTMLDialogElement;
  private isRunning = false;
  private isBusy = false;

  /** @param readScene Gives the open scene and its file, once the files the game loads are written. */
  constructor(
    private readonly bridge: Pick<EaselBridge, 'startPhoneTest' | 'stopPhoneTest'> | undefined,
    private readonly readScene: () => Promise<{ scene: string; path: string | null }>,
    private readonly notify: (message: string) => void,
  ) {
    this.toggleButton = h('button', { class: 'split-main', attrs: { type: 'button' } });
    this.toggleButton.append(icon('phone'));
    this.toggleButton.addEventListener(
      'click',
      () => void (this.isRunning ? this.stop() : this.show()),
    );
    this.codeButton = h('button', {
      class: 'split-main',
      attrs: { type: 'button', 'aria-label': 'Show QR code' },
    });
    this.codeButton.append(icon('qrCode'));
    this.codeButton.addEventListener('click', () => void this.show());
    this.element = h(
      'div',
      { class: 'split-button phone-controls' },
      this.toggleButton,
      this.codeButton,
    );

    this.addresses.addEventListener('change', () => this.showAddress(this.addresses.value));
    const close = button('Close', () => this.dialog.close());
    close.className = 'primary';
    this.dialog = h(
      'dialog',
      { class: 'game-settings phone-dialog', attrs: { 'aria-label': 'Test on Phone' } },
      h('h2', { text: 'Test on Phone' }),
      h(
        'div',
        { class: 'phone-page' },
        this.code,
        this.link,
        h('p', {
          text: 'Scan the code with a phone on the same Wi-Fi as this computer. If a firewall asks, allow Easel to use the network.',
        }),
        h('p', {
          text: 'The phone gets the scene as it is now. After changing it, open this code again and reload the page on the phone.',
        }),
        this.otherAddresses,
      ),
      h(
        'footer',
        {},
        button('Stop Server', () => void this.stop()),
        close,
      ),
    );
    this.dialog.addEventListener('close', () => this.dialog.remove());
    this.update();
  }

  /** Starts the server, or gives the one that runs the current scene, and shows the QR code. */
  private async show(): Promise<void> {
    const { bridge } = this;
    if (!bridge) {
      this.notify('Testing on a phone needs the desktop app.');
      return;
    }
    await this.run('Could not start the phone test', async () => {
      const { scene, path } = await this.readScene();
      const urls = await bridge.startPhoneTest(scene, path);
      this.isRunning = true;
      const chosen = this.addresses.value;
      this.addresses.replaceChildren(
        ...urls.map((url) => h('option', { text: new URL(url).host, attrs: { value: url } })),
      );
      // The one that worked for the user before.
      if (urls.includes(chosen)) this.addresses.value = chosen;
      this.otherAddresses.hidden = urls.length < 2;
      this.showAddress(this.addresses.value);
      document.body.append(this.dialog);
      this.dialog.showModal();
    });
  }

  private async stop(): Promise<void> {
    await this.run('Could not stop the phone test', async () => {
      await this.bridge?.stopPhoneTest();
      this.isRunning = false;
      this.dialog.close();
    });
  }

  /** Does one thing at a time: clicks are ignored while the server starts or stops. */
  private async run(problem: string, action: () => Promise<void>): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    this.update();
    try {
      await action();
    } catch (error) {
      this.notify(`${problem}: ${reasonOf(error)}`);
    } finally {
      this.isBusy = false;
      this.update();
    }
  }

  private showAddress(url: string): void {
    this.link.href = url;
    this.link.textContent = url;
    this.code.replaceChildren(qrImage(url));
  }

  private update(): void {
    const { toggleButton, codeButton, isRunning } = this;
    const label = isRunning ? 'Stop testing on a phone' : 'Test on a phone';
    toggleButton.setAttribute('aria-label', label);
    toggleButton.title = isRunning ? `${label}. The server is on.` : `${label} with a QR code`;
    toggleButton.setAttribute('aria-pressed', String(isRunning));
    toggleButton.setAttribute('aria-busy', String(this.isBusy));
    toggleButton.classList.toggle('active', isRunning);
    codeButton.disabled = !isRunning;
    codeButton.title = isRunning
      ? 'Show the QR code, with the scene as it is now'
      : 'Start testing on a phone to get a QR code';
  }
}

function qrImage(text: string): SVGSVGElement {
  const rows = qrCode(text);
  const size = rows.length + QR_MARGIN * 2;
  const path = rows
    .flatMap((row, y) =>
      row.map((dark, x) => (dark ? `M${x + QR_MARGIN} ${y + QR_MARGIN}h1v1h-1z` : '')),
    )
    .join('');
  return svg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`,
  );
}
