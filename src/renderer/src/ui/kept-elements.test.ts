// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { h } from './dom';
import { KeptElements, setChildren, type ListItem } from './kept-elements';

const item = (key: string, look = key): ListItem<string> => ({
  key,
  look: { look },
  build: () => h('p', { text: look }),
});
const texts = (parent: Element): string => [...parent.children].map((e) => e.textContent).join('');

describe('setChildren', () => {
  it('gives an element any children in any order', () => {
    const all = [...'abcdefgh'].map((text) => h('p', { text }));
    const parent = h('div');
    let seed = 7;
    const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
    for (let round = 0; round < 300; round++) {
      const left = [...all];
      const children = Array.from(
        { length: random(all.length + 1) },
        () => left.splice(random(left.length), 1)[0]!,
      );
      setChildren(parent, children);
      expect([...parent.childNodes]).toEqual(children);
    }
  });

  it('only moves what is not in its place', () => {
    const [a, b, c, d, e] = [...'abcde'].map((text) => h('p', { text })) as HTMLElement[];
    const parent = h('div', {}, a, b, c, d, e);
    const insert = vi.spyOn(parent, 'insertBefore');
    setChildren(parent, [b!, c!, d!, e!, a!]); // the first to the end
    expect(insert.mock.calls).toEqual([[a, null]]);
    insert.mockClear();
    setChildren(parent, [a!, b!, c!, d!, e!]); // and back
    expect(insert.mock.calls).toEqual([[a, b]]);
    insert.mockClear();
    setChildren(parent, [a!, c!, e!]);
    expect(insert).not.toHaveBeenCalled();
    expect(texts(parent)).toBe('ace');
  });
});

describe('KeptElements', () => {
  it('keeps the elements that look the same, and makes the others again', () => {
    const parent = h('div', {}, 'something else');
    const list = new KeptElements<string>(parent);
    list.draw([item('a'), item('b'), item('c')]);
    const [a, b, c] = [...parent.children];
    list.draw([item('c'), item('a'), item('b', 'B')]);
    expect(parent.textContent).toBe('caB');
    expect([...parent.children].slice(0, 2)).toEqual([c, a]);
    expect(parent.children[2]).not.toBe(b);
    expect([...list.drawn.keys()]).toEqual(['c', 'a', 'b']);
    expect([...list.drawn.values()]).toEqual([...parent.children]);
  });

  it('makes an element again that was changed by something else', () => {
    const parent = h('div');
    const list = new KeptElements<string>(parent);
    list.draw([item('a')]);
    const a = parent.firstElementChild as HTMLElement;
    a.textContent = 'edited';
    list.remake(a);
    list.draw([item('a')]);
    expect(parent.textContent).toBe('a');
  });

  it('removes what is no longer in the list, and shows things with the same key apart', () => {
    const parent = h('div');
    const list = new KeptElements<string>(parent);
    for (let i = 0; i < 2; i++) {
      list.draw([item('a'), item('a'), item('b')]);
      expect(texts(parent)).toBe('aab');
    }
    list.draw([]);
    expect(parent.childNodes).toHaveLength(0);
    expect(list.drawn.size).toBe(0);
  });
});
