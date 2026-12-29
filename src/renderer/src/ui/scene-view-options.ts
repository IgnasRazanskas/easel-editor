import {
  DEFAULT_VIEW_OPTIONS,
  type DrawMode,
  type GizmoKind,
  type ViewOptions,
} from '../viewport/view-options';
import { h } from './dom';
import { icon, type IconName } from './icons';

const DRAW_MODES: { mode: DrawMode; label: string; title: string; icon: IconName }[] = [
  {
    mode: 'wireframe',
    label: 'Wireframe',
    title: 'Wireframe: draw only the edges of meshes',
    icon: 'wireframeMode',
  },
  {
    mode: 'solid',
    label: 'Solid',
    title: 'Solid: draw meshes lit, in plain grey',
    icon: 'solidMode',
  },
  {
    mode: 'material',
    label: 'Material Preview',
    title: 'Material Preview: draw meshes lit, with their materials',
    icon: 'materialMode',
  },
  {
    mode: 'rendered',
    label: 'Rendered',
    title: 'Rendered: draw meshes with their materials, shadows and post-processing',
    icon: 'renderedMode',
  },
];

const GIZMO_KINDS: { kind: GizmoKind; label: string; icon: IconName }[] = [
  { kind: 'transformGizmos', label: 'Transform Handles', icon: 'move' },
  { kind: 'parentDots', label: 'Parent Dots', icon: 'target' },
  { kind: 'objectIcons', label: 'Object Icons and Labels', icon: 'flag' },
  { kind: 'cameraIcons', label: 'Camera Icons', icon: 'camera' },
  { kind: 'lightIcons', label: 'Light Icons', icon: 'light' },
  { kind: 'particleIcons', label: 'Particle System Icons', icon: 'particles' },
  { kind: 'soundIcons', label: 'Sound Icons', icon: 'sound' },
  { kind: 'audioListenerIcons', label: 'Audio Listener Icons', icon: 'audioListener' },
  { kind: 'cameraFrustums', label: 'Camera Frustums', icon: 'eye' },
  { kind: 'colliders', label: 'Colliders', icon: 'shield' },
  { kind: 'particleShapes', label: 'Particle Shapes', icon: 'sparkle' },
  { kind: 'viewGizmo', label: 'View Gizmo', icon: 'gameObject' },
];

/** The sliders below the checkbox of their kind. */
const OPACITIES: {
  kind: GizmoKind;
  option: 'parentDotOpacity' | 'childColliderOpacity';
  label: string;
  title: string;
}[] = [
  {
    kind: 'parentDots',
    option: 'parentDotOpacity',
    label: 'Parent Dot Opacity',
    title: 'How visible the dots on the parents of selected objects are',
  },
  {
    kind: 'colliders',
    option: 'childColliderOpacity',
    label: 'Child Collider Opacity',
    title: 'How visible the colliders inside selected objects are. At 0% they are not drawn.',
  },
];

const LOCKED = 'Locked while the game plays. Stop the game to change it.';
const SHADOWS_TITLE = 'Meshes cast shadows on each other in Rendered mode';
const POST_PROCESSING_TITLE =
  'Show the effects of the selected camera, or else of the first one that has any, in Rendered mode';

/** The controls above the scene view that change how it shows the scene. */
export class SceneViewOptions {
  readonly element: HTMLElement;
  private options: ViewOptions = { ...DEFAULT_VIEW_OPTIONS };
  private isLocked = false;
  private readonly modes: HTMLElement;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly shadowsInput: HTMLInputElement;
  private readonly shadowsLabel: HTMLLabelElement;
  private readonly postProcessingInput: HTMLInputElement;
  private readonly postProcessingLabel: HTMLLabelElement;
  private readonly gridButton: HTMLButtonElement;
  private readonly gizmosButton: HTMLButtonElement;
  private readonly gizmoInputs: { input: HTMLInputElement; kind: GizmoKind }[];
  private readonly opacities: ((typeof OPACITIES)[number] & {
    input: HTMLInputElement;
    output: HTMLOutputElement;
  })[];

  constructor(private readonly onChange: (options: ViewOptions) => void) {
    const modes = h('div', {
      class: 'split-button',
      attrs: { role: 'radiogroup', 'aria-label': 'Draw mode' },
    });
    this.modes = modes;
    this.modeButtons = DRAW_MODES.map(({ mode, label, icon: name }) => {
      const button = h(
        'button',
        {
          class: 'split-main',
          attrs: { type: 'button', role: 'radio', 'aria-label': label },
        },
        icon(name),
      );
      button.addEventListener('click', () => this.change({ drawMode: mode }));
      modes.appendChild(button);
      return button;
    });

    this.shadowsInput = h('input', { attrs: { type: 'checkbox' } });
    this.shadowsInput.addEventListener('change', () =>
      this.change({ shadows: this.shadowsInput.checked }),
    );
    this.postProcessingInput = h('input', { attrs: { type: 'checkbox' } });
    this.postProcessingInput.addEventListener('change', () =>
      this.change({ postProcessing: this.postProcessingInput.checked }),
    );
    this.shadowsLabel = h('label', {}, this.shadowsInput, 'Shadows');
    this.postProcessingLabel = h('label', {}, this.postProcessingInput, 'Post-Processing');
    const modeOptions = h(
      'div',
      {
        class: 'view-popover',
        attrs: { popover: 'auto', role: 'group', 'aria-label': 'Draw mode options' },
      },
      this.shadowsLabel,
      this.postProcessingLabel,
    );
    modes.appendChild(this.popoverArrow(modeOptions, 'Draw mode options'));

    this.gridButton = h(
      'button',
      { class: 'view-option grid-button', attrs: { type: 'button', 'aria-label': 'Grid' } },
      icon('groundGrid'),
    );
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
      class: 'view-popover gizmo-options',
      attrs: { popover: 'auto', role: 'group', 'aria-label': 'Gizmo options' },
    });
    this.opacities = OPACITIES.map((opacity) => {
      const input = h('input', {
        class: 'slider',
        attrs: { type: 'range', min: '0', max: '1', step: '0.05', 'aria-label': opacity.label },
      });
      input.addEventListener('input', () => this.change({ [opacity.option]: Number(input.value) }));
      return { ...opacity, input, output: h('output') };
    });
    this.gizmoInputs = GIZMO_KINDS.map(({ kind, label, icon: name }) => {
      const input = h('input', { attrs: { type: 'checkbox' } });
      input.addEventListener('change', () => this.change({ [kind]: input.checked }));
      gizmoOptions.append(h('label', {}, icon(name), label, input));
      const opacity = this.opacities.find((o) => o.kind === kind);
      if (opacity) {
        const { title, input: slider, output } = opacity;
        gizmoOptions.append(
          h('label', { class: 'gizmo-suboption', title }, opacity.label, slider, output),
        );
      }
      return { input, kind };
    });
    const gizmos = h(
      'div',
      { class: 'split-button' },
      this.gizmosButton,
      this.popoverArrow(gizmoOptions, 'Gizmo options', 'Choose which gizmos are shown'),
    );

    this.element = h(
      'div',
      { class: 'view-options' },
      modes,
      modeOptions,
      this.gridButton,
      gizmos,
      gizmoOptions,
    );
    this.element.addEventListener('keydown', (event) => {
      // Let the browser dismiss the popover before the editor clears the selection.
      if (event.key === 'Escape' && this.element.querySelector(':popover-open'))
        event.stopPropagation();
    });
    this.update();
  }

  /** The arrow of a split button, which opens `popover` below it. */
  private popoverArrow(popover: HTMLElement, label: string, title = label): HTMLButtonElement {
    const button = h(
      'button',
      { class: 'split-arrow', title, attrs: { type: 'button', 'aria-label': label } },
      icon('caretDown'),
    );
    button.popoverTargetElement = popover;
    return button;
  }

  change(changes: Partial<ViewOptions>): void {
    this.options = { ...this.options, ...changes };
    this.update();
    this.onChange({ ...this.options });
  }

  /** Leaves out what is only about the scene while the view shows the UI by itself. */
  showForUi(isUi: boolean): void {
    this.modes.hidden = isUi;
    this.gridButton.hidden = isUi;
  }

  /** Locks what does nothing while a running game draws what the scene view shows. */
  lock(isLocked: boolean): void {
    this.isLocked = isLocked;
    this.update();
  }

  private update(): void {
    const { isLocked } = this;
    const { drawMode } = this.options;
    DRAW_MODES.forEach(({ mode, label, title }, i) => {
      const button = this.modeButtons[i]!;
      const active = mode === drawMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
      button.disabled = isLocked;
      button.title = isLocked ? `${label}: ${LOCKED}` : title;
    });
    this.shadowsInput.checked = this.options.shadows;
    this.shadowsInput.disabled = isLocked;
    this.shadowsLabel.title = isLocked ? LOCKED : SHADOWS_TITLE;
    // The effects can still be hidden then, if the draw mode has any.
    const hasNoEffects = isLocked && drawMode !== 'rendered';
    this.postProcessingInput.checked = this.options.postProcessing;
    this.postProcessingInput.disabled = hasNoEffects;
    this.postProcessingLabel.title = hasNoEffects
      ? 'Only in Rendered mode. Stop the game to change the draw mode.'
      : POST_PROCESSING_TITLE;

    const { grid, gizmos } = this.options;
    this.gridButton.classList.toggle('active', grid);
    this.gridButton.setAttribute('aria-pressed', String(grid));
    this.gridButton.title = grid ? 'Hide the ground grid' : 'Show the ground grid';

    this.gizmosButton.classList.toggle('active', gizmos);
    this.gizmosButton.setAttribute('aria-pressed', String(gizmos));
    this.gizmosButton.title = gizmos ? 'Hide all gizmos' : 'Show enabled gizmos';
    for (const { input, kind } of this.gizmoInputs) input.checked = this.options[kind];
    for (const { kind, option, input, output } of this.opacities) {
      input.value = String(this.options[option]);
      input.disabled = !this.options[kind];
      output.textContent = `${Math.round(this.options[option] * 100)}%`;
    }
  }
}
