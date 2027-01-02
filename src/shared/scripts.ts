/**
 * What the editor knows about the scripts of a project. The main process reads them from the
 * project's source files; the editor UI shows them as components.
 *
 * Attribute values are stored the way PlayCanvas stores them, so the engine can convert them
 * itself at runtime: vectors and colors as number arrays, entities as their id. Assets are
 * stored as a path below the project's `public` folder.
 */

import { readCurve } from './curves';

export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;

export interface JsonObject {
  [key: string]: JsonValue;
}

/** PlayCanvas attribute types. */
export type ScriptAttributeType =
  | 'boolean'
  | 'number'
  | 'string'
  | 'vec2'
  | 'vec3'
  | 'vec4'
  | 'rgb'
  | 'rgba'
  | 'entity'
  | 'asset'
  | 'curve'
  | 'json';

export type BinaryOperator = '&&' | '||' | '===' | '!==' | '<' | '<=' | '>' | '>=';

/** When to show or enable an attribute, e.g. `@visibleif {enabled && count > 1}`. */
export type Condition =
  | { op: 'value'; value: JsonValue }
  | { op: 'attribute'; name: string }
  | { op: '!'; of: Condition }
  | { op: BinaryOperator; left: Condition; right: Condition };

export interface AttributeOption {
  label: string;
  value: string | number | boolean;
}

/**
 * What `@from` can take the value of an attribute from, and the type that it has to have. Sizes are in
 * metres, with the scale of the object, along its own axes.
 */
export const ATTRIBUTE_SOURCES = {
  'collider.size': 'vec3',
  'collider.middle': 'vec3',
  'rigidbody.mass': 'number',
} as const satisfies Record<string, ScriptAttributeType>;

export type AttributeSource = keyof typeof ATTRIBUTE_SOURCES;

export function isAttributeSource(text: string): text is AttributeSource {
  return Object.hasOwn(ATTRIBUTE_SOURCES, text);
}

export interface ScriptAttribute {
  name: string;
  type: ScriptAttributeType;
  /** True for a list of values of `type`. */
  array: boolean;
  default: JsonValue;
  title?: string;
  description?: string;
  /** Bold heading above the field in the Inspector. */
  header?: string;
  /** An empty line above the field, and above its header. */
  space?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  /** PlayCanvas asset type an `asset` attribute accepts, e.g. `texture`. */
  assetType?: string;
  /** Keep a CurveSet distinct from a single Curve even without a readable initial value. */
  curveSet?: boolean;
  /** It has to be set: an empty value is an error. Only for types that can be empty. */
  required?: boolean;
  /** Fixed choices, for enums. */
  options?: AttributeOption[];
  /** Fields of a `json` attribute. */
  schema?: ScriptAttribute[];
  visibleIf?: Condition;
  enabledIf?: Condition;
  /** The editor sets it from another component of the object, unless the user turns that off. */
  from?: AttributeSource;
}

export interface ScriptInfo {
  /** Name the script is registered under, e.g. `playerController`. */
  name: string;
  /** Source file relative to the project, with forward slashes. */
  path: string;
  attributes: ScriptAttribute[];
}

/**
 * Replaces texts in attribute values, also inside lists and groups. The ids of objects and the
 * paths of assets are unique, so any text that is one refers to that object or asset, and the
 * types of the attributes do not have to be known.
 * @param map Gets every text in the values; returns what it does not know as it is.
 */
export function mapTexts<T>(value: T, map: (text: string) => string | null): T {
  const visit = (v: unknown): unknown => {
    if (typeof v === 'string') return map(v);
    if (Array.isArray(v)) return v.map(visit);
    if (typeof v !== 'object' || v === null) return v;
    return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, visit(item)]));
  };
  return visit(value) as T;
}

/** The fields with references, for components whose other texts are something else. */
const REFERENCE_FIELDS: Partial<Record<string, readonly string[]>> = {
  sprite: ['asset'],
  element: ['image', 'font'],
  'layout-group': [],
  'scroll-view': ['viewport', 'content'],
};

/** UI labels, translation keys and names of frames can look like paths or short object ids. */
export function mapComponentReferences(
  type: unknown,
  props: Record<string, unknown>,
  map: (text: string) => string | null,
): Record<string, unknown> {
  const fields = typeof type === 'string' ? REFERENCE_FIELDS[type] : undefined;
  if (!fields) return mapTexts(props, map);
  const result = { ...props };
  for (const key of fields) {
    const value = props[key];
    if (typeof value === 'string') result[key] = map(value);
  }
  return result;
}

/** The parts of an attribute that decide which values it can hold. */
type AttributeShape = Pick<ScriptAttribute, 'type' | 'options' | 'schema'>;

const VECTOR_LENGTHS: Partial<Record<ScriptAttributeType, number>> = {
  vec2: 2,
  vec3: 3,
  vec4: 4,
  rgb: 3,
  rgba: 4,
};

/** Number of components of a vector or color type, or undefined for other types. */
export function vectorLength(type: ScriptAttributeType): number | undefined {
  return VECTOR_LENGTHS[type];
}

/** The value an attribute has when the script does not set one. */
export function zeroValue(attribute: AttributeShape): JsonValue {
  const [firstOption] = attribute.options ?? [];
  if (firstOption) return firstOption.value;
  switch (attribute.type) {
    case 'boolean':
      return false;
    case 'number':
      return 0;
    case 'string':
      return '';
    case 'vec2':
      return [0, 0];
    case 'vec3':
      return [0, 0, 0];
    case 'vec4':
      return [0, 0, 0, 0];
    case 'rgb':
      return [1, 1, 1];
    case 'rgba':
      return [1, 1, 1, 1];
    case 'json':
      return Object.fromEntries((attribute.schema ?? []).map((a) => [a.name, a.default]));
    case 'entity':
    case 'asset':
    case 'curve':
      return null;
  }
}

/**
 * Fits a stored or declared value to an attribute. Values that do not match (the script changed
 * the attribute's type, say) fall back to the default, so callers always get a usable value.
 */
export function resolveAttributeValue(attribute: ScriptAttribute, value: unknown): JsonValue {
  if (value === undefined) return attribute.default;
  if (!attribute.array) return resolveItem(attribute, value) ?? attribute.default;
  if (!Array.isArray(value)) return attribute.default;
  return value.map((item) => resolveItem(attribute, item) ?? zeroValue(attribute));
}

/** Resolves one value, ignoring `array`. Undefined if it does not fit the type. */
export function resolveItem(attribute: AttributeShape, value: unknown): JsonValue | undefined {
  const length = vectorLength(attribute.type);
  if (length !== undefined) {
    if (!Array.isArray(value) || !value.every((n) => typeof n === 'number')) return undefined;
    // A color may be written with or without alpha.
    if (attribute.type === 'rgba' && value.length === 3) return [...value, 1];
    if (attribute.type === 'rgb' && value.length === 4) return value.slice(0, 3);
    return value.length === length ? value : undefined;
  }
  switch (attribute.type) {
    case 'boolean':
    case 'number':
    case 'string':
      return typeof value === attribute.type ? (value as JsonValue) : undefined;
    case 'entity':
    case 'asset':
      return value === null || typeof value === 'string' ? value : undefined;
    case 'curve':
      return readCurve(value);
    case 'json': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
      const fields = value as Record<string, unknown>;
      const resolved: JsonObject = {};
      for (const field of attribute.schema ?? []) {
        resolved[field.name] = resolveAttributeValue(field, fields[field.name]);
      }
      return resolved;
    }
    default:
      return value as JsonValue;
  }
}

/**
 * Whether values of this kind can be left empty, so that requiring one means something: lists,
 * objects, files and texts without fixed choices.
 */
export function canBeEmpty({
  type,
  array,
  options,
}: Pick<ScriptAttribute, 'type' | 'array' | 'options'>): boolean {
  return array || (!options && (type === 'entity' || type === 'asset' || type === 'string'));
}

/** Evaluates a condition against the values of the attributes next to it. */
export function isConditionMet(condition: Condition, values: Record<string, unknown>): boolean {
  return Boolean(evaluate(condition, values));
}

function evaluate(condition: Condition, values: Record<string, unknown>): unknown {
  switch (condition.op) {
    case 'value':
      return condition.value;
    case 'attribute':
      return values[condition.name];
    case '!':
      return !evaluate(condition.of, values);
    case '&&':
      return evaluate(condition.left, values) && evaluate(condition.right, values);
    case '||':
      return evaluate(condition.left, values) || evaluate(condition.right, values);
  }
  const left = evaluate(condition.left, values);
  const right = evaluate(condition.right, values);
  switch (condition.op) {
    case '===':
      return left === right;
    case '!==':
      return left !== right;
    case '<':
      return Number(left) < Number(right);
    case '<=':
      return Number(left) <= Number(right);
    case '>':
      return Number(left) > Number(right);
    case '>=':
      return Number(left) >= Number(right);
  }
}
