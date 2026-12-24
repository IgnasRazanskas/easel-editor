import { describe, expect, it } from 'vitest';
import { mergeOrder, mergeScenes, type SceneMerge, type Side } from './merge';
import {
  parseSavedScene,
  type SavedComponent,
  type SavedObject,
  type SavedScene,
} from './saved-scene';

const transform = (x = 0): SavedComponent => ({ type: 'transform', position: [x, 0, 0] });
const object = (id: string, parent: string | null = null, more = {}): SavedObject => ({
  id,
  name: id.toUpperCase(),
  parent,
  components: [transform()],
  ...more,
});
const scene = (objects: SavedObject[], more = {}): SavedScene => ({
  format: 'easel-scene',
  version: 1,
  name: 'Main',
  ...more,
  objects,
});

function merge(
  base: SavedScene,
  ours: SavedScene,
  theirs: SavedScene,
  side?: Side,
): SceneMerge & { scene: SavedScene } {
  const first = mergeScenes(base, ours, theirs)!;
  const choices = new Map(side ? first.conflicts.map(({ id }) => [id, side]) : []);
  const result = mergeScenes(base, ours, theirs, choices)!;
  expect(result.conflicts).toEqual(first.conflicts); // choices do not change the questions
  const merged = parseSavedScene(result.text);
  expect(merged).not.toBeNull();
  return { ...result, scene: merged! };
}
const ids = ({ objects }: SavedScene) => objects.map(({ id }) => id);
const find = ({ objects }: SavedScene, id: string) => objects.find((o) => o.id === id)!;
const asked = ({ conflicts }: SceneMerge) =>
  conflicts.map(({ object, component, property }) => [object, component, property]);

describe('mergeScenes', () => {
  it('combines changes to fields of a component of a package, whatever they are', () => {
    const chest = (values: object): SavedScene => {
      const container = { type: 'inventory:container', ...values };
      return scene([object('chest', null, { components: [transform(), container] })]);
    };
    const base = chest({ slots: 3, attributes: {}, future: [1] });
    const ours = chest({ slots: 5, attributes: {}, future: [1] });
    const theirs = chest({ enabled: false, slots: 3, attributes: {}, future: [1, 2] });
    const { scene: merged, conflicts } = merge(base, ours, theirs);
    expect(conflicts).toEqual([]);
    const both = chest({ enabled: false, slots: 5, attributes: {}, future: [1, 2] });
    expect(merged.objects).toEqual(both.objects);

    // The other changed the same field, or got rid of the component.
    expect(asked(merge(base, ours, chest({ slots: 9, attributes: {}, future: [1] })))).toEqual([
      ['chest', 'inventory:container', 'slots'],
    ]);
    const without = scene([object('chest')]);
    expect(asked(merge(base, ours, without))).toEqual([['chest', 'inventory:container', null]]);
    expect(find(merge(base, ours, without, 'ours').scene, 'chest')).toEqual(ours.objects[0]);
  });

  it('combines changes to different objects, components and fields', () => {
    const spin = (speed: number, axis: string): SavedComponent => ({
      type: 'script:spin',
      enabled: true,
      attributes: { speed, axis },
    });
    const base = scene([
      object('a'),
      object('b', null, { components: [transform(), spin(1, 'x')] }),
    ]);
    const ours = scene([
      object('a', null, { name: 'Anna' }),
      object('b', null, { components: [transform(5), spin(2, 'x')] }),
      object('mine'),
    ]);
    const theirs = scene([
      object('a', null, { enabled: false }),
      object('b', null, { components: [transform(), spin(1, 'z'), { type: 'light' }] }),
      object('yours', 'a'),
    ]);
    const result = merge(base, ours, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.scene.objects).toEqual([
      object('a', null, { name: 'Anna', enabled: false }),
      object('yours', 'a'),
      object('b', null, { components: [transform(5), spin(2, 'z'), { type: 'light' }] }),
      object('mine'),
    ]);
  });

  it('asks about a field that both changed, and takes the chosen side', () => {
    const at = (x: number) => scene([object('a', null, { components: [transform(x)] })]);
    const result = merge(at(0), at(1), at(2));
    expect(result.conflicts).toMatchObject([
      {
        object: 'a',
        path: ['A'],
        component: 'transform',
        property: 'position',
        base: [0, 0, 0],
        ours: [1, 0, 0],
        theirs: [2, 0, 0],
      },
    ]);
    expect(result.scene).toEqual(at(1));
    expect(merge(at(0), at(1), at(2), 'theirs').scene).toEqual(at(2));
    expect(merge(at(0), at(3), at(3)).conflicts).toEqual([]);
  });

  it('merges tags, settings and script types without a question', () => {
    const with_ = (tags: string[], settings: object, scripts: object) =>
      scene([object('a', null, tags.length > 0 ? { tags } : {})], { settings, scripts });
    const result = merge(
      with_(['old'], { exposure: 1, fog: 'none' }, {}),
      with_(['old', 'mine'], { exposure: 2, fog: 'none' }, { spin: {} }),
      with_(['yours'], { exposure: 1, fog: 'exp' }, { fly: {} }),
    );
    expect(result.conflicts).toEqual([]);
    expect(result.scene).toEqual(
      with_(['mine', 'yours'], { exposure: 2, fog: 'exp' }, { spin: {}, fly: {} }),
    );
    const none = with_([], {}, {});
    expect(merge(with_(['old'], {}, {}), none, none).scene).toEqual(none);
  });

  it('removes what one side removed and the other left alone', () => {
    const base = scene([object('a'), object('b', 'a'), object('c')]);
    const result = merge(base, scene([object('c')]), scene([object('a'), object('b', 'a')]));
    expect(result.conflicts).toEqual([]);
    expect(result.scene.objects).toEqual([]);
  });

  it('asks once about a removed object with something changed or added inside', () => {
    const base = scene([object('a'), object('b', 'a'), object('c', 'b'), object('z')]);
    const ours = scene([object('z')]);
    const theirs = scene([
      object('a'),
      object('b', 'a'),
      object('c', 'b', { name: 'New' }),
      object('d', 'b'),
      object('z'),
    ]);
    const result = merge(base, ours, theirs);
    expect(asked(result)).toEqual([['a', null, null]]);
    expect(result.conflicts[0]).toMatchObject({ ours: undefined, theirs: { id: 'a' } });
    expect(ids(result.scene)).toEqual(['z']);
    expect(merge(base, ours, theirs, 'theirs').scene).toEqual(theirs);
    // The other way around.
    expect(ids(merge(base, theirs, ours).scene)).toEqual(ids(theirs));
    expect(ids(merge(base, theirs, ours, 'theirs').scene)).toEqual(['z']);
  });

  it('keeps an object that was moved out of what the other side removed', () => {
    const base = scene([object('a'), object('b', 'a'), object('c')]);
    const ours = scene([object('b'), object('c')]);
    const result = merge(base, ours, base);
    expect(result.conflicts).toEqual([]);
    expect(result.scene).toEqual(ours);

    // They moved it into what we removed.
    const moved = scene([object('a'), object('b', 'a'), object('c', 'a')]);
    const kept = merge(base, ours, moved);
    expect(find(kept.scene, 'c').parent).toBeNull();
    expect(kept.warnings).toEqual(['C was put at the top, because its other place was removed.']);
  });

  it('never puts objects inside each other in a circle', () => {
    const base = scene([object('a'), object('b')]);
    const ours = scene([object('b'), object('a', 'b')]);
    const theirs = scene([object('a'), object('b', 'a')]);
    const result = merge(base, ours, theirs);
    expect(result.scene.objects.map(({ id, parent }) => [id, parent])).toEqual([
      ['b', null],
      ['a', 'b'],
    ]);
    expect(result.warnings).toHaveLength(1);
  });

  it('asks about a component that one side removed and the other changed', () => {
    const light = (more = {}) =>
      scene([object('a', null, { components: [transform(), { type: 'light', ...more }] })]);
    const without = scene([object('a')]);
    const result = merge(light(), without, light({ range: 5 }));
    expect(asked(result)).toEqual([['a', 'light', null]]);
    expect(result.scene).toEqual(without);
    expect(merge(light(), without, light({ range: 5 }), 'theirs').scene).toEqual(
      light({ range: 5 }),
    );
    expect(merge(light(), without, light()).scene).toEqual(without);
  });

  it('keeps the order of the side that changed it', () => {
    const base = scene([object('a'), object('b'), object('c')]);
    const theirs = scene([object('c'), object('a'), object('new'), object('b')]);
    const ours = scene([object('a'), object('b'), object('mine'), object('c')]);
    expect(ids(merge(base, ours, theirs).scene)).toEqual(['c', 'a', 'new', 'b', 'mine']);
  });

  it('keeps the single root of a prefab, and refuses to merge different prefabs', () => {
    const prefab = (...objects: SavedObject[]) => scene(objects, { format: 'easel-prefab' });
    const base = prefab(object('root'), object('a', 'root'), object('b', 'root'));
    const ours = prefab(object('root'), object('b', 'root'));
    const theirs = prefab(object('root'), object('a', 'root'), object('b', 'a'));
    const result = merge(base, ours, theirs);
    expect(find(result.scene, 'b').parent).toBe('root');
    expect(mergeScenes(base, ours, prefab(object('other')))).toBeNull();
    expect(mergeScenes(base, ours, scene([object('root')]))).toBeNull();
  });
});

describe('prefab instances', () => {
  const instance = (fov: number, overrides: string[], x = 0, removed?: string[]) =>
    scene([
      object('i', null, {
        prefab: { id: 'p', object: 'p', overrides, ...(removed ? { removed } : {}) },
        components: [transform(x), { type: 'camera', fov }],
      }),
    ]);

  it('takes the side with the override over a copy of the prefab', () => {
    const ours = instance(70, []); // the prefab changed
    const theirs = instance(90, ['camera.fov']);
    const result = merge(instance(60, []), ours, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.scene).toEqual(theirs);
    expect(merge(instance(60, []), instance(70, []), instance(80, [])).scene).toEqual(ours);
  });

  it('asks when both override it, and about where the instance is', () => {
    const ours = instance(70, ['camera.fov'], 1);
    const theirs = instance(90, ['camera.fov'], 2);
    expect(asked(merge(instance(60, []), ours, theirs))).toEqual([
      ['i', 'transform', 'position'],
      ['i', 'camera', 'fov'],
    ]);
  });

  it('keeps the color in the Hierarchy that one side gave, which is no override', () => {
    const colored = (hierarchyColor?: string) => {
      const prefab = { id: 'p', object: 'p', overrides: [] };
      return scene([object('i', null, { prefab, ...(hierarchyColor ? { hierarchyColor } : {}) })]);
    };
    for (const [ours, theirs] of [
      [colored('red'), colored()],
      [colored(), colored('red')],
    ] as const) {
      const result = merge(colored(), ours, theirs);
      expect(result.conflicts).toEqual([]);
      expect(find(result.scene, 'i')['hierarchyColor']).toBe('red');
    }
    expect(asked(merge(colored(), colored('red'), colored('blue')))).toEqual([
      ['i', null, 'hierarchyColor'],
    ]);
  });

  it('combines the lists of overrides and removed objects', () => {
    const ours = instance(60, ['name'], 0, ['x']);
    const theirs = instance(60, ['tags'], 0, ['y']);
    const { prefab } = find(merge(instance(60, []), ours, theirs).scene, 'i');
    expect(prefab).toEqual({
      id: 'p',
      object: 'p',
      overrides: ['name', 'tags'],
      removed: ['x', 'y'],
    });
  });
});

it('puts what both sides added in the same place after each other', () => {
  const all = (...lists: string[][]) => [...new Set(lists.flat())];
  const order = (base: string[], ours: string[], theirs: string[]) =>
    mergeOrder(base, ours, theirs, all(ours, theirs));
  expect(order(['a'], ['a', 'x'], ['a', 'y'])).toEqual(['a', 'x', 'y']);
  expect(order(['a'], ['a'], ['y', 'a'])).toEqual(['y', 'a']);
  expect(order([], ['x'], ['y'])).toEqual(['x', 'y']);
  expect(mergeOrder(['a', 'b'], ['b', 'a'], ['a', 'b'], ['a', 'b', 'new'])).toEqual([
    'b',
    'a',
    'new',
  ]);
});
