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

    this.element = h('div', { class: 'view-options' }, modes);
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
  }
}
