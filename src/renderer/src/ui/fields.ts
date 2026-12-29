import type { History } from '../core/history';
import type { Vec3 } from '../core/math';
import { formatNumber, h } from './dom';
import { startPointerDrag } from './pointer-drag';

export interface Field {
  readonly element: HTMLElement;
  /** Shown above the element, such as the header of a script attribute. */
  readonly before?: HTMLElement;
  /** Re-reads the values from the model. Fields being edited keep what the user typed. */
  readonly refresh: () => void;
  /** What it edits of the component, such as `fov`. Used to show prefab overrides. */
  readonly property?: string | readonly string[];
}

/** Where an edit becomes one undo step. {@link NO_STEPS} is for what is saved as a whole later. */
export type EditSteps = Pick<History, 'begin' | 'end'>;

export const NO_STEPS: EditSteps = { begin: () => undefined, end: () => undefined };

/** Tells fields which property of their component they edit. */
export function withProperties(fields: readonly Field[], properties: readonly string[]): Field[] {
  return fields.map((field, i) => ({ ...field, property: properties[i] }));
}

/** An input without a label. */
export interface Input<E extends HTMLElement = HTMLInputElement> {
  readonly input: E;
  readonly refresh: () => void;
}

/** The text box of a number, which can also be changed by dragging its name. */
export interface NumberInput extends Input {
  /** Makes dragging `name` to the sides change the number. */
  readonly dragBy: (name: HTMLElement) => void;
}

/** Limits for a number. With both limits, `slider` adds a slider next to the input. */
export interface NumberRange {
  min?: number;
  max?: number;
  step?: number;
  slider?: boolean;
  /** What the left and the right end of the slider mean, written below it. */
  ends?: readonly [string, string];
}

/** Placeholder for a value that differs between the selected objects. */
export const MIXED = '—';

const SCRUB_SPEED = 0.05; // units per pixel; Shift for 10x slower
const SCRUB_WIDTH = 300; // pixels from one limit of a number to the other, at least
const STEP_WIDTH = 20; // pixels per step, at most

/** One of the numbers of a {@link vectorField}: what stands in front of it, and its name if longer. */
export interface VectorPart {
  mark: string;
  name?: string;
}

const AXES: readonly VectorPart[] = ['X', 'Y', 'Z', 'W'].map((mark) => ({ mark }));

/** A row with a label on the left and an input on the right. */
export function fieldRow(label: string, content: HTMLElement): HTMLElement {
  const name = h('label', { class: 'field-label', text: label });
  return h('div', { class: 'field-row' }, name, content);
}

/** {@link fieldRow} for a number, which dragging the label changes. */
export function numberRow(label: string, number: NumberInput): HTMLElement {
  const row = fieldRow(label, number.input);
  number.dragBy(row.querySelector<HTMLElement>('.field-label')!);
  return row;
}

/** Fields that belong together, below a label that folds them. */
export function fieldGroup(label: string, ...content: HTMLElement[]): HTMLElement {
  return h(
    'details',
    { class: 'field-group', attrs: { open: '' } },
    h('summary', { text: label }),
    h('div', { class: 'field-group-body' }, ...content),
  );
}

/** {@link fieldGroup} as a field of its own, which refreshes the ones in it. */
export function groupField(label: string, fields: readonly Field[]): Field {
  const refresh = (): void => {
    for (const field of fields) field.refresh();
  };
  return { element: fieldGroup(label, ...fields.flatMap(elementsOf)), refresh };
}

/** What a field adds to a panel, from top to bottom. */
export function elementsOf({ before, element }: Field): HTMLElement[] {
  return before ? [before, element] : [element];
}

/** Hides a field while something about what is edited makes it useless. It can be nested. */
export function visibleIf(isVisible: () => boolean, field: Field): Field {
  const refresh = (): void => {
    field.element.hidden = false;
    field.refresh(); // which hides it if the field has a condition of its own
    if (!isVisible()) field.element.hidden = true;
  };
  refresh();
  return { ...field, refresh };
}

/** Makes all changes of one continuous edit, such as typing a value, a single undo step. */
function editSession(history: EditSteps, label: string): { start: () => void; stop: () => void } {
  let editing = false;
  return {
    start: () => {
      if (!editing) history.begin(`Edit ${label}`);
      editing = true;
    },
    stop: () => {
      if (editing) history.end();
      editing = false;
    },
  };
}

/** The value all targets share, or undefined if they differ. */
export function sharedValue<T, V>(targets: readonly T[], get: (target: T) => V): V | undefined {
  const values = targets.map(get);
  return values.every((v) => v === values[0]) ? values[0] : undefined;
}

/** {@link vectorField} for the three axes of a position, rotation or scale. */
export function vec3Field<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => Readonly<Vec3>,
  set: (target: T, value: Vec3) => void,
  history: History,
  whyOff?: (axis: number) => string | null,
): Field {
  const setAll = (target: T, value: number[]): void => set(target, value as Vec3);
  return vectorField(label, 3, targets, get, setAll, history, AXES, whyOff);
}

/**
 * A row of number inputs (X, Y, Z…) editing the same vector on every target.
 *
 * Values apply as you type, and dragging an axis letter scrubs the value (the cursor is hidden
 * and held in place while dragging). Each edit, however many steps it takes, is one undo step.
 * Axes that differ between targets show "—"; typing a value sets it on all of them, scrubbing
 * moves each by the same amount.
 *
 * @param whyOff Why an axis cannot be edited now, for its tooltip. Null if it can.
 */
export function vectorField<T>(
  label: string,
  size: number,
  targets: readonly T[],
  get: (target: T) => readonly number[],
  set: (target: T, value: number[]) => void,
  history: History,
  parts = AXES,
  whyOff: (axis: number) => string | null = () => null,
): Field {
  const inputs = parts.slice(0, size).map(({ mark, name = mark }, i) => {
    const setAxis = (compute: (current: number) => number): void => {
      for (const target of targets) set(target, get(target).with(i, compute(get(target)[i] ?? 0)));
    };
    const number = numberInput(
      `${label} ${name}`,
      targets,
      (t) => get(t)[i] ?? 0,
      (t, value) => set(t, get(t).with(i, value)),
      history,
    );
    const { input } = number;

    const color = parts === AXES ? ` axis-${mark.toLowerCase()}` : '';
    const axisLabel = h('span', { class: 'axis-label' + color, text: mark });
    if (name !== mark) axisLabel.title = name;
    axisLabel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || input.disabled) return;
      e.preventDefault();
      history.begin(`Edit ${label}`);
      startPointerDrag(axisLabel, e, {
        lockPointer: true,
        move: (dx, _dy, ev) => {
          const delta = dx * SCRUB_SPEED * (ev.shiftKey ? 0.1 : 1);
          if (delta !== 0) setAxis((current) => current + delta);
        },
        end: () => history.end(),
      });
    });
    const element = h('div', { class: 'vector-axis' }, axisLabel, input);
    const refresh = (): void => {
      const reason = whyOff(i);
      input.disabled = reason !== null;
      element.title = reason ?? '';
      number.refresh();
    };
    refresh();
    return { element, refresh };
  });

  const elements = inputs.map((input) => input.element);
  const refresh = (): void => {
    for (const input of inputs) input.refresh();
  };
  return { element: fieldRow(label, h('div', { class: 'vector' }, ...elements)), refresh };
}

/**
 * A single number input editing the same property on every target. Values are clamped. Without a
 * slider, dragging the label changes the number, each target by the same amount.
 */
export function numberField<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => number,
  set: (target: T, value: number) => void,
  history: History,
  range: NumberRange = {},
): Field {
  const number = numberInput(label, targets, get, set, history, range);
  const { min, max, step } = range;
  if (!range.slider || min === undefined || max === undefined) {
    return { element: numberRow(label, number), refresh: number.refresh };
  }

  const slider = h('input', {
    class: 'slider',
    attrs: {
      type: 'range',
      min: String(min),
      max: String(max),
      step: step === undefined ? 'any' : String(step),
      'aria-label': `${label} slider`,
    },
  });
  const edit = editSession(history, label);
  slider.addEventListener('input', () => {
    edit.start();
    // Read once: the first change shows that the targets differ now, which moves the slider.
    const value = Number(slider.value);
    for (const target of targets) set(target, value);
  });
  // "change" does not fire when the slider is dragged back to where it started.
  for (const event of ['change', 'pointerup', 'blur']) slider.addEventListener(event, edit.stop);
  const refresh = (): void => {
    number.refresh();
    slider.value = String(sharedValue(targets, get) ?? min);
  };
  refresh();
  const content = h('div', { class: 'number-with-slider' }, slider, number.input);
  if (range.ends) {
    const names = range.ends.map((text) => h('span', { text }));
    content.append(h('div', { class: 'slider-ends' }, ...names));
  }
  return { element: fieldRow(label, content), refresh };
}

/** The text box of {@link numberField}, {@link vectorField} and {@link colorInput}. */
export function numberInput<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => number,
  set: (target: T, value: number) => void,
  history: EditSteps,
  { min = -Infinity, max = Infinity, step }: NumberRange = {},
): NumberInput {
  const input = h('input', {
    class: 'number-input',
    attrs: { type: 'text', inputmode: 'decimal', spellcheck: 'false', 'aria-label': label },
  });
  // Typing: one undo step from the first keystroke until the field loses focus.
  const edit = editSession(history, label);
  input.addEventListener('input', () => {
    const n = parseNumber(input.value);
    if (n === null) return;
    edit.start();
    const value = Math.min(max, Math.max(min, n));
    for (const target of targets) set(target, value);
  });
  input.addEventListener('blur', () => {
    edit.stop();
    refresh();
  });
  input.addEventListener('focus', () => input.select());
  blurOnEnter(input);
  const refresh = (): void => {
    if (document.activeElement === input) return;
    const value = sharedValue(targets, get);
    input.value = value === undefined ? '' : formatNumber(value);
    input.placeholder = value === undefined ? MIXED : '';
  };
  refresh();

  const dragBy = (name: HTMLElement): void => {
    name.classList.add('number-name');
    name.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      // Ends what was typed before, here or in another field, as an undo step of its own.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      // Counted here, as the model may round or limit what it is given.
      const dragged = targets.map((target) => {
        const start = get(target);
        return { target, exact: start, value: start };
      });
      const fullSpeed = scrubSpeed(sharedValue(targets, get) ?? 0, { min, max, step });
      startPointerDrag(name, e, {
        lockPointer: true,
        startAfter: { distance: 2, time: 300 },
        move: (dx, _dy, ev) => {
          if (dx === 0) return;
          const speed = fullSpeed * (ev.shiftKey ? 0.1 : 1);
          for (const drag of dragged) {
            drag.exact = Math.min(max, Math.max(min, drag.exact + dx * speed));
            const value = Math.min(max, Math.max(min, toStep(drag.exact, min, step)));
            if (value === drag.value) continue;
            drag.value = value;
            edit.start();
            set(drag.target, value);
          }
        },
        end: edit.stop,
      });
    });
  };
  return { input, refresh, dragBy };
}

/** How much a number changes per pixel: more for large ones, less between close limits. */
function scrubSpeed(
  value: number,
  { min = -Infinity, max = Infinity, step = 0 }: NumberRange,
): number {
  const speed = SCRUB_SPEED * Math.max(1, Math.sqrt(Math.abs(value)));
  const limited = Math.max(Math.min(speed, (max - min) / SCRUB_WIDTH), step / STEP_WIDTH);
  return Number(limited.toPrecision(1)); // so that the numbers on the way are short
}

/** The step closest to a value, counted from the lower limit as sliders do. */
function toStep(value: number, min: number, step = 0): number {
  const base = Number.isFinite(min) ? min : 0;
  const stepped = step > 0 ? base + Math.round((value - base) / step) * step : value;
  return Number(stepped.toFixed(6)); // without float noise
}

/** A text box editing the same property on every target. */
export function textField<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => string,
  set: (target: T, value: string) => void,
  history: History,
  placeholder = '',
): Field {
  const input = h('input', {
    class: 'text-input',
    attrs: { type: 'text', spellcheck: 'false', 'aria-label': label },
  });
  const edit = editSession(history, label);
  input.addEventListener('input', () => {
    edit.start();
    for (const target of targets) set(target, input.value);
  });
  input.addEventListener('blur', () => {
    edit.stop();
    refresh();
  });
  blurOnEnter(input);
  const refresh = (): void => {
    if (document.activeElement === input) return;
    const value = sharedValue(targets, get);
    input.value = value ?? '';
    input.placeholder = value === undefined ? MIXED : placeholder;
  };
  refresh();
  return { element: fieldRow(label, input), refresh };
}

/** A checkbox editing the same property on every target. */
export function checkboxField<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => boolean,
  set: (target: T, value: boolean) => void,
  history: History,
): Field {
  const { input, refresh } = checkbox(label, targets, get, set, history);
  return { element: fieldRow(label, input), refresh };
}

/** The bare checkbox of {@link checkboxField}, for places without a label next to it. */
export function checkbox<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => boolean,
  set: (target: T, value: boolean) => void,
  history: History,
): Input {
  const input = h('input', {
    class: 'checkbox',
    attrs: { type: 'checkbox', 'aria-label': label },
  });
  input.addEventListener('change', () => {
    const { checked } = input; // which the first change refreshes
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, checked);
    });
  });
  const refresh = (): void => {
    const value = sharedValue(targets, get);
    input.checked = value ?? false;
    input.indeterminate = value === undefined;
  };
  refresh();
  return { input, refresh };
}

/** A color picker for [r, g, b] or [r, g, b, a] values from 0 to 1. */
export function colorField<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => readonly number[],
  set: (target: T, value: number[]) => void,
  history: History,
): Field {
  const { input, refresh } = colorInput(label, targets, get, set, history);
  return { element: fieldRow(label, input), refresh };
}

/** The swatch of {@link colorField} and the picker that it opens. */
export function colorInput<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => readonly number[],
  set: (target: T, value: number[]) => void,
  history: EditSteps,
): Input<HTMLElement> {
  const refresh = (): void => {
    const color = sharedValue(targets, (t) => toHexColor(get(t)));
    const opacity = sharedValue(targets, (t) => get(t)[3] ?? 1) ?? 1;
    swatch.style.setProperty('--swatch', color ? cssColor(color, opacity) : 'transparent');
    showMixed(swatch, color === undefined);
    picker.refresh();
    alpha?.refresh();
  };
  const picker = colorPicker(label, targets, get, set, history, () => refresh());
  const { swatch, content } = pickerSwatch(label, picker.popup);
  const alpha = hasAlpha(targets, get)
    ? alphaInput(`${label} Alpha`, targets, get, set, history)
    : null;
  if (alpha) {
    const letter = h('span', { class: 'axis-label', text: 'A' });
    alpha.dragBy(letter);
    content.append(letter, alpha.input);
  }
  refresh();
  return { input: content, refresh };
}

/** The two colors of a gradient. */
export type GradientColors = readonly [readonly number[], readonly number[]];

/**
 * A swatch with a gradient, for [r, g, b, a] values from 0 to 1. The picker that it opens is for both of
 * its colors, one at a time.
 * @param names What to call the two colors, such as Top and Bottom.
 * @param set Changes one of them.
 */
export function gradientField<T>(
  label: string,
  names: () => readonly [string, string],
  targets: readonly T[],
  get: (target: T) => GradientColors,
  set: (target: T, index: number, value: number[]) => void,
  history: History,
): Field {
  let index = 0;
  const choose = (chosen: number): void => {
    index = chosen;
    // Hex keeps what is typed while it has the focus, which is of the other color.
    stops[chosen]!.button.focus();
    refresh();
  };
  const bar = h('div', { class: 'color-gradient' });
  bar.addEventListener('click', ({ clientX }) => {
    const { left, width } = bar.getBoundingClientRect();
    choose(clientX < left + width / 2 ? 0 : 1);
  });
  const stops = [0, 1].map((i) => {
    const name = h('span');
    const button = h(
      'button',
      { class: 'color-stop', attrs: { type: 'button' } },
      h('span', { class: 'color-stop-swatch' }),
      name,
    );
    button.addEventListener('click', () => choose(i));
    return { button, name };
  });
  const picker = colorPicker(
    label,
    targets,
    (t) => get(t)[index]!,
    (t, value) => set(t, index, value),
    history,
    () => refresh(),
    bar,
    h('div', { class: 'color-stops' }, ...stops.map(({ button }) => button)),
  );
  const { swatch, content } = pickerSwatch(label, picker.popup);
  const refresh = (): void => {
    const shared = sharedValue(targets, (t) => JSON.stringify(get(t)));
    const colors = targets[0] ? get(targets[0]) : null;
    const gradient = colors ? cssGradient(colors) : 'none';
    swatch.style.setProperty('--swatch-image', shared === undefined ? 'none' : gradient);
    showMixed(swatch, shared === undefined);
    bar.style.setProperty('--swatch-image', gradient);
    stops.forEach(({ button, name }, i) => {
      name.textContent = names()[i]!;
      button.setAttribute('aria-pressed', String(i === index));
      const [r = 0, g = 0, b = 0, a = 1] = colors?.[i] ?? [];
      button.style.setProperty('--swatch', cssColor(toHexColor([r, g, b]), a));
    });
    picker.refresh();
  };
  refresh();
  return { element: fieldRow(label, content), refresh };
}

/** How many colors a gradient of CSS gets, as it does not mix them like the game does. */
const GRADIENT_STEPS = 16;

/** A gradient as the game draws it, which mixes colors as the light that they are. */
function cssGradient([from, to]: GradientColors): string {
  const steps = Array.from({ length: GRADIENT_STEPS + 1 }, (_, step) => {
    const part = step / GRADIENT_STEPS;
    const mix = (a: number, b: number): number => a + (b - a) * part;
    const rgb = [0, 1, 2].map((i) => mix(from[i]! ** 2.2, to[i]! ** 2.2) ** (1 / 2.2));
    return cssColor(toHexColor(rgb), mix(from[3] ?? 1, to[3] ?? 1));
  });
  return `linear-gradient(to right, ${steps.join(', ')})`;
}

/** A color for CSS. */
function cssColor(hex: string, opacity: number): string {
  if (opacity >= 1) return hex;
  const alpha = Math.round(Math.max(0, opacity) * 255);
  return hex + alpha.toString(16).padStart(2, '0');
}

function showMixed(swatch: HTMLElement, isMixed: boolean): void {
  swatch.classList.toggle('mixed', isMixed);
  swatch.textContent = isMixed ? MIXED : '';
}

function hasAlpha<T>(targets: readonly T[], get: (target: T) => readonly number[]): boolean {
  return targets.every((t) => get(t).length === 4);
}

function alphaInput<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => readonly number[],
  set: (target: T, value: number[]) => void,
  history: EditSteps,
): NumberInput {
  return numberInput(
    label,
    targets,
    (t) => get(t)[3] ?? 1,
    (t, value) => set(t, get(t).with(3, value)),
    history,
    { min: 0, max: 1 },
  );
}

/** A button that opens a color picker, and what both of them are in. */
function pickerSwatch(
  label: string,
  popup: HTMLElement,
): { swatch: HTMLButtonElement; content: HTMLElement } {
  const swatch = h('button', {
    class: 'color-swatch',
    attrs: { type: 'button', 'aria-label': label, 'aria-haspopup': 'dialog' },
  });
  swatch.popoverTargetElement = popup;
  const content = h('div', { class: 'color' }, swatch, popup);
  popup.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !content.contains(event.relatedTarget)) {
      popup.hidePopover();
    }
  });
  return { swatch, content };
}

/**
 * The pop-up to pick a color in. It has an opacity too if the color has one.
 * @param changed Called after it has changed the color. It has to call `refresh`.
 * @param header What to show above it.
 */
function colorPicker<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => readonly number[],
  set: (target: T, value: number[]) => void,
  history: EditSteps,
  changed: () => void,
  ...header: HTMLElement[]
): { popup: HTMLElement; refresh: () => void } {
  const hex = h('input', {
    class: 'text-input',
    attrs: { type: 'text', 'aria-label': 'Hex', spellcheck: 'false', autofocus: '' },
  });
  const edit = editSession(history, label);
  const apply = (value: string): void => {
    const rgb = parseHexColor(value);
    for (const target of targets) set(target, [...rgb, ...get(target).slice(3)]);
    changed();
  };
  const marker = h('span', { class: 'color-plane-marker', attrs: { 'aria-hidden': 'true' } });
  const plane = h(
    'div',
    {
      class: 'color-plane',
      attrs: {
        role: 'group',
        tabindex: '0',
        'aria-label': 'Saturation and value',
        'aria-description': 'Use Left and Right for saturation, and Up and Down for value.',
      },
    },
    marker,
  );
  const hueSlider = h('input', {
    class: 'color-hue',
    attrs: { type: 'range', min: '0', max: '360', 'aria-label': 'Hue' },
  });
  let hue = 0;
  let saturation = 0;
  let value = 0;
  let visualHex: string | undefined;
  const applyVisualColor = (): void => {
    edit.start();
    visualHex = toHexColor(rgbFromHsv(hue, saturation, value));
    apply(visualHex);
  };
  plane.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    plane.focus();
    const select = ({ clientX, clientY }: PointerEvent): void => {
      if (!popup.matches(':popover-open')) return;
      const bounds = plane.getBoundingClientRect();
      saturation = clampColorChannel((clientX - bounds.left) / bounds.width);
      value = clampColorChannel((bounds.bottom - clientY) / bounds.height);
      applyVisualColor();
    };
    select(event);
    startPointerDrag(plane, event, {
      move: (_dx, _dy, moveEvent) => select(moveEvent),
      end: edit.stop,
    });
  });
  plane.addEventListener('keydown', (event) => {
    switch (event.key) {
      case 'ArrowLeft':
        saturation = clampColorChannel(saturation - 0.01);
        break;
      case 'ArrowRight':
        saturation = clampColorChannel(saturation + 0.01);
        break;
      case 'ArrowDown':
        value = clampColorChannel(value - 0.01);
        break;
      case 'ArrowUp':
        value = clampColorChannel(value + 0.01);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    applyVisualColor();
    edit.stop();
  });
  hueSlider.addEventListener('input', () => {
    hue = Number(hueSlider.value);
    applyVisualColor();
  });
  const withAlpha = hasAlpha(targets, get);
  const opacitySlider = h('input', {
    class: 'color-hue color-opacity',
    attrs: { type: 'range', min: '0', max: '1', step: '0.01', 'aria-label': 'Opacity' },
  });
  opacitySlider.addEventListener('input', () => {
    edit.start();
    // Read once: the first change shows that the targets differ now, which moves the slider.
    const opacity = Number(opacitySlider.value);
    for (const target of targets) set(target, get(target).with(3, opacity));
    changed();
  });
  for (const event of ['change', 'pointerup', 'pointercancel', 'blur']) {
    hueSlider.addEventListener(event, edit.stop);
    opacitySlider.addEventListener(event, edit.stop);
  }
  const channels = ['Red', 'Green', 'Blue'].map((name, index) => {
    const channel = numberInput(
      `${label} ${name}`,
      targets,
      (t) => Math.round((get(t)[index] ?? 0) * 255),
      (t, value) => {
        set(t, get(t).with(index, Number((Math.round(value) / 255).toFixed(3))));
        changed();
      },
      history,
      { min: 0, max: 255 },
    );
    return { ...channel, row: channelRow(name[0]!, channel.input) };
  });
  if (withAlpha) {
    const change = (t: T, value: number[]): void => {
      set(t, value);
      changed();
    };
    const alpha = alphaInput(`${label} Opacity`, targets, get, change, history);
    channels.push({ ...alpha, row: channelRow('A', alpha.input) });
  }
  hex.addEventListener('focus', () => hex.select());
  hex.addEventListener('input', () => {
    const value = hex.value.trim();
    if (!/^#?[\da-f]{6}$/i.test(value)) return;
    edit.start();
    apply(value.startsWith('#') ? value : `#${value}`);
  });
  hex.addEventListener('blur', () => {
    edit.stop();
    changed();
  });
  hex.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') popup.hidePopover();
  });
  const popup = h(
    'div',
    {
      class: 'color-picker',
      attrs: { popover: 'auto', role: 'dialog', 'aria-label': `${label} color picker` },
    },
    ...header,
    plane,
    hueSlider,
    withAlpha ? opacitySlider : null,
    h('div', { class: 'color-rgb' }, ...channels.map(({ row }) => row)),
    h('label', { class: 'color-picker-row' }, 'Hex', hex),
  );
  // Enter and Escape close the picker from its number boxes too. Closing it while one still has
  // the focus gives the focus back to the swatch.
  for (const { row } of channels) {
    row.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        popup.hidePopover();
      },
      { capture: true },
    );
  }
  popup.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'closed') edit.stop();
  });

  const refresh = (): void => {
    const color = sharedValue(targets, (t) => toHexColor(get(t)));
    const preview = color ?? toHexColor(targets.length ? get(targets[0]!) : [0, 0, 0]);
    if (document.activeElement !== hex) hex.value = color ?? '';
    hex.placeholder = color ?? MIXED;
    const rgb = parseHexColor(preview);
    if (preview !== visualHex) {
      visualHex = preview;
      const [red, green, blue] = rgb;
      value = Math.max(red, green, blue);
      const chroma = value - Math.min(red, green, blue);
      // Black has no saturation, and greys have no hue. Keep the last meaningful setting.
      if (value > 0) saturation = chroma / value;
      if (chroma > 0) {
        if (value === red) hue = (60 * (green - blue)) / chroma;
        else if (value === green) hue = 120 + (60 * (blue - red)) / chroma;
        else hue = 240 + (60 * (red - green)) / chroma;
        hue = (hue + 360) % 360;
      }
    }
    hueSlider.value = String(Math.round(hue));
    plane.style.setProperty('--plane-hue', `hsl(${hue} 100% 50%)`);
    marker.style.left = `${saturation * 100}%`;
    marker.style.top = `${(1 - value) * 100}%`;
    marker.style.background = preview;
    opacitySlider.value = String(sharedValue(targets, (t) => get(t)[3]) ?? 1);
    opacitySlider.style.setProperty('--opaque', preview);
    for (const channel of channels) channel.refresh();
  };
  return { popup, refresh };
}

/** A number of a color in the picker, with its letter. */
function channelRow(letter: string, input: HTMLElement): HTMLElement {
  const mark = h('span', { text: letter, attrs: { 'aria-hidden': 'true' } });
  return h('label', { class: 'color-picker-row' }, mark, input);
}

function clampColorChannel(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function rgbFromHsv(hue: number, saturation: number, value: number): number[] {
  const chroma = value * saturation;
  const sector = (hue % 360) / 60;
  const secondary = chroma * (1 - Math.abs((sector % 2) - 1));
  const sectors = [
    [chroma, secondary, 0],
    [secondary, chroma, 0],
    [0, chroma, secondary],
    [0, secondary, chroma],
    [secondary, 0, chroma],
    [chroma, 0, secondary],
  ];
  return sectors[Math.floor(sector)]!.map((channel) => channel + value - chroma);
}

/** A dropdown of fixed options editing the same property on every target. */
export function selectField<T>(
  label: string,
  options: readonly { value: string; label: string }[],
  targets: readonly T[],
  get: (target: T) => string,
  set: (target: T, value: string) => void,
  history: History,
): Field {
  const { input, refresh } = dropdown(label, options, targets, get, set, history);
  return { element: fieldRow(label, input), refresh };
}

/** The bare dropdown of {@link selectField}, for places without a label next to it. */
export function dropdown<T>(
  label: string,
  options: readonly { value: string; label: string }[],
  targets: readonly T[],
  get: (target: T) => string,
  set: (target: T, value: string) => void,
  history: History,
): Input<HTMLSelectElement> {
  const select = h('select', { class: 'select-input', attrs: { 'aria-label': label } });
  const mixedOption = h('option', { text: MIXED, attrs: { value: MIXED, disabled: '' } });
  select.appendChild(mixedOption);
  for (const option of options) {
    select.appendChild(h('option', { text: option.label, attrs: { value: option.value } }));
  }
  select.addEventListener('change', () => {
    const { value } = select; // which the first change refreshes
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, value);
    });
  });
  const refresh = (): void => {
    const value = sharedValue(targets, get);
    if (value === undefined) {
      select.value = MIXED;
      return;
    }
    // Keep unknown references visible instead of silently showing the first option.
    if (![...select.options].some((o) => o.value === value)) {
      select.appendChild(h('option', { text: `Missing (${value})`, attrs: { value } }));
    }
    select.value = value;
  };
  refresh();
  return { input: select, refresh };
}

function blurOnEnter(input: HTMLInputElement): void {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') input.blur();
  });
}

/** Parses a typed number; accepts a comma as the decimal separator. Null if not a number. */
export function parseNumber(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (normalized === '') return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** [1, 0.5, 0] → `#ff8000` */
export function toHexColor(color: readonly number[]): string {
  const channels = color.slice(0, 3).map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255));
  return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** `#ff8000` → [1, 0.502, 0] */
export function parseHexColor(hex: string): [number, number, number] {
  const channel = (i: number): number =>
    Number((parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3));
  return [channel(1), channel(3), channel(5)];
}
