import { isDeepStrictEqual } from 'node:util';
import type { ComponentField, ComponentType } from '../../shared/component-types';
import { labelFromName } from '../../shared/labels';
import { asRecord, isRecord } from '../../shared/records';

/**
 * What another version of a package changes for scenes, prefabs and scripts that use its components,
 * in a sentence for each. New types and fields change nothing for them.
 */
export function describeComponentChanges(
  before: readonly ComponentType[],
  after: readonly ComponentType[],
): string[] {
  return before.flatMap((old) => {
    const now = after.find(({ type }) => type === old.type);
    if (!now)
      return [`${old.title} is gone. Objects keep what they have of it, but it does nothing.`];
    const changes: string[] = [];
    if (now.property !== old.property) {
      changes.push(
        `${now.title}: scripts find it as entity.${now.property} instead of entity.${old.property}.`,
      );
    }
    changes.push(...describeFields(old.fields, now.fields, `${now.title} ▸ `));
    return changes;
  });
}

function describeFields(
  before: readonly ComponentField[],
  after: readonly ComponentField[],
  path: string,
): string[] {
  return before.flatMap((old) => {
    const label = path + (old.title ?? labelFromName(old.name));
    const now = after.find(({ name, was = [] }) => name === old.name || was.includes(old.name));
    if (!now) return [`${label} is gone. Values of it are kept, but do nothing.`];
    if (kindOf(now) !== kindOf(old)) {
      return [
        `${label} is of the type ${kindOf(now)} instead of ${kindOf(old)}. Components with a value that does not fit cannot be used until it is corrected.`,
      ];
    }
    const inside = describeFields(old.schema ?? [], now.schema ?? [], `${label} ▸ `);
    if (inside.length > 0 || isSameDefault(old.default, now.default)) return inside;
    return [
      `${label} is ${textOf(now.default)} instead of ${textOf(old.default)} where it was left at its default.`,
    ];
  });
}

const kindOf = ({ type, array }: ComponentField): string => (array ? `list of ${type}` : type);

/** The default of a group has a value for each field. One for a new field is no change. */
function isSameDefault(before: unknown, after: unknown): boolean {
  if (!isRecord(before)) return isDeepStrictEqual(before, after);
  const now = asRecord(after);
  return Object.entries(before).every(
    ([name, value]) => !Object.hasOwn(now, name) || isSameDefault(value, now[name]),
  );
}

const textOf = (value: unknown): string => (value === null ? 'empty' : JSON.stringify(value));
