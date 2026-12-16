import { DEFAULT_VIEW_OPTIONS, type DrawMode, type ViewOptions } from '../viewport/view-options';
import { h } from './dom';

const DRAW_MODES: { mode: DrawMode; label: string; title: string }[] = [
  { mode: 'shaded', label: 'Shaded', title: 'Draw meshes with lit surfaces' },
  { mode: 'wireframe', label: 'Wireframe', title: 'Draw only the edges of meshes' },
];

/** The controls above the scene view that change how it shows the scene. */
export class SceneViewOptions {
  readonly element: HTMLElement;
  private options: ViewOptions = { ...DEFAULT_VIEW_OPTIONS };
  private readonly modeButtons: { button: HTMLButtonElement; mode: DrawMode }[];
  private readonly shadowsButton: HTMLButtonElement;

  constructor(private readonly onChange: (options: ViewOptions) => void) {
    const modes = h('div', {
      class: 'view-option-group',
      attrs: { role: 'radiogroup', 'aria-label': 'Draw mode' },
    });
    this.modeButtons = DRAW_MODES.map(({ mode, label, title }) => {
      const button = h('button', {
        class: 'view-option',
        text: label,
        title,
        attrs: { type: 'button', role: 'radio' },
      });
      button.addEventListener('click', () => this.change({ drawMode: mode }));
      modes.appendChild(button);
      return { button, mode };
    });

    this.shadowsButton = h('button', {
      class: 'view-option',
      text: 'Shadows',
      attrs: { type: 'button' },
    });
    this.shadowsButton.addEventListener('click', () =>
      this.change({ shadows: !this.options.shadows }),
    );

    this.element = h('div', { class: 'view-options' }, modes, this.shadowsButton);
    this.update();
  }

  private change(changes: Partial<ViewOptions>): void {
    this.options = { ...this.options, ...changes };
    this.update();
    this.onChange({ ...this.options });
  }

  private update(): void {
    for (const { button, mode } of this.modeButtons) {
      const active = mode === this.options.drawMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
    }
    // Lines cast no useful shadows, so the choice waits until the view is shaded again.
    const wireframe = this.options.drawMode === 'wireframe';
    const { shadows } = this.options;
    this.shadowsButton.disabled = wireframe;
    this.shadowsButton.classList.toggle('active', shadows);
    this.shadowsButton.setAttribute('aria-pressed', String(shadows));
    this.shadowsButton.title = wireframe
      ? 'Shadows are not drawn in wireframe'
      : `${shadows ? 'Hide' : 'Show'} shadows in the scene view`;
  }
}
