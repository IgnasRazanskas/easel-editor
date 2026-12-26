import type { AppPart, BuildStepAnswer, BuildStepCall, StepFolder } from '../../../shared/build';
import { readOptionFields } from '../../../shared/component-types';
import type { BuildStepsBridge } from '../../../shared/ipc';
import { PUBLIC_FOLDER } from '../../../shared/project';
import type { PackageStep } from '../ui/build-steps';
import { icon as easelIcon } from '../ui/icons';
import { reasonOf } from '../ui/reason-of';
import type { Added, AppProgram, Build, BuildFolder, BuildStart, BuildStep } from './editor-api';
import { plainly } from './programs';
import { pictureOf } from './ui-kit';

/** A step can tell how far it is for each file it makes, which nobody can read that fast. */
const PROGRESS_EVERY = 100;

interface AddedStep extends PackageStep {
  prepare: BuildStep['prepare'];
  needs: BuildStep['needs'];
  run: BuildStep['run'];
  /** Aborted when the package takes it away. */
  gone: AbortController;
}

function partOf(app: true | AppProgram): AppPart {
  if (app === true) return { program: null, args: [] };
  return { program: app.program.replace(/\.exe$/i, ''), args: (app.args ?? []).map(String) };
}

/** The steps that packages add to builds. The main process says when each of them runs. */
export class PackageBuild {
  private readonly added = new Map<string, AddedStep>();
  /** The calls that a build waits for, by their ids. */
  private readonly calls = new Map<string, AbortController>();

  constructor(private readonly bridge: BuildStepsBridge | undefined) {
    bridge?.onCall((call) => void this.answer(bridge, call));
    bridge?.onStop((id) => this.calls.get(id)?.abort(new Error('The build was cancelled.')));
  }

  /** Those of all packages, in the order they were added, which is the one they run in. */
  get steps(): readonly PackageStep[] {
    return [...this.added.values()];
  }

  private async answer(bridge: BuildStepsBridge, call: BuildStepCall): Promise<void> {
    const over = new AbortController();
    this.calls.set(call.id, over);
    let answer: BuildStepAnswer;
    try {
      answer = await this.run(bridge, call, over.signal);
    } catch (error) {
      // The dialog shows what is wrong, and this where.
      if (!over.signal.aborted) console.error(error);
      answer = { error: reasonOf(error) };
    }
    this.calls.delete(call.id);
    // So that nothing of the step goes on once the build does.
    over.abort(new Error('This step of the build is over.'));
    await bridge.answer(call.id, answer).catch(console.error);
  }

  private async run(
    bridge: BuildStepsBridge,
    call: BuildStepCall,
    over: AbortSignal,
  ): Promise<BuildStepAnswer> {
    const { id, key, phase, isOn, version, minify, scenes, startScene, options, system } = call;
    const step = this.added.get(key);
    if (!step) throw new Error('Its package does not run.');
    const signal = AbortSignal.any([over, step.gone.signal]);
    const warnings: string[] = [];
    let latest: [message: string, part: number | null] | null = null;
    const tell = (): void => {
      if (latest && !signal.aborted) bridge.progress(id, ...latest);
      latest = null;
    };
    const start: BuildStart = {
      ...{ version, minify, options, system, signal },
      scenes: scenes.map((scene) => scene.slice(PUBLIC_FOLDER.length)),
      startScene: startScene?.slice(PUBLIC_FOLDER.length) ?? null,
      progress: (message, part) => {
        if (!latest) setTimeout(tell, PROGRESS_EVERY);
        const isKnown = part !== undefined && Number.isFinite(part);
        latest = [String(message), isKnown ? Math.min(1, Math.max(0, part)) : null];
      },
      warn: (message) => void warnings.push(String(message)),
    };
    const gone = new Promise<never>((_, reject) => {
      const { signal } = step.gone;
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
    });
    // It can also stop after the step is over.
    gone.catch(() => undefined);
    if (phase === 'prepare') {
      const prepared = isOn ? await Promise.race([step.prepare?.(start), gone]) : [];
      // After it, as it can change what the step needs.
      const needed = await Promise.race([step.needs?.(start), gone]);
      return {
        needed: [prepared ?? [], needed ?? []].flat().map(String),
        ...{ warnings, details: '' },
      };
    }
    const folderOf = (folder: StepFolder): BuildFolder => ({
      path: call[folder]!.replaceAll('\\', '/'),
      list: () => plainly(bridge.list(id, folder)),
      read: (path) => plainly(bridge.read(id, folder, path)),
      readText: async (path) =>
        new TextDecoder().decode(await plainly(bridge.read(id, folder, path))),
    });
    const game = folderOf('game');
    const output = {
      ...folderOf('output'),
      write: (path: string, contents: string | Uint8Array) =>
        plainly(bridge.write(id, path, contents)),
      copy: (from: string, to: string) => plainly(bridge.copy(id, from, to)),
    };
    const details = await Promise.race([step.run?.({ ...start, game, output }), gone]);
    return { needed: [], warnings, details: typeof details === 'string' ? details : '' };
  }

  /**
   * What one package gets.
   * @param add Adds something under an id that nothing else of its kind has in the package.
   * @param check Throws if the package may not.
   */
  createBuild(
    packageTitle: string,
    add: (kind: string, id: string, cleanup: (id: string) => () => void) => Added,
    check: () => void,
  ): Build {
    return {
      addStep: (options) => {
        check();
        const { id, title, description = '', folder = null, on = true, icon } = options;
        const { prepare, needs, run, app = false } = options;
        if (app !== false && folder !== null) {
          throw new Error(`The step "${id}" is for desktop apps, so it cannot have a folder.`);
        }
        if (!run && (folder !== null || app !== false || !prepare)) {
          throw new Error(`The step "${id}" of the build has no run function.`);
        }
        const fields = readOptionFields(options.options ?? []);
        return add('step of the build', id, (key) => {
          const gone = new AbortController();
          this.added.set(key, {
            ...{ key, packageTitle, title, description, folder, isOn: on, fields },
            app: app === false ? null : partOf(app),
            icon: () => (icon === undefined ? easelIcon('puzzle') : pictureOf(icon)),
            ...{ prepare, needs, run, gone },
          });
          return () => {
            this.added.delete(key);
            gone.abort(new Error('Its package stopped.'));
          };
        });
      },
    };
  }
}
