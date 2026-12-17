import type { AssetTags } from '../../../shared/asset-tags';
import {
  toAssetPath,
  type FileInfo,
  type ProjectAsset,
  type ProjectContents,
  type ProjectFile,
} from '../../../shared/project';
import type { JsonValue, ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import { ScriptComponent, scriptNameFromType } from './components/script';
import { Emitter } from './events';
import { prefabToJSON, type Prefab } from './prefabs/prefab';
import { PrefabLibrary } from './prefabs/prefab-library';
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
  readonly prefabs = new PrefabLibrary();
  private _scripts: readonly ScriptInfo[] = [];
  private _assets: readonly ProjectAsset[] = [];
  private _folders: readonly string[] = [];
  private filesByPath: ReadonlyMap<string, FileInfo> = new Map();
  private _assetTags: Readonly<AssetTags> = {};

  /** The tags of assets by their path, for the assets that have any. */
  get assetTags(): Readonly<AssetTags> {
    return this._assetTags;
  }

  /** The tags of one asset, or of a prefab, given by its path. */
  tagsOf(path: string): readonly string[] {
    return this._assetTags[path] ?? [];
  }

  /** Takes over tags that were just saved, before the folder is read again. */
  setAssetTags(tags: Readonly<AssetTags>): void {
    this._assetTags = tags;
    this.events.emit('changed', undefined);
  }

  get scripts(): readonly ScriptInfo[] {
    return this._scripts;
  }
  get assets(): readonly ProjectAsset[] {
    return this._assets;
  }

  /** Folders that assets and scripts can be in, as paths relative to `public`. */
  get folders(): readonly string[] {
    return this._folders;
  }

  /**
   * All files below `public` and in the folder for scripts, with paths like those of assets. A
   * prefab that was only just made is listed even if its file has not been found yet.
   */
  get files(): readonly FileInfo[] {
    const files = new Map<string, FileInfo>();
    for (const file of this.filesByPath.values()) {
      const path = toAssetPath(file.path);
      if (path !== null) files.set(path, { ...file, path });
    }
    for (const prefab of this.prefabs.all) {
      if (files.has(prefab.path)) continue;
      const size = new TextEncoder().encode(this.prefabFile(prefab).contents).length;
      files.set(prefab.path, { path: prefab.path, size, modified: Date.now() });
    }
    return [...files.values()];
  }

  /** Looks up a file of a script. Unlike {@link files}, by its path relative to the project. */
  findScriptFile(path: string): FileInfo | undefined {
    return this.filesByPath.get(path);
  }

  /** Prefabs are loaded separately, because the open scene has to follow changes to them. */
  setContents({
    scripts,
    assets,
    folders = [],
    files = [],
    assetTags = {},
  }: Pick<ProjectContents, 'scripts' | 'assets'> &
    Partial<Pick<ProjectContents, 'folders' | 'files' | 'assetTags'>>): void {
    this._scripts = scripts;
    this._assets = assets;
    this._folders = folders;
    this._assetTags = assetTags;
    this.filesByPath = new Map(files.map((file) => [file.path, file]));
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
    return this.schemasOf([...scene.objects()].flatMap((o) => o.components));
  }

  /** The contents of a prefab's file. Like a scene, it has everything the game needs. */
  prefabFile(prefab: Prefab): ProjectFile {
    const scripts = this.schemasOf(prefab.objects.flatMap((o) => o.components));
    return { path: prefab.path, contents: prefabToJSON(prefab, scripts) };
  }

  private schemasOf(components: readonly { type: string }[]): Record<string, ScriptSchema> {
    const schemas: Record<string, ScriptSchema> = {};
    for (const { type } of components) {
      const name = scriptNameFromType(type);
      const script = name === null ? undefined : this.findScript(name);
      if (!script || schemas[script.name]) continue;
      const attributes = script.attributes.map((a) => [a.name, toSchema(a)] as const);
      schemas[script.name] = { attributes: Object.fromEntries(attributes) };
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
