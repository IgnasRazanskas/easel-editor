import { describe, expect, it } from 'vitest';
import { movedItems } from './settings-changes';

describe('movedItems', () => {
  it('names as few items as account for the new order', () => {
    expect(movedItems(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c'])).toEqual(new Set(['d']));
    expect(movedItems(['a', 'b'], ['a', 'b'])).toEqual(new Set());
  });

  it('picks what was dragged when either item could have moved', () => {
    expect(movedItems(['a', 'b'], ['b', 'a'], new Set(['a']))).toEqual(new Set(['a']));
    expect(movedItems(['a', 'b'], ['b', 'a'], new Set(['b']))).toEqual(new Set(['b']));
  });

  it('leaves out what was added or removed', () => {
    expect(movedItems(['a', 'b', 'c'], ['new', 'a', 'c'])).toEqual(new Set());
  });
});
