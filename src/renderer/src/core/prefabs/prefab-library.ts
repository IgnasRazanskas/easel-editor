import type { ProjectFile } from '../../../../shared/project';
import { Emitter } from '../events';
import { valuesEqual } from '../values';
import { refreshObjects } from './instances';
import { parsePrefab, Prefab, type PrefabLookup } from './prefab';

/** A prefab before and after something changed it. Undefined where it did not exist. */
export interface PrefabChange {
  readonly before: Prefab | undefined;
  readonly after: Prefab | undefined;
}

export interface PrefabLibraryEvents {
  /** Prefabs were added, changed or removed, in the editor or in the project's folder. */
  changed: void;
  /** Prefabs were added or changed in the editor, so their files have to be written. */
  edited: readonly Prefab[];
  /** The Project panel should show this prefab. */
  'reveal-requested': Prefab;
}

type Prefabs = ReadonlyMap<string, Prefab>;

/**
 * The prefabs of the open project. A prefab that contains instances of others, such as a variant,
 * is always up to date with those.
 */
export class PrefabLibrary {
  readonly events = new Emitter<PrefabLibraryEvents>();
  private byId: Prefabs = new Map();

  readonly find: PrefabLookup = (id) => this.byId.get(id);

  /** All prefabs, sorted by path. */
  get all(): readonly Prefab[] {
    return [...this.byId.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  /** True if `prefab` has an instance of `other` in it, directly or inside other prefabs. */
  dependsOn(prefab: string, other: string): boolean {
    const seen = new Set<string>();
    const visit = (id: string): boolean => {
      if (seen.has(id)) return false;
      seen.add(id);
      const dependencies = [...(this.find(id)?.dependencies() ?? [])];
      return dependencies.some((d) => d === other || visit(d));
    };
    return visit(prefab);
  }

  /** Takes over the prefab files found in the project's folder. */
  load(files: readonly ProjectFile[]): { changes: PrefabChange[]; problems: string[] } {
    const problems: string[] = [];
    const found = new Map<string, Prefab>();
    for (const file of files) {
      try {
        const prefab = parsePrefab(file);
        const twin = found.get(prefab.id);
        if (twin) problems.push(copyProblem(prefab, twin));
        else found.set(prefab.id, prefab);
      } catch (error) {
        problems.push(fileProblem(file.path, error));
      }
    }
    const loaded = refreshAll(found);
    problems.push(...loaded.problems);
    return { changes: this.replaceAll(loaded.prefabs), problems };
  }

  /** Adds a prefab that was made in the editor. */
  add(prefab: Prefab): void {
    this.byId = new Map(this.byId).set(prefab.id, prefab);
    this.events.emit('changed', undefined);
    this.events.emit('edited', [prefab]);
  }

  /** Changes a prefab, and with it all prefabs that contain it. */
  update(prefab: Prefab): PrefabChange[] {
    const changes = this.replaceAll(refreshAll(new Map(this.byId).set(prefab.id, prefab)).prefabs);
    this.emitEdited(changes);
    return changes;
  }

  /** Goes back to one side of earlier changes, for undo and redo. */
  restore(changes: readonly PrefabChange[], side: 'before' | 'after'): void {
    const next = new Map(this.byId);
    for (const change of changes) {
      const prefab = change[side];
      // Keep the path: the file may have been renamed since.
      const current = prefab && next.get(prefab.id);
      if (current) next.set(prefab.id, new Prefab(current.path, prefab.objects));
    }
    this.emitEdited(this.replaceAll(next));
  }

  private emitEdited(changes: readonly PrefabChange[]): void {
    const edited = changes.flatMap(({ after }) => after ?? []);
    if (edited.length > 0) this.events.emit('edited', edited);
  }

  private replaceAll(next: Prefabs): PrefabChange[] {
    const previous = this.byId;
    const changes: PrefabChange[] = [];
    const merged = new Map<string, Prefab>();
    for (const [id, after] of next) {
      const before = previous.get(id);
      if (before?.path === after.path && valuesEqual(before.objects, after.objects)) {
        merged.set(id, before);
      } else {
        merged.set(id, after);
        changes.push({ before, after });
      }
    }
    for (const [id, before] of previous) {
      if (!next.has(id)) changes.push({ before, after: undefined });
    }
    this.byId = merged;
    if (changes.length > 0) this.events.emit('changed', undefined);
    return changes;
  }
}

/** Brings every prefab up to date with the ones it contains, which have to go first. */
function refreshAll(prefabs: Prefabs): { prefabs: Map<string, Prefab>; problems: string[] } {
  const done = new Map<string, Prefab>();
  const failed = new Set<string>();
  const started = new Set<string>();
  const problems: string[] = [];

  /** Returns false if the prefab is still waiting for one that contains it, so there is a loop. */
  const refresh = (prefab: Prefab): boolean => {
    if (started.has(prefab.id)) return done.has(prefab.id) || failed.has(prefab.id);
    started.add(prefab.id);
    for (const id of prefab.dependencies()) {
      const dependency = prefabs.get(id);
      if (!dependency || refresh(dependency)) continue;
      problems.push(`${prefab.path}: it contains ${dependency.path}, which contains this prefab`);
      failed.add(prefab.id);
      return true;
    }
    try {
      const objects = refreshObjects(prefab.objects, (id) => done.get(id));
      done.set(prefab.id, new Prefab(prefab.path, objects));
    } catch (error) {
      problems.push(fileProblem(prefab.path, error));
      failed.add(prefab.id);
    }
    return true;
  };
  for (const prefab of prefabs.values()) refresh(prefab);
  return { prefabs: done, problems };
}

function fileProblem(path: string, error: unknown): string {
  return `${path}: ${error instanceof Error ? error.message : String(error)}`;
}

function copyProblem(copy: Prefab, original: Prefab): string {
  return (
    `${copy.path} is a copy of ${original.path}, so scenes cannot tell them apart. ` +
    `Delete it and create a variant instead.`
  );
}
