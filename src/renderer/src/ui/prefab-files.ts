import type { EaselBridge } from '../../../shared/ipc';
import { PUBLIC_FOLDER, type ProjectFile } from '../../../shared/project';
import { sceneNameFromPath, type Editor } from '../core/editor';
import { refreshSceneFile } from '../core/prefabs/instances';
import type { Prefab } from '../core/prefabs/prefab';

/**
 * Writes prefabs to the project's folder when they change in the editor.
 *
 * Scenes contain a copy of the prefabs in them, so the game can load them without the prefab
 * files. The scenes of the project that are not open are therefore updated as well.
 */
export class PrefabFiles {
  /** Prefabs that are being written or wait for it, by path. */
  private readonly unsaved = new Map<string, Prefab>();
  private saving: Promise<void> | null = null;
  /** The ids of prefabs whose files are new, but not yet in the scenes that have them. */
  private readonly outdated = new Set<string>();

  constructor(
    private readonly editor: Editor,
    private readonly bridge: EaselBridge,
    private readonly notify: (message: string) => void,
  ) {
    editor.library.prefabs.events.on('edited', (prefabs) => {
      for (const prefab of prefabs) this.unsaved.set(prefab.path, prefab);
      this.saving ??= this.saveAll();
    });
  }

  /**
   * Brings the files of other prefabs and scenes up to date after the files of these prefabs changed,
   * which the library has to know already.
   * @param paths Below `public`.
   */
  updateUsers(paths: readonly string[]): void {
    const { library } = this.editor;
    const { prefabs } = library;
    const changed = prefabs.all.filter(({ path }) => paths.includes(path));
    if (changed.length === 0) return;
    for (const { id } of changed) this.outdated.add(id);
    for (const prefab of prefabs.all) {
      if (library.readOnlyReason(prefab.path) !== null) continue;
      if (changed.some(({ id }) => id !== prefab.id && prefabs.dependsOn(prefab.id, id))) {
        this.unsaved.set(prefab.path, prefab);
      }
    }
    this.saving ??= this.saveAll();
  }

  /** Resolves once everything is written. */
  async settled(): Promise<void> {
    while (this.saving) await this.saving;
  }

  /** Replaces files that were read before the editor was done writing them. */
  withUnsaved(files: readonly ProjectFile[]): ProjectFile[] {
    const unsaved = [...this.unsaved.values()].map((p) => this.editor.library.prefabFile(p));
    return [...files.filter((file) => !this.unsaved.has(file.path)), ...unsaved];
  }

  private async saveAll(): Promise<void> {
    // More can change while files are being written.
    while (this.unsaved.size > 0 || this.outdated.size > 0) {
      const saved = new Set(this.outdated);
      this.outdated.clear();
      for (const [path, prefab] of this.unsaved) {
        await this.save(prefab);
        saved.add(prefab.id);
        // Unless it changed again in the meantime; then it is written once more.
        if (this.unsaved.get(path) === prefab) this.unsaved.delete(path);
      }
      await this.updateScenes(saved);
    }
    this.saving = null;
  }

  private async save(prefab: Prefab): Promise<void> {
    const { path, contents } = this.editor.library.prefabFile(prefab);
    try {
      await this.bridge.writeProjectFile({ path: PUBLIC_FOLDER + path, contents });
    } catch (error) {
      this.notify(`Could not save ${path}: ${String(error)}`);
    }
  }

  /** Updates the scenes that have one of these prefabs in them, except for the open one. */
  private async updateScenes(prefabs: ReadonlySet<string>): Promise<void> {
    const { library } = this.editor;
    const updated: string[] = [];
    try {
      for (const { path, contents } of await this.bridge.readScenesWithPrefabs()) {
        if (this.isOpen(path) || ![...prefabs].some((id) => contents.includes(id))) continue;
        const next = refreshSceneFile(contents, library.prefabs.find, (s) => library.schemasFor(s));
        if (next === null) continue;
        await this.bridge.writeProjectFile({ path, contents: next });
        updated.push(sceneNameFromPath(path));
      }
    } catch (error) {
      this.notify(`Could not update the prefabs in other scenes: ${String(error)}`);
    }
    if (updated.length > 0) this.notify(`Updated prefabs in other scenes: ${updated.join(', ')}`);
  }

  /** @param path Relative to the project, with forward slashes. */
  private isOpen(path: string): boolean {
    const open = this.editor.document.path?.replaceAll('\\', '/').toLowerCase();
    return open?.endsWith(`/${path.toLowerCase()}`) ?? false;
  }
}
