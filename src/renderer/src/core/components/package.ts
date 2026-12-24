import {
  packageOfType,
  readComponentValues,
  type ComponentType,
} from '../../../../shared/component-types';
import type { JsonObject } from '../../../../shared/scripts';
import { Component, omitDefaults, type ComponentData } from '../component';
import { cloneValue } from '../values';

const types = new Map<string, ComponentType>();

/** Takes over the types of components that the packages of the open project add. */
export function setPackageTypes(next: readonly ComponentType[]): void {
  types.clear();
  for (const type of next) types.set(type.type, type);
}

/** The types of components that the packages of the open project add. */
export function listPackageTypes(): ComponentType[] {
  return [...types.values()];
}

export function findPackageType(type: string): ComponentType | undefined {
  return types.get(type);
}

/*
 * The fields as they are saved, and the overrides below, are properties of their own. No field can
 * have such a name.
 */
const SAVED = '$saved';
const OVERRIDES = '$overrides';

/**
 * A component of a type that a package adds.
 *
 * It keeps what was read from the file, and asks the package's type what that means each time. So a
 * scene can be opened, changed and saved while the package is missing, and packages can come and go
 * while it is open. A component that cannot be understood is a placeholder, see {@link problem}: it
 * is saved exactly as it was read.
 */
export class PackageComponent extends Component {
  constructor(
    readonly type: string,
    saved: Readonly<Record<string, unknown>> = {},
  ) {
    super({ [SAVED]: saved, [OVERRIDES]: null });
  }

  /** The name of the package that has the type. */
  get packageName(): string {
    return packageOfType(this.type) ?? this.type;
  }

  /** What is saved, without the type. */
  get saved(): Readonly<Record<string, unknown>> {
    return super.getProperty(SAVED);
  }

  /**
   * For a placeholder in an instance of a prefab: the names of the fields that the instance changed,
   * as its file says. They cannot be worked out without the type, because the prefab may have
   * changed since. Null if comparing the two tells.
   */
  get savedOverrides(): readonly string[] | null {
    return super.getProperty(OVERRIDES) as string[] | null;
  }

  setSavedOverrides(names: readonly string[] | null): void {
    this.applyValues({ [OVERRIDES]: names });
  }

  /** Why this is only a placeholder. Null if it can be used. */
  get problem(): string | null {
    const values = this.read();
    return typeof values === 'string' ? values : null;
  }

  override get enabled(): boolean {
    return this.saved['enabled'] !== false;
  }

  override get canBeDisabled(): boolean {
    return this.problem === null;
  }

  override get propertyNames(): string[] {
    return Object.keys(withoutType(this.allProperties()));
  }

  override getProperty<K extends string>(key: K): Readonly<unknown> {
    return this.allProperties()[key] as Readonly<unknown>;
  }

  /** Changes some fields. Undo and redo bring back everything that was saved, to the letter. */
  override applyValues(values: Record<string, unknown>, source?: unknown): void {
    if (Object.hasOwn(values, SAVED) || Object.hasOwn(values, OVERRIDES)) {
      super.applyValues(values, source);
      return;
    }
    const current = withoutType(this.allProperties());
    const known = Object.entries(values).filter(
      ([name, value]) => Object.hasOwn(current, name) && value !== undefined,
    );
    this.replaceValues({ ...current, ...Object.fromEntries(known) }, source);
  }

  /** Sets every field. Those that are left out get their default, or are gone. */
  replaceValues(values: Readonly<Record<string, unknown>>, source?: unknown): void {
    const saved = withoutType(compact({ ...values, type: this.type }));
    super.applyValues({ [SAVED]: saved, [OVERRIDES]: null }, source);
  }

  /** What {@link problem} says about a placeholder, or else the values of all fields. */
  private read(): JsonObject | string {
    return readValues({ ...this.saved, type: this.type });
  }

  /** The values of all fields, or what is saved if this is a placeholder. */
  override allProperties(): ComponentData {
    const values = this.read();
    return { type: this.type, ...cloneValue(typeof values === 'string' ? this.saved : values) };
  }

  override toJSON(): ComponentData {
    return compact({ ...cloneValue(this.saved), type: this.type });
  }

  static fromJSON(data: ComponentData): PackageComponent {
    return new PackageComponent(data.type, withoutType(compact(data)));
  }
}

function withoutType(data: ComponentData): Record<string, unknown> {
  const values: Record<string, unknown> = { ...data };
  delete values['type'];
  return values;
}

/** The values of all fields of a saved component, or why they cannot be told. */
function readValues(data: ComponentData): JsonObject | string {
  const type = types.get(data.type);
  if (!type) return `Needs the package ${packageOfType(data.type) ?? data.type}`;
  try {
    return readComponentValues(type, data);
  } catch (error) {
    return (error as Error).message;
  }
}

/** The names that a field has or had. Another name is only itself. */
export function namesOfField(type: string, name: string): string[] {
  const field = types.get(type)?.fields.find((other) => other.name === name);
  return [name, ...(field?.was ?? [])];
}

/** Whether a saved component can be used, or would be a placeholder. */
export function isPlaceholder(data: ComponentData): boolean {
  return packageOfType(data.type) !== null && typeof readValues(data) === 'string';
}

/** A component as it is saved: without what has its default, unless nobody knows what that is. */
function compact(data: ComponentData): ComponentData {
  const { type, ...saved } = data;
  const values = readValues(data);
  if (typeof values === 'string') return { type, ...saved };
  const { fields } = types.get(type)!;
  const defaults = Object.fromEntries(fields.map((field) => [field.name, field.default]));
  return omitDefaults({ type, ...values }, { enabled: true, ...defaults });
}
