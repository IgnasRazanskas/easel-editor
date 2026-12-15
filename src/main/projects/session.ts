import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectContents, ProjectInfo } from '../../shared/project';
import { ProjectScanner } from './scanner';

/** The project that is open in the editor, and what was last found in its folder. */
export class ProjectSession {
  private readonly scanner: ProjectScanner;
  private latest: Promise<ProjectContents>;

  constructor(readonly project: ProjectInfo) {
    this.scanner = new ProjectScanner(project.path);
    this.latest = this.scan();
  }

  contents(): Promise<ProjectContents> {
    return this.latest;
  }

  /** Scans the folder again. Resolves to the new contents, or to null if nothing changed. */
  async refresh(): Promise<ProjectContents | null> {
    const previous = this.latest;
    // Wait for a scan that is still running, so scans never overlap.
    const next = previous.then(() => this.scan());
    this.latest = next;
    const contents = await next;
    const isSame = JSON.stringify(await previous) === JSON.stringify(contents);
    return isSame ? null : contents;
  }

  /** Where scene dialogs start: files in `public` can be loaded by the game. */
  get sceneFolder(): string {
    const folders = ['public/scenes', 'public'].map((folder) => join(this.project.path, folder));
    return folders.find((folder) => existsSync(folder)) ?? this.project.path;
  }

  private async scan(): Promise<ProjectContents> {
    try {
      return await this.scanner.scan();
    } catch (error) {
      const problem = `Could not read the project: ${(error as Error).message}`;
      return { scripts: [], assets: [], problems: [problem] };
    }
  }
}
