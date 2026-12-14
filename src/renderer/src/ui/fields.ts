import type { Vec3 } from '../core/math';
import { formatNumber, h } from './dom';

export interface Field {
  readonly element: HTMLElement;
  /** Re-reads the value from the model. Fields being edited keep what the user typed. */
  refresh(): void;
}

const SCRUB_SPEED = 0.05; // units per pixel; Shift for 10x slower

/**
 * A row of three number inputs (X, Y, Z). Values apply as you type, and dragging an axis
 * letter left or right scrubs the value, like Unity.
 */
export function vec3Field(
  label: string,
  get: () => Readonly<Vec3>,
  set: (value: Vec3) => void,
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

    const commit = (n: number): void => {
      const value: Vec3 = [...get()];
      value[i] = n;
      set(value);
    };

    input.addEventListener('input', () => {
      const n = parseNumber(input.value);
      if (n !== null) commit(n);
    });
    input.addEventListener('blur', () => {
      input.value = formatNumber(get()[i] ?? 0);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') {
        input.value = formatNumber(get()[i] ?? 0);
        input.blur();
      }
    });

    axisLabel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      axisLabel.setPointerCapture(e.pointerId);
      let last = e.clientX;
      const move = (ev: PointerEvent): void => {
        const delta = (ev.clientX - last) * SCRUB_SPEED * (ev.shiftKey ? 0.1 : 1);
        last = ev.clientX;
        commit((get()[i] ?? 0) + delta);
      };
      const up = (): void => {
        axisLabel.removeEventListener('pointermove', move);
        axisLabel.removeEventListener('pointerup', up);
        axisLabel.removeEventListener('pointercancel', up);
      };
      axisLabel.addEventListener('pointermove', move);
      axisLabel.addEventListener('pointerup', up);
      axisLabel.addEventListener('pointercancel', up);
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
    const value = get();
    inputs.forEach(({ input }, i) => {
      if (document.activeElement === input) return;
      input.value = formatNumber(value[i] ?? 0);
    });
  };
  refresh();
  return { element, refresh };
}

/** A dropdown of fixed options. */
export function selectField(
  label: string,
  options: readonly { value: string; label: string }[],
  get: () => string,
  set: (value: string) => void,
): Field {
  const select = h('select', { class: 'select-input', attrs: { 'aria-label': label } });
  for (const option of options) {
    select.appendChild(h('option', { text: option.label, attrs: { value: option.value } }));
  }
  select.addEventListener('change', () => set(select.value));
  const element = h(
    'div',
    { class: 'field-row' },
    h('label', { class: 'field-label', text: label }),
    select,
  );
  const refresh = (): void => {
    const value = get();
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
