import type { RecoveryBridge, RecoveryInfo, RecoveryKind } from '../../../shared/ipc';
import { toProjectPath } from '../../../shared/project';
import type { Editor, PrefabFocus } from '../core/editor';
import type { Scene } from '../core/scene';
import { SceneSnapshots, type Pace } from '../core/scene-snapshots';
import { reasonOf } from './reason-of';

/** How long changes wait, in milliseconds, so that those made together are written together. */
const WAIT = 5000;
/** Large scenes are written less often: each million characters makes them wait a second longer. */
const WAIT_PER_CHARACTER = 0.001;
/** How long a piece of the work may take, in milliseconds. A frame at 60 Hz has 16. */
const PIECE = 4;
/** An editor that is never idle still gets to the next piece after this many milliseconds. */
const LONGEST_REST = 1000;
/** How many characters are sent at once. */
const PART_LENGTH = 256 * 1024;

/** Works while the editor has nothing else to do, and never during an edit such as a drag. */
export class IdlePace implements Pace {
  private end = 0;

  constructor(private readonly isEditing: () => boolean) {}

  get isOver(): boolean {
    return performance.now() >= this.end;
  }

  async rest(): Promise<void> {
    do {
      await new Promise<void>((resolve) => {
        requestIdleCallback(() => resolve(), { timeout: LONGEST_REST });
      });
    } while (this.isEditing());
    this.end = performance.now() + PIECE;
  }
}

/** Keeps a copy of the open scene, or of the open prefab, for as long as it has unsaved changes. */
class UnsavedCopy {
  /** Null while there is nothing that is not saved. */
  private info: RecoveryInfo | null = null;
  private snapshots: SceneSnapshots | null = null;
  /** Whether something changed since the last copy was started. */
  private isChanged = false;
  /** What the last copy says about the scene. Null if there is none. */
  private written: string | null = null;
  /** Whether there can be a copy, also one from last time or one that is not complete. */
  private mayExist = true;
  /** Counts the times that it was cleared, which stops a copy that is being written. */
  private round = 0;
  private wait = WAIT;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isWriting = false;

  constructor(
    private readonly kind: RecoveryKind,
    private readonly editor: Editor,
    private readonly bridge: RecoveryBridge,
    private readonly pace: Pace,
    private readonly onProblem: (error: unknown) => void,
  ) {}

  /**
   * @param scene What is open. Null if nothing is.
   * @param info Null if it is as in its file.
   */
  follow(scene: Scene | null, info: RecoveryInfo | null): void {
    this.info = info;
    if (this.snapshots && this.snapshots.scene !== scene) {
      this.snapshots.dispose();
      this.snapshots = null;
    }
    if (!scene || !info) return this.clear();
    // It stays after the scene is saved, as most of its texts will be the same next time.
    if (!this.snapshots) {
      this.snapshots = new SceneSnapshots(scene, this.editor.library, () => {
        this.isChanged = true;
        this.schedule();
      });
      this.isChanged = true;
    }
    this.schedule();
  }

  private clear(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.round += 1;
    this.written = null;
    if (!this.mayExist) return;
    this.mayExist = false;
    this.bridge.clear(this.kind).catch(this.onProblem);
  }

  private schedule(): void {
    if (!this.info || this.timer !== undefined || this.isWriting) return;
    if (!this.isChanged && this.written === JSON.stringify(this.info)) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.write();
    }, this.wait);
  }

  private async write(): Promise<void> {
    const { round, snapshots } = this;
    this.isWriting = true;
    try {
      await this.pace.rest();
      this.isChanged = false;
      const texts = await snapshots?.take(this.pace);
      const { info } = this;
      if (!texts || !info || this.round !== round) return;
      let length = 0;
      for (let start = 0; start < texts.length;) {
        const isFirst = start === 0;
        let end = start;
        for (let size = 0; end < texts.length && size < PART_LENGTH; end += 1) {
          size += texts[end]!.length;
        }
        const text = texts.slice(start, end).join('');
        start = end;
        length += text.length;
        this.mayExist = true;
        await this.bridge.write({
          kind: this.kind,
          info: isFirst ? info : null,
          text,
          isLast: end === texts.length,
        });
        await this.pace.rest();
        if (this.round !== round) return;
      }
      this.written = JSON.stringify(info);
      this.wait = WAIT + length * WAIT_PER_CHARACTER;
    } catch (error) {
      // The next change tries again.
      if (this.round === round) this.written = JSON.stringify(this.info);
      this.onProblem(error);
    } finally {
      this.isWriting = false;
      this.schedule();
    }
  }
}

/**
 * Keeps copies of the open scene and prefab while they have unsaved changes, to restore them if Easel
 * closes unexpectedly. Their files stay as they are. It does its work in pieces that nobody notices.
 */
export class Autosave {
  private readonly scene: UnsavedCopy;
  private readonly prefab: UnsavedCopy;
  private hasProblem = false;

  constructor(
    private readonly editor: Editor,
    bridge: RecoveryBridge,
    notify: (message: string) => void,
    pace: Pace = new IdlePace(() => editor.openScenes().some(([, history]) => history.isInEdit)),
  ) {
    const onProblem = (error: unknown): void => {
      console.error(error);
      if (this.hasProblem) return; // say it once
      this.hasProblem = true;
      notify(`Unsaved changes are not kept in case Easel crashes: ${reasonOf(error)}`);
    };
    this.scene = new UnsavedCopy('scene', editor, bridge, pace, onProblem);
    this.prefab = new UnsavedCopy('prefab', editor, bridge, pace, onProblem);
  }

  /** Call when the project is open, with everything restored that was not saved last time. */
  start(): void {
    const update = (): void => this.update();
    for (const event of [
      'document-changed',
      'prefab-mode-changed',
      'prefab-focus-changed',
    ] as const) {
      this.editor.events.on(event, update);
    }
    update();
  }

  private update(): void {
    const { document, documentScene, focus, scene } = this.editor;
    const { name, path, dirty } = document;
    const info = { name, path, prefab: null, instance: null };
    this.scene.follow(documentScene, dirty ? info : null);
    this.prefab.follow(focus && scene, focus?.dirty ? this.describePrefab(focus) : null);
  }

  private describePrefab({ prefab: id, root, instance }: PrefabFocus): RecoveryInfo {
    const prefab = this.editor.library.prefabs.find(id);
    return {
      name: prefab?.name ?? root.name,
      path: prefab ? toProjectPath(prefab.path) : null,
      prefab: id,
      instance: instance?.id ?? null,
    };
  }
}
