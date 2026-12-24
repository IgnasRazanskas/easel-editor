import { beforeEach, describe, expect, it } from 'vitest';
import { readComponentTypes } from '../../../shared/component-types';
import type { LocalPackage } from '../../../shared/packages';
import type { ProjectFile } from '../../../shared/project';
import type { PackageComponent } from './components/package';
import { getComponentDefinition } from './components/registry';
import { Editor } from './editor';
import type { GameObject } from './game-object';
import { packageDocuments } from './prefabs/package-files';
import type { GameObjectData, SceneData } from './serialization';

const TYPE = 'inventory:container';

const DEFINITION = {
  type: TYPE,
  title: 'Container',
  property: 'container',
  fields: [
    { name: 'slots', type: 'number', default: 12 },
    { name: 'items', type: 'string', array: true, was: ['loot'] },
    { name: 'owner', type: 'entity' },
  ],
};

/** The package as the project has it. */
function inventory(definition: object = DEFINITION): LocalPackage {
  const file = { path: 'components/container.json', contents: JSON.stringify(definition) };
  const { types, problems } = readComponentTypes('inventory', [file]);
  expect(problems).toEqual([]);
  const place = { folder: '/inventory', linked: true, available: true };
  return { name: 'inventory', ...place, api: 2, components: types };
}

const present = [inventory()];
/** Each way in which a package can be gone. */
const gone: [string, LocalPackage[]][] = [
  ['not linked', []],
  ['missing on this computer', [{ ...inventory(), folder: null, available: false }]],
  ['turned off', [{ ...inventory(), off: true }]],
  ['too new', [{ ...inventory(), api: 99 }]],
];

const transform = { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
const object = (
  id: string,
  components: object[],
  more: Partial<GameObjectData> = {},
): GameObjectData => ({
  id,
  name: id,
  parent: null,
  ...more,
  components: [transform, ...components] as GameObjectData['components'],
});
const scene = (...objects: GameObjectData[]): string =>
  toFile({ format: 'easel-scene', version: 1, name: 'Main', settings: SETTINGS, objects });
const prefab = (path: string, ...objects: GameObjectData[]): ProjectFile => ({
  path: `${path}.prefab.json`,
  contents: toFile({ format: 'easel-prefab', version: 1, objects }),
});
const toFile = (data: object): string => `${JSON.stringify(data, null, 2)}\n`;
/** What every scene has, as the editor writes it. */
const SETTINGS = (JSON.parse(new Editor().serialize()) as SceneData).settings;

let editor: Editor;
let written: Map<string, string>;

beforeEach(() => {
  editor = createEditor();
});

function createEditor(): Editor {
  const created = new Editor();
  written = new Map();
  created.library.prefabs.events.on('edited', (prefabs) => {
    for (const item of prefabs) {
      const { path, contents } = created.library.prefabFile(item);
      written.set(path, contents);
    }
  });
  return created;
}

/** Does what opening a project, or a change of its packages, does. */
function show(packages: LocalPackage[], prefabs: ProjectFile[] = []): void {
  editor.library.setContents({ scripts: [], assets: [], packages });
  expect(editor.prefabs.load(prefabs)).toEqual([]);
}

function open(contents: string, packages: LocalPackage[], prefabs: ProjectFile[] = []): void {
  show(packages, prefabs);
  editor.openScene(contents, 'Main.scene.json');
}

const find = (id: string): GameObject => editor.scene.findById(id)!;
const containerOf = (target: GameObject): PackageComponent =>
  target.getComponentByType(TYPE) as PackageComponent;
/** What a file has for the component of an object. */
const savedIn = (contents: string, id: string): object | undefined =>
  (JSON.parse(contents) as SceneData).objects
    .find((o) => o.id === id)
    ?.components.find((c) => c.type === TYPE);
const linkIn = (contents: string, id: string): object | undefined =>
  (JSON.parse(contents) as SceneData).objects.find((o) => o.id === id)?.prefab;

describe('a component of a package', () => {
  it('has defaults, is saved without them, and can be undone', () => {
    open(scene(object('chest', [])), present);
    const chest = find('chest');
    editor.addComponent(chest, getComponentDefinition(TYPE)!.create());
    const container = containerOf(chest);
    expect(container.problem).toBeNull();
    expect(container.allProperties()).toEqual({
      type: TYPE,
      enabled: true,
      slots: 12,
      items: [],
      owner: null,
    });
    expect(savedIn(editor.serialize(), 'chest')).toEqual({ type: TYPE });

    editor.history.transact('Change', () => container.setProperty('slots', 20));
    editor.history.transact('Change', () => container.setProperty('items', ['key']));
    editor.history.transact('Change', () => container.setProperty('enabled', false));
    expect(container.enabled).toBe(false);
    const saved = { type: TYPE, enabled: false, slots: 20, items: ['key'] };
    expect(JSON.stringify(savedIn(editor.serialize(), 'chest'))).toBe(JSON.stringify(saved));

    editor.undo();
    editor.undo();
    expect(savedIn(editor.serialize(), 'chest')).toEqual({ type: TYPE, slots: 20 });
    editor.undo();
    editor.undo();
    expect(chest.hasComponent(TYPE)).toBe(false);
    for (let i = 0; i < 4; i += 1) editor.redo();
    expect(savedIn(editor.serialize(), 'chest')).toEqual(saved);
  });

  it('ignores what the type does not have, but keeps what a file has', () => {
    const data = { type: TYPE, slots: 5, future: { a: [1] } };
    open(scene(object('chest', [data])), present);
    const container = containerOf(find('chest'));
    container.applyValues({ slots: 6, nothing: 1 });
    expect(savedIn(editor.serialize(), 'chest')).toEqual({ ...data, slots: 6 });
  });

  it('follows references to objects that are copied along', () => {
    const chest = object('chest', [{ type: TYPE, owner: 'player' }]);
    open(scene(object('player', []), chest), present);
    editor.setSelection([find('player'), find('chest')]);
    editor.copySelection();
    const [player, copy] = editor.pasteSelection();
    expect(containerOf(copy!).getProperty('owner')).toBe(player!.id);
  });

  it('reads the earlier name of a field and saves the one of now', () => {
    open(scene(object('chest', [{ type: TYPE, loot: ['key'] }])), present);
    expect(containerOf(find('chest')).getProperty('items')).toEqual(['key']);
    expect(savedIn(editor.serialize(), 'chest')).toEqual({ type: TYPE, items: ['key'] });
  });
});

describe('a placeholder', () => {
  // Out of order, with an earlier name, a default that is written out and a value of any kind.
  const data = {
    type: TYPE,
    owner: 'player',
    loot: ['key', 'sword'],
    slots: 12,
    enabled: true,
    old: { deep: [1, null, { x: 'é' }] },
  };

  it.each(gone)('keeps the data of a scene if the package is %s', (_, packages) => {
    const file = scene(object('player', []), object('chest', [data, { type: 'camera' }]));
    open(file, packages);
    const container = containerOf(find('chest'));
    expect(container.problem).toBe('Needs the package inventory');
    expect(container.canBeDisabled).toBe(false);
    expect(container.allProperties()).toEqual(data);
    // The camera has values that are always written.
    const withCamera = editor.serialize();
    expect(JSON.stringify(savedIn(withCamera, 'chest'))).toBe(JSON.stringify(data));

    const plain = scene(object('player', []), object('chest', [data]));
    open(plain, packages);
    expect(editor.serialize()).toBe(plain);
  });

  it('lets its object be moved, copied, deleted and undone', () => {
    const file = scene(object('player', []), object('chest', [data]));
    open(file, []);
    const chest = find('chest');
    editor.reparent([chest], find('player'));
    expect(savedIn(editor.serialize(), 'chest')).toEqual(data);
    editor.undo();
    editor.setSelection([chest]);
    editor.duplicateSelection();
    const copy = editor.selection[0]!;
    expect(containerOf(copy).toJSON()).toEqual(data);
    editor.undo();
    editor.setSelection([chest]);
    editor.deleteSelection();
    editor.undo();
    editor.removeComponent(chest, containerOf(chest));
    expect(savedIn(editor.serialize(), 'chest')).toBeUndefined();
    editor.undo();
    expect(editor.serialize()).toBe(file);
  });

  it('is what a value of another kind makes of only that component', () => {
    const bad = { type: TYPE, slots: 'many', items: ['a'] };
    const good = { type: TYPE, slots: 3 };
    const file = scene(object('bad', [bad]), object('good', [good]));
    open(file, present);
    expect(containerOf(find('bad')).problem).toBe('"slots" has to be a number.');
    expect(containerOf(find('good')).problem).toBeNull();
    expect(editor.serialize()).toBe(file);
  });

  it('comes and goes with the package while the scene is open', () => {
    const file = scene(object('chest', [{ type: TYPE, slots: 3 }]));
    open(file, present);
    const container = containerOf(find('chest'));
    editor.history.transact('Change', () => container.setProperty('slots', 4));
    show([]);
    expect(container.problem).not.toBeNull();
    editor.undo();
    expect(editor.serialize()).toBe(file);
    editor.redo();
    show(present);
    expect(container.allProperties()).toMatchObject({ slots: 4, items: [] });
    editor.undo();
    expect(editor.serialize()).toBe(file);
  });

  it('is only for types of packages', () => {
    show([]);
    expect(() => editor.openScene(scene(object('a', [{ type: 'magic' }])), null)).toThrow(
      'unknown component type "magic"',
    );
  });
});

describe('prefabs', () => {
  const chestPrefab = (values: object, path = 'Chest'): ProjectFile =>
    prefab(path, object('chest', [{ type: TYPE, ...values }], { name: 'Chest' }));
  const instance = (values: object, overrides?: string[], id = 'placed'): GameObjectData =>
    object(id, [{ type: TYPE, ...values }], {
      name: 'Chest',
      prefab: { id: 'chest', object: 'chest', ...(overrides ? { overrides } : {}) },
    });

  it('has overrides of single fields, which can be reverted and applied', () => {
    open(scene(), present, [chestPrefab({ slots: 5 })]);
    const source = editor.library.prefabs.find('chest')!;
    const a = editor.prefabs.instantiate(source);
    const b = editor.prefabs.instantiate(source);
    containerOf(a).setProperty('items', ['key']);
    containerOf(a).setProperty('slots', 12);
    expect([...editor.prefabs.overriddenKeys(a)].sort()).toEqual([
      `${TYPE}.items`,
      `${TYPE}.slots`,
    ]);
    const slots = editor.prefabs
      .overridesOf(a)
      .filter((o) => o.kind === 'property' && o.property === 'slots');
    editor.prefabs.revert(a, slots);
    expect(containerOf(a).toJSON()).toEqual({ type: TYPE, slots: 5, items: ['key'] });
    editor.prefabs.apply(a);
    expect(containerOf(b).toJSON()).toEqual({ type: TYPE, slots: 5, items: ['key'] });
    expect(savedIn(written.get('Chest.prefab.json')!, 'chest')).toEqual({
      type: TYPE,
      slots: 5,
      items: ['key'],
    });
    editor.undo();
    expect(containerOf(b).toJSON()).toEqual({ type: TYPE, slots: 5 });
  });

  it.each(gone)('keeps prefabs and instances if the package is %s', (_, packages) => {
    // The prefab was changed since the scene was saved. So the first instance is not up to date,
    // and nobody can tell what the second changed, other than from its file.
    const files = [chestPrefab({ slots: 40, loot: ['new'] })];
    const file = scene(
      instance({ slots: 5 }, []),
      instance({ slots: 7 }, [`${TYPE}.slots`], 'changed'),
      // With a default that differs from the prefab.
      instance({}, [`${TYPE}.slots`, `${TYPE}.loot`], 'defaults'),
    );
    open(file, packages, files);
    expect(editor.serialize()).toBe(file);
    expect(written.size).toBe(0);

    // Something else changes, and is saved with it.
    editor.rename(find('changed'), 'Other');
    find('placed').transform.setPosition([1, 2, 3]);
    const saved = editor.serialize();
    for (const id of ['placed', 'changed', 'defaults']) {
      expect(JSON.stringify(savedIn(saved, id))).toBe(JSON.stringify(savedIn(file, id)));
      expect(linkIn(saved, id)).toEqual(linkIn(file, id));
    }

    // With the package, each follows the prefab, apart from what it changed.
    open(saved, present, files);
    const values = (id: string): object => containerOf(find(id)).allProperties();
    expect(values('placed')).toMatchObject({ slots: 40, items: ['new'] });
    expect(values('changed')).toMatchObject({ slots: 7, items: ['new'] });
    expect(values('defaults')).toMatchObject({ slots: 12, items: [] });
    expect(linkIn(editor.serialize(), 'defaults')).toMatchObject({
      overrides: [`${TYPE}.slots`, `${TYPE}.items`],
    });
  });

  it('follows the prefab as soon as the package is there', () => {
    const files = [chestPrefab({ slots: 40 })];
    const file = scene(instance({ slots: 5 }, []), instance({ slots: 7 }, [`${TYPE}.slots`], 'b'));
    open(file, [], files);
    // Nothing of this can be compared, so nothing is offered to apply or revert.
    expect(editor.prefabs.overridesOf(find('b'))).toEqual([]);
    show(present, files);
    expect(containerOf(find('placed')).getProperty('slots')).toBe(40);
    expect(containerOf(find('b')).getProperty('slots')).toBe(7);
    expect([...editor.prefabs.overriddenKeys(find('b'))]).toEqual([`${TYPE}.slots`]);
    editor.undo();
    expect(editor.serialize()).toBe(file);
  });

  it('keeps what copies and unpacked instances of a placeholder have', () => {
    const files = [
      chestPrefab({ slots: 40 }),
      prefab(
        'Variant',
        object('variant', [{ type: TYPE, slots: 60 }], {
          prefab: { id: 'chest', object: 'chest', overrides: [`${TYPE}.slots`] },
        }),
      ),
    ];
    const file = scene(
      instance({ slots: 7 }, [`${TYPE}.slots`]),
      object('v', [{ type: TYPE, slots: 60 }], {
        prefab: { id: 'variant', object: 'variant', overrides: [] },
      }),
    );
    open(file, [], files);
    editor.setSelection([find('placed')]);
    editor.duplicateSelection();
    const copy = editor.selection[0]!;
    editor.prefabs.unpack(find('v'));
    const saved = editor.serialize();
    expect(savedIn(saved, copy.id)).toEqual({ type: TYPE, slots: 7 });
    expect(linkIn(saved, copy.id)).toMatchObject({ overrides: [`${TYPE}.slots`] });
    // It is an instance of the base now, which has another value.
    expect(linkIn(saved, 'v')).toMatchObject({ id: 'chest', overrides: [`${TYPE}.slots`] });
    open(saved, present, files);
    expect(containerOf(find('v')).getProperty('slots')).toBe(60);
  });

  it('can be made of a placeholder', () => {
    const data = { type: TYPE, loot: ['key'], slots: 12 };
    open(scene(object('chest', [data], { name: 'Chest' })), []);
    editor.prefabs.create(find('chest'), '');
    const contents = written.get('Chest.prefab.json')!;
    const [root] = (JSON.parse(contents) as SceneData).objects;
    expect(root?.components[1]).toEqual(data);
    expect(linkIn(editor.serialize(), 'chest')).toMatchObject({ overrides: [] });
    const placed = editor.prefabs.instantiate(editor.library.prefabs.all[0]!);
    expect(containerOf(placed).toJSON()).toEqual(data);
  });

  it('keeps a prefab that is changed in prefab mode', () => {
    const inner = instance({ slots: 5 }, [`${TYPE}.slots`], 'inner');
    const room = prefab('Room', object('room', [{ type: TYPE, loot: ['a'] }], { name: 'Room' }), {
      ...inner,
      parent: 'room',
    });
    const files = [chestPrefab({ slots: 40, loot: ['b'] }), room];
    open(scene(), [], files);
    editor.openPrefab(editor.library.prefabs.find('room')!);
    editor.createEmpty().setName('New');
    editor.prefabs.saveOpen();
    const { objects } = JSON.parse(written.get('Room.prefab.json')!) as SceneData;
    const before = JSON.parse(room.contents) as SceneData;
    expect(objects.slice(0, 2)).toEqual(before.objects);
    expect(objects[2]?.name).toBe('New');
    expect(written.has('Chest.prefab.json')).toBe(false);
  });

  it('is brought up to date for the game by the same rules', () => {
    const path = '__packages/inventory/assets/Chest';
    const files = [
      chestPrefab({ slots: 40, items: ['b'] }, path),
      { path: 'Main.scene.json', contents: scene(instance({ slots: 5, loot: ['a'] }, [])) },
      {
        path: 'Other.scene.json',
        contents: scene(instance({ slots: 5, loot: ['a'] }, [`${TYPE}.loot`])),
      },
    ];
    const known = packageDocuments(files, inventory().components);
    expect(savedIn(known.get('Main.scene.json')!, 'placed')).toEqual({
      type: TYPE,
      slots: 40,
      items: ['b'],
    });
    expect(savedIn(known.get('Other.scene.json')!, 'placed')).toEqual({
      type: TYPE,
      slots: 40,
      items: ['a'],
    });
    expect(packageDocuments(files).size).toBe(0);
  });
});
