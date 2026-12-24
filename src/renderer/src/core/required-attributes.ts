/**
 * What is left empty of the attributes that scripts mark as `@required`, and of the fields that
 * packages mark as `required`.
 */

import {
  isConditionMet,
  resolveAttributeValue,
  type JsonObject,
  type JsonValue,
  type ScriptAttribute,
} from '../../../shared/scripts';
import { findPackageType, PackageComponent } from './components/package';
import { ScriptComponent } from './components/script';
import type { Editor } from './editor';
import type { GameObject } from './game-object';
import { labelFromName } from './naming';
import type { Scene } from './scene';

/** A value, or an element of a list, that refers to nothing: also a deleted object or file. */
export function isUnset(
  editor: Editor,
  { type }: ScriptAttribute,
  value: JsonValue,
  scene: Scene = editor.scene,
): boolean {
  if (value === null || value === '') return true;
  if (type === 'entity') {
    const isPrefab = editor.library.prefabs.all.some((prefab) => prefab.path === value);
    return !isPrefab && scene.findById(value as string) === undefined;
  }
  if (type === 'asset') return !editor.library.assets.some((a) => a.path === value);
  return false;
}

/** True if the attribute is required and it, or an element of its list, is not set. */
export function isMissing(
  editor: Editor,
  attribute: ScriptAttribute,
  value: JsonValue,
  scene: Scene = editor.scene,
): boolean {
  if (!attribute.required) return false;
  if (!attribute.array) return isUnset(editor, attribute, value, scene);
  const items = value as JsonValue[];
  return items.length === 0 || items.some((item) => isUnset(editor, attribute, item, scene));
}

export interface MissingAttribute {
  object: GameObject;
  /** Such as `Player ▸ Turret ▸ Bullet`. */
  path: string;
}

/** The {@link findMissing} of the scene of the file, by path. */
export function missingRequired(editor: Editor): string[] {
  return findMissing(editor, editor.documentScene).map(({ path }) => path);
}

/**
 * The empty required attributes of the scripts, and fields of the components of packages, in a
 * scene. Those that a condition hides or disables do not count.
 */
export function findMissing(editor: Editor, scene: Scene): MissingAttribute[] {
  const missing: MissingAttribute[] = [];
  const check = (
    object: GameObject,
    attributes: readonly ScriptAttribute[],
    stored: Readonly<Record<string, unknown>>,
    path: string,
  ): void => {
    const values: JsonObject = {};
    for (const a of attributes) values[a.name] = resolveAttributeValue(a, stored[a.name]);
    for (const attribute of attributes) {
      const { visibleIf, enabledIf, array, schema } = attribute;
      if (visibleIf && !isConditionMet(visibleIf, values)) continue;
      if (enabledIf && !isConditionMet(enabledIf, values)) continue;
      const value = values[attribute.name]!;
      const label = `${path} ▸ ${attribute.title ?? labelFromName(attribute.name)}`;
      if (isMissing(editor, attribute, value, scene)) missing.push({ object, path: label });
      if (!schema) continue;
      const items = array ? (value as JsonObject[]) : [value as JsonObject];
      items.forEach((item, i) =>
        check(object, schema, item, array ? `${label} ▸ Element ${i}` : label),
      );
    }
  };
  for (const object of scene.objects()) {
    for (const component of object.components) {
      if (component instanceof PackageComponent) {
        const type = findPackageType(component.type);
        if (!type || component.problem !== null) continue;
        const path = `${object.name} ▸ ${type.title}`;
        check(object, type.fields, component.allProperties(), path);
        continue;
      }
      if (!(component instanceof ScriptComponent)) continue;
      const script = editor.library.findScript(component.scriptName);
      if (!script) continue;
      const path = `${object.name} ▸ ${labelFromName(script.name)}`;
      check(object, script.attributes, component.attributes, path);
    }
  }
  return missing;
}
