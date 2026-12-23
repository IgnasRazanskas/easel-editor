import { describe, expect, it } from 'vitest';
import { compareScenes } from './compare';
import { hasObjects, parseSavedScene, type SavedObject, type SavedScene } from './saved-scene';

const object = (id: string, parent: string | null = null, more = {}): SavedObject => ({
  id,
  name: id.toUpperCase(),
  parent,
  components: [{ type: 'transform', position: [0, 0, 0] }],
  ...more,
});
const scene = (objects: SavedObject[], more = {}): SavedScene => ({
  format: 'easel-scene',
  version: 1,
  name: 'Main',
  ...more,
  objects,
});

describe('parseSavedScene', () => {
  it('reads scenes and prefabs that make a tree', () => {
    const text = JSON.stringify(scene([object('a'), object('b', 'a')]));
    expect(parseSavedScene(text)?.objects).toHaveLength(2);
    expect(hasObjects('public/Main.scene.json')).toBe(true);
    expect(hasObjects('public/Enemy.prefab.json')).toBe(true);
    expect(hasObjects('public/Red.material.json')).toBe(false);
  });

  it.each([
    ['conflict markers', '<<<<<<< HEAD\n{}'],
    ['another format', JSON.stringify({ format: 'easel-lightmaps', objects: [] })],
    ['an id used twice', JSON.stringify(scene([object('a'), object('a')]))],
    ['a missing parent', JSON.stringify(scene([object('a', 'b')]))],
    [
      'a prefab with two roots',
      JSON.stringify(scene([object('a'), object('b')], { format: 'easel-prefab' })),
    ],
  ])('refuses %s', (_what, text) => {
    expect(parseSavedScene(text)).toBeNull();
  });
});

describe('compareScenes', () => {
  it('finds nothing in the same scene written differently', () => {
    const before = scene([object('a')], { scripts: { spin: {} } });
    const after = scene([object('a', null, { enabled: true, tags: [] })]);
    expect(compareScenes(before, after)).toEqual({ scene: [], objects: [] });
  });

  it('lists added and removed objects once, with how many are inside', () => {
    const before = scene([object('a'), object('b', 'a'), object('c', 'b')]);
    const after = scene([object('a'), object('d'), object('e', 'd'), object('f', 'e')]);
    expect(compareScenes(before, after).objects).toEqual([
      { kind: 'added', id: 'd', path: ['D'], inside: 2, changes: [] },
      { kind: 'removed', id: 'b', path: ['A', 'B'], inside: 1, changes: [] },
    ]);
  });

  it('names the fields, script attributes and components that changed', () => {
    const before = scene([
      object('a'),
      object('b', 'a', {
        components: [
          { type: 'transform', position: [0, 0, 0] },
          { type: 'light' },
          { type: 'script:spin', enabled: true, attributes: { speed: 1, axis: 'y' } },
        ],
      }),
    ]);
    const after = scene([
      object('a'),
      object('b', null, {
        name: 'Bee',
        components: [
          { type: 'transform', position: [1, 0, 0] },
          { type: 'camera', fov: 60 },
          { type: 'script:spin', enabled: true, attributes: { speed: 2, axis: 'y' } },
        ],
      }),
    ]);
    const [change] = compareScenes(before, after).objects;
    expect(change).toMatchObject({ kind: 'changed', id: 'b', path: ['Bee'] });
    expect(change?.changes).toEqual([
      { component: null, property: 'name', before: 'B', after: 'Bee' },
      { component: null, property: 'parent', before: 'a', after: null },
      { component: 'transform', property: 'position', before: [0, 0, 0], after: [1, 0, 0] },
      {
        component: 'camera',
        property: null,
        before: undefined,
        after: { type: 'camera', fov: 60 },
      },
      { component: 'script:spin', property: 'attributes.speed', before: 1, after: 2 },
      { component: 'light', property: null, before: { type: 'light' }, after: undefined },
    ]);
  });

  it('finds changed settings and a changed order', () => {
    const before = scene([object('a'), object('x', 'a'), object('y', 'a'), object('b')], {
      settings: { exposure: 1, fog: 'none' },
    });
    const after = scene([object('b'), object('a'), object('y', 'a'), object('x', 'a')], {
      settings: { exposure: 2, fog: 'none' },
    });
    const { scene: top, objects } = compareScenes(before, after);
    expect(top).toEqual([
      { component: null, property: 'settings.exposure', before: 1, after: 2 },
      { component: null, property: 'children', before: ['a', 'b'], after: ['b', 'a'] },
    ]);
    expect(objects.map(({ id, changes }) => [id, changes[0]?.property])).toEqual([
      ['a', 'children'],
    ]);
  });

  it('shows a new or deleted file as objects', () => {
    const file = scene([object('a'), object('b')]);
    expect(compareScenes(null, file).objects.map(({ kind }) => kind)).toEqual(['added', 'added']);
    expect(compareScenes(file, null).objects.map(({ kind }) => kind)).toEqual([
      'removed',
      'removed',
    ]);
  });
});
