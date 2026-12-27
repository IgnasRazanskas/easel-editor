/**
 * The types of components that packages add. A package describes each of them in a JSON file in its
 * `components/` folder. That is data, not code, so scenes open and show it before anything runs.
 */

import { ownerOfType } from './own-packages';
import { EASEL_API, packageTitle, type LocalPackage } from './packages';
import { isRecord } from './records';
import {
  canBeEmpty,
  resolveItem,
  vectorLength,
  zeroValue,
  type AttributeOption,
  type Condition,
  type JsonObject,
  type JsonValue,
  type ScriptAttribute,
  type ScriptAttributeType,
} from './scripts';

/** A field of such a component. It can do what an attribute of a script can. */
export interface ComponentField extends ScriptAttribute {
  /** The names that it had before. They are read too, and saved as the one of now. */
  was?: string[];
}

export interface ComponentType {
  /** `<package>:<name>`, as in saved scenes. Only those of {@link OWN_PACKAGES} can lack the package. */
  type: string;
  title: string;
  /** Its group in **Add Component**. Left out for that of the package. */
  menu?: string;
  description?: string;
  /** What scripts find it by: `entity.<property>`. */
  property: string;
  fields: ComponentField[];
}

/** What is wrong with a value or a file, in words for the user. */
class Mistake extends Error {}

const PACKAGE_TYPE = /^([a-z][a-z0-9_-]{0,63}):[a-z][a-z0-9_-]{0,63}$/;

/** The package that a type of component comes from. Null for those of Easel and for scripts. */
export function packageOfType(type: string): string | null {
  const name = PACKAGE_TYPE.exec(type)?.[1] ?? ownerOfType(type);
  return name === 'script' ? null : name;
}

/** The types that a project can use in the editor, from the packages that work there. */
export function usableComponentTypes(packages: readonly LocalPackage[]): ComponentType[] {
  return packages.flatMap(({ linked, available, off, api = 1, components = [] }) =>
    linked && available && !off && api <= EASEL_API ? components : [],
  );
}

/**
 * Why the editor cannot use a type of component, in words for the user. Null if it can.
 * @param packages Those of the project.
 */
export function whyMissing(packages: readonly LocalPackage[], type: string): string | null {
  if (usableComponentTypes(packages).some((other) => other.type === type)) return null;
  const name = packageOfType(type) ?? type;
  const item = packages.find((other) => other.name === name);
  if (!item?.linked)
    return `The project does not have the package ${name}, which adds this component.`;
  const title = packageTitle(item);
  if (!item.available)
    return `The package ${title}, which adds this component, is not on this computer.`;
  if (item.off)
    return `The package ${title}, which adds this component, is turned off in the editor.`;
  if ((item.api ?? 1) > EASEL_API) {
    return `The package ${title}, which adds this component, needs a newer Easel.`;
  }
  return `The package ${title} has no component "${type}" in the version that is used, or its file has a mistake.`;
}

// --- Values ------------------------------------------------------------------------------------

/**
 * The values of a saved component, each under the name of now, and with those that were left out
 * because they have their default. What the type does not have comes after them, as it was: a newer
 * version of the package may know it. `enabled` is last, as in the components of Easel.
 * @throws If a value is of another kind than its field.
 */
export function readComponentValues(
  { fields }: ComponentType,
  data: Readonly<Record<string, unknown>>,
): JsonObject {
  const { enabled = true, ...rest } = data;
  const values: Record<string, unknown> = rest;
  delete values['type'];
  if (typeof enabled !== 'boolean') throw new Mistake('"enabled" has to be true or false.');
  return { ...readFields(fields, values, ''), enabled };
}

function readFields(
  fields: readonly ComponentField[],
  data: Readonly<Record<string, unknown>>,
  parent: string,
): JsonObject {
  const rest = { ...data };
  const values: JsonObject = {};
  for (const field of fields) {
    const names = [field.name, ...(field.was ?? [])];
    const name = names.find((other) => Object.hasOwn(data, other) && data[other] !== undefined);
    for (const other of names) delete rest[other];
    values[field.name] =
      name === undefined ? field.default : readValue(field, data[name], parent + name);
  }
  return { ...values, ...(rest as JsonObject) };
}

function readValue(field: ComponentField, value: unknown, place: string): JsonValue {
  if (!field.array) return readItem(field, value, place);
  if (!Array.isArray(value)) throw new Mistake(`"${place}" has to be a list.`);
  return value.map((item, i) => readItem(field, item, `${place}[${i}]`));
}

function readItem(field: ComponentField, value: unknown, place: string): JsonValue {
  const { type, schema } = field;
  if (type === 'json' && isRecord(value)) return readFields(schema ?? [], value, `${place}.`);
  // A curve that a script would set.
  if (type === 'curve' && value === null) return null;
  const item = resolveItem(field, value);
  if (item === undefined) throw new Mistake(`"${place}" has to be ${describeKind(type)}.`);
  return item;
}

function describeKind(type: ScriptAttributeType): string {
  const length = vectorLength(type);
  if (length !== undefined) return `a list of ${length} numbers`;
  switch (type) {
    case 'boolean':
      return 'true or false';
    case 'number':
      return 'a number';
    case 'string':
      return 'a text';
    case 'entity':
      return 'the id of an object, or null';
    case 'asset':
      return 'the path of a file, or null';
    case 'curve':
      return 'a curve such as { "type": 1, "keys": [0, 0, 1, 1] }';
    default:
      return 'an object';
  }
}

// --- Files -------------------------------------------------------------------------------------

/** Reads a condition such as `mode === "timed" && count > 1`. Undefined if it is not one. */
export type ConditionReader = (text: string) => Condition | undefined;

export interface ComponentTypes {
  types: ComponentType[];
  /** What is wrong with the files, in words for the author of the package. */
  problems: string[];
}

/**
 * Reads the types of components of a package. A file with a mistake is left out.
 * @param files Those in its `components/` folder, with paths inside the package.
 * @param readCondition Left out where nobody looks at the fields, as in a game.
 */
export function readComponentTypes(
  name: string,
  files: readonly { path: string; contents: string }[],
  readCondition?: ConditionReader,
): ComponentTypes {
  const types: ComponentType[] = [];
  const problems: string[] = [];
  for (const { path, contents } of files) {
    try {
      const type = readComponentType(name, parse(contents), readCondition);
      for (const key of ['type', 'property'] as const) {
        if (types.some((other) => other[key] === type[key])) {
          throw new Mistake(`Another file has the ${key} "${type[key]}" too.`);
        }
      }
      types.push(type);
    } catch (error) {
      problems.push(`${path}: ${(error as Error).message}`);
    }
  }
  return { types, problems };
}

function parse(contents: string): unknown {
  try {
    return JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    throw new Mistake('This is not valid JSON.');
  }
}

function readComponentType(
  packageName: string,
  data: unknown,
  readCondition?: ConditionReader,
): ComponentType {
  if (!isRecord(data)) throw new Mistake('This has to be an object.');
  checkKeys(data, ['type', 'title', 'menu', 'description', 'property', 'fields'], '');
  const { type, property, fields = [] } = data;
  if (typeof type !== 'string' || packageOfType(type) !== packageName) {
    throw new Mistake(
      `"type" has to be "${packageName}:" and a name in lowercase letters, digits, hyphens or underscores.`,
    );
  }
  if (typeof property !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(property)) {
    throw new Mistake(
      '"property" has to be a name for entity.<property>, in letters and digits, such as "container".',
    );
  }
  const texts = readTexts(data, ['title', 'menu', 'description'], '');
  if (texts.title === undefined) throw new Mistake('"title" is missing.');
  return {
    ...{ type, title: texts.title, ...texts, property },
    fields: readFieldList(fields, 'fields', ['type', 'enabled'], readCondition),
  };
}

const FIELD_TYPES: ReadonlySet<ScriptAttributeType> = new Set([
  ...(['boolean', 'number', 'string', 'vec2', 'vec3', 'vec4', 'rgb', 'rgba'] as const),
  ...(['entity', 'asset', 'curve', 'json'] as const),
]);

function isFieldType(type: unknown): type is ScriptAttributeType {
  return FIELD_TYPES.has(type as ScriptAttributeType);
}

/** A choice of the user for something that a package does, such as a step of a build. */
export interface OptionField extends ComponentField {
  type: 'boolean' | 'number' | 'string';
  default: boolean | number | string;
}

const OPTION_KEYS = [
  ...['name', 'type', 'title', 'description', 'default', 'options'],
  ...['placeholder', 'min', 'max', 'step'],
];

/**
 * Reads choices that the code of a package offers, which are written like the fields of a component.
 * @throws A message for the author of the package.
 */
export function readOptionFields(data: unknown): OptionField[] {
  return readFieldList(data, 'options', []).map((field, i) => {
    const where = `options[${i}].`;
    checkKeys((data as Record<string, unknown>[])[i]!, OPTION_KEYS, where);
    if (!['boolean', 'number', 'string'].includes(field.type)) {
      throw new Mistake(`"${where}type" has to be boolean, number or string.`);
    }
    // One of the choices, as the user could not get back to anything else.
    const choices = field.options?.map(({ value }) => value);
    if (choices && !choices.includes(field.default as string | number)) field.default = choices[0]!;
    return field as OptionField;
  });
}

/** The values of such choices, with the default for each one that does not fit anymore. */
export function readOptionValues(
  fields: readonly OptionField[],
  saved: Readonly<Record<string, unknown>>,
): Record<string, boolean | number | string> {
  return Object.fromEntries(
    fields.map((field) => {
      const value = saved[field.name];
      const fits =
        typeof value === field.type &&
        (!field.options || field.options.some((option) => option.value === value));
      return [field.name, fits ? (value as OptionField['default']) : field.default];
    }),
  );
}

const TEXT_KEYS = ['title', 'description', 'header', 'placeholder', 'assetType'] as const;
const NUMBER_KEYS = ['min', 'max', 'step'] as const;
const FLAG_KEYS = ['space', 'required'] as const;
const CONDITION_KEYS = ['visibleIf', 'enabledIf'] as const;
const FIELD_KEYS = [
  ...['name', 'type', 'array', 'default', 'options', 'schema', 'was'],
  ...[...TEXT_KEYS, ...NUMBER_KEYS, ...FLAG_KEYS, ...CONDITION_KEYS],
];

/** @param taken Names that a field cannot have. */
function readFieldList(
  data: unknown,
  place: string,
  taken: readonly string[],
  readCondition?: ConditionReader,
): ComponentField[] {
  if (!Array.isArray(data)) throw new Mistake(`"${place}" has to be a list.`);
  const names = new Set(taken);
  return data.map((item: unknown, i) => {
    if (!isRecord(item)) throw new Mistake(`"${place}[${i}]" has to be an object.`);
    const where = `${place}[${i}].`;
    const field = readField(item, where, readCondition);
    for (const name of [field.name, ...(field.was ?? [])]) {
      if (!/^[a-zA-Z]\w*$/.test(name)) {
        throw new Mistake(
          `"${where}name": start with a letter and use letters, digits and underscores, not "${name}".`,
        );
      }
      if (names.has(name)) {
        throw new Mistake(
          taken.includes(name)
            ? `"${where}name": every component has "${name}" already.`
            : `"${where}name": another field has or had the name "${name}".`,
        );
      }
      names.add(name);
    }
    return field;
  });
}

function readField(
  data: Record<string, unknown>,
  where: string,
  readCondition?: ConditionReader,
): ComponentField {
  checkKeys(data, FIELD_KEYS, where);
  const { name, type, array = false, was } = data;
  if (typeof name !== 'string') throw new Mistake(`"${where}name" has to be a text.`);
  if (!isFieldType(type)) {
    throw new Mistake(`"${where}type" has to be one of ${[...FIELD_TYPES].join(', ')}.`);
  }
  if (typeof array !== 'boolean') throw new Mistake(`"${where}array" has to be true or false.`);
  const field: ComponentField = {
    name,
    type,
    array,
    default: null,
    ...readTexts(data, TEXT_KEYS, where),
  };
  for (const key of NUMBER_KEYS) {
    const value = data[key];
    if (value === undefined) continue;
    if (typeof value !== 'number') throw new Mistake(`"${where}${key}" has to be a number.`);
    field[key] = value;
  }
  for (const key of FLAG_KEYS) {
    const value = data[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') throw new Mistake(`"${where}${key}" has to be true or false.`);
    if (value) field[key] = true;
  }
  if (was !== undefined) {
    if (!Array.isArray(was) || !was.every((old) => typeof old === 'string')) {
      throw new Mistake(`"${where}was" has to be a list of names.`);
    }
    if (was.length > 0) field.was = was;
  }
  if (data['options'] !== undefined) field.options = readOptions(field, data['options'], where);
  if (type === 'json') {
    if (data['schema'] === undefined) {
      throw new Mistake(`"${where}schema" has to list the fields of the group.`);
    }
    field.schema = readFieldList(data['schema'], `${where}schema`, [], readCondition);
  } else if (data['schema'] !== undefined) {
    throw new Mistake(`"${where}schema" is only for the type json.`);
  }
  for (const key of CONDITION_KEYS) {
    const text = data[key];
    if (text === undefined) continue;
    const condition = typeof text === 'string' ? readCondition?.(text) : undefined;
    if (condition) field[key] = condition;
    else if (readCondition || typeof text !== 'string') {
      throw new Mistake(`"${where}${key}" has to be a condition such as "count > 1".`);
    }
    // Then nobody can tell whether it is needed, like for the attributes of scripts in a scene.
    else delete field.required;
  }
  // Numbers and the like always have a value.
  if (field.required && !canBeEmpty(field)) {
    throw new Mistake(`"${where}required" is for texts, objects, files and lists.`);
  }
  field.default =
    data['default'] === undefined
      ? emptyValue(field)
      : readValue(field, data['default'], `${where}default`);
  if (type === 'entity' && [field.default].flat().some((id) => id !== null)) {
    throw new Mistake(`"${where}default" cannot name an object, as each scene has its own.`);
  }
  return field;
}

function emptyValue(field: ComponentField): JsonValue {
  if (field.array) return [];
  return field.type === 'curve' ? { type: 1, keys: [0, 0, 1, 1] } : zeroValue(field);
}

/** Choices are values, or objects with a value and what to call it. */
function readOptions(field: ComponentField, data: unknown, where: string): AttributeOption[] {
  const place = `${where}options`;
  if (field.type !== 'string' && field.type !== 'number') {
    throw new Mistake(`"${place}" is only for texts and numbers.`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new Mistake(`"${place}" has to be a list of choices.`);
  }
  return data.map((item: unknown, i) => {
    const { value, label = String(value) } = isRecord(item) ? item : { value: item };
    if (typeof value !== field.type) {
      throw new Mistake(`"${place}[${i}]" has to be ${describeKind(field.type)}.`);
    }
    if (typeof label !== 'string') throw new Mistake(`"${place}[${i}].label" has to be a text.`);
    return { label, value: value as string | number };
  });
}

function readTexts<K extends string>(
  data: Record<string, unknown>,
  keys: readonly K[],
  where: string,
): Partial<Record<K, string>> {
  const texts: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value = data[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Mistake(`"${where}${key}" has to be a text.`);
    }
    texts[key] = value.trim();
  }
  return texts;
}

/** A name that is written wrongly would do nothing, which is hard to find. */
function checkKeys(data: Record<string, unknown>, known: readonly string[], where: string): void {
  const unknown = Object.keys(data).find((key) => !known.includes(key));
  if (unknown === undefined) return;
  throw new Mistake(`"${where}${unknown}" is not known. Possible are ${known.join(', ')}.`);
}
