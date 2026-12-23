import { watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import type { CodeCheckState } from '../../shared/problems';

export type CheckResult = Pick<CodeCheckState, 'problems' | 'failure'>;

/** Files are often written in several steps, and several at a time. */
const WAIT_MS = 300;

/**
 * Keeps the problems in the code of a project up to date: checks it when asked to, and whenever
 * something in its `src` folder changes, so a file that is saved in the code editor is checked while
 * Easel is behind it. Checks run one at a time, in a worker.
 */
export class CodeCheck {
  private state: CodeCheckState = { isChecking: false, problems: [], failure: null };
  private worker: Worker | null = null;
  private watcher: FSWatcher | null = null;
  private timer: NodeJS.Timeout | undefined;
  /** Something can have changed since the running check started. */
  private isOutdated = false;
  private isDisposed = false;

  /**
   * @param startWorker Starts `check-code-worker.ts` for the project.
   * @param onChange Called with every change of {@link read}.
   */
  constructor(
    private readonly root: string,
    private readonly startWorker: () => Worker,
    private readonly onChange: (state: CodeCheckState) => void,
  ) {}

  read(): CodeCheckState {
    return this.state;
  }

  /** Checks the code soon. Costs little if nothing changed. */
  request(): void {
    if (this.isDisposed) return;
    this.watch();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), WAIT_MS);
  }

  dispose(): void {
    this.isDisposed = true;
    clearTimeout(this.timer);
    this.watcher?.close();
    this.worker?.terminate().catch(console.error);
  }

  private run(): void {
    if (this.state.isChecking) {
      this.isOutdated = true;
      return;
    }
    this.isOutdated = false;
    this.update({ isChecking: true });
    try {
      this.worker ??= this.listenTo(this.startWorker());
      this.worker.postMessage('check');
    } catch (error) {
      this.finish({ problems: [], failure: (error as Error).message });
    }
  }

  private listenTo(worker: Worker): Worker {
    worker.on('message', (result: CheckResult) => this.finish(result));
    // It ends then, for example when it runs out of memory. The next check starts another one.
    worker.on('error', (error) => {
      if (this.worker !== worker) return;
      this.worker = null;
      this.finish({ problems: [], failure: (error as Error).message });
    });
    return worker;
  }

  private finish(result: CheckResult): void {
    if (this.isDisposed) return;
    this.update({ ...result, isChecking: false });
    if (this.isOutdated) this.request();
  }

  private update(changes: Partial<CodeCheckState>): void {
    this.state = { ...this.state, ...changes };
    this.onChange(this.state);
  }

  /** Not possible for a project without the folder. Then it is checked only when asked to. */
  private watch(): void {
    if (this.watcher) return;
    try {
      const watcher = watch(join(this.root, 'src'), { recursive: true }, () => this.request());
      watcher.on('error', () => {
        watcher.close();
        if (this.watcher === watcher) this.watcher = null;
      });
      this.watcher = watcher;
    } catch {
      this.watcher = null;
    }
  }
}
