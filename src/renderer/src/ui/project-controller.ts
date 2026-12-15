import type { EaselBridge } from '../../../shared/ipc';
import type { ProjectContents } from '../../../shared/project';
import type { Editor } from '../core/editor';
import type { DocumentController } from './document-controller';
import { PrefabFiles } from './prefab-files';

/**
 * Loads the project the editor was opened for, and keeps its scripts, assets and prefabs up to
 * date. The main process looks for changes in the project's folder whenever the editor gets focus.
 */
export class ProjectController {
  private problems: readonly string[] = [];
  private readonly prefabFiles: PrefabFiles;

  constructor(
    private readonly editor: Editor,
    private readonly documents: DocumentController,
    private readonly bridge: EaselBridge,
    private readonly notify: (message: string) => void,
  ) {
    this.prefabFiles = new PrefabFiles(editor, bridge, notify);
  }

  async load(): Promise<void> {
    // Listen first, so no change is missed while the project loads.
    this.bridge.onProjectChanged((contents) => this.reload(contents));
    try {
      const open = await this.bridge.getProject();
      if (!open) return;
      this.show(open.contents);
      this.documents.openProject(open.project.name, open.scene);
    } catch (error) {
      this.notify(`Could not load the project: ${String(error)}`);
    }
  }

  private reload(contents: ProjectContents): void {
    const before = JSON.stringify(this.editor.library.scripts);
    this.show(contents);
    if (JSON.stringify(contents.scripts) !== before) this.notify('Scripts reloaded');
  }

  private show(contents: ProjectContents): void {
    this.editor.library.setContents(contents);
    const prefabs = this.prefabFiles.withUnsaved(contents.prefabs);
    const all = [...contents.problems, ...this.editor.prefabs.load(prefabs)];
    // Only tell about new problems, not again each time another file changes.
    const problems = all.filter((p) => !this.problems.includes(p));
    if (problems.length > 0) this.notify(summarize(problems));
    this.problems = all;
  }
}

const MAX_SHOWN_PROBLEMS = 3;

function summarize(problems: readonly string[]): string {
  const shown = problems.slice(0, MAX_SHOWN_PROBLEMS);
  const rest = problems.length - shown.length;
  return [...shown, ...(rest > 0 ? [`…and ${rest} more`] : [])].join('\n');
}
