import type { History } from '../core/history';
import type { Vec3 } from '../core/math';
import { formatNumber, h } from './dom';
import { startPointerDrag } from './pointer-drag';

export interface Field {
  readonly element: HTMLElement;
  /** Re-reads the values from the model. Fields being edited keep what the user typed. */
  refresh(): void;
}

/** Placeholder for a value that differs between the selected objects. */
export const MIXED = '—';

const SCRUB_SPEED = 0.05; // units per pixel; Shift for 10x slower

/**
 * A row of three number inputs (X, Y, Z) editing the same property on every target.
 *
 * Values apply as you type, and dragging an axis letter scrubs the value (the cursor is hidden
 * and held in place while dragging). Each edit, however many steps it takes, is one undo step.
 * Axes that differ between targets show "—"; typing a value sets it on all of them, scrubbing
 * moves each by the same amount.
 */
export function vec3Field<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => Readonly<Vec3>,
  set: (target: T, value: Vec3) => void,
  history: History,
): Field {
  const inputs = ['X', 'Y', 'Z'].map((axis, i) => {
    const input = h('input', {
      class: 'number-input',
      attrs: {
        type: 'text',
        inputmode: 'decimal',
        spellcheck: 'false',
        'aria-label': `${label} ${axis}`,
      },
    });
    const axisLabel = h('span', { class: `axis-label axis-${axis.toLowerCase()}`, text: axis });

    const setAxis = (compute: (current: number) => number): void => {
      for (const target of targets) {
        const value: Vec3 = [...get(target)];
        value[i] = compute(value[i] ?? 0);
        set(target, value);
      }
    };

    // Typing: one undo step from the first keystroke until the field loses focus.
    let editing = false;
    input.addEventListener('input', () => {
      const n = parseNumber(input.value);
      if (n === null) return;
      if (!editing) {
        editing = true;
        history.begin(`Edit ${label}`);
      }
      setAxis(() => n);
    });
    input.addEventListener('blur', () => {
      if (editing) {
        editing = false;
        history.end();
      }
      refresh();
    });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') input.blur();
    });

    axisLabel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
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

    return { input, axisLabel };
  });

  const element = h(
    'div',
    { class: 'field-row' },
    h('label', { class: 'field-label', text: label }),
    h(
      'div',
      { class: 'vec3' },
      ...inputs.map(({ input, axisLabel }) => h('div', { class: 'vec3-axis' }, axisLabel, input)),
    ),
  );

  const refresh = (): void => {
    inputs.forEach(({ input }, i) => {
      if (document.activeElement === input) return;
      const values = targets.map((t) => get(t)[i] ?? 0);
      const first = values[0] ?? 0;
      const same = values.every((v) => v === first);
      input.value = same ? formatNumber(first) : '';
      input.placeholder = same ? '' : MIXED;
    });
  };
  refresh();
  return { element, refresh };
}

/** A single number input editing the same property on every target. Values are clamped. */
export function numberField<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => number,
  set: (target: T, value: number) => void,
  history: History,
  range: { min: number; max: number } = { min: -Infinity, max: Infinity },
): Field {
  const input = h('input', {
    class: 'number-input',
    attrs: { type: 'text', inputmode: 'decimal', spellcheck: 'false', 'aria-label': label },
  });
  let editing = false;
  input.addEventListener('input', () => {
    const n = parseNumber(input.value);
    if (n === null) return;
    if (!editing) {
      editing = true;
      history.begin(`Edit ${label}`);
    }
    const value = Math.min(range.max, Math.max(range.min, n));
    for (const target of targets) set(target, value);
  });
  input.addEventListener('blur', () => {
    if (editing) {
      editing = false;
      history.end();
    }
    refresh();
  });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') input.blur();
  });
  const element = h(
    'div',
    { class: 'field-row' },
    h('label', { class: 'field-label', text: label }),
    input,
  );
  const refresh = (): void => {
    if (document.activeElement === input) return;
    const values = targets.map(get);
    const first = values[0] ?? 0;
    const same = values.every((v) => v === first);
    input.value = same ? formatNumber(first) : '';
    input.placeholder = same ? '' : MIXED;
  };
  refresh();
  return { element, refresh };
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
  const select = h('select', { class: 'select-input', attrs: { 'aria-label': label } });
  const mixedOption = h('option', { text: MIXED, attrs: { value: '', disabled: '' } });
  select.appendChild(mixedOption);
  for (const option of options) {
    select.appendChild(h('option', { text: option.label, attrs: { value: option.value } }));
  }
  select.addEventListener('change', () => {
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) set(target, select.value);
    });
  });
  const element = h(
    'div',
    { class: 'field-row' },
    h('label', { class: 'field-label', text: label }),
    select,
  );
  const refresh = (): void => {
    const values = new Set(targets.map(get));
    if (values.size !== 1) {
      select.value = '';
      return;
    }
    const [value] = values;
    if (value === undefined) return;
    // Keep unknown references visible instead of silently showing the first option.
    if (![...select.options].some((o) => o.value === value)) {
      select.appendChild(h('option', { text: `Missing (${value})`, attrs: { value } }));
    }
    select.value = value;
  };
  refresh();
  return { element, refresh };
}

/** Parses a typed number; accepts a comma as the decimal separator. Null if not a number. */
export function parseNumber(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (normalized === '') return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}
