import {
  DEFAULT_VIEW_OPTIONS,
  type DrawMode,
  type GizmoKind,
  type ViewOptions,
} from '../viewport/view-options';
import { h } from './dom';
import { icon } from './icons';

const DRAW_MODES: { mode: DrawMode; label: string; title: string }[] = [
  { mode: 'shaded', label: 'Shaded', title: 'Draw meshes with lit surfaces' },
  { mode: 'wireframe', label: 'Wireframe', title: 'Draw only the edges of meshes' },
];

const GIZMO_KINDS: { kind: GizmoKind; label: string }[] = [
  { kind: 'transformGizmos', label: 'Transform Handles' },
  { kind: 'cameraIcons', label: 'Camera Icons' },
  { kind: 'cameraFrustums', label: 'Camera Frustums' },
  { kind: 'viewGizmo', label: 'View Gizmo' },
];

/** The controls above the scene view that change how it shows the scene. */
export class SceneViewOptions {
  readonly element: HTMLElement;
  private options: ViewOptions = { ...DEFAULT_VIEW_OPTIONS };
  private readonly modeButtons: { button: HTMLButtonElement; mode: DrawMode }[];
  private readonly shadowsButton: HTMLButtonElement;
  private readonly gridButton: HTMLButtonElement;
  private readonly gizmosButton: HTMLButtonElement;
  private readonly gizmoInputs: { input: HTMLInputElement; kind: GizmoKind }[];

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

    this.gridButton = h('button', {
      class: 'view-option',
      text: 'Grid',
      attrs: { type: 'button' },
    });
    this.gridButton.addEventListener('click', () => this.change({ grid: !this.options.grid }));

    this.gizmosButton = h(
      'button',
      { class: 'split-main', attrs: { type: 'button', 'aria-label': 'Gizmos' } },
      icon('gizmos'),
    );
    this.gizmosButton.addEventListener('click', () =>
      this.change({ gizmos: !this.options.gizmos }),
    );
    const gizmoOptions = h('div', {
      class: 'gizmo-options',
      attrs: { popover: 'auto', role: 'group', 'aria-label': 'Gizmo options' },
    });
    this.gizmoInputs = GIZMO_KINDS.map(({ kind, label }) => {
      const input = h('input', { attrs: { type: 'checkbox' } });
      input.addEventListener('change', () => this.change({ [kind]: input.checked }));
      gizmoOptions.append(h('label', {}, input, label));
      return { input, kind };
    });
    const gizmoOptionsButton = h(
      'button',
      {
        class: 'split-arrow',
        title: 'Choose which gizmos are shown',
        attrs: { type: 'button', 'aria-label': 'Gizmo options' },
      },
      icon('caretDown'),
    );
    gizmoOptionsButton.popoverTargetElement = gizmoOptions;
    const gizmos = h('div', { class: 'split-button' }, this.gizmosButton, gizmoOptionsButton);

    this.element = h(
      'div',
      { class: 'view-options' },
      modes,
      this.shadowsButton,
      this.gridButton,
      gizmos,
      gizmoOptions,
    );
    this.element.addEventListener('keydown', (event) => {
      // Let the browser dismiss the popover before the editor clears the selection.
      if (event.key === 'Escape' && gizmoOptions.matches(':popover-open')) event.stopPropagation();
    });
    this.update();
  }

  change(changes: Partial<ViewOptions>): void {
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

    const { grid, gizmos } = this.options;
    this.gridButton.classList.toggle('active', grid);
    this.gridButton.setAttribute('aria-pressed', String(grid));
    this.gridButton.title = grid ? 'Hide the ground grid' : 'Show the ground grid';

    this.gizmosButton.classList.toggle('active', gizmos);
    this.gizmosButton.setAttribute('aria-pressed', String(gizmos));
    this.gizmosButton.title = gizmos ? 'Hide all gizmos' : 'Show enabled gizmos';
    for (const { input, kind } of this.gizmoInputs) input.checked = this.options[kind];
  }
}
