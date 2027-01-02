/**
 * Edits of the open scene, or of the open prefab, from plain JSON. They are for who cannot see the
 * editor, such as Claude: everything is checked, and errors say what would have been possible.
 */

import {
  LOOK_COLOR_NAMES,
  parseLookColor,
  parseSceneIcon,
  SCENE_ICONS,
} from '../../../shared/object-looks';
import { packageOfType, whyMissing, type ComponentType } from '../../../shared/component-types';
import { isRecord } from '../../../shared/records';
import {
  mapComponentReferences,
  mapTexts,
  resolveAttributeValue,
  resolveItem,
  type ScriptAttribute,
} from '../../../shared/scripts';
import { findPackageType, listPackageTypes, PackageComponent } from './components/package';
import { getComponentDefinition, listComponentDefinitions } from './components/registry';
import { ScriptComponent, scriptNameFromType, scriptType } from './components/script';
import type { Editor } from './editor';
import { GameObject } from './game-object';
import { isVec3 } from './math';
import { uniqueName } from './naming';
import type { Prefab } from './prefabs/prefab';
import { cloneValue, valuesEqual } from './values';

type Json = Record<string, unknown>;

/** What an edit made, and what the one who asked for it should know about it. */
export interface EditResult<T> {
  result: T;
  notes: string[];
}

const OBJECT_FIELDS = [
  'name',
  'enabled',
  'tags',
  'static',
  'sceneIcon',
  'hierarchyColor',
  'position',
  'rotation',
  'scale',
  'components',
];
const NEW_OBJECT_FIELDS = [...OBJECT_FIELDS, 'key', 'prefab', 'children'];
const CHANGE_FIELDS = [...OBJECT_FIELDS, 'id', 'removeComponents'];

/** Files that components load, as they are written in their values. */
const ASSET =
  /^[^\s:?*][^:?*]*\.(?:png|jpe?g|webp|avif|hdr|dds|ktx2?|basis|glb|gltf|ttf|woff2?|mp3|ogg|wav|m4a|ply|sog|json)$/i;

/** Runs edits as one undo step, or as a part of the open one. If one fails, all are taken back. */
export function editAsStep<T>(
  editor: Editor,
  label: string,
  action: (notes: string[]) => T,
): EditResult<T> {
  const notes: string[] = [];
  return { result: editor.history.attempt(label, () => action(notes)), notes };
}

/** An object of the scene that is shown, by its id. */
export function requireObject(editor: Editor, id: unknown): GameObject {
  const object = typeof id === 'string' ? editor.scene.findById(id) : undefined;
  if (object) return object;
  const where = editor.focus ? 'open prefab' : 'open scene';
  throw new Error(`There is no object ${JSON.stringify(id)} in the ${where}.`);
}

export function requirePrefab(editor: Editor, path: unknown): Prefab {
  const wanted = cleanPath(path);
  const { all } = editor.library.prefabs;
  const prefab = all.find((p) => p.path === wanted);
  if (prefab) return prefab;
  const known = all.map((p) => p.path).join(', ') || 'none';
  throw new Error(`There is no prefab ${JSON.stringify(path)}. Prefabs: ${known}`);
}

/** The path of a file below `public`, also if it was given relative to the project. */
export function cleanPath(path: unknown): string {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('A path is missing.');
  return path
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\/|^\.\//, '')
    .replace(/^public\//, '');
}

/**
 * Adds objects with their components and children.
 * @param parent The id of the object to put them in. Undefined for the top.
 * @returns The new objects at the top of what was added.
 */
export function createObjects(
  editor: Editor,
  objects: unknown,
  parent: unknown,
  notes: string[],
): GameObject[] {
  const list = readList(objects, 'objects');
  if (list.length === 0) throw new Error('objects is empty.');
  const top = parent === undefined || parent === null ? null : requireObject(editor, parent);
  const keys = new Map<string, string>();
  const added: { object: GameObject; data: Json }[] = [];

  const add = (data: Json, into: GameObject | null): GameObject => {
    checkFields(data, NEW_OBJECT_FIELDS, 'an object');
    let object: GameObject;
    if (data.prefab === undefined) {
      const name = readName(data.name ?? 'GameObject');
      object = editor.addNew(new GameObject(name), into, undefined, false);
    } else {
      const prefab = requirePrefab(editor, data.prefab);
      object = editor.prefabs.instantiate(prefab, { parent: into, select: false });
      if (data.name !== undefined) {
        const siblings = object.parent ? object.parent.children : editor.scene.roots;
        const taken = siblings.filter((o) => o !== object).map((o) => o.name);
        object.setName(uniqueName(readName(data.name), taken));
      }
    }
    if (data.key !== undefined) {
      if (typeof data.key !== 'string' || data.key === '') throw new Error('key must be a text.');
      if (keys.has(data.key)) throw new Error(`The key "${data.key}" is used twice.`);
      keys.set(data.key, object.id);
    }
    added.push({ object, data });
    if (data.children !== undefined) {
      for (const child of readList(data.children, 'children')) add(child, object);
    }
    return object;
  };
  const roots = list.map((data) => add(data, top));

  // Only now, because components can refer to every one of the objects.
  for (const { object, data } of added) {
    applyFields(object, data);
    if (data.components === undefined) continue;
    for (const component of readList(data.components, 'components')) {
      setComponent(editor, object, withIds(component, keys), notes);
    }
  }
  return roots;
}

/** Changes objects. Only the fields that are given change. */
export function updateObjects(editor: Editor, changes: unknown, notes: string[]): GameObject[] {
  return readList(changes, 'objects').map((data) => {
    checkFields(data, CHANGE_FIELDS, 'a change of an object');
    const object = requireObject(editor, data.id);
    if (data.name !== undefined && data.name !== object.name) {
      if (editor.isPrefabRoot(object)) {
        throw new Error('The root of a prefab has the name of its file. Rename the file instead.');
      }
      object.setName(readName(data.name));
    }
    applyFields(object, data);
    if (data.removeComponents !== undefined) {
      for (const type of readTexts(data.removeComponents, 'removeComponents')) {
        const component = object.getComponentByType(type);
        if (!component) throw new Error(`${object.name} has no component ${type}.`);
        object.removeComponent(component);
      }
    }
    if (data.components !== undefined) {
      for (const component of readList(data.components, 'components')) {
        setComponent(editor, object, component, notes);
      }
    }
    return object;
  });
}

/** Gives an object a component with these values, or changes the one it has. */
export function setComponent(
  editor: Editor,
  object: GameObject,
  data: Json,
  notes: string[],
): void {
  const { type, ...values } = data;
  if (typeof type !== 'string') throw new Error('A component needs a type.');
  const definition = getComponentDefinition(type);
  if (!definition) {
    const known = [...listComponentDefinitions(), ...listPackageTypes()].map((d) => d.type);
    throw new Error(
      `There is no component "${type}". Components: ${known.join(', ')}, script:<name>`,
    );
  }
  const packaged = packageOfType(type) === null ? null : requirePackageType(editor, type);
  const existing = object.getComponentByType(type);
  const script = scriptNameFromType(type);
  const initial = script === null ? definition.create() : createScript(editor, script);
  checkFields(values, initial.propertyNames, type);
  for (const field of packaged?.fields ?? []) {
    const value = values[field.name];
    if (value !== undefined) checkValue(editor, `${type}.${field.name}`, field, value);
  }
  const before = (existing ?? initial).allProperties();
  const wanted =
    script !== null && values.attributes !== undefined
      ? { ...values, attributes: readAttributes(editor, script, values.attributes, before) }
      : values;

  const next = definition.fromJSON({ ...before, ...cloneValue(wanted), type });
  if (next instanceof PackageComponent && next.problem !== null) {
    throw new Error(`${object.name}: ${type} cannot have these values. ${next.problem}`);
  }
  const result = next.allProperties();
  for (const [field, value] of Object.entries(wanted)) {
    if (value === undefined || includesValue(result[field], value)) continue;
    notes.push(
      `${object.name}: ${type}.${field} became ${JSON.stringify(result[field])}, because ${JSON.stringify(value)} is not possible.`,
    );
  }
  if (next instanceof ScriptComponent && isRecord(values.attributes)) {
    const manual = next.getProperty('manual');
    for (const { name, from } of editor.library.findScript(next.scriptName)?.attributes ?? []) {
      if (!from || manual.includes(name) || !Object.hasOwn(values.attributes, name)) continue;
      notes.push(
        `${object.name}: Easel sets ${type}.${name} itself, from ${from}. To set it by hand, give the component "manual": ["${name}"] as well.`,
      );
    }
  }
  noteMissingFiles(editor, object, type, wanted, notes);
  if (existing instanceof PackageComponent) existing.replaceValues(result);
  else if (existing) existing.applyValues(result);
  else object.addComponent(next);
}

/** A type of component that a package adds, which the editor has to know to change one. */
function requirePackageType(editor: Editor, type: string): ComponentType {
  const known = findPackageType(type);
  if (known) return known;
  const types = listPackageTypes().map((other) => other.type);
  throw new Error(
    `${whyMissing(editor.library.packages, type)} Components of packages: ${types.join(', ') || 'none'}`,
  );
}

function createScript(editor: Editor, name: string): ScriptComponent {
  const { library } = editor;
  if (library.findScript(name)) return library.createScript(name);
  const known = library.scripts.map((s) => s.name).join(', ') || 'none';
  throw new Error(
    `The project has no script "${name}". Scripts: ${known}. A new one goes in src/scripts/.`,
  );
}

/** The attributes of a script with new values, which have to fit what the script declares. */
function readAttributes(editor: Editor, script: string, values: unknown, before: Json): Json {
  if (!isRecord(values)) throw new Error(`script:${script}.attributes must be an object.`);
  const declared = editor.library.findScript(script)?.attributes ?? [];
  const next: Json = { ...(isRecord(before.attributes) ? before.attributes : {}) };
  for (const [name, value] of Object.entries(values)) {
    const attribute = declared.find((a) => a.name === name);
    if (!attribute) {
      const known = declared.map((a) => a.name).join(', ') || 'none';
      throw new Error(`script:${script} has no attribute "${name}". Attributes: ${known}`);
    }
    checkValue(editor, `script:${script}.${name}`, attribute, value);
    next[name] = resolveAttributeValue(attribute, value);
  }
  return next;
}

/** @throws If a value does not fit what a script or a package declares. */
function checkValue(
  editor: Editor,
  place: string,
  attribute: ScriptAttribute,
  value: unknown,
): void {
  if (!fits(attribute, value)) {
    const list = attribute.array ? 'a list of ' : '';
    const choices = attribute.options?.map((o) => JSON.stringify(o.value)).join(', ');
    throw new Error(
      `${place} must be ${list}${choices ? `one of ${choices}` : attribute.type}, not ${JSON.stringify(value)}.`,
    );
  }
  if (attribute.type === 'entity') {
    const prefabs = new Set<unknown>(editor.library.prefabs.all.map((prefab) => prefab.path));
    for (const id of [value].flat()) {
      if (id !== null && !prefabs.has(id)) requireObject(editor, id);
    }
  }
}

function fits(attribute: ScriptAttribute, value: unknown): boolean {
  if (attribute.array) {
    return Array.isArray(value) && value.every((v) => fits({ ...attribute, array: false }, v));
  }
  if (attribute.options) return attribute.options.some((option) => option.value === value);
  return resolveItem(attribute, value) !== undefined;
}

/** True if the value has everything of what was wanted. It can have more, such as defaults. */
function includesValue(value: unknown, wanted: unknown): boolean {
  if (isRecord(wanted) && isRecord(value)) {
    return Object.entries(wanted).every(([key, item]) => includesValue(value[key], item));
  }
  if (Array.isArray(wanted) && Array.isArray(value)) {
    return wanted.length === value.length && wanted.every((v, i) => includesValue(value[i], v));
  }
  return valuesEqual(value, wanted);
}

function noteMissingFiles(
  editor: Editor,
  object: GameObject,
  type: string,
  values: Json,
  notes: string[],
): void {
  const files = new Set(editor.library.files.map((file) => file.path));
  // Labels of UI can look like files. Those that are kept here are references.
  mapComponentReferences(type, values, (text) => {
    if (ASSET.test(text) && !files.has(text)) {
      notes.push(`${object.name}: ${type} uses ${text}, which is not in public/ (yet).`);
    }
    return text;
  });
}

/** Name, components and children are up to who calls this. */
function applyFields(object: GameObject, data: Json): void {
  const { enabled, tags, sceneIcon, hierarchyColor, position, rotation, scale } = data;
  if (enabled !== undefined) {
    if (typeof enabled !== 'boolean') throw new Error('enabled must be true or false.');
    object.setEnabled(enabled);
  }
  if (tags !== undefined) object.setTags(readTexts(tags, 'tags'));
  if (data.static !== undefined) {
    if (typeof data.static !== 'boolean') throw new Error('static must be true or false.');
    object.makeStatic(data.static);
  }
  if (sceneIcon !== undefined) {
    const icon = parseSceneIcon(sceneIcon);
    if (!icon && sceneIcon !== null) {
      throw new Error(
        `sceneIcon must be null or { "icon", "color" }. Icons: ${SCENE_ICONS.join(', ')}. Colors: ${LOOK_COLOR_NAMES.join(', ')}`,
      );
    }
    object.setSceneIcon(icon);
  }
  if (hierarchyColor !== undefined) {
    const color = parseLookColor(hierarchyColor);
    if (!color && hierarchyColor !== null) {
      throw new Error(`hierarchyColor must be null or one of: ${LOOK_COLOR_NAMES.join(', ')}`);
    }
    object.setHierarchyColor(color);
  }
  for (const [name, value] of Object.entries({ position, rotation, scale })) {
    if (value === undefined) continue;
    if (!isVec3(value)) throw new Error(`${name} must be a list of 3 numbers.`);
    object.transform.set({ [name]: value });
  }
}

/** A component with the ids of objects in the place of their keys. */
function withIds(component: Json, keys: ReadonlyMap<string, string>): Json {
  if (keys.size === 0) return component;
  const { type, ...values } = component;
  const toId = (text: string): string => keys.get(text) ?? text;
  // The names of attributes and the like are keys of objects, which stay as they are.
  const mapped =
    typeof type === 'string' ? mapComponentReferences(type, values, toId) : mapTexts(values, toId);
  return { type, ...mapped };
}

function checkFields(data: Json, known: readonly string[], what: string): void {
  const unknown = Object.keys(data).filter((field) => !known.includes(field));
  if (unknown.length === 0) return;
  throw new Error(`${what} has no field ${unknown.join(', ')}. Fields: ${known.join(', ')}`);
}

function readList(value: unknown, what: string): Json[] {
  if (Array.isArray(value) && value.every(isRecord)) return value;
  throw new Error(`${what} must be a list of objects.`);
}

function readTexts(value: unknown, what: string): string[] {
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value;
  throw new Error(`${what} must be a list of texts.`);
}

function readName(value: unknown): string {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  throw new Error('name must be a text that is not empty.');
}

// --- Describing --------------------------------------------------------------------------------

/** Enough for most scenes, and little enough to read. */
const MAX_LINES = 400;

/** The hierarchy as indented lines, with what each object is made of. */
export function outline(
  editor: Editor,
  roots: readonly GameObject[],
  maxLines = MAX_LINES,
): string {
  const lines: string[] = [];
  let left = 0;
  const visit = (object: GameObject, depth: number): void => {
    if (lines.length >= maxLines) left += 1;
    else lines.push(`${'  '.repeat(depth)}- ${summarize(editor, object)}`);
    for (const child of object.children) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  if (left > 0) lines.push(`… and ${left} more objects. Ask for a part with "object".`);
  return lines.join('\n');
}

/** An object in one line: name, id, components and what else is special about it. */
export function summarize(editor: Editor, object: GameObject): string {
  const types = object.components.slice(1).map((c) => {
    if (c instanceof PackageComponent && c.problem !== null) return `${c.type} (placeholder)`;
    return c.enabled ? c.type : `${c.type} (off)`;
  });
  const isInstance =
    object.prefabLink !== null && object.parent?.prefabLink?.prefab !== object.prefabLink.prefab;
  const prefab = isInstance ? editor.prefabs.prefabOf(object) : undefined;
  const details = [
    ...(types.length > 0 ? [types.join(', ')] : []),
    ...(prefab ? [`prefab ${prefab.path}`] : []),
    ...(object.tags.length > 0 ? [`tags ${object.tags.join(', ')}`] : []),
    ...(object.static === null ? [] : [object.static ? 'static' : 'not static']),
    ...(object.enabled ? [] : ['switched off']),
  ];
  return `${object.name} [${object.id}]${details.length > 0 ? ` ${details.join('; ')}` : ''}`;
}

/**
 * The fields of a type of component with their defaults, and what the attributes of scripts and the
 * fields of packages are.
 */
export function describeComponentType(editor: Editor, type: string): object {
  const name = scriptNameFromType(type);
  if (packageOfType(type) !== null) {
    const { title, description, property, fields } = requirePackageType(editor, type);
    const defaults: Json = new PackageComponent(type).allProperties();
    delete defaults.type;
    return {
      type,
      ...{ title, description, package: packageOfType(type), inScripts: `entity.${property}` },
      defaults,
      declared: fields,
    };
  }
  if (name === null) {
    const definition = getComponentDefinition(type);
    if (!definition) throw new Error(`There is no component "${type}".`);
    return { ...definition.create().allProperties(), type };
  }
  const component = createScript(editor, name);
  const info = editor.library.findScript(name)!;
  return {
    type: scriptType(name),
    file: info.path,
    enabled: true,
    attributes: component.attributes,
    declared: info.attributes,
  };
}
