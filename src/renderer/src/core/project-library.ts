import type { ProjectAsset, ProjectContents } from '../../../shared/project';
import type { JsonValue, ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import { ScriptComponent } from './components/script';
import { Emitter } from './events';
import type { Scene } from './scene';

/** How PlayCanvas describes an attribute, so it can convert the stored value. */
export interface AttributeSchema {
  type: string;
  array?: true;
  schema?: (AttributeSchema & { name: string; default: JsonValue })[];
}

export interface ScriptSchema {
  attributes: Record<string, AttributeSchema>;
}

export interface ProjectLibraryEvents {
  changed: void;
}

/** The scripts and assets of the open project. Empty until its folder has been scanned. */
export class ProjectLibrary {
  readonly events = new Emitter<ProjectLibraryEvents>();
  private _scripts: readonly ScriptInfo[] = [];
  private _assets: readonly ProjectAsset[] = [];

  get scripts(): readonly ScriptInfo[] {
    return this._scripts;
  }
  get assets(): readonly ProjectAsset[] {
    return this._assets;
  }

  setContents(contents: Pick<ProjectContents, 'scripts' | 'assets'>): void {
    this._scripts = contents.scripts;
    this._assets = contents.assets;
    this.events.emit('changed', undefined);
  }

  findScript(name: string): ScriptInfo | undefined {
    return this._scripts.find((s) => s.name === name);
  }

  /** A component for a script, with the attribute values the script declares. */
  createScript(name: string): ScriptComponent {
    const attributes: Record<string, unknown> = {};
    for (const attribute of this.findScript(name)?.attributes ?? []) {
      // Curves cannot be edited yet; left out, the game keeps the one written in the script.
      if (attribute.type !== 'curve') attributes[attribute.name] = attribute.default;
    }
    return new ScriptComponent(name, { attributes });
  }

  /**
   * Attribute types of the scripts a scene uses. They are saved with the scene: the game does not
   * read the JSDoc the types come from, so it could not tell a color from a list of numbers.
   */
  schemasFor(scene: Scene): Record<string, ScriptSchema> {
    const schemas: Record<string, ScriptSchema> = {};
    for (const object of scene.objects()) {
      for (const component of object.components) {
        if (!(component instanceof ScriptComponent)) continue;
        const script = this.findScript(component.scriptName);
        if (!script || schemas[script.name]) continue;
        const attributes = script.attributes.map((a) => [a.name, toSchema(a)] as const);
        schemas[script.name] = { attributes: Object.fromEntries(attributes) };
      }
    }
    return schemas;
  }
}

function toSchema(attribute: ScriptAttribute): AttributeSchema {
  const schema: AttributeSchema = { type: attribute.type };
  if (attribute.array) schema.array = true;
  if (attribute.schema) {
    schema.schema = attribute.schema.map((field) => ({
      name: field.name,
      default: field.default,
      ...toSchema(field),
    }));
  }
  return schema;
}
