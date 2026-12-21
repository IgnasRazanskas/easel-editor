import type { Editor } from '../core/editor';
import { SNAP_LIMITS, type SnapAmount, type SnapSettings } from '../core/snapping';
import { formatNumber, h } from './dom';
import { parseNumber } from './fields';
import { icon } from './icons';

const STEPS: { step: SnapAmount; label: string; unit: string }[] = [
  { step: 'move', label: 'Move', unit: 'units' },
  { step: 'rotate', label: 'Rotate', unit: '°' },
  { step: 'scale', label: 'Scale', unit: '×' },
];

/**
 * The toolbar's **Snap** toggle, and the arrow next to it that opens the steps gizmo drags snap
 * to. Holding `Ctrl` snaps a drag while the toggle is off (see the viewport).
 */
export class SnapControls {
  readonly element: HTMLElement;
  private readonly popover: HTMLElement;
  private readonly stepsButton: HTMLButtonElement;
  private readonly inputs: { step: SnapAmount; input: HTMLInputElement }[];

  constructor(private readonly editor: Editor) {
    const toggle = h('button', {
      class: 'split-main snap-button',
      attrs: { type: 'button', 'aria-label': 'Snap' },
    });
    toggle.addEventListener('click', () => editor.toggleSnap());

    this.stepsButton = h('button', {
      class: 'split-arrow snap-steps-button',
      title: 'Snap steps',
      attrs: { type: 'button', 'aria-label': 'Snap steps', 'aria-expanded': 'false' },
    });
    this.stepsButton.appendChild(icon('caretDown'));
    this.stepsButton.addEventListener('click', () => this.setOpen(this.popover.hidden !== false));

    this.popover = h('div', {
      class: 'snap-popover',
      attrs: { role: 'dialog', 'aria-label': 'Snap steps' },
    });
    this.popover.hidden = true;
    this.popover.append(h('div', { class: 'snap-popover-title', text: 'Snap steps' }));
    this.inputs = STEPS.map(({ step, label, unit }) => {
      const { min, max } = SNAP_LIMITS[step];
      const input = h('input', {
        class: 'number-input',
        title: `From ${formatNumber(min)} to ${formatNumber(max)}`,
        attrs: { type: 'text', inputmode: 'decimal', spellcheck: 'false', 'aria-label': label },
      });
      const commit = (): void => {
        const value = parseNumber(input.value);
        const changes: Partial<SnapSettings> = {};
        if (value !== null) changes[step] = value;
        editor.setSnap(changes); // ignores values that are not above 0
        // Shows the step kept, if what was typed was not valid or was out of its limits.
        input.value = formatNumber(editor.snap[step]);
      };
      input.addEventListener('change', commit);
      input.addEventListener('focus', () => input.select());
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          input.value = formatNumber(editor.snap[step]);
          this.setOpen(false);
          this.stepsButton.focus();
        }
      });
      const row = h(
        'label',
        { class: 'snap-step' },
        h('span', { class: 'snap-step-label', text: label }),
        input,
        h('span', { class: 'snap-step-unit', text: unit }),
      );
      this.popover.append(row);
      return { step, input };
    });

    this.element = h(
      'div',
      { class: 'split-button snap-controls' },
      toggle,
      this.stepsButton,
      this.popover,
    );

    // Clicking anywhere else closes the steps.
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.popover.hidden && !this.element.contains(e.target as Node)) this.setOpen(false);
      },
      { capture: true },
    );

    const update = (): void => {
      const { enabled, move, rotate, scale } = editor.snap;
      toggle.classList.toggle('active', enabled);
      toggle.setAttribute('aria-pressed', String(enabled));
      toggle.replaceChildren(icon('magnet'), 'Snap');
      const steps =
        `moves by ${formatNumber(move)}, rotations by ${formatNumber(rotate)}°` +
        ` and scale by ${formatNumber(scale)}`;
      toggle.title = enabled
        ? `Gizmos snap: ${steps}. Click to stop snapping.`
        : `Click to snap gizmos: ${steps}. Or hold Ctrl while dragging.`;
      this.refresh();
    };
    editor.events.on('snap-changed', update);
    update();
  }

  private setOpen(open: boolean): void {
    this.popover.hidden = !open;
    this.stepsButton.setAttribute('aria-expanded', String(open));
    this.stepsButton.classList.toggle('active', open);
    if (open) {
      this.refresh();
      this.inputs[0]?.input.focus();
    }
  }

  /** Shows the steps, except in the field being typed in. */
  private refresh(): void {
    for (const { step, input } of this.inputs) {
      if (document.activeElement === input && !this.popover.hidden) continue;
      input.value = formatNumber(this.editor.snap[step]);
    }
  }
}
