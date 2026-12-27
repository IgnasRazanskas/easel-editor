import { ANIM_EVENTS_FILE, animEventsToJson } from '../../../shared/anim-events';
import type { EaselBridge } from '../../../shared/ipc';
import { GAME_SETTINGS_FILE } from '../../../shared/game-settings';
import { PUBLIC_FOLDER, type ProjectContents } from '../../../shared/project';
import { TEXTURE_SETTINGS_FILE, textureSettingsToJson } from '../../../shared/texture-settings';
import type { DocumentStore } from '../core/document-store';
import type { ProjectLibrary } from '../core/project-library';
import { reasonOf } from './reason-of';

/** How long to wait before a file is written again, in milliseconds, while a value is dragged. */
const PAUSE = 200;

/** How long not to repeat why a file cannot be changed, in milliseconds, while a value is dragged. */
const QUIET = 3000;

/**
 * Writes materials, post-processing profiles, animation graphs, the settings of images and the events
 * of clips to the project's folder when they are changed in the editor.
 */
export class AssetFiles {
  /** What is in the files that still have to be written, by their path below `public`. */
  private readonly unsaved = new Map<string, () => string>();
  private saving: Promise<void> | null = null;
  private refusedAt = -Infinity;

  constructor(
    private readonly library: ProjectLibrary,
    private readonly bridge: Pick<EaselBridge, 'writeProjectFile'>,
    private readonly notify: (message: string) => void,
  ) {
    this.watch(library.materials);
    this.watch(library.postProcessing);
    this.watch(library.animGraphs);
    this.watch(library.sprites);
    library.events.on('game-settings-edited', () =>
      this.save(GAME_SETTINGS_FILE, () => JSON.stringify(library.game, null, 2) + '\n'),
    );
    library.events.on('texture-settings-edited', () =>
      this.save(TEXTURE_SETTINGS_FILE, () => textureSettingsToJson(library.textureSettings)),
    );
    library.events.on('anim-events-edited', () =>
      this.save(ANIM_EVENTS_FILE, () => animEventsToJson(library.animEvents)),
    );
  }

  /** Resolves once everything is written. */
  async settled(): Promise<void> {
    while (this.saving) await this.saving;
  }

  /** Replaces what was read before the editor was done writing it. */
  withUnsaved(contents: ProjectContents): ProjectContents {
    if (this.unsaved.size === 0) return contents;
    const documents = (contents.documents ?? []).map((file) => {
      const unsaved = this.unsaved.get(file.path);
      return unsaved ? { path: file.path, contents: unsaved() } : file;
    });
    const isUnsaved = this.unsaved.has(TEXTURE_SETTINGS_FILE);
    const textureSettings = isUnsaved ? this.library.textureSettings : contents.textureSettings;
    return {
      ...contents,
      documents,
      ...(textureSettings ? { textureSettings } : {}),
      ...(this.unsaved.has(ANIM_EVENTS_FILE) ? { animEvents: this.library.animEvents } : {}),
      ...(this.unsaved.has(GAME_SETTINGS_FILE) ? { gameSettings: this.library.game } : {}),
    };
  }

  private watch<T extends object>(store: DocumentStore<T>): void {
    store.events.on('edited', (document) =>
      this.save(document.path, () => store.contentsOf(document)),
    );
    store.events.on('refused', (reason) => {
      const now = performance.now();
      if (now - this.refusedAt > QUIET) this.notify(reason);
      this.refusedAt = now;
    });
  }

  private save(path: string, contents: () => string): void {
    this.unsaved.set(path, contents);
    this.saving ??= this.saveAll();
  }

  private async saveAll(): Promise<void> {
    while (this.unsaved.size > 0) {
      for (const [path, contents] of [...this.unsaved]) {
        const text = contents();
        try {
          await this.bridge.writeProjectFile({ path: PUBLIC_FOLDER + path, contents: text });
        } catch (error) {
          this.notify(`Could not save ${path}: ${reasonOf(error)}`);
          this.unsaved.delete(path);
          continue;
        }
        // Unless it changed again in the meantime; then it is written once more.
        if (contents() === text) this.unsaved.delete(path);
      }
      if (this.unsaved.size > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE));
    }
    this.saving = null;
  }
}
