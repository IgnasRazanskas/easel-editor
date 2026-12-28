import { Curve } from 'playcanvas';
import { isCurveSet, type CurveData } from '../../../shared/curves';
import type { History } from '../core/history';
import { valuesEqual } from '../core/values';
import { formatNumber, h, svg } from './dom';
import {
  colorField,
  dropdown,
  fieldRow,
  MIXED,
  numberInput,
  numberRow,
  toHexColor,
  type Field,
  type NumberRange,
} from './fields';
import { startPointerDrag } from './pointer-drag';

const interpolation = [
  { value: '0', label: 'Linear' },
  { value: '1', label: 'Smoothstep' },
  { value: '4', label: 'Spline' },
  { value: '5', label: 'Step' },
];

type Point = { time: number; values: number[] };

function channels({ keys }: CurveData): number[][] {
  return isCurveSet(keys) ? keys : [keys];
}

function points(keys: number[][]): Point[] {
  return Array.from({ length: keys[0]!.length / 2 }, (_, i) => ({
    time: keys[0]![2 * i]!,
    values: keys.map((list) => list[2 * i + 1]!),
  }));
}

function midpoint(list: Point[]): number {
  const times = [0, ...list.map((p) => p.time), 1];
  let widest = 0,
    middle = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = times[i]! - times[i - 1]!;
    if (gap > widest) {
      widest = gap;
      middle = times[i]! - gap / 2;
    }
  }
  return middle;
}

/** A gradient edits aligned RGB channels together. A regular set edits one channel at a time. */
export function curveField<T>(
  label: string,
  targets: readonly T[],
  get: (target: T) => CurveData,
  set: (target: T, value: CurveData) => void,
  history: History,
  {
    gradient = false,
    min,
    max,
    channels: names,
  }: NumberRange & { gradient?: boolean; channels?: string[] } = {},
): Field {
  const name = gradient ? 'stop' : 'key';
  let channel = 0;
  let index = 0;
  const read = (): CurveData => get(targets.at(-1)!);
  // The Inspector refreshes synchronously after each write. Set the active curve first
  // so a new key stays selected even if the other objects have shorter curves.
  const write = (value: CurveData): void => {
    for (let i = targets.length - 1; i >= 0; i--) set(targets[i]!, value);
  };
  const tracks = (): number[][] => {
    const all = channels(read());
    return gradient ? all : [all[channel] ?? all[0]!];
  };
  const current = (): Point[] => points(tracks());
  const selected = (): Point => current()[index] ?? { time: 0, values: [0] };
  const save = (list: Point[]): void => {
    const next = tracks().map((_, i) => list.flatMap((p) => [p.time, p.values[i]!]));
    const { type, keys } = read();
    write({
      type,
      keys: gradient ? next : isCurveSet(keys) ? keys.with(channel, next[0]!) : next[0]!,
    });
  };
  const place = (p: Point, adding = false): void => {
    const list = current();
    if (!adding) list.splice(index, 1);
    if (list.some((other) => other.time === p.time)) return;
    list.push(p);
    list.sort((a, b) => a.time - b.time);
    index = list.indexOf(p);
    save(list);
  };
  const swatch = h('button', {
    class: 'curve-swatch',
    attrs: { type: 'button', 'aria-label': label, 'aria-haspopup': 'dialog' },
  });
  const popup = h('div', {
    class: 'curve-editor',
    attrs: { popover: 'auto', role: 'dialog', 'aria-label': label + ' editor' },
  });
  swatch.popoverTargetElement = popup;
  popup.addEventListener('beforetoggle', (event) => {
    const active = document.activeElement;
    if (event.newState === 'closed' && active instanceof HTMLElement && popup.contains(active))
      active.blur();
  });
  const plot = h('div', {
    class: gradient ? 'curve-plot gradient' : 'curve-plot',
    title: 'Double-click to add a ' + name,
  });
  const selector = h('select', {
    class: 'select-input',
    attrs: { 'aria-label': label + ' Channel' },
  });
  const selectRow = fieldRow('Channel', selector);
  selector.addEventListener('change', () => {
    channel = Number(selector.value);
    index = 0;
    redraw();
  });
  const mode = dropdown(
    label + ' Interpolation',
    interpolation,
    [read],
    (curve) => String(curve().type),
    (curve, type) => write({ ...curve(), type: Number(type) }),
    history,
  );
  const time = numberInput(
    label + ' Time',
    [selected],
    (point) => point().time,
    (point, time) => place({ ...point(), time }),
    history,
    { min: 0, max: 1 },
  );
  const value = gradient
    ? colorField(
        'Stop Color',
        [selected],
        (point) => point().values,
        (point, values) => place({ ...point(), values }),
        history,
      )
    : numberInput(
        label + ' Value',
        [selected],
        (point) => point().values[0]!,
        (point, value) => place({ ...point(), values: [value] }),
        history,
        { min, max },
      );
  const add = h('button', {
    class: 'list-add',
    text: gradient ? 'Add Stop' : 'Add Key',
    attrs: { type: 'button', 'aria-label': 'Add ' + label + ' ' + name },
  });
  const remove = h('button', {
    class: 'list-add curve-remove',
    text: 'Remove',
    attrs: { type: 'button', 'aria-label': 'Remove ' + label + ' ' + name },
  });
  const timeRow = numberRow('Time', time);
  const valueRow = 'element' in value ? value.element : numberRow('Value', value);
  const range = h('span');
  const caption = h('span');
  popup.append(
    h('div', { class: 'curve-heading' }, h('strong', { text: label }), range),
    selectRow,
    fieldRow('Interpolation', mode.input),
    plot,
    h('div', { class: 'curve-tools' }, caption, add, remove),
    timeRow,
    valueRow,
  );
  const edit = (fn: () => void): void => history.transact('Edit ' + label, fn);
  const sample = (): ((t: number) => number[]) => {
    const curves = tracks().map((keys) => {
      const curve = new Curve(keys);
      curve.type = read().type;
      return curve;
    });
    return (t) =>
      curves.map((c) => Math.max(min ?? -Infinity, Math.min(max ?? Infinity, c.value(t))));
  };
  add.addEventListener('click', () =>
    edit(() => {
      const time = midpoint(current());
      place({ time, values: sample()(time) }, true);
    }),
  );
  remove.addEventListener('click', () =>
    edit(() => {
      const list = current();
      if (list.length > 1) save(list.toSpliced(index, 1));
    }),
  );

  let bottom = 0,
    top = 1;
  let dragging = false;
  const fromPointer = (event: MouseEvent, values?: number[]): Point => {
    const rect = plot.getBoundingClientRect();
    const clamp = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
    const time = clamp((event.clientX - rect.left) / rect.width);
    const y = bottom + clamp((rect.bottom - event.clientY) / rect.height) * (top - bottom);
    return { time, values: gradient ? (values ?? sample()(time)) : [Number(y.toFixed(5))] };
  };
  plot.addEventListener('dblclick', (event) => {
    if (event.target === plot) edit(() => place(fromPointer(event), true));
  });
  const handle = (p: Point, i: number): HTMLButtonElement => {
    const button = h('button', {
      class: 'curve-point',
      title:
        formatNumber(p.time) +
        ' · ' +
        (gradient ? toHexColor(p.values) : formatNumber(p.values[0]!)),
      attrs: {
        type: 'button',
        'aria-label': label + ' ' + name + ' ' + (i + 1),
        'aria-pressed': String(index === i),
      },
    });
    button.style.left = p.time * 100 + '%';
    if (gradient) button.style.background = toHexColor(p.values);
    else button.style.bottom = ((p.values[0]! - bottom) / (top - bottom)) * 100 + '%';
    const select = (): void => {
      index = i;
      redraw();
    };
    button.addEventListener('click', select);
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      plot.focus();
      select();
      dragging = true;
      history.begin('Edit ' + label);
      startPointerDrag(plot, event, {
        move: (_dx, _dy, e) => place(fromPointer(e, p.values)),
        end: () => {
          dragging = false;
          history.end();
          redraw();
        },
      });
    });
    return button;
  };
  plot.tabIndex = -1;
  const redraw = (): void => {
    const data = read();
    const count = channels(data).length;
    channel = Math.min(channel, count - 1);
    selectRow.hidden = gradient || count < 2;
    if (selector.length !== count)
      selector.replaceChildren(
        ...Array.from({ length: count }, (_, i) =>
          h('option', { text: names?.[i] ?? String(i + 1), attrs: { value: String(i) } }),
        ),
      );
    selector.value = String(channel);
    const list = current();
    index = Math.max(0, Math.min(index, list.length - 1));
    if (!dragging && !gradient) {
      bottom = min ?? Math.min(0, ...list.map((p) => p.values[0]!));
      top = max ?? Math.max(1, ...list.map((p) => p.values[0]!));
      range.textContent = 'Value ' + formatNumber(bottom) + ' to ' + formatNumber(top);
    }
    const at = sample();
    const samples = Array.from({ length: 129 }, (_, i) => at(i / 128));
    swatch.replaceChildren();
    plot.replaceChildren();
    if (gradient) {
      swatch.style.background = plot.style.background =
        'linear-gradient(to right,' + samples.map(toHexColor).join(',') + ')';
    } else {
      const line = svg(
        '<svg viewBox="0 0 128 100" preserveAspectRatio="none"><polyline fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>',
      );
      line.firstElementChild!.setAttribute(
        'points',
        samples.map(([v], i) => i + ',' + ((top - v!) / (top - bottom)) * 100).join(' '),
      );
      plot.append(line);
      swatch.append(line.cloneNode(true));
    }
    if (!targets.every((t) => valuesEqual(get(t), data))) {
      swatch.style.background = '';
      swatch.textContent = MIXED;
    }
    plot.append(...list.map(handle));
    caption.textContent = list.length ? index + 1 + ' / ' + list.length : 'Empty';
    remove.disabled = list.length <= 1;
    timeRow.hidden = valueRow.hidden = !list.length;
    mode.refresh();
    time.refresh();
    value.refresh();
  };
  // The Inspector refreshes every field during e.g. a gizmo drag. Sample only changed curves.
  let previous: CurveData[] = [];
  const refresh = (): void => {
    const data = targets.map(get);
    if (valuesEqual(data, previous)) return;
    previous = data;
    redraw();
  };
  refresh();
  return { element: fieldRow(label, h('div', { class: 'curve-control' }, swatch, popup)), refresh };
}
