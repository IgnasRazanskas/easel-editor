import type { ConsoleInPlay } from '../../../shared/package-play';
import type { CodePosition } from '../../../shared/problems';
import { joined, lastOf, type ProgramOutput } from '../../../shared/programs';
import type { Layout } from '../ui/layout';
import { OutputView } from '../ui/output-view';
import type { Added, ConsoleOptions, Consoles, OutputConsole, Program } from './editor-api';

/** How much of a console Play windows show, in characters. */
const MAX_IN_PLAY = 50_000;

const NOTHING = 'Nothing was printed yet.';

/** What one console has, apart from its panel. */
class ConsoleEntry {
  private _problem: string | null = null;
  private _status: string | null = null;
  private _empty = NOTHING;
  private _inPlay = false;
  private output: ProgramOutput[] = [];
  private length = 0;
  key = '';

  constructor(
    readonly packageTitle: string,
    readonly title: string,
    private readonly all: PackageConsoles,
  ) {}

  /** Whether Play windows show it. */
  get inPlay(): boolean {
    return this._inPlay;
  }

  set inPlay(inPlay: boolean) {
    if (inPlay === this._inPlay) return;
    this._inPlay = inPlay;
    this.all.onPlay();
  }

  get status(): string | null {
    return this._status;
  }

  set status(status: string | null) {
    if (status === this._status) return;
    this._status = status;
    if (this.inPlay) this.all.onPlay();
  }

  get empty(): string {
    return this._empty;
  }

  set empty(empty: string) {
    if (empty === this._empty) return;
    this._empty = empty;
    if (this.inPlay) this.all.onPlay();
  }

  get problem(): string | null {
    return this._problem;
  }

  set problem(problem: string | null) {
    if (problem === this._problem) return;
    this._problem = problem;
    this.all.onProblems();
    if (this.inPlay) this.all.onPlay();
  }

  write(text: string, isError: boolean): void {
    this.output.push({ text, isError });
    this.length += text.length;
    if (this.length > 2 * MAX_IN_PLAY) {
      this.output = this.lastOutput;
      this.length = MAX_IN_PLAY;
    }
    if (this.inPlay) this.all.onPlay();
  }

  clear(): void {
    this.output = [];
    this.length = 0;
    if (this.inPlay) this.all.onPlay();
  }

  get lastOutput(): ProgramOutput[] {
    return lastOf(joined(this.output), MAX_IN_PLAY);
  }
}

/** The consoles of all packages, for the Console panel and the Play windows. */
export class PackageConsoles {
  private readonly entries = new Set<ConsoleEntry>();

  /**
   * @param onProblems Called when another problem is shown in a console.
   * @param onPlay Called with each change of what Play windows show.
   */
  constructor(
    readonly onProblems: () => void,
    readonly onPlay: () => void,
  ) {}

  /** What the consoles say is wrong now. */
  get problems(): { title: string; text: string }[] {
    return [...this.entries].flatMap(({ packageTitle, title, problem }) =>
      problem === null ? [] : [{ title: packageTitle, text: `${title}: ${problem}` }],
    );
  }

  get inPlay(): ConsoleInPlay[] {
    return [...this.entries]
      .filter(({ inPlay }) => inPlay)
      .map(({ key, title, status, problem, empty, lastOutput }) => ({
        ...{ key, title, status, problem, empty },
        output: lastOutput,
      }));
  }

  add(entry: ConsoleEntry): void {
    this.entries.add(entry);
    if (entry.inPlay) this.onPlay();
  }

  remove(entry: ConsoleEntry): void {
    entry.problem = null;
    this.entries.delete(entry);
    entry.inPlay = false;
  }
}

/**
 * Makes the consoles of one package.
 * @param open Shows a place in the code editor.
 * @param add Adds something with an id to the package, and gives the id among those of all packages.
 */
export function createConsoles(
  packageTitle: string,
  all: PackageConsoles,
  layout: Pick<Layout, 'addPackagePanel' | 'removePackagePanel' | 'show' | 'isActive'>,
  open: (place: CodePosition) => void,
  add: (kind: string, id: string, cleanup: (id: string) => () => void) => Added,
): Consoles {
  return {
    add({ id, title, inPlay = false, empty = NOTHING }: ConsoleOptions): OutputConsole {
      const view = new OutputView(empty, open);
      const entry = new ConsoleEntry(packageTitle, title, all);
      Object.assign(entry, { inPlay, empty });
      const panel = (): `package:${string}` => `package:${entry.key}`;
      let isRemoved = false;
      let isMidLine = false;
      let followed: Added[] = [];
      // It is a panel like a view, so they share their ids.
      const added = add('view', id, (key) => {
        entry.key = key;
        const body = layout.addPackagePanel(panel(), {
          title,
          beside: 'console',
          opens: false,
          // Once the panel is on the page again.
          onShow: () => queueMicrotask(() => view.followOutput()),
        });
        body.classList.add('output-panel');
        body.append(view.element);
        all.add(entry);
        return () => {
          isRemoved = true;
          view.dispose();
          layout.removePackagePanel(panel());
          all.remove(entry);
        };
      });
      const leave = (): void => {
        for (const listener of followed.splice(0)) listener.remove();
      };
      const write = (text: string, isError = false): void => {
        if (isRemoved || text === '') return;
        isMidLine = !text.endsWith('\n');
        view.write(text, isError);
        entry.write(text, isError);
      };
      const showProblem = (problem: string | null): void => {
        if (isRemoved) return;
        entry.problem = problem ? String(problem) : null;
        view.showProblem(entry.problem);
      };
      return {
        write,
        print: (line, isError) => write(`${isMidLine ? '\n' : ''}${line}\n`, isError),
        clear() {
          if (isRemoved) return;
          isMidLine = false;
          view.clear();
          entry.clear();
        },
        get problem() {
          return entry.problem;
        },
        set problem(problem) {
          showProblem(problem);
        },
        get status() {
          return entry.status;
        },
        set status(status) {
          if (!isRemoved) entry.status = status ? String(status) : null;
        },
        get empty() {
          return entry.empty;
        },
        set empty(empty) {
          if (isRemoved) return;
          entry.empty = String(empty);
          view.emptyText = entry.empty;
        },
        get inPlay() {
          return entry.inPlay;
        },
        set inPlay(inPlay) {
          if (!isRemoved) entry.inPlay = inPlay === true;
        },
        follow(program: Program) {
          leave();
          for (const { text, isError } of program.output) write(text, isError);
          showProblem(program.problem);
          followed = [program.onOutput(write), program.onEnd(() => showProblem(program.problem))];
        },
        show: () => layout.show(panel()),
        get isShown() {
          return layout.isActive(panel());
        },
        remove() {
          leave();
          added.remove();
        },
      };
    },
  };
}
