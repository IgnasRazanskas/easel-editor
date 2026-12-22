import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import type { ParticleStatus } from './scene-sync';

export interface ParticleControlsActions {
  play(): void;
  pause(): void;
  stop(): void;
  setLoop(loop: boolean): void;
}

/** The playback box of the selected particle effects, in the corner of the scene view. */
export class ParticleControls {
  readonly element: HTMLElement;
  private readonly name = h('div', { class: 'particle-controls-name' });
  private readonly play = button();
  private readonly stop = button();
  private readonly loop = button();
  private status: ParticleStatus | null = null;
  private shown = '';

  constructor(parent: HTMLElement, actions: ParticleControlsActions) {
    this.element = h(
      'div',
      { class: 'particle-controls', attrs: { role: 'group', 'aria-label': 'Particle playback' } },
      this.name,
      h('div', { class: 'particle-controls-bar' }, this.play, this.stop, this.loop),
    );
    this.element.hidden = true;
    label(this.stop, 'Stop', 'stop');
    label(this.loop, 'Loop', 'repeat');
    this.play.addEventListener('click', () => {
      if (isPlaying(this.status)) actions.pause();
      else actions.play();
    });
    this.stop.addEventListener('click', () => actions.stop());
    this.loop.addEventListener('click', () => actions.setLoop(!this.status?.loop));
    // A press on the box does not select in the scene behind it, and leaves the focus there.
    this.element.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !e.altKey) e.stopPropagation();
    });
    this.element.addEventListener('mousedown', (e) => e.preventDefault());
    parent.appendChild(this.element);
  }

  /** Shows how the effects play now, or hides the box. Cheap to call on every frame. */
  show(status: ParticleStatus | null): void {
    this.status = status;
    const shown = JSON.stringify(status);
    if (shown === this.shown) return;
    this.shown = shown;
    this.element.hidden = !status;
    if (!status) return;
    const { names, transport, loop } = status;
    this.name.textContent = names.length === 1 ? names[0]! : `${names.length} particle effects`;
    if (isPlaying(status)) label(this.play, 'Pause', 'pause');
    else label(this.play, 'Play', 'play');
    this.stop.disabled = transport === 'stopped';
    this.loop.setAttribute('aria-pressed', String(loop));
  }

  dispose(): void {
    this.element.remove();
  }
}

function isPlaying(status: ParticleStatus | null): boolean {
  return status?.transport === 'playing' && !status.finished;
}

function button(): HTMLButtonElement {
  return h('button', { class: 'icon-button', attrs: { type: 'button' } });
}

function label(target: HTMLButtonElement, text: string, name: IconName): void {
  target.title = text;
  target.setAttribute('aria-label', text);
  target.replaceChildren(icon(name));
}
