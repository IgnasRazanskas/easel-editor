import { asRecord, isRecord } from '../records';
import { compareObjects } from './compare';
import {
  byId,
  childrenOf,
  isPrefab,
  pathOf,
  readValues,
  sameProperty,
  sameValue,
  writeValues,
  type SavedComponent,
  type SavedObject,
  type SavedScene,
} from './saved-scene';

/** `ours` is the branch that is open, `theirs` the one that is merged into it. */
export type Side = 'ours' | 'theirs';

/** Three versions of something. Undefined where it does not exist. */
interface Versions<T> {
  base: T | undefined;
  ours: T | undefined;
  theirs: T | undefined;
}

/** Something that both versions changed in another way, so someone has to choose. */
export interface MergeConflict extends Versions<unknown> {
  /** The same each time the same versions are merged. */
  id: string;
  /** Id of the object it is about, or null for the scene itself. */
  object: string | null;
  /** Its name and those of what it is inside, from the top. */
  path: string[];
  /** The type of the component it is of, or null for the object or scene itself. */
  component: string | null;
  /**
   * What is in conflict, named like in a `PropertyChange`. Null if one version removed the whole
   * component, or the whole object if there is no component either, and the other changed it.
   */
  property: string | null;
}

export interface SceneMerge {
  conflicts: MergeConflict[];
  /** What had to be put elsewhere to keep the scene valid, for the user. */
  warnings: string[];
  /** The merged file, with our side of every conflict that has no choice. */
  text: string;
}

type Place = Omit<MergeConflict, 'id' | keyof Versions<unknown>>;

/**
 * Merges what two versions of a scene or prefab changed since the version they have in common.
 * Different objects, different components of an object and different fields of a component never
 * get in each other's way.
 * @param choices The side to take for conflicts, by their id.
 * @returns Null if they are not versions of the same scene or prefab.
 */
export function mergeScenes(
  base: SavedScene,
  ours: SavedScene,
  theirs: SavedScene,
  choices: ReadonlyMap<string, Side> = new Map(),
): SceneMerge | null {
  for (const key of ['format', 'version']) if (ours[key] !== theirs[key]) return null;
  if (isPrefab(ours) && ours.objects[0]?.id !== theirs.objects[0]?.id) return null;
  return new Merger({ base, ours, theirs }, choices).run();
}

class Merger {
  private readonly conflicts: MergeConflict[] = [];
  private readonly warnings: string[] = [];
  private readonly base: ReadonlyMap<string, SavedObject>;
  private readonly ours: ReadonlyMap<string, SavedObject>;
  private readonly theirs: ReadonlyMap<string, SavedObject>;

  constructor(
    private readonly scenes: Record<'base' | Side, SavedScene>,
    private readonly choices: ReadonlyMap<string, Side>,
  ) {
    this.base = byId(scenes.base);
    this.ours = byId(scenes.ours);
    this.theirs = byId(scenes.theirs);
  }

  run(): SceneMerge {
    const scene = this.mergeTop();
    const merged = this.mergeObjects();
    this.fixParents(merged);
    scene.objects = this.inOrder(merged);
    const text = `${JSON.stringify(scene, null, 2)}\n`;
    return { conflicts: this.conflicts, warnings: this.warnings, text };
  }

  /**
   * The value of the version that changed it. If both did, that is a conflict, unless it is known
   * which one counts.
   */
  private pick<T>(
    place: Place,
    { base, ours, theirs }: Versions<T>,
    preferred?: Side,
  ): T | undefined {
    const property = place.property ?? '';
    if (sameProperty(property, ours, theirs)) return ours;
    if (sameProperty(property, base, ours)) return theirs;
    if (sameProperty(property, base, theirs)) return ours;
    const side = preferred ?? this.decide(place, { base, ours, theirs });
    return side === 'ours' ? ours : theirs;
  }

  /** Notes a conflict. Returns the side that was chosen for it. */
  private decide(place: Place, versions: Versions<unknown>): Side {
    const id = JSON.stringify([place.object, place.component, place.property]);
    this.conflicts.push({ id, ...place, ...versions });
    return this.choices.get(id) ?? 'ours';
  }

  // --- The scene itself --------------------------------------------------------------------------

  private mergeTop(): SavedScene {
    const { base, ours, theirs } = this.scenes;
    const top: SavedScene = { ...ours };
    const place = (property: string): Place => ({
      object: null,
      path: [],
      component: null,
      property,
    });
    for (const key of keysOf(ours, theirs)) {
      const versions = { base: base[key], ours: ours[key], theirs: theirs[key] };
      if (key === 'objects') continue;
      if (key === 'settings') {
        top[key] = mergeRecords(versions, (name, values) =>
          this.pick(place(`settings.${name}`), values),
        );
      } else if (key === 'scripts') {
        // The editor writes these types anew from the scripts each time it saves.
        top[key] = mergeRecords(versions, (name, values) => this.pick(place(name), values, 'ours'));
      } else {
        const value = this.pick(place(key), versions, key === 'name' ? 'ours' : undefined);
        if (value === undefined) delete top[key];
        else top[key] = value;
      }
    }
    return top;
  }

  // --- Objects -----------------------------------------------------------------------------------

  private mergeObjects(): Map<string, SavedObject> {
    const dropped = new Set([
      ...this.droppedBecauseOf('ours', this.ours, this.theirs),
      ...this.droppedBecauseOf('theirs', this.theirs, this.ours),
    ]);
    const merged = new Map<string, SavedObject>();
    for (const id of new Set([...this.ours.keys(), ...this.theirs.keys()])) {
      if (dropped.has(id)) continue;
      const base = this.base.get(id);
      const ours = this.ours.get(id);
      const theirs = this.theirs.get(id);
      const object = ours && theirs ? this.mergeObject(base, ours, theirs) : (ours ?? theirs)!;
      merged.set(id, { ...object });
    }
    return merged;
  }

  /**
   * The objects that go because one side removed them, or something they are inside. Whether that
   * happens is a conflict if the other side changed one of them, or added something below.
   */
  private droppedBecauseOf(
    side: Side,
    own: ReadonlyMap<string, SavedObject>,
    other: ReadonlyMap<string, SavedObject>,
  ): string[] {
    const isRemoved = (id: string): boolean => this.base.has(id) && !own.has(id);
    const isInsideRemoved = ({ parent }: SavedObject): boolean => {
      if (parent === null || own.has(parent)) return false;
      return isRemoved(parent) || isInsideRemoved(other.get(parent)!);
    };
    const children = childrenOf(other.values());
    return [...other.values()].flatMap((object) => {
      const { id } = object;
      // Only the top of what was removed; the rest goes, or stays, along with it.
      if (!isRemoved(id) || isInsideRemoved(object)) return [];
      const members: string[] = [];
      const visit = (member: string): void => {
        if (own.has(member)) return; // moved out of it instead
        members.push(member);
        children.get(member)?.forEach(visit);
      };
      visit(id);
      const isChanged = members.some((member) => {
        const base = this.base.get(member);
        return !base || compareObjects(base, other.get(member)!).length > 0;
      });
      if (!isChanged) return members;
      const place = { object: id, path: pathOf(id, other), component: null, property: null };
      const versions = {
        base: this.base.get(id),
        ours: this.ours.get(id),
        theirs: this.theirs.get(id),
      };
      return this.decide(place, versions) === side ? members : [];
    });
  }

  private mergeObject(
    base: SavedObject | undefined,
    ours: SavedObject,
    theirs: SavedObject,
  ): SavedObject {
    const { id } = ours;
    const path = pathOf(id, this.ours);
    const overrides = Overrides.of(ours, theirs);
    const merged: SavedObject = { ...ours };
    for (const key of keysOf(ours, theirs)) {
      if (key === 'id' || key === 'components') continue;
      const versions = { base: base?.[key], ours: ours[key], theirs: theirs[key] };
      const place = { object: id, path, component: null, property: key };
      const value =
        (key === 'tags' && mergeLists(versions)) ||
        (key === 'prefab' && mergeLinks(versions)) ||
        this.pick(place, versions, overrides?.preferred(key));
      if (value === undefined || (key === 'tags' && sameValue(value, []))) delete merged[key];
      else merged[key] = value;
    }
    // Last in the file, also if the other side added a key.
    delete (merged as Partial<SavedObject>).components;
    merged.components = this.mergeComponents({ object: id, path }, base, ours, theirs, overrides);
    return merged;
  }

  private mergeComponents(
    { object, path }: Pick<Place, 'object' | 'path'>,
    base: SavedObject | undefined,
    ours: SavedObject,
    theirs: SavedObject,
    overrides: Overrides | null,
  ): SavedComponent[] {
    const types = (from: SavedObject | undefined): string[] =>
      from?.components.map(({ type }) => type) ?? [];
    const merged = new Map<string, SavedComponent>();
    for (const type of new Set([...types(ours), ...types(theirs)])) {
      const find = (from: SavedObject | undefined): SavedComponent | undefined =>
        from?.components.find((component) => component.type === type);
      const versions = { base: find(base), ours: find(ours), theirs: find(theirs) };
      if (!versions.ours || !versions.theirs) {
        const place = { object, path, component: type, property: null };
        const component = this.pick(place, versions, overrides?.preferredComponent(type));
        if (component) merged.set(type, component);
        continue;
      }
      const values = mergeMaps(
        {
          base: versions.base && readValues(versions.base),
          ours: readValues(versions.ours),
          theirs: readValues(versions.theirs),
        },
        (property, choices) =>
          this.pick(
            { object, path, component: type, property },
            choices,
            overrides?.preferred(property, type),
          ),
      );
      merged.set(type, writeValues(type, values));
    }
    const order = mergeOrder(types(base), types(ours), types(theirs), [...merged.keys()]);
    return order.map((type) => merged.get(type)!);
  }

  // --- The tree ----------------------------------------------------------------------------------

  /** Makes sure that every object is inside one that is there, and none inside itself. */
  private fixParents(merged: ReadonlyMap<string, SavedObject>): void {
    const exists = (parent: string | null | undefined): parent is string | null =>
      parent === null || (parent !== undefined && merged.has(parent));
    const moveTo = (object: SavedObject, parent: string | null, reason: string): void => {
      object.parent = parent;
      const where = parent === null ? 'at the top' : `in ${merged.get(parent)!.name}`;
      this.warnings.push(`${object.name} was put ${where}, because ${reason}.`);
    };

    for (const object of merged.values()) {
      if (exists(object.parent)) continue;
      const parents = [this.ours, this.theirs, this.base].map((v) => v.get(object.id)?.parent);
      moveTo(object, parents.find(exists) ?? null, 'its other place was removed');
    }
    // Two objects that were each moved into the other. Ours wins, which has no such circle.
    for (const object of merged.values()) {
      for (;;) {
        const circle = circleAt(object, merged);
        if (circle.length === 0) break;
        const own = (o: SavedObject): string | null | undefined => this.ours.get(o.id)?.parent;
        const moved = circle.find((o) => own(o) !== o.parent && exists(own(o)));
        const parent = (moved && own(moved)) ?? null;
        moveTo(moved ?? circle[0]!, parent, 'it would be inside itself otherwise');
      }
    }

    if (!isPrefab(this.scenes.ours)) return;
    const root = this.scenes.ours.objects[0]!.id;
    for (const object of merged.values()) {
      if (object.id !== root && object.parent === null) object.parent = root;
    }
  }

  /** All objects, parents first and children in the order of the version that changed it. */
  private inOrder(merged: ReadonlyMap<string, SavedObject>): SavedObject[] {
    const { base, ours, theirs } = this;
    const [old, own, other, all] = [base, ours, theirs, merged].map((v) => childrenOf(v.values()));
    const sorted: SavedObject[] = [];
    const visit = (parent: string | null): void => {
      const from = (children = new Map<string | null, string[]>()) => children.get(parent) ?? [];
      for (const id of mergeOrder(from(old), from(own), from(other), from(all))) {
        sorted.push(merged.get(id)!);
        visit(id);
      }
    };
    visit(null);
    return sorted;
  }
}

/** The objects that are inside each other, going up from an object. Empty if there are none. */
function circleAt(object: SavedObject, objects: ReadonlyMap<string, SavedObject>): SavedObject[] {
  const seen: SavedObject[] = [];
  for (let o: SavedObject | undefined = object; o; o = objects.get(o.parent ?? '')) {
    if (seen.includes(o)) return seen.slice(seen.indexOf(o));
    seen.push(o);
  }
  return [];
}

/**
 * What an object of a prefab instance overrides on each side. All else is a copy of what the
 * prefab has, which the editor brings up to date by itself, so that is never worth a question.
 */
class Overrides {
  private constructor(
    private readonly ours: readonly string[],
    private readonly theirs: readonly string[],
    private readonly isRoot: boolean,
  ) {}

  /** Null if the object is not of the same prefab on both sides, or if it is not known. */
  static of(ours: SavedObject, theirs: SavedObject): Overrides | null {
    const own = asRecord(ours['prefab']);
    const other = asRecord(theirs['prefab']);
    if (!isSameLink(own, other)) return null;
    if (!isList(own['overrides']) || !isList(other['overrides'])) return null;
    return new Overrides(own['overrides'], other['overrides'], own['id'] === own['object']);
  }

  /** The side to take for a field of the object, or of a component. Undefined if both count. */
  preferred(property: string, component?: string): Side | undefined {
    // Every object has a color of its own, which is no override.
    if (property === 'hierarchyColor' && component === undefined) return undefined;
    // Where an instance is and what it is called is up to the instance, and not listed.
    const own = component === undefined ? ['name', 'enabled', 'parent'] : ['position', 'rotation'];
    const isOwn = own.includes(property) && (component ?? 'transform') === 'transform';
    if (property === 'parent' || (this.isRoot && isOwn)) return undefined;
    return this.sideWith((key) => key === (component ? `${component}.${property}` : property));
  }

  preferredComponent(type: string): Side | undefined {
    return this.sideWith((key) => key === type || key.startsWith(`${type}.`));
  }

  private sideWith(isMeant: (key: string) => boolean): Side | undefined {
    const [ours, theirs] = [this.ours.some(isMeant), this.theirs.some(isMeant)];
    if (ours && theirs) return undefined;
    return theirs ? 'theirs' : 'ours';
  }
}

function isSameLink(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return a['id'] !== undefined && a['id'] === b['id'] && a['object'] === b['object'];
}

/** Both sides can override other things of an instance. Undefined if it is not the same one. */
function mergeLinks({ base, ours, theirs }: Versions<unknown>): unknown {
  const [own, other] = [asRecord(ours), asRecord(theirs)];
  if (!isSameLink(own, other)) return undefined;
  const old = isSameLink(asRecord(base), own) ? asRecord(base) : {};
  const merged = { ...own };
  for (const key of ['overrides', 'removed']) {
    const list = mergeLists({ base: old[key], ours: own[key], theirs: other[key] });
    if (key === 'removed' && list?.length === 0) delete merged[key];
    else if (list) merged[key] = list;
  }
  // Without the list, everything counts as an override. That has to stay so.
  if (!own['overrides'] || !other['overrides']) delete merged['overrides'];
  return merged;
}

/** Keeps what either side added, without what either removed. Undefined if there are no lists. */
function mergeLists({ base, ours, theirs }: Versions<unknown>): string[] | undefined {
  if (ours === undefined && theirs === undefined) return undefined;
  const [old = [], own = [], other = []] = [base, ours, theirs];
  if (!isList(old) || !isList(own) || !isList(other)) return undefined;
  const kept = own.filter((item) => other.includes(item) || !old.includes(item));
  return [...kept, ...other.filter((item) => !own.includes(item) && !old.includes(item))];
}

function isList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** Merges objects key by key. */
function mergeRecords(
  { base, ours, theirs }: Versions<unknown>,
  pick: (key: string, versions: Versions<unknown>) => unknown,
): Record<string, unknown> {
  const entries = (value: unknown) => new Map(isRecord(value) ? Object.entries(value) : []);
  const versions = { base: entries(base), ours: entries(ours), theirs: entries(theirs) };
  return Object.fromEntries(mergeMaps(versions, pick));
}

function mergeMaps(
  { base, ours, theirs }: Versions<ReadonlyMap<string, unknown>>,
  pick: (key: string, versions: Versions<unknown>) => unknown,
): Map<string, unknown> {
  const merged = new Map<string, unknown>();
  for (const key of new Set([...(ours?.keys() ?? []), ...(theirs?.keys() ?? [])])) {
    const versions = { base: base?.get(key), ours: ours?.get(key), theirs: theirs?.get(key) };
    const value = pick(key, versions);
    if (value !== undefined) merged.set(key, value);
  }
  return merged;
}

function keysOf(...records: object[]): Set<string> {
  return new Set(records.flatMap((record) => Object.keys(record)));
}

/**
 * The order of the side that changed it, or ours if both did. What only the other side has goes
 * after what it follows there.
 * @param members What to put in order.
 */
export function mergeOrder(
  base: readonly string[],
  ours: readonly string[],
  theirs: readonly string[],
  members: readonly string[],
): string[] {
  const all = new Set(members);
  const [old, own, other] = [base, ours, theirs].map((list) => list.filter((id) => all.has(id)));
  const isUnchanged = (list: string[]): boolean => {
    const [before, now] = [new Set(old), new Set(list)];
    return sameValue(
      old!.filter((id) => now.has(id)),
      list.filter((id) => before.has(id)),
    );
  };
  const isTheirs = isUnchanged(own!) && !isUnchanged(other!);
  const [main, rest] = isTheirs ? [other!, own!] : [own!, other!];
  const known = new Set([...old!, ...rest]);
  const merged = [...main];
  const done = new Set(main);
  rest.forEach((id, i) => {
    if (done.has(id)) return;
    let index = i === 0 ? 0 : merged.indexOf(rest[i - 1]!) + 1;
    // After what the main side added in the same place.
    while (index < merged.length && !known.has(merged[index]!)) index++;
    merged.splice(index, 0, id);
    done.add(id);
  });
  return [...merged, ...members.filter((id) => !done.has(id))];
}
