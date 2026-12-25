import type {
  CodeCheckState,
  CodePosition,
  CodeProblem,
  GameMessage,
  StackFrame,
} from '../../../shared/problems';
import { placesIn } from '../../../main/play/runtime/stack.js';
import { Emitter } from '../core/events';
import type { GameObject } from '../core/game-object';

export type Severity = GameMessage['severity'];

/** One row of the Console panel. */
export interface ConsoleEntry {
  /** The same for the same problem after another check, so that it stays selected. */
  key: string;
  severity: Severity;
  text: string;
  /** What found it, such as `Code` or `Game 1`. */
  origin: string;
  /** Where it is, for people. Empty if that is not known. */
  place: string;
  /** What double-clicking goes to. */
  target: CodePosition | GameObject | null;
  /** The calls that led to what a game printed, the innermost first. Empty for problems. */
  stack: readonly StackFrame[];
  count: number;
  /** Null for problems, which last until they are solved. */
  time: number | null;
}

/** Older messages of games are dropped. */
const MAX_GAME_ENTRIES = 1000;

/** How the main process names a place in what is wrong with a project. */
const PLACE = /^([^\s:][^:\n]*\.\w+):(\d+): /;

/**
 * Everything the Console panel lists: what is wrong now in the project, its code and the open
 * scene, and after that what the games printed.
 */
export class ConsoleLog {
  readonly events = new Emitter<{ changed: void }>();
  private code: CodeCheckState = { isChecking: false, problems: [], failure: null };
  private project: readonly string[] = [];
  private scene: readonly ConsoleEntry[] = [];
  private packages: readonly ConsoleEntry[] = [];
  private game: ConsoleEntry[] = [];
  private nextKey = 0;

  get isChecking(): boolean {
    return this.code.isChecking;
  }

  get entries(): readonly ConsoleEntry[] {
    return [...this.problems(), ...this.game];
  }

  /**
   * What the line at the bottom shows: an error before a warning, and among those what a game
   * printed last before what is wrong in the project. Null if there is neither.
   */
  get latest(): ConsoleEntry | null {
    const problems = this.problems();
    for (const severity of ['error', 'warning'] as const) {
      const isIt = (entry: ConsoleEntry): boolean => entry.severity === severity;
      const found = this.game.findLast(isIt) ?? problems.find(isIt);
      if (found) return found;
    }
    return null;
  }

  setCode(state: CodeCheckState): void {
    this.code = state;
    this.events.emit('changed', undefined);
  }

  /** @param problems Everything that is wrong with the files, as the user is told. */
  setProject(problems: readonly string[]): void {
    this.project = problems;
    this.events.emit('changed', undefined);
  }

  setScene(entries: readonly ConsoleEntry[]): void {
    const old = this.scene;
    // Also if they are the same: their objects are other ones in a scene that was read again.
    this.scene = entries;
    const isSame = entries.length === old.length && entries.every((e, i) => e.key === old[i]!.key);
    if (!isSame) this.events.emit('changed', undefined);
  }

  /** @param entries What went wrong in the packages that extend the editor. */
  setPackages(entries: readonly ConsoleEntry[]): void {
    this.packages = entries;
    this.events.emit('changed', undefined);
  }

  addGame(messages: readonly GameMessage[]): void {
    for (const { player, severity, text, position, stack, source, count, time } of messages) {
      const origin = `Game ${player}`;
      const place = position ? placeOf(position) : (source?.replace(/(:\d+):\d+$/, '$1') ?? '');
      const calls = callsOf(stack);
      const isSame = (e: ConsoleEntry): boolean =>
        e.severity === severity &&
        e.origin === origin &&
        e.place === place &&
        callsOf(e.stack) === calls;
      // One line of code can fail in many ways, so it has one row for each way to get there. What
      // it logs can all matter.
      const index =
        position && severity !== 'log'
          ? this.game.findIndex(isSame)
          : this.game.findLastIndex(
              (e, i) => i === this.game.length - 1 && isSame(e) && e.text === text,
            );
      const same = this.game[index];
      if (same) {
        // The newest is last, which the line at the bottom shows.
        this.game.splice(index, 1);
        this.game.push({ ...same, text, target: position, stack, count: same.count + count, time });
        continue;
      }
      const key = `game:${this.nextKey++}`;
      const target = position;
      this.game.push({ key, severity, text, origin, place, target, stack, count, time });
    }
    if (this.game.length > MAX_GAME_ENTRIES) this.game = this.game.slice(-MAX_GAME_ENTRIES);
    this.events.emit('changed', undefined);
  }

  /** Forgets what games printed. Problems of the project stay until they are solved. */
  clearGame(): void {
    if (this.game.length === 0) return;
    this.game = [];
    this.events.emit('changed', undefined);
  }

  private problems(): ConsoleEntry[] {
    return [...this.projectEntries(), ...this.codeEntries(), ...this.packages, ...this.scene];
  }

  private codeEntries(): ConsoleEntry[] {
    const { problems, failure } = this.code;
    const entries = onePerLine(problems).map((problem) =>
      standingEntry('Code', problem.severity, problem.message, placeOf(problem), problem),
    );
    if (failure === null) return entries;
    const text = `The code could not be checked: ${failure}`;
    return [standingEntry('Code', 'warning', text, '', null), ...entries];
  }

  private projectEntries(): ConsoleEntry[] {
    const checked = new Set(this.code.problems.map(({ path, line }) => `${path}:${line}`));
    return this.project.flatMap((problem) => {
      const [start, path, line] = PLACE.exec(problem) ?? [];
      if (!start || !path) return [standingEntry('Project', 'error', problem, '', null)];
      // Reading the attributes of scripts finds the same syntax errors as checking the code.
      if (checked.has(`${path}:${line}`)) return [];
      checked.add(`${path}:${line}`);
      const target = { path, line: Number(line), column: 1 };
      const text = problem.slice(start.length);
      return [standingEntry('Project', 'error', text, `${path}:${line}`, target)];
    });
  }
}

/** What is wrong in a package. Goes to the first line of a script that it names. */
export function packageEntry(title: string, text: string): ConsoleEntry {
  const places = placesIn(text);
  const [first] = places;
  const place = first ? placeOf(first) : title;
  return { ...standingEntry('Package', 'error', text, place, first ?? null), stack: places };
}

/** A problem that is listed until it is solved. */
export function standingEntry(
  origin: string,
  severity: Severity,
  text: string,
  place: string,
  target: ConsoleEntry['target'],
): ConsoleEntry {
  const id = target && 'id' in target ? target.id : '';
  const key = [origin, severity, place, id, text].join('|');
  return { key, severity, text, origin, place, target, stack: [], count: 1, time: null };
}

function callsOf(stack: readonly StackFrame[]): string {
  return stack.map(placeOf).join('\n');
}

function placeOf({ path, line }: CodePosition): string {
  return `${path}:${line}`;
}

/** The first error of each line, or its first warning if it has no error. In the given order. */
function onePerLine(problems: readonly CodeProblem[]): CodeProblem[] {
  const lines = new Map<string, CodeProblem>();
  for (const problem of problems) {
    const key = `${problem.path}:${problem.line}`;
    const kept = lines.get(key);
    if (!kept || (kept.severity !== 'error' && problem.severity === 'error')) {
      lines.set(key, problem);
    }
  }
  return [...lines.values()];
}
