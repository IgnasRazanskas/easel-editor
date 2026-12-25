import {
  checkToolInput,
  lengthOfTools,
  MAX_ALL_TOOLS,
  MAX_PACKAGE_TOOLS,
  schemaOf,
  toolNameOf,
  type PackageTool,
} from '../../../shared/package-tools';
import type { Added, Ai, AiTool } from './editor-api';
import type { PackageScope } from './package-scope';

/** All other tools wait for the one that is running. */
const MAX_MINUTES = 5;
/** The programs of the chats cut off much longer results. */
const MAX_RESULT = 40_000;

interface AddedTool {
  about: PackageTool;
  scope: PackageScope;
  run(input: Record<string, unknown>): Promise<string>;
}

/** The tools that packages add to those of Easel for the AI of the AI Code panel. */
export class PackageAi {
  /** By what the AI calls them, in the order they were added. */
  private readonly added = new Map<string, AddedTool>();
  private offered: AddedTool[] = [];
  private isWaiting = false;

  /** @param show Tells the main process which there are, each time there are others. */
  constructor(private readonly show: (tools: PackageTool[]) => void) {}

  /** Runs the tool that the AI calls by this name. Undefined if there is none. */
  find(
    name: string,
  ): { changes: boolean; run: (input: Record<string, unknown>) => Promise<string> } | undefined {
    const tool = this.offered.find(({ about }) => about.name === name);
    return tool && { changes: tool.about.changes, run: (input) => tool.run(input) };
  }

  /**
   * @param add Adds something under an id of the package.
   * @param check Throws if the package may not do this.
   */
  createAi(
    title: string,
    scope: PackageScope,
    add: (kind: string, id: string, cleanup: () => () => void) => Added,
    check: () => void,
  ): Ai {
    return {
      addTool: (tool) => {
        check();
        const about = describeTool(tool, scope.name, title);
        const own = [...this.added.values()].filter((other) => other.scope === scope);
        const length = lengthOfTools([...own.map((other) => other.about), about]);
        if (length > MAX_PACKAGE_TOOLS) {
          throw new Error(
            `The descriptions of all tools of a package can have ${MAX_PACKAGE_TOOLS} characters together. With ${tool.name} they have ${length}.`,
          );
        }
        return add('tool for the AI', tool.name, () => this.add(about, tool, scope));
      },
    };
  }

  private add(about: PackageTool, tool: AiTool, scope: PackageScope): () => void {
    const { name } = about;
    const other = this.added.get(name);
    if (other) throw new Error(`${other.about.package} already has a tool ${name}.`);
    const gone = new AbortController();
    const inputs = structuredClone(tool.input ?? []);
    this.added.set(name, {
      ...{ about, scope },
      run: async (input) => runTool(tool, checkToolInput(inputs, input), gone.signal),
    });
    this.update();
    return () => {
      gone.abort(new Error('The package of this tool was changed or stopped meanwhile.'));
      this.added.delete(name);
      this.update();
    };
  }

  /** Once for all tools that a package adds in one go. */
  private update(): void {
    if (this.isWaiting) return;
    this.isWaiting = true;
    queueMicrotask(() => {
      this.isWaiting = false;
      const before = this.offered;
      this.offered = [];
      const abouts = (): PackageTool[] => this.offered.map(({ about }) => about);
      for (const tool of this.added.values()) {
        if (lengthOfTools([...abouts(), tool.about]) <= MAX_ALL_TOOLS) this.offered.push(tool);
        else {
          const text = `The AI does not get the tool ${tool.about.name}, because the packages of this project have too many.`;
          tool.scope.report(new Error(text));
        }
      }
      const isSame =
        before.length === this.offered.length &&
        before.every((tool, i) => tool === this.offered[i]);
      if (!isSame) this.show(abouts());
    });
  }
}

function describeTool(tool: AiTool, packageName: string, packageTitle: string): PackageTool {
  const name = toolNameOf(packageName, tool.name);
  for (const field of ['title', 'description'] as const) {
    if (typeof tool[field] === 'string' && tool[field].trim() !== '') continue;
    throw new Error(`The tool ${tool.name} needs a "${field}".`);
  }
  return {
    ...{ package: packageName, name, title: `${packageTitle}: ${tool.title}` },
    description: tool.description,
    inputSchema: schemaOf(tool.input ?? []),
    changes: tool.readOnly !== true,
  };
}

/** Rejects when it takes too long, or when the package stops. */
async function runTool(
  tool: AiTool,
  input: Record<string, unknown>,
  gone: AbortSignal,
): Promise<string> {
  const over = new AbortController();
  const signal = AbortSignal.any([gone, over.signal]);
  const timer = setTimeout(
    () => over.abort(new Error(`The tool took longer than ${MAX_MINUTES} minutes.`)),
    MAX_MINUTES * 60_000,
  );
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });
  try {
    signal.throwIfAborted();
    const work = Promise.resolve(tool.run(input as Parameters<AiTool['run']>[0], { signal }));
    return resultText(await Promise.race([work, stopped]));
  } catch (error) {
    console.error(error); // the AI gets the message, and this has the stack
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function resultText(result: unknown): string {
  const text = typeof result === 'string' ? result : (JSON.stringify(result) as string | undefined);
  if (!text) return 'Done.';
  return text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}… The rest is left out.` : text;
}
