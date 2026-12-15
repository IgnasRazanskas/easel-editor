import { Component, type ComponentData } from '../component';

const TYPE_PREFIX = 'script:';

export interface ScriptProps {
  [key: string]: unknown;
  enabled: boolean;
  /** Attribute values by name. The project's script says what type each of them has. */
  attributes: Record<string, unknown>;
}

/** The component type of a script, e.g. `rotate` → `script:rotate`. */
export function scriptType(name: string): string {
  return TYPE_PREFIX + name;
}

/** The script a component type stands for, e.g. `script:rotate` → `rotate`. Null for others. */
export function scriptNameFromType(type: string): string | null {
  return type.startsWith(TYPE_PREFIX) ? type.slice(TYPE_PREFIX.length) : null;
}

/**
 * A PlayCanvas script from the project. Every script is its own component type, so an object
 * can have several scripts but, like in PlayCanvas, each of them only once.
 *
 * The component only holds data and does not need the script to exist: scenes keep the values of
 * scripts that were renamed or have an error.
 */
export class ScriptComponent extends Component<ScriptProps> {
  readonly type: string;

  constructor(
    readonly scriptName: string,
    props: Partial<ScriptProps> = {},
  ) {
    super({ enabled: props.enabled ?? true, attributes: props.attributes ?? {} });
    this.type = scriptType(scriptName);
  }

  get enabled(): boolean {
    return this.getProperty('enabled');
  }
  get attributes(): Readonly<Record<string, unknown>> {
    return this.getProperty('attributes');
  }

  setAttribute(name: string, value: unknown): void {
    this.setProperties({ attributes: { ...this.attributes, [name]: value } });
  }

  /** Points attributes that refer to a copied object to the copy instead. */
  remapObjects(newIds: ReadonlyMap<string, string>): void {
    const remap = (value: unknown): unknown => {
      if (typeof value === 'string') return newIds.get(value) ?? value;
      if (Array.isArray(value)) return value.map(remap);
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v)]));
    };
    this.setProperties({ attributes: remap(this.attributes) as Record<string, unknown> });
  }

  static fromJSON(data: ComponentData): ScriptComponent {
    const name = scriptNameFromType(data.type);
    const { enabled = true, attributes = {} } = data;
    if (!name) throw new TypeError(`"${data.type}" does not name a script`);
    if (typeof enabled !== 'boolean') throw new TypeError(`${data.type}.enabled must be a boolean`);
    if (typeof attributes !== 'object' || attributes === null || Array.isArray(attributes)) {
      throw new TypeError(`${data.type}.attributes must be an object`);
    }
    return new ScriptComponent(name, {
      enabled,
      attributes: attributes as Record<string, unknown>,
    });
  }
}
