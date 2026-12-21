import { mapComponentReferences } from '../../../shared/scripts';
import type { GameObject } from './game-object';
import { cloneValue, valuesEqual } from './values';

/** Plain JSON a component serializes to. `type` selects the component definition. */
export interface ComponentData {
  type: string;
  [key: string]: unknown;
}

/** One property's value before and after a change. Undo and redo replay these. */
export interface PropertyChange {
  property: string;
  oldValue: unknown;
  newValue: unknown;
}

export type ComponentProps = Record<string, unknown>;

/** Missing project layers keep their names so a prefab can travel between projects. */
export function readLayers({ type, layers = ['World'] }: ComponentData): string[] {
  if (
    !Array.isArray(layers) ||
    !layers.every((name: unknown) => typeof name === 'string' && name.trim())
  ) {
    throw new TypeError(`${type}.layers must be a list of non-empty names`);
  }
  return [...new Set<string>(layers)];
}

/**
 * Reads the `enabled` field of a saved component, which is on when it is left out.
 * @throws TypeError if it is not a boolean.
 */
export function readEnabled(data: ComponentData): boolean {
  const { enabled = true } = data;
  if (typeof enabled !== 'boolean') throw new TypeError(`${data.type}.enabled must be a boolean`);
  return enabled;
}

/** Saved components leave out what has its default, since that is what the game assumes. */
export function omitDefaults<T extends ComponentData>(
  data: T,
  defaults: Readonly<Record<string, unknown>>,
): T {
  const kept = Object.entries(data).filter(
    ([name, value]) => !(Object.hasOwn(defaults, name) && valuesEqual(value, defaults[name])),
  );
  return Object.fromEntries(kept) as T;
}

/**
 * Points a saved component to other objects, by their ids, or to other
 * files, by their paths.
 */
export function remapComponentIds(
  data: ComponentData,
  remap: (text: string) => string | null,
): ComponentData {
  const { type, ...values } = data;
  return { type, ...mapComponentReferences(type, values, remap) };
}

/**
 * Base class for everything attached to a GameObject.
 *
 * A component's state is a set of named properties holding plain data (numbers, strings,
 * arrays, plain objects). All changes go through {@link setProperties}, which records the old
 * and new values. That is what makes every component undoable, saveable and observable without
 * extra code: a new component only declares its properties.
 */
export abstract class Component<P extends ComponentProps = ComponentProps> {
  abstract readonly type: string;
  private owner: GameObject | null = null;
  private readonly props: P;

  constructor(initial: P) {
    this.props = cloneValue(initial);
  }

  get gameObject(): GameObject | null {
    return this.owner;
  }

  /** False for a component that was switched off. Components without the property are always on. */
  get enabled(): boolean {
    return this.props['enabled'] !== false;
  }

  /** True for components that have the `enabled` property, which is all but the Transform. */
  get canBeDisabled(): boolean {
    return Object.hasOwn(this.props, 'enabled');
  }

  /** @internal Called by GameObject when the component is attached or detached. */
  setOwner(owner: GameObject | null): void {
    this.owner = owner;
  }

  getProperty<K extends keyof P & string>(key: K): Readonly<P[K]> {
    return this.props[key];
  }

  /** Names of the properties this component stores. */
  get propertyNames(): string[] {
    return Object.keys(this.props);
  }

  /**
   * Changes one or more properties and reports them as a single change.
   * @param source Who made the change, so that the originator can ignore its own echo.
   */
  setProperties(values: Partial<P>, source?: unknown): void {
    this.applyValues(values, source);
  }

  setProperty<K extends keyof P & string>(key: K, value: P[K], source?: unknown): void {
    this.applyValues({ [key]: value }, source);
  }

  /** Points the component to something else: from the id of an object or the path of an asset. */
  remapReferences(next: ReadonlyMap<string, string>): void {
    this.applyValues(mapComponentReferences(this.type, this.props, (old) => next.get(old) ?? old));
  }

  /**
   * @internal Sets properties by name without type checks. Used by undo/redo, which only knows
   * property names and values recorded earlier.
   */
  applyValues(values: Record<string, unknown>, source?: unknown): void {
    const changes: PropertyChange[] = [];
    for (const [property, value] of Object.entries(values)) {
      if (!Object.hasOwn(this.props, property) || value === undefined) continue;
      const oldValue = this.props[property];
      if (valuesEqual(oldValue, value)) continue;
      const newValue = cloneValue(value);
      (this.props as ComponentProps)[property] = newValue;
      changes.push({ property, oldValue, newValue });
    }
    if (changes.length > 0) this.owner?.notifyComponentChanged(this, changes, source);
  }

  /** Every property, also those that {@link toJSON} leaves out while they have their default. */
  allProperties(): ComponentData {
    return { type: this.type, ...cloneValue(this.props) };
  }

  /** How the component is saved. */
  toJSON(): ComponentData {
    return this.allProperties();
  }
}
