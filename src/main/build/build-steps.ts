// Runs the steps that packages add to a build. Their code is in the window of the editor, and what
// they make goes through here: nothing of theirs touches the folders of an earlier build.
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type {
  BuildOptions,
  BuildStepAnswer,
  BuildStepCall,
  BuildStepChoice,
  StepFolder,
} from '../../shared/build';
import type { ListedFile } from '../../shared/project-files';
import { resolveInside } from '../projects/paths';
import { listFiles, type MadeStep } from './build-game';

/** A step of a package that may take part in builds. */
export interface WantedStep extends BuildStepChoice {
  packageTitle: string;
  /** The folder of the package. */
  folder: string;
}

export interface BuildStepsHost {
  /** Asks the window to run a step. It answers with {@link BuildSteps.answer}. */
  send(call: BuildStepCall): void;
  /** Tells the window that nobody waits for a step anymore. */
  stop(id: string): void;
  /** Shows what a step does. */
  progress(title: string, message: string, part: number | null): void;
}

interface RunningStep {
  id: string;
  step: WantedStep;
  call: BuildStepCall;
  resolve(answer: Exclude<BuildStepAnswer, { error: string }>): void;
  reject(error: Error): void;
}

export class BuildSteps {
  /** One at a time, as they can need what another made. */
  private running: RunningStep | null = null;
  private readonly warnings = new Map<string, string[]>();

  /**
   * @param root The folder of the project.
   * @param signal Stops them.
   */
  constructor(
    private readonly root: string,
    private readonly steps: readonly WantedStep[],
    private readonly options: BuildOptions,
    private readonly signal: AbortSignal,
    private readonly host: BuildStepsHost,
  ) {}

  /** Has the steps get ready before anything is built. @returns Texts that name files to keep. */
  async prepare(): Promise<string[]> {
    const needed: string[] = [];
    for (const step of this.steps) {
      needed.push(...(await this.ask(step, 'prepare', null, null)).needed);
    }
    return needed;
  }

  /**
   * Runs the steps on a game that is built.
   * @param game Its folder.
   * @param output A folder for what the steps make.
   */
  async run(game: string, output: string): Promise<MadeStep[]> {
    const made: MadeStep[] = [];
    for (const step of this.steps) {
      const folder = join(output, step.key);
      await mkdir(folder, { recursive: true });
      const { details } = await this.ask(step, 'run', game, folder);
      const { key, title, packageTitle, destination } = step;
      made.push({
        ...{ key, title, packageTitle, destination, folder, details },
        warnings: this.warnings.get(key) ?? [],
      });
    }
    return made;
  }

  /** Call with how a step went. An answer that nobody waits for is ignored. */
  answer(id: string, answer: BuildStepAnswer): void {
    const { running } = this;
    if (running?.id !== id) return;
    const { key, title, packageTitle } = running.step;
    if ('error' in answer) {
      running.reject(new Error(`“${title}” of ${packageTitle} failed. ${answer.error}`));
      return;
    }
    const known = this.warnings.get(key) ?? [];
    this.warnings.set(key, [...known, ...answer.warnings]);
    running.resolve(answer);
  }

  tell(id: string, message: string, part: number | null): void {
    if (this.running?.id === id) this.host.progress(this.running.step.title, message, part);
  }

  async list(id: string, folder: StepFolder): Promise<ListedFile[]> {
    const root = this.folderOf(id, folder);
    const paths = await listFiles(root);
    return Promise.all(
      paths.map(async (path) => ({ path, size: (await stat(join(root, path))).size })),
    );
  }

  async read(id: string, folder: StepFolder, path: string): Promise<Uint8Array> {
    const file = this.locate(id, folder, path);
    try {
      return new Uint8Array(await readFile(file));
    } catch (error) {
      throw new Error(`There is no file ${path} in the build, or it cannot be read.`, {
        cause: error,
      });
    }
  }

  async write(id: string, path: string, contents: string | Uint8Array): Promise<void> {
    const file = this.locate(id, 'output', path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  }

  /**
   * Copies a file or folder into what a step makes.
   * @param from Relative to the project, or absolute in the project, the package or the build.
   */
  async copy(id: string, from: string, to: string): Promise<void> {
    const target = this.locate(id, 'output', to);
    const { step, call } = this.need(id);
    const places = [this.root, step.folder, call.game, call.output];
    const source = places
      .map((place) => (place === null ? null : resolveInside(place, from)))
      .find((path) => path !== null);
    if (!source) throw new Error(`${from} is not in the project, the package or the build.`);
    try {
      await mkdir(dirname(target), { recursive: true });
      await cp(source, target, { recursive: true });
    } catch (error) {
      throw new Error(`${from} could not be copied. ${(error as Error).message}`, { cause: error });
    }
  }

  private ask(
    step: WantedStep,
    phase: BuildStepCall['phase'],
    game: string | null,
    output: string | null,
  ): Promise<{ needed: string[]; details: string }> {
    this.signal.throwIfAborted();
    const { version, minify, scenes, startScene } = this.options;
    const id = randomUUID();
    const call: BuildStepCall = {
      ...{ id, key: step.key, phase, version, minify, scenes, startScene, game, output },
      options: step.options,
    };
    return new Promise((resolve, reject) => {
      const end = (): void => {
        this.signal.removeEventListener('abort', stop);
        this.running = null;
      };
      const stop = (): void => {
        end();
        this.host.stop(id);
        reject(this.signal.reason as Error);
      };
      this.signal.addEventListener('abort', stop);
      this.running = {
        ...{ id, step, call },
        resolve: (answer) => (end(), resolve(answer)),
        reject: (error) => (end(), reject(error)),
      };
      this.host.progress(step.title, '', null);
      this.host.send(call);
    });
  }

  private need(id: string): RunningStep {
    if (this.running?.id === id) return this.running;
    throw new Error('This step of the build is over.');
  }

  private folderOf(id: string, folder: StepFolder): string {
    const path = this.need(id).call[folder];
    if (path === null) throw new Error('The game is not built yet.');
    return path;
  }

  private locate(id: string, folder: StepFolder, path: string): string {
    const root = this.folderOf(id, folder);
    const file = resolveInside(root, path);
    if (file === null || file === root) throw new Error(`${path} is no path in the build.`);
    return file;
  }
}
