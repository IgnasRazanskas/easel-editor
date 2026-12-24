import { readCurve, type CurveData } from '../../../shared/curves';
import {
  isConditionMet,
  resolveAttributeValue,
  resolveItem,
  vectorLength,
  zeroValue,
  type JsonObject,
  type JsonValue,
  type ScriptAttribute,
} from '../../../shared/scripts';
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
interface Slot {
  get: (script: ScriptComponent) => JsonValue;
  set: (script: ScriptComponent, value: JsonValue) => void;
}

/** Attributes next to each other: those of a script, or the fields of a JSON attribute. */
interface SlotGroup {
  get: (script: ScriptComponent) => Readonly<Record<string, unknown>>;
  set: (script: ScriptComponent, name: string, value: JsonValue) => void;
}

interface Context {
  editor: Editor;
  /** The same script on every selected object. */
  targets: readonly ScriptComponent[];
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
  return withProperties(fields, properties);
}

function attributeFields(
  context: Context,
  attributes: readonly ScriptAttribute[],
  group: SlotGroup,
): Field[] {
  return attributes.map((attribute) => {
    const label = attribute.title ?? labelFromName(attribute.name);
    const slot: Slot = {
      get: (script) => resolveAttributeValue(attribute, group.get(script)[attribute.name]),
      set: (script, value) => group.set(script, attribute.name, value),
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
function withRequired(
  { editor, targets }: Context,
  field: Field,
  attribute: ScriptAttribute,
  get: Slot['get'],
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
function withConditions(
  { targets }: Context,
  field: Field,
  { visibleIf, enabledIf }: ScriptAttribute,
  siblings: readonly ScriptAttribute[],
  group: SlotGroup,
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
function valueField(
  context: Context,
  label: string,
  attribute: ScriptAttribute,
  { get, set }: Slot,
): Field {
  const { editor, targets } = context;
  const { history } = editor;

  if (attribute.options) {
    // Options can be numbers or booleans, but a dropdown only has strings.
    const options = attribute.options.map((o) => ({
      value: JSON.stringify(o.value),
      label: o.label,
    }));
    const getOption = (script: ScriptComponent): string => JSON.stringify(get(script));
    const setOption = (script: ScriptComponent, value: string): void =>
      set(script, JSON.parse(value) as JsonValue);
    return selectField(label, options, targets, getOption, setOption, history);
  }

  const getVector = (script: ScriptComponent): number[] => get(script) as number[];
  switch (attribute.type) {
    case 'boolean':
      return checkboxField(label, targets, (s) => get(s) as boolean, set, history);
    case 'number': {
      const { min, max, step } = attribute;
      const range = { min, max, step, slider: true };
      return numberField(label, targets, (s) => get(s) as number, set, history, range);
    }
    case 'string': {
      const getText = (script: ScriptComponent): string => get(script) as string;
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
      return objectField(label, editor, targets, (s) => get(s) as string | null, set, {
        prefabs: true,
      });
    case 'asset':
      return scriptAssetField(context, label, attribute, { get, set });
    case 'curve':
      return curveField(
        label,
        targets,
        (s) => readCurve(get(s)) ?? initialCurve(attribute),
        set,
        history,
      );
    case 'json':
      return jsonField(context, label, attribute, { get, set });
  }
}

/** A field for the project's files that fit an asset attribute. */
function scriptAssetField(
  { editor, targets }: Context,
  label: string,
  { assetType }: ScriptAttribute,
  { get, set }: Slot,
): Field {
  const assets = editor.library.assets.filter((a) => !assetType || a.type === assetType);
  const paths = assets.map((a) => a.path).sort((a, b) => a.localeCompare(b));
  const getPath = (script: ScriptComponent): string | null =>
    (get(script) as string | null) || null;
  return assetField(label, { paths, canShow: true }, editor, targets, getPath, set);
}

/** The fields of a JSON attribute, in a group that can be folded. */
function jsonField(
  context: Context,
  label: string,
  attribute: ScriptAttribute,
  { get, set }: Slot,
): Field {
  const fields = attributeFields(context, attribute.schema ?? [], {
    get: (script) => get(script) as JsonObject,
    set: (script, name, value) => set(script, { ...(get(script) as JsonObject), [name]: value }),
  });
  return groupField(label, fields);
}

/** A list of values: a field for each of them, with buttons to add and remove values. */
function listField(context: Context, label: string, attribute: ScriptAttribute, slot: Slot): Field {
  const { targets } = context;
  const { history } = context.editor;
  const valuesOf = (script: ScriptComponent): JsonValue[] => slot.get(script) as JsonValue[];
  const edit = (change: (values: JsonValue[]) => JsonValue[]): void => {
    history.transact(`Edit ${label}`, () => {
      for (const target of targets) slot.set(target, change(valuesOf(target)));
    });
  };

  const buildItem = (index: number): Field => {
    const item: Slot = {
      get: (script) => {
        const value = valuesOf(script)[index];
        return resolveItem(attribute, value) ?? zeroValue(attribute);
      },
      set: (script, value) => {
        const values = valuesOf(script);
        if (index < values.length) slot.set(script, values.with(index, value));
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
