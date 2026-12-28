// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { numberField, type NumberRange } from './fields';
import type { History } from '../core/history';

const history = { begin: vi.fn(), end: vi.fn() };

beforeEach(() => vi.clearAllMocks());

/** Drags the name of a number field by each distance in turn, and returns the values after it. */
function drag(
  values: number[],
  moves: { dx: number; shiftKey?: boolean }[],
  range: NumberRange = {},
): number[] {
  const targets = values.map((value) => ({ value }));
  const { element } = numberField(
    'Speed',
    targets,
    (t) => t.value,
    (t, value) => (t.value = value),
    history as unknown as History,
    range,
  );
  document.body.replaceChildren(element);
  const send = (on: EventTarget, type: string, init: MouseEventInit): void => {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  };
  let clientX = 0;
  send(element.querySelector('.field-label')!, 'pointerdown', { clientX });
  for (const { dx, shiftKey } of moves) {
    clientX += dx;
    send(document, 'pointermove', { clientX, shiftKey });
  }
  send(document, 'pointerup', { clientX });
  return targets.map((t) => t.value);
}

describe('dragging the name of a number', () => {
  it('changes it in one undo step, and slower with Shift', () => {
    expect(drag([1], [{ dx: 20 }, { dx: 20 }])).toEqual([3]);
    expect(history.begin).toHaveBeenCalledTimes(1);
    expect(history.end).toHaveBeenCalledTimes(1);
    expect(drag([1], [{ dx: 20 }, { dx: 20, shiftKey: true }])).toEqual([2.1]);
    expect(drag([1], [{ dx: -20 }])).toEqual([0]);
  });

  it('moves whole numbers in whole steps, also in small movements', () => {
    const moves = Array.from({ length: 50 }, () => ({ dx: 1 }));
    expect(drag([0], moves.slice(0, 8), { step: 1 })).toEqual([0]);
    expect(drag([0], moves.slice(0, 42), { step: 1 })).toEqual([2]);
  });

  it('stays within the limits and turns back from them at once', () => {
    const range = { min: 0, max: 1 };
    expect(drag([0.5], [{ dx: 9000 }], range)).toEqual([1]);
    const [value] = drag([0.5], [{ dx: 9000 }, { dx: -100 }], range);
    expect(value).toBeCloseTo(0.7);
  });

  it('moves each of several objects by the same amount', () => {
    expect(drag([1, 5], [{ dx: 20 }])).toEqual([2, 6]);
  });

  it('does nothing for a number with a slider', () => {
    expect(drag([0.5], [{ dx: 100 }], { min: 0, max: 1, slider: true })).toEqual([0.5]);
    expect(document.querySelector('.number-name')).toBeNull();
  });

  it('leaves the number alone on a click', () => {
    expect(drag([1.23], [{ dx: 1 }], { step: 1 })).toEqual([1.23]);
    expect(history.begin).not.toHaveBeenCalled();
  });
});
