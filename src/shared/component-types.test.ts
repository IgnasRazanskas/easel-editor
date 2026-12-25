import { describe, expect, it } from 'vitest';
import {
  packageOfType,
  readComponentTypes,
  readComponentValues,
  usableComponentTypes,
  type ComponentType,
} from './component-types';

const container = {
  type: 'inventory:container',
  title: 'Container',
  menu: 'Inventory',
  description: 'Holds items that players can take.',
  property: 'container',
  fields: [
    { name: 'slots', type: 'number', default: 12, min: 1, max: 100, step: 1 },
    { name: 'items', type: 'string', array: true, default: [], was: ['loot'] },
    { name: 'kind', type: 'string', options: ['chest', { label: 'A bag', value: 'bag' }] },
    { name: 'owner', type: 'entity' },
    { name: 'tint', type: 'rgba' },
    {
      name: 'lock',
      type: 'json',
      schema: [
        { name: 'key', type: 'string' },
        { name: 'level', type: 'number', default: 3 },
      ],
    },
  ],
};

const read = (data: unknown, name = 'inventory'): ReturnType<typeof readComponentTypes> =>
  readComponentTypes(name, [{ path: 'components/a.json', contents: JSON.stringify(data) }]);
const typeOf = (data: unknown): ComponentType => {
  const { types, problems } = read(data);
  expect(problems).toEqual([]);
  return types[0]!;
};
/** What is wrong with the type if one of its fields is this. */
const problemOf = (field: object): string =>
  read({ ...container, fields: [field] }).problems.join('\n');

describe('files of component types', () => {
  it('reads one with its fields and their defaults', () => {
    const { fields, ...type } = typeOf(container);
    expect(type).toEqual({
      type: 'inventory:container',
      title: 'Container',
      menu: 'Inventory',
      description: 'Holds items that players can take.',
      property: 'container',
    });
    expect(Object.fromEntries(fields.map((field) => [field.name, field.default]))).toEqual({
      slots: 12,
      items: [],
      kind: 'chest',
      owner: null,
      tint: [1, 1, 1, 1],
      lock: { key: '', level: 3 },
    });
    expect(fields[0]).toMatchObject({ type: 'number', array: false, min: 1, max: 100, step: 1 });
    expect(fields[1]).toMatchObject({ array: true, was: ['loot'] });
    expect(fields[2]?.options).toEqual([
      { label: 'chest', value: 'chest' },
      { label: 'A bag', value: 'bag' },
    ]);
  });

  it('says what is wrong with a file, and reads the others', () => {
    const { types, problems } = readComponentTypes('inventory', [
      { path: 'components/a.json', contents: '{' },
      { path: 'components/b.json', contents: JSON.stringify(container) },
      { path: 'components/c.json', contents: JSON.stringify(container) },
    ]);
    expect(types).toHaveLength(1);
    expect(problems).toEqual([
      'components/a.json: This is not valid JSON.',
      'components/c.json: Another file has the type "inventory:container" too.',
    ]);
    const start = 'components/a.json: ';
    expect(read(container, 'chests').problems[0]).toContain(`${start}"type" has to be "chests:"`);
    expect(read({ ...container, title: undefined }).problems).toEqual([
      `${start}"title" is missing.`,
    ]);
    expect(read({ ...container, property: 'my container' }).problems[0]).toContain('"property"');
    expect(read({ ...container, icon: 'box' }).problems[0]).toContain('"icon" is not known');
  });

  it('says what is wrong with a field', () => {
    expect(problemOf({ name: 'a', type: 'integer' })).toContain(
      '"fields[0].type" has to be one of boolean, number',
    );
    expect(problemOf({ name: 'a', type: 'number', default: '5' })).toContain(
      '"fields[0].default" has to be a number.',
    );
    expect(problemOf({ name: 'a', type: 'number', defualt: 5 })).toContain(
      '"fields[0].defualt" is not known',
    );
    expect(problemOf({ name: 'enabled', type: 'boolean' })).toContain('has "enabled" already');
    expect(problemOf({ name: '__proto__', type: 'number' })).toContain('start with a letter');
    expect(problemOf({ name: 'a', type: 'number', was: ['a'] })).toContain('has or had the name');
    expect(problemOf({ name: 'a', type: 'json' })).toContain('"fields[0].schema"');
    expect(problemOf({ name: 'a', type: 'json', schema: [{ name: 'b' }] })).toContain(
      '"fields[0].schema[0].type"',
    );
    expect(problemOf({ name: 'a', type: 'number', required: true })).toContain('is for texts');
    expect(problemOf({ name: 'a', type: 'entity', default: 'x1' })).toContain('each scene');
  });

  it('reads conditions where someone looks at them', () => {
    const file = {
      path: 'components/a.json',
      contents: JSON.stringify({
        ...container,
        fields: [{ name: 'a', type: 'number', visibleIf: 'b' }],
      }),
    };
    const known = readComponentTypes('inventory', [file], (name) => ({ op: 'attribute', name }));
    expect(known.types[0]?.fields[0]?.visibleIf).toEqual({ op: 'attribute', name: 'b' });
    expect(readComponentTypes('inventory', [file], () => undefined).problems[0]).toContain(
      '"fields[0].visibleIf" has to be a condition',
    );
    // The game does not show fields.
    expect(readComponentTypes('inventory', [file]).problems).toEqual([]);
  });
});

describe('values of components', () => {
  it('fills in defaults, reads earlier names and keeps what is unknown', () => {
    const type = typeOf(container);
    const saved = { type: type.type, future: { a: 1 }, loot: ['key'], lock: { key: 'red', x: 1 } };
    expect(readComponentValues(type, saved)).toEqual({
      enabled: true,
      slots: 12,
      items: ['key'],
      kind: 'chest',
      owner: null,
      tint: [1, 1, 1, 1],
      lock: { key: 'red', level: 3, x: 1 },
      future: { a: 1 },
    });
    // As the components of Easel are saved.
    expect(Object.keys(readComponentValues(type, saved)).at(-1)).toBe('enabled');
    // The newer name counts.
    expect(readComponentValues(type, { items: ['a'], loot: ['b'] })).toMatchObject({
      items: ['a'],
    });
    expect(readComponentValues(type, { items: ['a'], loot: ['b'] })).not.toHaveProperty('loot');
  });

  it('says which value is of another kind', () => {
    const type = typeOf(container);
    const problemOf = (values: Record<string, unknown>) => (): unknown =>
      readComponentValues(type, values);
    expect(problemOf({ slots: '12' })).toThrow('"slots" has to be a number.');
    expect(problemOf({ loot: ['a', 2] })).toThrow('"loot[1]" has to be a text.');
    expect(problemOf({ lock: { level: true } })).toThrow('"lock.level" has to be a number.');
    expect(problemOf({ enabled: 1 })).toThrow('"enabled" has to be true or false.');
    expect(problemOf({ tint: [1, 1] })).toThrow('"tint" has to be a list of 4 numbers.');
  });
});

it('knows the package of a type', () => {
  expect(packageOfType('inventory:container')).toBe('inventory');
  expect(['camera', 'script:rotate', 'Inventory:a', 'a:b.c', 'a:'].map(packageOfType)).toEqual(
    Array(5).fill(null),
  );
});

it('uses the types of packages that work in the editor', () => {
  const item = { name: 'inventory', folder: '', linked: true, available: true, api: 2 };
  const components = [typeOf(container)];
  expect(usableComponentTypes([{ ...item, components }])).toEqual(components);
  const others = [{ linked: false }, { available: false }, { api: 99 }, { off: true as const }];
  for (const other of others) {
    expect(usableComponentTypes([{ ...item, components, ...other }])).toEqual([]);
  }
});
