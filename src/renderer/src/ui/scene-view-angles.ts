import { VIEW_ANGLES, type ViewAngle } from '../viewport/camera-math';
import { h } from './dom';

const LABELS: Record<ViewAngle, string> = {
  top: 'Top',
  bottom: 'Bottom',
  front: 'Front',
  back: 'Back',
  left: 'Left',
  right: 'Right',
};

/**
 * The controls above the scene view that turn the editor camera to a fixed angle and switch it
 * between perspective and orthographic. They never touch the cameras of the game.
 */
export class SceneViewAngles {
  readonly element: HTMLElement;
  private orthographic = false;
  private readonly projectionButtons: { button: HTMLButtonElement; ortho: boolean }[];

  constructor(
    private readonly onAngle: (angle: ViewAngle) => void,
    private readonly onProjection: (orthographic: boolean) => void,
  ) {
    const projection = h('div', {
      class: 'view-option-group',
      attrs: { role: 'radiogroup', 'aria-label': 'Projection' },
    });
    this.projectionButtons = [
      { ortho: false, label: 'Perspective', title: 'Objects get smaller with distance' },
      { ortho: true, label: 'Orthographic', title: 'No perspective: parallel lines stay parallel' },
    ].map(({ ortho, label, title }) => {
      const button = h('button', {
        class: 'view-option',
        text: label,
        title,
        attrs: { type: 'button', role: 'radio' },
      });
      button.addEventListener('click', () => this.setOrthographic(ortho));
      projection.appendChild(button);
      return { button, ortho };
    });

    const angles = h('div', {
      class: 'view-option-group',
      attrs: { role: 'group', 'aria-label': 'View angle' },
    });
    for (const angle of VIEW_ANGLES) {
      const button = h('button', {
        class: 'view-option',
        text: LABELS[angle],
        title: `Look at the scene from the ${angle}`,
        attrs: { type: 'button' },
      });
      button.addEventListener('click', () => this.onAngle(angle));
      angles.appendChild(button);
    }

    this.element = h('div', { class: 'view-options' }, angles, projection);
    this.update();
  }

  setOrthographic(orthographic: boolean): void {
    this.orthographic = orthographic;
    this.update();
    this.onProjection(orthographic);
  }

  private update(): void {
    for (const { button, ortho } of this.projectionButtons) {
      const active = ortho === this.orthographic;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
    }
  }
}
