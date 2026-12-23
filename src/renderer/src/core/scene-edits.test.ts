import { beforeEach, expect, it } from 'vitest';
import type { ScriptAttribute } from '../../../shared/scripts';
import { LightComponent } from './components/light';
import { ScriptComponent } from './components/script';
import { Editor } from './editor';
import type { GameObject } from './game-object';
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
