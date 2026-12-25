import { editorCodeUrl } from '../../../shared/asset-url';
import { EDITOR_MODULES } from '../../../shared/editor-modules';
import {
  packageTitle,
  withNeeded,
  type LocalPackage,
  type PackageEditorCode,
} from '../../../shared/packages';
import { reasonOf } from '../ui/reason-of';
import type { RunningPackage } from './create-easel';
import type { Easel } from './editor-api';
import type { LinkedPackages } from './linked-packages';
import { PackageScope } from './package-scope';

/** Something that went wrong in the editor code of a package. */
export interface PackageProblem {
  /** The title of the package. */
  title: string;
  text: string;
}

export interface ExtensionHostOptions {
  createEasel(about: RunningPackage, scope: PackageScope): Easel;
  /** Gets to know the packages of the project before those start or stop. */
  packages: Pick<LinkedPackages, 'update'>;
  /** Imports a module. */
  load(url: string): Promise<unknown>;
  /** Asks the user whether a package may extend the editor. {@link ExtensionHost.update} tells. */
  ask(name: string): Promise<unknown>;
  /** Gets all problems of the packages that run now, each time there are others. */
  showProblems(problems: PackageProblem[]): void;
  notify(message: string): void;
}

/** A package that fails with every move of the mouse must not fill the Console. */
const MAX_PROBLEMS = 20;

/** Also starts again when it can do more, as it asked for what it can do when it started. */
const stateOf = ({ version, can = [] }: PackageEditorCode): string => [version, ...can].join(' ');

interface Running {
  /** See {@link stateOf}. */
  state: string;
  title: string;
  scope: PackageScope;
  problems: string[];
}

/**
 * Runs the editor code of the packages that the open project links and the user allowed, and asks
 * about those that the user did not decide about. A package starts again when its code changes.
 */
export class ExtensionHost {
  private links: readonly LocalPackage[] = [];
  private isReady = false;
  private readonly running = new Map<string, Running>();
  /** Packages that the user was asked about since the project was opened. */
  private readonly asked = new Set<string>();
  /** One thing after the other, so that a package never runs twice. */
  private work: Promise<void> = Promise.resolve();
  private loads = 0;

  constructor(private readonly options: ExtensionHostOptions) {}

  /** Call when the packages of the project may have changed. */
  update(links: readonly LocalPackage[]): void {
    this.links = links;
    this.options.packages.update(links);
    if (this.isReady) this.sync();
  }

  /** Call once the project is open, which packages can expect. */
  start(): void {
    this.isReady = true;
    this.sync();
  }

  /** Resolves when everything that was asked for until now is done. */
  settled(): Promise<void> {
    return this.work;
  }

  private sync(): void {
    this.work = this.work.then(() => this.apply()).catch(console.error);
  }

  private async apply(): Promise<void> {
    const present = this.links.filter(({ linked, available }) => linked && available);
    const wanted = present.filter(({ editor }) => editor?.allowed && !editor.noCode);
    const changed = new Set<string>();
    for (const [name, { state, scope }] of this.running) {
      const link = wanted.find((item) => item.name === name);
      if (link?.editor && stateOf(link.editor) === state) continue;
      if (link) changed.add(name);
      this.running.delete(name);
      scope.stop();
      this.showProblems();
    }
    for (const link of wanted) {
      if (this.running.has(link.name)) continue;
      await this.run(link);
      if (changed.has(link.name)) this.options.notify(`${packageTitle(link)} reloaded`);
    }
    const waiting = present.filter(({ editor }) => editor?.allowed === null || editor?.asks);
    const comesWithOther = (item: LocalPackage): boolean =>
      waiting.some((other) => withNeeded(present, other.name).slice(1).includes(item));
    // Those that come with another are part of the question about that one.
    for (const { name } of [
      ...waiting.filter((item) => !comesWithOther(item)),
      ...waiting.filter(comesWithOther),
    ]) {
      if (this.asked.has(name)) continue;
      for (const { name: other } of withNeeded(present, name)) this.asked.add(other);
      await this.options.ask(name);
    }
  }

  private async run(link: LocalPackage): Promise<void> {
    const { name, info, api } = link;
    const editor = link.editor!;
    const title = packageTitle(link);
    const codeVersion = editor.version;
    const problems: string[] = [];
    const scope = new PackageScope(name, (error) => {
      console.error(`${title}:`, error);
      const text = reasonOf(error);
      if (problems.includes(text) || problems.length >= MAX_PROBLEMS) return;
      problems.push(text);
      this.showProblems();
      this.options.notify(`${title}: ${text}`);
    });
    this.running.set(name, { state: stateOf(editor), title, scope, problems });
    try {
      const url = editorCodeUrl(name, codeVersion, ++this.loads);
      const module = (await this.options.load(url)) as Record<string, unknown>;
      const { activate, [EDITOR_MODULES.styles]: styles } = module;
      if (typeof activate !== 'function') {
        throw new Error('Its editor code does not export a function named activate.');
      }
      const about = {
        ...{ name, title, version: info?.version ?? '', codeVersion, api, editor },
        folder: link.folder ?? '',
      };
      const easel = this.options.createEasel(about, scope);
      if (typeof styles === 'string' && styles !== '') easel.views.addStyle(styles);
      // Half of a package is of no use, so nothing of it stays when it cannot start.
      const stop = scope.run(
        () => (activate as (easel: Easel) => unknown)(easel),
        () => scope.stop(),
      );
      const addStop = (cleanup: unknown): void => {
        if (typeof cleanup === 'function') scope.add(cleanup as () => void);
      };
      // It is not waited for: a package can take as long as it wants to get something ready.
      if (stop instanceof Promise) stop.then(addStop, () => undefined);
      else addStop(stop);
    } catch (error) {
      scope.report(error);
      scope.stop();
    }
  }

  private showProblems(): void {
    this.options.showProblems(
      [...this.running.values()].flatMap(({ title, problems }) =>
        problems.map((text) => ({ title, text })),
      ),
    );
  }
}
