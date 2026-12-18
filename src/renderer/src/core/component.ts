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

/**
 * Reads the `enabled` field of a saved component, which is on when it is left out.
 * @throws TypeError if it is not a boolean.
 */
export function readEnabled(data: ComponentData): boolean {
  const { enabled = true } = data;
  if (typeof enabled !== 'boolean') throw new TypeError(`${data.type}.enabled must be a boolean`);
  return enabled;
}

/** Saved components say `enabled` only when they are off, since that is what the game assumes. */
export function omitEnabledWhenOn<T extends ComponentData>(data: T): T {
  if (data['enabled'] !== true) return data;
  const rest: ComponentData = { ...data };
  delete rest['enabled'];
  return rest as T;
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
