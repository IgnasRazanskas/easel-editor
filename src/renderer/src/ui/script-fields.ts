import { readCurve, type CurveData } from '../../../shared/curves';
import {
  isConditionMet,
  resolveAttributeValue,
  resolveItem,
  vectorLength,
  zeroValue,
  type AttributeSource,
  type JsonObject,
  type JsonValue,
  type ScriptAttribute,
} from '../../../shared/scripts';
import type { ComponentType } from '../../../shared/component-types';
import { hasSource } from '../core/attribute-sources';
import type { Component } from '../core/component';
import type { PackageComponent } from '../core/components/package';
import type { ScriptComponent } from '../core/components/script';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import { attributeProperty } from '../core/prefabs/overrides';
import { isMissing } from '../core/required-attributes';
import { assetField } from './asset-field';
import { curveField } from './curve-field';
import { h } from './dom';
import {
  checkboxField,
  colorField,
  fieldGroup,
  groupField,
  numberField,
  selectField,
  textField,
  vectorField,
  withProperties,
  type Field,
} from './fields';
import { icon } from './icons';
import { objectField } from './object-field';

/** Where a value is stored: an attribute, an element of a list or a field of a JSON attribute. */
interface Slot<T> {
  get: (target: T) => JsonValue;
  set: (target: T, value: JsonValue) => void;
}

/**
 * Attributes next to each other: those of a script, the fields of a component of a package, or
 * those of a JSON attribute.
 */
interface SlotGroup<T> {
  get: (target: T) => Readonly<Record<string, unknown>>;
  set: (target: T, name: string, value: JsonValue) => void;
}

interface Context<T> {
  editor: Editor;
  /** The same script, or component of a package, on every selected object. */
  targets: readonly T[];
}

/** Inspector fields for the attributes a script declares. */
export function scriptFields(
  editor: Editor,
  attributes: readonly ScriptAttribute[],
  targets: readonly ScriptComponent[],
): Field[] {
  const fields = attributeFields({ editor, targets }, attributes, {
    get: (script) => script.attributes,
    set: (script, name, value) => script.setAttribute(name, value),
  });
  const properties = attributes.map((a) => attributeProperty(a.name));
  const linked = fields.map((field, i) => withSource(editor, field, attributes[i]!, targets));
  return withProperties(linked, properties);
}

const SOURCE_NAMES: Record<AttributeSource, string> = {
  'collider.size': 'the size of the Collider',
  'collider.middle': 'the middle of the Collider',
  'rigidbody.mass': 'the mass of the Rigidbody',
};

/** Locks a field that follows another component, and adds the button that turns that on and off. */
function withSource(
  { history, isGame }: Editor,
  field: Field,
  { name, title, from }: ScriptAttribute,
  scripts: readonly ScriptComponent[],
): Field {
  // In a running game only the scripts change it.
  if (!from || isGame) return field;
  const label = title ?? labelFromName(name);
  const [caption, content] = [...field.element.children] as [HTMLElement, HTMLElement];
  const button = h('button', {
    class: 'icon-button source-link',
    attrs: { type: 'button', 'aria-label': `Link ${label}` },
  });
  button.append(icon('link'));
  const linked = h('div', { class: 'linked-field' });
  content.replaceWith(linked);
  linked.append(content, button);
  const isManual = (script: ScriptComponent): boolean =>
    script.getProperty('manual').includes(name);
  button.addEventListener('click', () => {
    const wasLinked = !scripts.some(isManual);
    history.transact(`${wasLinked ? 'Unlink' : 'Link'} ${label}`, () => {
      for (const script of scripts) script.setManual(name, wasLinked);
    });
  });
  const refresh = (): void => {
    field.refresh();
    const isLinked = !scripts.some(isManual);
    // Without the component there is nothing to follow, so the value can be typed until it is there.
    const isSet = scripts.some(
      (script) => !isManual(script) && script.gameObject && hasSource(script.gameObject, from),
    );
    for (const part of [caption, content]) part.toggleAttribute('inert', isSet);
    button.setAttribute('aria-pressed', String(isLinked));
    button.title = isLinked
      ? `Follows ${SOURCE_NAMES[from]}. Click to set it by hand.`
      : `Set by hand. Click to follow ${SOURCE_NAMES[from]}.`;
  };
  refresh();
  return { ...field, refresh };
}

/** Inspector fields for the fields of a component that a package adds. */
export function packageFields(
  editor: Editor,
  { fields }: ComponentType,
  targets: readonly PackageComponent[],
): Field[] {
  const made = attributeFields({ editor, targets }, fields, {
    get: (component) => component.allProperties(),
    set: (component, name, value) => component.setProperty(name, value),
  });
  return withProperties(
    made,
    fields.map((field) => field.name),
  );
}

function attributeFields<T extends Component>(
  context: Context<T>,
  attributes: readonly ScriptAttribute[],
  group: SlotGroup<T>,
): Field[] {
  return attributes.map((attribute) => {
    const label = attribute.title ?? labelFromName(attribute.name);
    const slot: Slot<T> = {
      get: (target) => resolveAttributeValue(attribute, group.get(target)[attribute.name]),
      set: (target, value) => group.set(target, attribute.name, value),
    };
    const field = attribute.array
      ? listField(context, label, attribute, slot)
      : valueField(context, label, attribute, slot);
    if (attribute.description) field.element.title = attribute.description;
    const marked = withRequired(context, field, attribute, slot.get);
    const headed = withHeading(marked, attribute);
    return withConditions(context, headed, attribute, attributes, group);
  });
}

/** Adds the header and the empty line that an attribute asks for above its field. */
function withHeading(field: Field, { header, space }: ScriptAttribute): Field {
  if (!header && !space) return field;
  const before = h('div', { class: 'attribute-heading' });
  before.classList.toggle('spaced', space === true);
  if (header) before.append(h('div', { class: 'attribute-header', text: header }));
  return { ...field, before };
}

/** Marks a field while its `@required` attribute is not set on one of the objects. */
function withRequired<T>(
  { editor, targets }: Context<T>,
  field: Field,
  attribute: ScriptAttribute,
  get: Slot<T>['get'],
): Field {
  if (!attribute.required) return field;
  const refresh = (): void => {
    field.refresh();
    const unset = targets.some((target) => isMissing(editor, attribute, get(target)));
    field.element.classList.toggle('unset', unset);
  };
  refresh();
  return { element: field.element, refresh };
}

/** Hides or disables a field depending on the attributes next to it. */
function withConditions<T>(
  { targets }: Context<T>,
  field: Field,
  { visibleIf, enabledIf }: ScriptAttribute,
  siblings: readonly ScriptAttribute[],
  group: SlotGroup<T>,
): Field {
  if (!visibleIf && !enabledIf) return field;
  const refresh = (): void => {
    field.refresh();
    const active = targets.at(-1);
    if (!active) return;
    const stored = group.get(active);
    const values: JsonObject = {};
    for (const s of siblings) values[s.name] = resolveAttributeValue(s, stored[s.name]);
    if (visibleIf) {
      field.element.hidden = !isConditionMet(visibleIf, values);
      if (field.before) field.before.hidden = field.element.hidden;
    }
    if (enabledIf) field.element.toggleAttribute('inert', !isConditionMet(enabledIf, values));
  };
  refresh();
  return { ...field, refresh };
}

function initialCurve(attribute: ScriptAttribute): CurveData {
  return { type: 1, keys: attribute.curveSet ? [[0, 0, 1, 1]] : [0, 0, 1, 1] };
}

/** The field for a single value of an attribute's type. */
function valueField<T extends Component>(
  context: Context<T>,
  label: string,
  attribute: ScriptAttribute,
  { get, set }: Slot<T>,
): Field {
  const { editor, targets } = context;
  const { history } = editor;

  if (attribute.options) {
    // Options can be numbers or booleans, but a dropdown only has strings.
    const options = attribute.options.map((o) => ({
      value: JSON.stringify(o.value),
      label: o.label,
    }));
    const getOption = (target: T): string => JSON.stringify(get(target));
    const setOption = (target: T, value: string): void =>
      set(target, JSON.parse(value) as JsonValue);
    return selectField(label, options, targets, getOption, setOption, history);
  }

  const getVector = (target: T): number[] => get(target) as number[];
  switch (attribute.type) {
    case 'boolean':
      return checkboxField(label, targets, (t) => get(t) as boolean, set, history);
    case 'number': {
      const { min, max, step } = attribute;
      const range = { min, max, step, slider: true };
      return numberField(label, targets, (t) => get(t) as number, set, history, range);
    }
    case 'string': {
      const getText = (target: T): string => get(target) as string;
      return textField(label, targets, getText, set, history, attribute.placeholder);
    }
    case 'vec2':
    case 'vec3':
    case 'vec4': {
      const size = vectorLength(attribute.type) ?? 3;
      return vectorField(label, size, targets, getVector, set, history);
    }
    case 'rgb':
    case 'rgba':
      return colorField(label, targets, getVector, set, history);
    case 'entity':
      return objectField(label, editor, targets, (t) => get(t) as string | null, set, {
        prefabs: true,
      });
    case 'asset':
      return attributeAssetField(context, label, attribute, { get, set });
    case 'curve':
      return curveField(
        label,
        targets,
        (t) => readCurve(get(t)) ?? initialCurve(attribute),
        set,
        history,
      );
    case 'json':
      return jsonField(context, label, attribute, { get, set });
  }
}

/** A field for the project's files that fit an asset attribute. */
function attributeAssetField<T extends Component>(
  { editor, targets }: Context<T>,
  label: string,
  { assetType }: ScriptAttribute,
  { get, set }: Slot<T>,
): Field {
  const assets = editor.library.assets.filter((a) => !assetType || a.type === assetType);
  const paths = assets.map((a) => a.path).sort((a, b) => a.localeCompare(b));
  const getPath = (target: T): string | null => (get(target) as string | null) || null;
  return assetField(label, { paths, canShow: true }, editor, targets, getPath, set);
}

/** The fields of a JSON attribute, in a group that can be folded. */
function jsonField<T extends Component>(
  context: Context<T>,
  label: string,
  attribute: ScriptAttribute,
  { get, set }: Slot<T>,
): Field {
  const fields = attributeFields(context, attribute.schema ?? [], {
    get: (target) => get(target) as JsonObject,
    set: (target, name, value) => set(target, { ...(get(target) as JsonObject), [name]: value }),
  });
  return groupField(label, fields);
}

/** A list of values: a field for each of them, with buttons to add and remove values. */
function listField<T extends Component>(
  context: Context<T>,
  label: string,
  attribute: ScriptAttribute,
  slot: Slot<T>,
): Field {
  const { targets } = context;
  const { history } = context.editor;
  const valuesOf = (target: T): JsonValue[] => slot.get(target) as JsonValue[];
  const edit = (change: (values: JsonValue[]) => JsonValue[]): void => {
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) slot.set(target, change(valuesOf(target)));
    });
  };

  const buildItem = (index: number): Field => {
    const item: Slot<T> = {
      get: (target) => {
        const value = valuesOf(target)[index];
        return resolveItem(attribute, value) ?? zeroValue(attribute);
      },
      set: (target, value) => {
        const values = valuesOf(target);
        if (index < values.length) slot.set(target, values.with(index, value));
      },
    };
    const name = `Element ${index}`;
    const single = { ...attribute, array: false };
    const value = valueField(context, name, attribute, item);
    const field = withRequired(context, value, single, item.get);
    const remove = h('button', {
      class: 'icon-button',
      title: 'Remove',
      attrs: { type: 'button', 'aria-label': `Remove ${label} ${name}` },
    });
    remove.appendChild(icon('minus'));
    remove.addEventListener('click', () => edit((values) => values.toSpliced(index, 1)));
    const element = h('div', { class: 'list-item' }, field.element, remove);
    return { element, refresh: field.refresh };
  };

  const items = h('div', { class: 'list-items' });
  const add = h('button', {
    class: 'list-add',
    text: 'Add Element',
    attrs: { type: 'button', 'aria-label': `Add to ${label}` },
  });
  // A new element starts as a copy of the last one, like in Unity.
  add.addEventListener('click', () => {
    const empty = attribute.type === 'curve' ? initialCurve(attribute) : zeroValue(attribute);
    edit((values) => [...values, values.at(-1) ?? empty]);
  });

  let fields: Field[] = [];
  let shownLength: number | null = null;
  const refresh = (): void => {
    const lengths = targets.map((t) => valuesOf(t).length);
    const length = lengths.every((l) => l === lengths[0]) ? (lengths[0] ?? 0) : -1;
    if (length === shownLength) {
      refreshAll(fields);
      return;
    }
    shownLength = length;
    finishEditing(items);
    fields = Array.from({ length: Math.max(0, length) }, (_, i) => buildItem(i));
    items.replaceChildren(...fields.map((f) => f.element));
    if (length < 0) items.append('The selected objects have lists of different lengths.');
    add.hidden = length < 0;
  };
  refresh();
  return { element: fieldGroup(label, items, add), refresh };
}

function refreshAll(fields: readonly Field[]): void {
  for (const field of fields) field.refresh();
}

/** Takes the focus out of `element`, so an edit in progress is completed before it is removed. */
export function finishEditing(element: HTMLElement): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && element.contains(focused)) focused.blur();
}
