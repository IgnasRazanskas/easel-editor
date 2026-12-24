import type { ComponentType } from '../../../../shared/component-types';
import { isPackageAsset, type ProjectFile } from '../../../../shared/project';
import { setPackageTypes } from '../components/package';
import type { ScriptSchema } from '../project-library';
import type { SceneData } from '../serialization';
import { refreshSceneFile } from './instances';
import { prefabToJSON } from './prefab';
import { PrefabLibrary } from './prefab-library';

export { readComponentTypes } from '../../../../shared/component-types';

/** A game's public documents may contain instances saved before another project
 * edited a shared prefab. Return replacement contents just for affected files.
 * @param types The components that the packages of the game add. */
export function packageDocuments(
  files: ProjectFile[],
  types: readonly ComponentType[] = [],
): Map<string, string> {
  setPackageTypes(types);
  const updates = new Map<string, string>();
  const library = new PrefabLibrary();
  const sources = files.filter(({ path }) => path.endsWith('.prefab.json'));
  const { problems } = library.load(sources);
  if (problems.length) throw new Error(problems.join('\n'));
  const originals = new Map(sources.map(({ path, contents }) => [path, contents]));
  // PrefabLibrary has already rejected cycles. Walk each branch once, including variants.
  const affected = new Map<string, boolean>();
  const inheritsPackage = (id: string): boolean => {
    const prefab = library.find(id);
    if (!prefab) return false;
    if (!affected.has(id)) {
      affected.set(
        id,
        isPackageAsset(prefab.path) || [...prefab.dependencies()].some(inheritsPackage),
      );
    }
    return affected.get(id)!;
  };
  const schemas = new Map<string, Record<string, ScriptSchema>>();
  const scriptsFor = (id: string): Record<string, ScriptSchema> => {
    const prefab = library.find(id);
    if (!prefab) return {};
    const cached = schemas.get(id);
    if (cached) return cached;
    const source = JSON.parse(originals.get(prefab.path)!) as SceneData;
    const scripts = { ...source.scripts };
    schemas.set(id, scripts);
    for (const child of prefab.dependencies()) Object.assign(scripts, scriptsFor(child));
    return scripts;
  };
  for (const prefab of library.all) {
    if ([...prefab.dependencies()].some(inheritsPackage)) {
      updates.set(prefab.path, prefabToJSON(prefab, scriptsFor(prefab.id)));
    }
  }
  for (const { path, contents } of files) {
    if (!path.endsWith('.scene.json') || !contents.includes('"prefab"')) continue;
    const scene = JSON.parse(contents) as SceneData;
    const ids = new Set(
      scene.objects.flatMap((object) =>
        object.prefab && inheritsPackage(object.prefab.id) ? [object.prefab.id] : [],
      ),
    );
    if (!ids.size) continue;
    const updated = refreshSceneFile(
      contents,
      (id) => (ids.has(id) ? library.find(id) : undefined),
      () => {
        const scripts: Record<string, ScriptSchema> = {};
        for (const id of ids) Object.assign(scripts, scriptsFor(id));
        return scripts;
      },
    );
    if (updated) updates.set(path, updated);
  }
  return updates;
}
