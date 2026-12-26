// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { AssetThumbnails } from './asset-thumbnails';
import { h } from './dom';
import type { ProjectEntry } from './project-entries';
import { ThumbnailCache } from './thumbnail-cache';

vi.mock('./thumbnail-renderer', () => ({ ThumbnailRenderer: class {} }));

let see: (tile: Element, isIntersecting: boolean) => void;
const observed = new Set<Element>();
/** The pictures that were drawn, by the paths of their files. */
const drawn = new Map<string, string>();

beforeEach(() => {
  observed.clear();
  drawn.clear();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(tell: (changes: object[]) => void) {
        see = (target, isIntersecting) => tell([{ target, isIntersecting }]);
      }
      observe = (tile: Element) => observed.add(tile);
      unobserve = (tile: Element) => observed.delete(tile);
    },
  );
  vi.spyOn(ThumbnailCache.prototype, 'get').mockImplementation((key) => drawn.get(key));
});

const entry = (path: string): ProjectEntry => ({ key: path, name: path, kind: 'file', path });
const frame = (): HTMLElement => h('div', {}, 'icon');
const picture = (tile: Element): string => tile.querySelector('img')?.src ?? 'icon';

it('keeps the pictures of tiles in view until there is a new one, and only of those', () => {
  const thumbnails = new AssetThumbnails(new Editor().library);
  const [a, b, c, text] = [frame(), frame(), frame(), frame()];
  const all = (): [HTMLElement, ProjectEntry][] => [
    [a, entry('a.png')],
    [b, entry('b.png')],
    [text, entry('text.txt')],
  ];
  drawn.set('a.png', 'data:a1').set('b.png', 'data:b1').set('c.png', 'data:c1');
  thumbnails.show([...all(), [c, entry('c.png')]]);
  expect([...observed]).toEqual([a, b, c]);
  expect(picture(a)).toBe('icon');
  see(a, true);
  see(b, true);
  see(c, true);
  expect([a, b, c].map(picture)).toEqual(['data:a1', 'data:b1', 'data:c1']);

  see(b, false);
  drawn.set('a.png', 'data:a2').set('b.png', 'data:b2');
  const image = c.querySelector('img');
  thumbnails.show(all()); // without c
  expect([...observed]).toEqual([a, b]);
  expect(picture(a)).toBe('data:a2');
  expect(picture(b)).toBe('icon'); // out of view, so its picture does not take memory
  see(c, true); // told late, about a tile that is gone
  expect(c.querySelector('img')).toBe(image);
  see(b, true);
  expect(picture(b)).toBe('data:b2');

  const before = a.querySelector('img');
  thumbnails.show(all());
  expect(a.querySelector('img')).toBe(before); // not even replaced by the same one
});
