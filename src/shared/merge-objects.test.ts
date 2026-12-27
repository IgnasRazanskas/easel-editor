import { describe, expect, it } from 'vitest';
import { keepIds, mergeObjects, type SavedObject } from './merge-objects';

type Fields = Record<string, unknown>;

function object(id: string, parent: string | null, ...components: Fields[]): SavedObject {
  const transform = { type: 'transform', position: [0, 0, 0] };
  const isPlaced = components.some(({ type }) => type === 'transform');
  const all = [...(isPlaced ? [] : [transform]), ...components] as SavedObject['components'];
  return { id, name: id, parent, components: all };
}

const mesh = (name: string, more: Fields = {}): Fields => ({
  type: 'mesh-renderer',
  mesh: `${name}.mesh.glb`,
  ...more,
});
const at = (...position: number[]): Fields => ({ type: 'transform', position });
const script: Fields = { type: 'script:spin', attributes: { speed: 3 } };
const ids = (objects: readonly SavedObject[]): string[] => objects.map(({ id }) => id);

describe('merging objects', () => {
  it('takes over what changed in the model and keeps what changed in the prefab', () => {
    const base = [object('root', null), object('lamp', 'root', at(1, 0, 0), mesh('lamp'))];
    const lamp = object('lamp', 'root', at(1.000001, 0, 0), mesh('lamp', { castShadows: false }));
    const mine = [
      { ...object('root', null, script), tags: ['shop'] },
      { ...lamp, name: 'Light', components: [...lamp.components, script as { type: string }] },
      object('collider', 'lamp', { type: 'collider' }),
    ];
    const theirs = [
      object('root', null, { type: 'anim', clip: 'idle.anim.glb' }),
      object('lamp', 'root', at(2, 0, 0), mesh('lamp', { materials: ['a'] })),
      object('cable', 'lamp', mesh('cable')),
    ];
    expect(mergeObjects(base, mine, theirs)).toEqual([
      { ...object('root', null, script, { type: 'anim', clip: 'idle.anim.glb' }), tags: ['shop'] },
      {
        ...object(
          'lamp',
          'root',
          at(2, 0, 0),
          mesh('lamp', { castShadows: false, materials: ['a'] }),
          script,
        ),
        name: 'Light',
      },
      object('collider', 'lamp', { type: 'collider' }),
      object('cable', 'lamp', mesh('cable')),
    ]);
  });

  it('keeps places that were changed in the prefab, and what was deleted there', () => {
    const base = [object('root', null), object('a', 'root', at(1, 0, 0)), object('b', 'root')];
    const mine = [object('root', null), object('a', 'root', at(5, 0, 0))];
    const theirs = [...base.slice(0, 1), object('a', 'root', at(2, 0, 0)), object('b', 'root')];
    const inB = object('c', 'b');
    expect(mergeObjects(base, mine, [...theirs, inB])).toEqual(mine);
  });

  it('keeps the materials that were chosen, slot by slot', () => {
    const merge = (base: unknown[], mine: unknown[], theirs: unknown[]): unknown => {
      const [root] = mergeObjects(
        [object('root', null, mesh('m', { materials: base }))],
        [object('root', null, mesh('m', { materials: mine }))],
        [object('root', null, mesh('m', { materials: theirs }))],
      );
      return (root?.components[1] as Fields)['materials'];
    };
    expect(merge(['a', 'b'], ['a', 'x'], ['a', 'b', 'c'])).toEqual(['a', 'x', 'c']);
    expect(merge(['a', 'b'], ['a', 'x'], ['b', 'a'])).toEqual(['x', 'a']);
    expect(merge(['a', 'b'], ['a', 'x'], ['c', 'b'])).toEqual(['c', 'x']);
    expect(merge(['a', 'b'], ['a'], ['a', 'b', 'c'])).toEqual(['a', null, 'c']);
    expect(merge(['a', null], ['a'], ['c', null])).toEqual(['c', null]);
  });

  it('removes what is gone from the model, unless something was added to it', () => {
    const base = [
      object('root', null),
      object('plain', 'root', mesh('plain')),
      object('scripted', 'root', mesh('scripted')),
      object('holder', 'root', mesh('holder')),
      object('inside', 'holder', mesh('inside')),
    ];
    const mine = [
      ...base.slice(0, 2),
      object('scripted', 'root', mesh('scripted', { castShadows: false }), script),
      ...base.slice(3),
      object('added', 'holder'),
    ];
    expect(mergeObjects(base, mine, base.slice(0, 1))).toEqual([
      object('root', null),
      object('scripted', 'root', script),
      object('holder', 'root'),
      object('added', 'holder'),
    ]);
  });

  it('never loses an object that is moved in both', () => {
    const base = [object('root', null), object('a', 'root'), object('b', 'root')];
    // Into each other.
    const mine = [object('root', null), object('b', 'root'), object('a', 'b')];
    const theirs = [object('root', null), object('a', 'root'), object('b', 'a')];
    expect(mergeObjects(base, mine, theirs)).toEqual(mine);
    // Into one that was deleted, out of one that is gone.
    const old = [object('root', null), object('a', 'root'), object('c', 'a'), object('b', 'root')];
    const less = old.slice(0, 3);
    const moved = [object('root', null), object('b', 'root'), object('c', 'b')];
    expect(ids(mergeObjects(old, less, moved))).toEqual(['root', 'a', 'c']);
  });
});

describe('recognizing objects', () => {
  const named = (
    id: string,
    name: string,
    parent: string | null,
    ...components: Fields[]
  ): SavedObject => ({ ...object(id, parent, ...components), name });
  const createId = (path: string, attempt: number): string =>
    `new:${path}${attempt > 0 ? `#${attempt}` : ''}`;

  it('finds them by place, name, mesh and what is in them', () => {
    const base = [
      named('0', 'Car', null),
      named('1', 'Body', '0', mesh('body')),
      named('2', 'Wheel', '1', mesh('wheel')),
      named('3', 'Door', '1', mesh('door')),
      named('4', 'Seats', '1'),
      named('5', 'Left', '4', mesh('seat')),
    ];
    const fresh = [
      named('a', 'Car', null),
      named('b', 'Body', 'a', mesh('body')),
      named('c', 'Front Door', 'b', mesh('door')),
      named('d', 'Chairs', 'b'),
      named('e', 'Left', 'd', mesh('seat')),
      named('f', 'Wheel', 'a', mesh('wheel'), { type: 'mesh-renderer', rootBone: 'c' }),
      named('g', 'Roof', 'b'),
    ];
    const kept = keepIds(base, fresh, createId);
    expect(kept.map(({ id, parent }) => [id, parent])).toEqual([
      ['0', null],
      ['1', '0'],
      ['3', '1'],
      ['4', '1'],
      ['5', '4'],
      ['2', '0'],
      ['new:Body/Roof', '1'],
    ]);
    expect(kept[5]?.components[2]).toMatchObject({ rootBone: '3' });
  });

  it('does not give an id away that another object has', () => {
    const base = [named('0', 'Car', null), named('new:Door', 'Door', '0', mesh('door'))];
    const fresh = [
      named('a', 'Car', null),
      named('b', 'Hatch', 'a', mesh('door')),
      named('c', 'Door', 'a', mesh('other')),
    ];
    // A name says more than a mesh.
    expect(ids(keepIds(base, fresh, createId))).toEqual(['0', 'new:Hatch', 'new:Door']);
    const renamed = [named('0', 'Car', null), named('new:Door', 'Hatch', '0', mesh('door'))];
    expect(ids(keepIds(renamed, fresh, createId))).toEqual(['0', 'new:Door', 'new:Door#1']);
  });
});
