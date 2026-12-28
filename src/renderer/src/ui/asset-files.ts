import type { EaselBridge } from '../../../shared/ipc';
import { PUBLIC_FOLDER } from '../../../shared/project';
import type { ProjectLibrary } from '../core/project-library';
import { reasonOf } from './reason-of';

/** How long to wait before changes are told again, in milliseconds, while a value is dragged. */
const PAUSE = 200;

/** How long not to repeat why a file cannot be changed, in milliseconds, while a value is dragged. */
const QUIET = 3000;

/**
 * Saves materials, post-processing profiles, animation graphs, sprites, and the tags and settings of
 * assets when the user asks for it. Until then, it tells the main process what is not saved, which
 * shows it in the games that run and keeps a copy in case Easel closes unexpectedly.
 */
export class AssetFiles {
  private isOutdated = false;
  private telling: Promise<void> | null = null;
  private saving: Promise<unknown> = Promise.resolve();
  private refusedAt = -Infinity;
  private hasProblem = false;

  constructor(
    private readonly library: ProjectLibrary,
    private readonly bridge: Pick<EaselBridge, 'writeProjectFile' | 'setUnsavedAssets'>,
    private readonly notify: (message: string) => void,
  ) {
    const { materials, postProcessing, animGraphs, sprites } = library;
    for (const { events } of [materials, postProcessing, animGraphs, sprites]) {
      events.on('refused', (reason) => {
        const now = performance.now();
        if (now - this.refusedAt > QUIET) this.notify(reason);
        this.refusedAt = now;
      });
    }
    library.events.on('unsaved-edited', () => {
      this.isOutdated = true;
      this.telling ??= this.tellAll();
    });
  }

  /**
   * Saves changes of assets.
   * @param paths Only of these. All by default.
   * @returns Whether that worked. If not, the user was told why.
   */
  save(paths?: readonly string[]): Promise<boolean> {
    // One after the other, as two assets can have something in the same file.
    const saved = this.saving.then(() => this.write(paths && new Set(paths)));
    this.saving = saved;
    return saved;
  }

  /** Resolves once everything that is being saved is written, and games get what is not saved. */
  async settled(): Promise<void> {
    await this.saving;
    while (this.telling) await this.telling;
  }

  private async write(only?: ReadonlySet<string>): Promise<boolean> {
    let isSaved = true;
    for (const file of this.library.unsavedFiles(only)) {
      const { path, contents } = file;
      try {
        await this.bridge.writeProjectFile({ path: PUBLIC_FOLDER + path, contents });
        this.library.saved(file);
      } catch (error) {
        isSaved = false;
        this.notify(`Could not save ${path}: ${reasonOf(error)}`);
      }
    }
    return isSaved;
  }

  private async tellAll(): Promise<void> {
    await Promise.resolve(); // one action can change several things
    while (this.isOutdated) {
      this.isOutdated = false;
      const files = this.library.unsavedFiles().map(({ path, contents }) => ({ path, contents }));
      try {
        await this.bridge.setUnsavedAssets({ files, assets: [...this.library.unsaved].sort() });
      } catch (error) {
        console.error(error);
        if (!this.hasProblem) this.notify(`Games do not show unsaved files: ${reasonOf(error)}`);
        this.hasProblem = true; // say it once
      }
      if (this.isOutdated) await new Promise((resolve) => setTimeout(resolve, PAUSE));
    }
    this.telling = null;
  }
}
