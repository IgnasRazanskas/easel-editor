import { expect, it } from 'vitest';
import { readComponentTypes, type ComponentType } from '../../shared/component-types';
import { describeComponentChanges } from './component-changes';
import { TestRepository, useTestComputer, write } from './packages.test-helpers';

const type = 'inventory:container';
const container = (fields: object[], more: object = {}): object => ({
  ...{ type, title: 'Container', property: 'container', fields },
  ...more,
});
function typesOf(...definitions: object[]): ComponentType[] {
  const files = definitions.map((definition, i) => ({
    path: `components/${i}.json`,
    contents: JSON.stringify(definition),
  }));
  const { types, problems } = readComponentTypes('inventory', files);
  expect(problems).toEqual([]);
  return types;
}
const changes = (before: object[], after: object[]): string[] =>
  describeComponentChanges(typesOf(container(before)), typesOf(container(after)));

const slots = { name: 'slots', type: 'number', default: 12 };

it('says nothing about what changes nothing for a scene', () => {
  const lock = (...schema: object[]): object => ({ name: 'lock', type: 'json', schema });
  const code = { name: 'code', type: 'string' };
  const before = typesOf(container([slots, lock(code)]));
  const after = typesOf(
    container([
      { ...slots, name: 'places', was: ['slots'], title: 'Places', min: 1 },
      lock(code, { name: 'isOpen', type: 'boolean' }),
      { name: 'new', type: 'string' },
    ]),
    { type: 'inventory:key', title: 'Key', property: 'key' },
  );
  expect(describeComponentChanges(before, before)).toEqual([]);
  expect(describeComponentChanges(before, after)).toEqual([]);
});

it.each([
  [[{ ...slots, default: 20 }], 'Slots is 20 instead of 12 where it was left at its default.'],
  [[], 'Slots is gone. Values of it are kept, but do nothing.'],
  [[{ name: 'slots', type: 'string' }], 'Slots is of the type string instead of number.'],
  [[{ name: 'slots', type: 'number', array: true }], 'Slots is of the type list of number'],
])('tells of other fields: %j', (after, text) => {
  const [change, ...others] = changes([slots], after);
  expect(change).toContain(`Container ▸ ${text}`);
  expect(others).toEqual([]);
});

it('tells of fields in a group, other names for scripts and types that are gone', () => {
  const lock = (field: object): object => ({ name: 'lock', type: 'json', schema: [field] });
  const strength = { name: 'strength', type: 'number', default: 1 };
  expect(changes([lock(strength)], [lock({ ...strength, default: 5 })])).toEqual([
    'Container ▸ Lock ▸ Strength is 5 instead of 1 where it was left at its default.',
  ]);
  const before = typesOf(container([slots]));
  expect(
    describeComponentChanges(before, typesOf(container([slots], { property: 'chest' }))),
  ).toEqual(['Container: scripts find it as entity.chest instead of entity.container.']);
  expect(describeComponentChanges(before, [])).toEqual([
    'Container is gone. Objects keep what they have of it, but it does nothing.',
  ]);
});

const computer = useTestComputer();

it('is asked about before a project gets another version', async () => {
  const repository = new TestRepository(computer(), 'inventory');
  const release = (version: string, fields: object[]): void => {
    write(repository.folder, { 'components/container.json': JSON.stringify(container(fields)) });
    repository.release(version, { displayName: 'Inventory', easel: { api: 2 } });
  };
  release('1.0.0', [slots]);
  write(computer().game, { 'src/easel/api.json': '{ "api": 2 }' });
  await computer().change({ action: 'add-url', url: repository.url, name: '' });
  const use = (version: string) => computer().change({ action: 'use', name: 'inventory', version });
  await computer().change({ action: 'add', name: 'inventory', version: 'v1.0.0' });
  release('1.1.0', [slots, { name: 'owner', type: 'entity' }]);
  release('2.0.0', [{ ...slots, default: 20 }]);
  await computer().change({ action: 'check', names: ['inventory'] });
  await use('v1.1.0');
  expect(computer().questions).toEqual([]);

  computer().answer = 1; // cancel
  expect(await use('v2.0.0')).toBeNull();
  expect(computer().links()['inventory']!.version).toBe('v1.1.0');
  const [question] = computer().questions;
  expect([question!.message, ...question!.buttons]).toEqual([
    'Use Inventory 2.0.0?',
    'Use',
    'Cancel',
  ]);
  expect(question!.detail).toBe(
    'It changes components that your scenes and prefabs may have:\n' +
      '• Container ▸ Slots is 20 instead of 12 where it was left at its default.\n' +
      '• Container ▸ Owner is gone. Values of it are kept, but do nothing.',
  );
  computer().answer = 0;
  await use('v2.0.0');
  expect(computer().links()['inventory']!.version).toBe('v2.0.0');
});
