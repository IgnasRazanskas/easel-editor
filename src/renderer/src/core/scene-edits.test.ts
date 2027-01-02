import { beforeEach, describe, expect, it } from 'vitest';
import type { LocalPackage } from '../../../shared/packages';
import type { ScriptAttribute } from '../../../shared/scripts';
import { LightComponent } from './components/light';
import type { PackageComponent } from './components/package';
import { ScriptComponent } from './components/script';
import { Editor } from './editor';
import type { GameObject } from './game-object';
import { packageWith } from './package-types.test-helpers';
import {
  cleanPath,
  createObjects,
  describeComponentType,
  editAsStep,
  outline,
  updateObjects,
} from './scene-edits';

let editor: Editor;

const attribute = (name: string, more: Partial<ScriptAttribute>): ScriptAttribute => ({
  name,
  type: 'number',
  array: false,
  default: 0,
  ...more,
});

beforeEach(() => {
  editor = new Editor();
  editor.library.setContents({
    scripts: [
      {
        name: 'follow',
        path: 'src/scripts/follow.mjs',
        attributes: [
          attribute('speed', { default: 5 }),
          attribute('target', { type: 'entity', default: null }),
          attribute('stops', { type: 'entity', array: true, default: [] }),
          attribute('mode', {
            type: 'string',
            default: 'near',
            options: [
              { label: 'Near', value: 'near' },
              { label: 'Far', value: 'far' },
            ],
          }),
        ],
      },
    ],
    assets: [],
    files: [{ path: 'public/crate.png', size: 1, modified: 1 }],
  });
});

const create = (objects: unknown, parent?: unknown) =>
  editAsStep(editor, 'Create', (notes) => createObjects(editor, objects, parent, notes));
const update = (objects: unknown) =>
  editAsStep(editor, 'Update', (notes) => updateObjects(editor, objects, notes));
const names = (objects: Iterable<GameObject>): string[] => [...objects].map((o) => o.name);

it('creates a hierarchy as one undo step', () => {
  const { result, notes } = create([
    {
      name: 'Player',
      tags: ['player'],
      position: [1, 2, 3],
      components: [{ type: 'mesh-renderer', mesh: 'builtin:capsule' }],
      children: [{ name: 'Lamp', components: [{ type: 'light', lightType: 'point', range: 4 }] }],
    },
    { name: 'Player' },
  ]);
  expect(notes).toEqual([]);
  expect(names(editor.scene.objects())).toEqual(['Player', 'Lamp', 'Player (1)']);
  expect(result[0]!.transform.position).toEqual([1, 2, 3]);
  expect(result[0]!.children[0]!.getComponent(LightComponent)!.getProperty('range')).toBe(4);
  expect(editor.selection).toEqual([]);
  editor.undo();
  expect(editor.scene.size).toBe(0);
  editor.redo();
  expect(editor.scene.size).toBe(3);
});

it('makes objects static, with what is in them', () => {
  const { result } = create([
    { name: 'Map', static: true, children: [{ name: 'Wall' }, { name: 'Door', static: false }] },
  ]);
  const [wall, door] = result[0]!.children;
  expect([wall!.isStatic, door!.isStatic]).toEqual([true, false]);
  update([{ id: door!.id, static: true }]);
  expect(door!.static).toBe(null);
  update([{ id: result[0]!.id, static: false }]);
  expect([wall!.isStatic, door!.isStatic]).toEqual([false, false]);
  expect(() => update([{ id: door!.id, static: 'yes' }])).toThrow('static must be true or false.');
});

it('connects objects that are created together', () => {
  const { result } = create([
    {
      name: 'Camera',
      components: [
        { type: 'script:follow', attributes: { target: 'hero', stops: ['hero', 'door'] } },
      ],
    },
    { name: 'Hero', key: 'hero' },
    { name: 'Door', key: 'door' },
  ]);
  const [camera, hero, door] = result;
  expect(camera!.getComponent(ScriptComponent)!.attributes).toEqual({
    speed: 5,
    target: hero!.id,
    stops: [hero!.id, door!.id],
    mode: 'near',
  });
});

it('makes instances of prefabs', () => {
  const crate = editor.createMesh('builtin:cube');
  editor.rename(crate, 'Crate');
  editor.prefabs.create(crate, 'prefabs');
  const { result } = create([
    { prefab: 'public/prefabs/Crate.prefab.json', name: 'Big Crate', scale: [2, 2, 2] },
  ]);
  expect(result[0]).toMatchObject({ name: 'Big Crate', prefabLink: crate.prefabLink! });
  expect(outline(editor, result)).toBe(
    `- Big Crate [${result[0]!.id}] mesh-renderer; prefab prefabs/Crate.prefab.json`,
  );
  expect(() => create([{ prefab: 'Crate' }])).toThrow('Prefabs: prefabs/Crate.prefab.json');
});

it('changes only what is given', () => {
  const { result } = create([
    { name: 'Sun', components: [{ type: 'light', intensity: 2, color: [1, 0, 0] }] },
  ]);
  const { id } = result[0]!;
  update([{ id, rotation: [45, 0, 0], components: [{ type: 'light', intensity: 3 }] }]);
  const light = result[0]!.getComponent(LightComponent)!;
  expect(light.allProperties()).toMatchObject({ intensity: 3, color: [1, 0, 0] });
  update([{ id, components: [{ type: 'script:follow', attributes: { speed: 1 } }] }]);
  update([{ id, components: [{ type: 'script:follow', attributes: { mode: 'far' } }] }]);
  expect(result[0]!.getComponent(ScriptComponent)!.attributes).toMatchObject({
    speed: 1,
    mode: 'far',
  });
  update([{ id, name: 'Moon', removeComponents: ['light'] }]);
  expect(result[0]!.hasComponent('light')).toBe(false);
  editor.undo();
  expect(result[0]).toMatchObject({ name: 'Sun' });
});

it('says what became of values that are not possible, and which files are missing', () => {
  const { notes } = create([
    {
      name: 'Lamp',
      components: [
        { type: 'light', shadowBias: 5, cookie: 'window.png' },
        { type: 'mesh-renderer', mesh: 'builtin:cube', materials: ['crate.png'] },
      ],
    },
  ]);
  expect(notes).toEqual([
    'Lamp: light.shadowBias became 1, because 5 is not possible.',
    'Lamp: light uses window.png, which is not in public/ (yet).',
  ]);
});

it.each([
  [{ components: [{ type: 'lamp' }] }, 'There is no component "lamp". Components: transform'],
  [{ components: [{ type: 'light', power: 1 }] }, 'light has no field power. Fields: '],
  [{ components: [{ type: 'script:jump' }] }, 'no script "jump". Scripts: follow'],
  [{ components: [{ type: 'script:follow', attributes: { sped: 1 } }] }, 'Attributes: speed'],
  [
    { components: [{ type: 'script:follow', attributes: { speed: 'fast' } }] },
    'script:follow.speed must be number, not "fast".',
  ],
  [
    { components: [{ type: 'script:follow', attributes: { mode: 'up' } }] },
    'must be one of "near", "far"',
  ],
  [
    { components: [{ type: 'script:follow', attributes: { target: 'nobody' } }] },
    'There is no object "nobody"',
  ],
  [{ position: [1, 2] }, 'position must be a list of 3 numbers.'],
  [{ colour: 'red' }, 'an object has no field colour.'],
])('takes everything back if something is wrong: %j', (wrong, message) => {
  editor.createEmpty();
  expect(() => create([{ name: 'Good' }, wrong])).toThrow(message);
  expect(names(editor.scene.objects())).toEqual(['GameObject']);
  editor.undo();
  expect(editor.scene.size).toBe(0);
});

it('puts new objects into the open prefab', () => {
  const crate = editor.createMesh('builtin:cube');
  const prefab = editor.prefabs.create(crate, '');
  editor.openPrefab(prefab);
  create([{ name: 'Lid' }]);
  const { root } = editor.focus!;
  expect(names(root.children)).toEqual(['Lid']);
  expect(() => update([{ id: root.id, name: 'Box' }])).toThrow('name of its file');
});

it('describes components, and shortens long scenes', () => {
  expect(describeComponentType(editor, 'light')).toMatchObject({ type: 'light', intensity: 1 });
  expect(describeComponentType(editor, 'script:follow')).toMatchObject({
    file: 'src/scripts/follow.mjs',
    attributes: { speed: 5 },
  });
  create(Array.from({ length: 5 }, () => ({})));
  const lines = outline(editor, editor.scene.roots, 3).split('\n');
  expect(lines).toHaveLength(4);
  expect(lines[3]).toContain('and 2 more');
});

it('takes paths from the project or from public', () => {
  expect(['public/a/b.json', '/a/b.json', 'a\\b.json'].map(cleanPath)).toEqual(
    Array(3).fill('a/b.json'),
  );
});

describe('components of packages', () => {
  const type = 'inventory:container';
  const inventory = packageWith('inventory', [
    {
      type,
      title: 'Container',
      description: 'Holds items.',
      property: 'container',
      fields: [
        { name: 'slots', type: 'number', default: 12 },
        { name: 'kind', type: 'string', options: ['box', 'bag'], default: 'box' },
        { name: 'owner', type: 'entity' },
      ],
    },
  ]);
  const use = (...packages: LocalPackage[]): void => {
    editor.library.setContents({ scripts: [], assets: [], packages });
  };

  beforeEach(() => use(inventory));

  it('are described, added and changed', () => {
    expect(describeComponentType(editor, type)).toEqual({
      type,
      title: 'Container',
      description: 'Holds items.',
      package: 'inventory',
      inScripts: 'entity.container',
      defaults: { enabled: true, slots: 12, kind: 'box', owner: null },
      declared: inventory.components![0]!.fields,
    });
    const { result, notes } = create([
      { name: 'Player', key: 'player' },
      { name: 'Chest', components: [{ type, slots: 3, owner: 'player' }] },
    ]);
    const [player, chest] = result;
    const saved = (): object => chest!.getComponentByType(type)!.toJSON();
    expect(notes).toEqual([]);
    expect(saved()).toEqual({ type, slots: 3, owner: player!.id });
    update([{ id: chest!.id, components: [{ type, kind: 'bag', enabled: false }] }]);
    expect(saved()).toEqual({ type, enabled: false, slots: 3, kind: 'bag', owner: player!.id });
    update([{ id: chest!.id, removeComponents: [type] }]);
    expect(chest!.hasComponent(type)).toBe(false);
  });

  it('refuse what does not fit, and say what would', () => {
    const chest = create([{ name: 'Chest', components: [{ type }] }]).result[0]!;
    const set = (values: object) => () =>
      update([{ id: chest.id, components: [{ type, ...values }] }]);
    expect(set({ slots: '3' })).toThrow('inventory:container.slots must be number, not "3".');
    expect(set({ kind: 'sack' })).toThrow('.kind must be one of "box", "bag", not "sack".');
    expect(set({ owner: 'nobody' })).toThrow('There is no object "nobody"');
    expect(set({ size: 1 })).toThrow('has no field size. Fields: slots, kind, owner, enabled');
    expect(set({ enabled: 'no' })).toThrow('"enabled" has to be true or false.');
    expect(chest.getComponentByType(type)!.toJSON()).toEqual({ type });
    expect(() => create([{ components: [{ type: 'inventory:key' }] }])).toThrow(
      'has no component "inventory:key"',
    );
  });

  it('stay as they are while the package is missing', () => {
    const chest = create([{ name: 'Chest', components: [{ type, slots: 3 }] }]).result[0]!;
    use({ ...inventory, off: true });
    expect(outline(editor, [chest])).toBe(`- Chest [${chest.id}] ${type} (placeholder)`);
    expect(() => update([{ id: chest.id, components: [{ type, slots: 4 }] }])).toThrow(
      'The package inventory, which adds this component, is turned off in the editor.',
    );
    expect(chest.getComponentByType(type)!.toJSON()).toEqual({ type, slots: 3 });

    // A value that is wrong in the file can be corrected.
    use(inventory);
    (chest.getComponentByType(type) as PackageComponent).replaceValues({ slots: 'many' });
    update([{ id: chest.id, components: [{ type, slots: 4 }] }]);
    expect(chest.getComponentByType(type)!.toJSON()).toEqual({ type, slots: 4 });
  });
});

describe('attributes that follow another component', () => {
  it('tell that Easel sets them, unless they are manual', () => {
    const attributes = [attribute('mass', { from: 'rigidbody.mass' })];
    const scripts = [{ name: 'item', path: 'src/scripts/item.mjs', attributes }];
    editor.library.setContents({ scripts, assets: [] });
    const script = { type: 'script:item', attributes: { mass: 3 } };
    const { result, notes } = create([{ name: 'Crate', components: [script] }]);
    expect(notes).toEqual([
      'Crate: Easel sets script:item.mass itself, from rigidbody.mass. To set it by hand, give the component "manual": ["mass"] as well.',
    ]);
    const { id } = result[0]!;
    expect(update([{ id, components: [{ ...script, manual: ['mass'] }] }]).notes).toEqual([]);
    expect(update([{ id, components: [script] }]).notes).toEqual([]);
    expect(() => update([{ id, components: [{ ...script, manual: 'mass' }] }])).toThrow(
      'script:item.manual must be a list of names of attributes',
    );
  });
});
