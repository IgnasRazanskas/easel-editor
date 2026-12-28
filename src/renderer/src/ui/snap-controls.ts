import type { Editor } from '../core/editor';
import {
  SNAP_LIMITS,
  type SnapAmount,
  type SnapBase,
  type SnapMode,
  type SnapSettings,
} from '../core/snapping';
import { formatNumber, h } from './dom';
import { parseNumber } from './fields';
import { icon, type IconName } from './icons';
import { isPressOutside } from './popovers';

interface Choice<T extends string> {
  value: T;
  label: string;
  title: string;
  icon?: IconName;
}

/** The snap modes in the order of the menu. */
const MODES: readonly (Choice<SnapMode> & { icon: IconName })[] = [
  {
    value: 'increment',
    label: 'Increment',
    icon: 'snapIncrement',
    title: 'Moves go in whole steps from where the drag started',
  },
  {
    value: 'grid',
    label: 'Grid',
    icon: 'snapGrid',
    title: 'Moves go onto the points of a grid in world space',
  },
  {
    value: 'vertex',
    label: 'Vertex',
    icon: 'snapVertex',
    title: 'Moves go onto the vertex of another object near the pointer',
  },
  {
    value: 'edge',
    label: 'Edge',
    icon: 'snapEdge',
    title: 'Moves go onto the edge of another object near the pointer',
  },
  {
    value: 'face',
    label: 'Face',
    icon: 'snapFace',
    title: 'Moves go onto the surface of the object under the pointer',
  },
  {
    value: 'volume',
    label: 'Volume',
    icon: 'snapVolume',
    title: 'Moves go halfway through the object under the pointer',
  },
  {
    value: 'edge-center',
    label: 'Edge Center',
    icon: 'snapEdgeCenter',
    title: 'Moves go onto the middle of the edge near the pointer',
  },
  {
    value: 'edge-perpendicular',
    label: 'Edge Perpendicular',
    icon: 'snapEdgePerpendicular',
    title: 'Moves go straight across to the edge near the pointer, at a right angle to it',
  },
  {
    value: 'face-center',
    label: 'Face Center',
    icon: 'snapFaceCenter',
    title: 'Moves go onto the middle of the face under the pointer',
  },
];

/** The snap bases in the order of the menu. */
const BASES: readonly Choice<SnapBase>[] = [
  {
    value: 'closest',
    label: 'Closest',
    title: 'The point of the selection that is closest to the target goes there',
  },
  {
    value: 'center',
    label: 'Center',
    title: 'The middle of the bounds of the selection goes there',
  },
  {
    value: 'median',
    label: 'Median',
    title: 'The average position of the selected objects goes there',
  },
  {
    value: 'active',
    label: 'Active',
    title: 'The position of the active object, selected last, goes there',
  },
];

/** The numbers that can be set, each with the modes it matters in, or null for every mode. */
const AMOUNTS: readonly {
  amount: SnapAmount;
  label: string;
  unit: string;
  modes: readonly SnapMode[] | null;
}[] = [
  { amount: 'move', label: 'Move', unit: 'units', modes: ['increment'] },
  { amount: 'grid', label: 'Grid size', unit: 'units', modes: ['grid'] },
  {
    amount: 'distance',
    label: 'Distance',
    unit: 'px',
    modes: ['vertex', 'edge', 'edge-center', 'edge-perpendicular'],
  },
  { amount: 'rotate', label: 'Rotate', unit: '°', modes: null },
  { amount: 'scale', label: 'Scale', unit: '×', modes: null },
];

/**
 * The **Snap** toggle above the scene view, and the arrow next to it that opens what gizmo drags snap to: the
 * mode, the base and the numbers of that mode. Holding `Ctrl` snaps a drag while the toggle is off
 * (see the viewport).
 */
export class SnapControls {
  readonly element: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly optionsButton: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly modes: readonly HTMLInputElement[];
  private readonly bases: readonly HTMLInputElement[];
  private readonly baseGroup: HTMLFieldSetElement;
  private readonly amounts: readonly {
    amount: SnapAmount;
    modes: readonly SnapMode[] | null;
    row: HTMLElement;
    input: HTMLInputElement;
  }[];

  constructor(private readonly editor: Editor) {
    this.toggle = h('button', {
      class: 'split-main snap-button',
      attrs: { type: 'button', 'aria-label': 'Snap' },
    });
    this.toggle.addEventListener('click', () => editor.toggleSnap());

    this.optionsButton = h('button', {
      class: 'split-arrow snap-options-button',
      title: 'Snap options',
      attrs: { type: 'button', 'aria-label': 'Snap options', 'aria-expanded': 'false' },
    });
    this.optionsButton.appendChild(icon('caretDown'));
    this.optionsButton.addEventListener('click', () => this.setOpen(this.popover.hidden !== false));

    const modes = createChoices('snap-mode', MODES, (mode) => editor.setSnap({ mode }));
    const bases = createChoices('snap-base', BASES, (base) => editor.setSnap({ base }));
    this.modes = modes.inputs;
    this.bases = bases.inputs;
    this.baseGroup = createGroup('Snap base', h('div', { class: 'snap-bases' }, ...bases.options));
    this.amounts = AMOUNTS.map(({ amount, label, unit, modes }) => {
      const input = this.createAmountInput(amount, label);
      const row = h(
        'label',
        { class: 'snap-amount' },
        h('span', { class: 'snap-amount-label', text: label }),
        input,
        h('span', { class: 'snap-amount-unit', text: unit }),
      );
      return { amount, modes, row, input };
    });

    this.popover = h(
      'div',
      { class: 'snap-popover', attrs: { role: 'dialog', 'aria-label': 'Snap options' } },
      createGroup('Snap to', h('div', { class: 'snap-modes' }, ...modes.options)),
      this.baseGroup,
      createGroup('Properties', ...this.amounts.map(({ row }) => row)),
    );
    this.popover.hidden = true;
    this.popover.addEventListener('keydown', (e) => this.onKeyDown(e));

    this.element = h(
      'div',
      { class: 'split-button snap-controls' },
      this.toggle,
      this.optionsButton,
      this.popover,
    );

    // Pressing any mouse button anywhere else closes the options.
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.popover.hidden && isPressOutside(e, this.popover, this.optionsButton))
          this.setOpen(false);
      },
      { capture: true },
    );

    editor.events.on('snap-changed', () => this.update());
    this.update();
  }

  private createAmountInput(amount: SnapAmount, label: string): HTMLInputElement {
    const { editor } = this;
    const { min, max } = SNAP_LIMITS[amount];
    const input = h('input', {
      class: 'number-input',
      title: `From ${formatNumber(min)} to ${formatNumber(max)}`,
      attrs: { type: 'text', inputmode: 'decimal', spellcheck: 'false', 'aria-label': label },
    });
    const commit = (): void => {
      const value = parseNumber(input.value);
      const changes: Partial<SnapSettings> = {};
      if (value !== null) changes[amount] = value;
      editor.setSnap(changes); // ignores values that are not above 0
      // Shows the amount kept, if what was typed was not valid or was out of its limits.
      input.value = formatNumber(editor.snap[amount]);
    };
    input.addEventListener('change', commit);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') input.value = formatNumber(editor.snap[amount]);
    });
    return input;
  }

  private onKeyDown(e: KeyboardEvent): void {
    // The arrows choose a mode or a base here, and must not change the selection as well.
    if (e.key.startsWith('Arrow')) e.stopPropagation();
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    this.setOpen(false);
    this.optionsButton.focus();
  }

  private setOpen(open: boolean): void {
    this.popover.hidden = !open;
    this.optionsButton.setAttribute('aria-expanded', String(open));
    this.optionsButton.classList.toggle('active', open);
    if (open) {
      this.update();
      this.modes.find((input) => input.checked)?.focus();
    }
  }

  private update(): void {
    const { snap } = this.editor;
    const mode = MODES.find(({ value }) => value === snap.mode)!;
    this.toggle.classList.toggle('active', snap.enabled);
    this.toggle.setAttribute('aria-pressed', String(snap.enabled));
    this.toggle.replaceChildren(
      h('span', { class: 'bar-label' }, icon('magnet'), 'Snap'),
      icon(mode.icon),
    );
    this.toggle.title = describe(snap, mode);

    for (const input of this.modes) input.checked = input.value === snap.mode;
    for (const input of this.bases) input.checked = input.value === snap.base;
    // Steps are counted from where the drag started, so no point of the selection matters.
    this.baseGroup.disabled = snap.mode === 'increment';
    this.baseGroup.title = this.baseGroup.disabled
      ? 'Not used by Increment, which counts steps from where the drag started'
      : '';
    for (const { amount, modes, row, input } of this.amounts) {
      row.hidden = modes !== null && !modes.includes(snap.mode);
      // The field being typed in keeps what was typed.
      if (document.activeElement === input && !this.popover.hidden) continue;
      input.value = formatNumber(snap[amount]);
    }
  }
}

/** A titled part of the options. */
function createGroup(title: string, ...content: HTMLElement[]): HTMLFieldSetElement {
  return h(
    'fieldset',
    { class: 'snap-group' },
    h('legend', { class: 'snap-group-title', text: title }),
    ...content,
  );
}

/** Radio buttons that look like the entries of a menu. The arrow keys move between them. */
function createChoices<T extends string>(
  name: string,
  choices: readonly Choice<T>[],
  choose: (value: T) => void,
): { options: HTMLElement[]; inputs: HTMLInputElement[] } {
  const inputs = choices.map(({ value }) => {
    const input = h('input', { attrs: { type: 'radio', name, value } });
    input.addEventListener('change', () => choose(value));
    return input;
  });
  const options = choices.map((choice, i) =>
    h(
      'label',
      { class: 'snap-option', title: choice.title },
      inputs[i],
      choice.icon && icon(choice.icon),
      choice.label,
    ),
  );
  return { options, inputs };
}

/** What the toggle says while the pointer is over it. */
function describe(snap: Readonly<SnapSettings>, mode: Choice<SnapMode>): string {
  const sizes: Partial<Record<SnapMode, string>> = {
    increment: ` (${formatNumber(snap.move)})`,
    grid: ` (${formatNumber(snap.grid)})`,
  };
  const how =
    `${mode.title}${sizes[snap.mode] ?? ''}; rotations by ${formatNumber(snap.rotate)}°` +
    ` and scale by ${formatNumber(snap.scale)}.`;
  return snap.enabled
    ? `Snapping to ${mode.label}. ${how} Click to stop snapping.`
    : `Click to snap to ${mode.label}, or hold Ctrl while dragging. ${how}`;
}
