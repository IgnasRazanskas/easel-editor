import { expect } from 'vitest';
import { readComponentTypes, type ConditionReader } from '../../../shared/component-types';
import { EASEL_API, type LocalPackage } from '../../../shared/packages';

/**
 * A package as a project has it, that adds these types of components.
 * @param readCondition For what stands in `visibleIf` and `enabledIf`, which only the main process
 * can read.
 */
export function packageWith(
  name: string,
  definitions: readonly object[],
  readCondition?: ConditionReader,
): LocalPackage {
  const files = definitions.map((definition, i) => ({
    path: `components/${i}.json`,
    contents: JSON.stringify(definition),
  }));
  const { types, problems } = readComponentTypes(name, files, readCondition);
  expect(problems).toEqual([]);
  const place = { folder: `/${name}`, linked: true, available: true };
  return { name, ...place, api: EASEL_API, components: types };
}
