import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import type { CodeProblem } from '../../shared/problems';
import { PUBLIC_FOLDER } from '../../shared/project';
import { TSCONFIG, TSCONFIG_FILE } from './typings';

/*
 * Finds errors in the code of a project without running it, with the TypeScript compiler and the
 * project's own `tsconfig.json`, like Visual Studio Code does for the files that are open in it.
 *
 * JavaScript is not type-checked unless the project asks for that. Only what will most likely fail
 * when it runs is reported there, as warnings.
 */

/** Packages that Easel supplies to a project before `npm install`, with their types. */
const SUPPLIED = new Set(['playcanvas', 'vue', '@dimforge/rapier3d-compat', 'vite']);

const CONFIG_FILES = [TSCONFIG_FILE, 'jsconfig.json'];

/** Larger files are bundled libraries, not code someone edits. */
const MAX_FILE_BYTES = 1_000_000;
/** More of them would not help anyone. */
const MAX_PROBLEMS = 500;

/** Not the user's code, even if `tsconfig.json` includes it. */
const IGNORED = /(?:^|\/)(?:node_modules|\.[^/]+)\/|^(?:dist|build|out|coverage)\//;

/** Comes with Easel, so guesses about the code in it help nobody. */
const RUNTIME_FOLDER = 'src/easel/';

/** Marks a script for the `public` folder, where also libraries can be. */
const PUBLIC_SCRIPT =
  /\b(?:createScript|registerScript)\s*\(|\bextends\s+(?:pc\.)?Script(?:Type)?\b/;

/** Errors of TypeScript that are most likely mistakes in JavaScript too. */
const JS_WARNINGS = new Set([
  1192, // Module has no default export
  2304, // Cannot find name
  2305, // Module has no exported member
  2307, // Cannot find module
  2448, // Block-scoped variable used before its declaration
  2551, // Property does not exist. Did you mean …?
  2552, // Cannot find name. Did you mean …?
  2588, // Cannot assign to a constant
  2614, // Module has no exported member. Did you mean the default import?
  2630, // Cannot assign to a function
  2662, // Cannot find name. Did you mean the static member?
  2663, // Cannot find name. Did you mean the instance member?
  2724, // Module has no exported member. Did you mean …?
  18004, // No value exists in scope for the shorthand property
]);
const CANNOT_FIND_MODULE = new Set([2307, 2882]);
const NO_SUCH_PROPERTY = 2339;

/** Written for `@required`. Code editors suggest `@requires`, which is a tag of JSDoc itself. */
const MISTAKEN_REQUIRED = /@requires?\b/i;

interface Config {
  options: ts.CompilerOptions;
  files: string[];
}

/** Checks one project again and again. Only files that changed are read again. */
export class CodeChecker {
  private readonly root: string;
  private files = new Map<string, { stamp: string; file: ts.SourceFile }>();
  private optionsKey = '';
  /** What the last check saw, to know when nothing changed. */
  private seen = '';
  private problems: CodeProblem[] = [];

  constructor(root: string) {
    this.root = resolve(root);
  }

  /** The problems by file and line. */
  check(): CodeProblem[] {
    const problems: CodeProblem[] = [];
    const configs = this.readConfigs(problems);
    const publicScripts = this.publicScripts();
    // Files that were read with other options can differ.
    const optionsKey = JSON.stringify(configs.map(({ options }) => options));
    if (optionsKey !== this.optionsKey) this.files.clear();
    this.optionsKey = optionsKey;

    const used = new Set<string>();
    const seen = [optionsKey, JSON.stringify(problems)];
    const programs = configs.map(({ options, files }, i) => {
      const names = i === 0 ? [...new Set([...files, ...publicScripts])] : files;
      const host = this.createHost(options, used, seen);
      return { names, options, host, program: ts.createProgram(names, options, host) };
    });
    for (const name of used) seen.push(`${name}|${this.files.get(name)?.stamp}`);
    for (const name of this.files.keys()) if (!used.has(name)) this.files.delete(name);
    const key = seen.join('\n');
    if (key === this.seen) return this.problems;

    for (const { names, options, host, program } of programs) {
      const sources = program.getSourceFiles().filter((file) => this.isOwn(program, file));
      const found = new Set<string>();
      for (const file of sources) {
        const all = [
          ...program.getSyntacticDiagnostics(file),
          ...program.getSemanticDiagnostics(file),
        ];
        for (const diagnostic of all) {
          if (this.isResolvedByVite(file, diagnostic)) continue;
          const problem = this.toProblem(file, diagnostic);
          found.add(`${problem.path}:${problem.line}`);
          problems.push(problem);
        }
        problems.push(...this.mistakenTags(file));
      }

      const isGuessed = (name: string): boolean =>
        isJs(name) && !this.pathOf(name).startsWith(RUNTIME_FOLDER);
      const scripts = options.checkJs ? [] : sources.filter((file) => isGuessed(file.fileName));
      if (scripts.length === 0) continue;
      const checked = { ...options, checkJs: true, strict: false };
      const checker = ts.createProgram(names, checked, host);
      for (const { fileName } of scripts) {
        const file = checker.getSourceFile(fileName);
        if (!file) continue;
        for (const diagnostic of checker.getSemanticDiagnostics(file)) {
          if (!this.isLikelyMistake(file, diagnostic)) continue;
          const problem = this.toProblem(file, diagnostic, 'warning');
          if (!found.has(`${problem.path}:${problem.line}`)) problems.push(problem);
        }
      }
    }
    this.seen = key;
    this.problems = sortUnique(problems).slice(0, MAX_PROBLEMS);
    return this.problems;
  }

  /** What to check. A `tsconfig.json` without files of its own can point to others that have. */
  private readConfigs(problems: CodeProblem[]): Config[] {
    const file = CONFIG_FILES.map((name) => join(this.root, name)).find((path) => existsSync(path));
    const configs: Config[] = [];
    const visited = new Set<string>();
    const visit = (name: string): void => {
      const path = name.replaceAll('\\', '/'); // the only kind of path that TypeScript takes here
      if (visited.has(path) || !existsSync(path)) return;
      visited.add(path);
      const source = ts.readJsonConfigFile(path, (json) => readFileSync(json, 'utf8'));
      const { parseDiagnostics } = source as { parseDiagnostics?: ts.DiagnosticWithLocation[] };
      for (const d of parseDiagnostics ?? []) problems.push(this.toProblem(source, d));
      const parsed = ts.parseJsonSourceFileConfigFileContent(
        source,
        ts.sys,
        dirname(path),
        { allowJs: true, noEmit: true, skipLibCheck: true },
        path,
      );
      if (parsed.fileNames.length > 0) configs.push(this.toConfig(parsed));
      for (const reference of parsed.projectReferences ?? []) {
        visit(resolve(ts.resolveProjectReferencePath(reference)));
      }
    };
    if (file) visit(file);
    if (configs.length > 0) return configs;
    const parsed = ts.parseJsonConfigFileContent(TSCONFIG, ts.sys, this.root);
    return [this.toConfig(parsed)];
  }

  private toConfig({ options, fileNames }: ts.ParsedCommandLine): Config {
    const used = { ...options };
    // They are about writing files, which this does not do.
    delete used.composite;
    delete used.incremental;
    delete used.tsBuildInfoFile;
    return { options: used, files: fileNames.filter((name) => fileSize(name) <= MAX_FILE_BYTES) };
  }

  /** Scripts in `public`, which `tsconfig.json` leaves out. The game loads them as they are. */
  private publicScripts(): string[] {
    const folder = join(this.root, PUBLIC_FOLDER);
    if (!existsSync(folder)) return [];
    return ts.sys
      .readDirectory(folder, ['.js', '.mjs'], ['**/node_modules', '**/__packages'])
      .filter((path) => !/\.min\.m?js$/.test(path) && fileSize(path) <= MAX_FILE_BYTES)
      .filter((path) => PUBLIC_SCRIPT.test(ts.sys.readFile(path) ?? ''));
  }

  private createHost(
    options: ts.CompilerOptions,
    used: Set<string>,
    seen: string[],
  ): ts.CompilerHost {
    const host = ts.createCompilerHost(options, true);
    const read = host.getSourceFile.bind(host);
    host.getCurrentDirectory = () => this.root;
    host.getSourceFile = (name, languageVersion, onError) => {
      const stamp = stampOf(name);
      const cached = this.files.get(name);
      used.add(name);
      if (stamp !== null && cached?.stamp === stamp) return cached.file;
      const file = read(name, languageVersion, onError);
      if (file && stamp !== null) this.files.set(name, { stamp, file });
      return file;
    };
    host.resolveModuleNameLiterals = (literals, from, redirected, own, file) =>
      literals.map((literal) => {
        const mode = ts.getModeForUsageLocation(file, literal, own);
        const resolveFrom = (path: string) =>
          ts.resolveModuleName(literal.text, path, own, host, undefined, redirected, mode);
        let result = resolveFrom(from);
        if (!result.resolvedModule && isSupplied(literal.text)) result = resolveFrom(__filename);
        // A file can appear or go without a change in the ones that import it.
        seen.push(`${from}|${literal.text}|${result.resolvedModule?.resolvedFileName}`);
        return result;
      });
    host.resolveTypeReferenceDirectiveReferences = (references, from, redirected, typeOptions) =>
      references.map((reference) => {
        const name = typeof reference === 'string' ? reference : reference.fileName;
        const resolveFrom = (path: string) =>
          ts.resolveTypeReferenceDirective(name, path, typeOptions, host, redirected);
        const result = resolveFrom(from);
        const isFound = result.resolvedTypeReferenceDirective !== undefined;
        return isFound || !isSupplied(name) ? result : resolveFrom(__filename);
      });
    return host;
  }

  private isOwn(program: ts.Program, file: ts.SourceFile): boolean {
    if (file.isDeclarationFile || program.isSourceFileFromExternalLibrary(file)) return false;
    const path = this.pathOf(file.fileName);
    return !path.startsWith('../') && !/^[a-z]:/i.test(path) && !IGNORED.test(path);
  }

  private pathOf(file: string): string {
    return relative(this.root, file).replaceAll('\\', '/');
  }

  /** Vite loads files that TypeScript knows nothing about, such as Vue components. */
  private isResolvedByVite(file: ts.SourceFile, { code, start }: ts.Diagnostic): boolean {
    if (!CANNOT_FIND_MODULE.has(code) || start === undefined) return false;
    const name = nodeAt(file, start);
    if (!name || !ts.isStringLiteralLike(name)) return false;
    const path = name.text.split('?')[0]!;
    if (path.startsWith('.')) return existsSync(resolve(dirname(file.fileName), path));
    const inProject = path.startsWith('/') ? path.slice(1) : null;
    return (
      inProject !== null &&
      [this.root, join(this.root, PUBLIC_FOLDER)].some((folder) =>
        existsSync(join(folder, inProject)),
      )
    );
  }

  /** Whether something that TypeScript finds in JavaScript is worth a warning. */
  private isLikelyMistake(file: ts.SourceFile, diagnostic: ts.Diagnostic): boolean {
    const { code, start, messageText } = diagnostic;
    if (start === undefined) return false;
    const node = nodeAt(file, start);
    if (!node) return false; // in a comment: JSDoc can name types that nobody declares
    if (code === NO_SUCH_PROPERTY) {
      // Such as `pc.Vec5`. What an instance has is not known well enough in JavaScript.
      return /'typeof import\(/.test(textOf(messageText)) && node.getText(file) !== 'app';
    }
    if (!JS_WARNINGS.has(code)) return false;
    if (CANNOT_FIND_MODULE.has(code)) {
      // An alias or plugin in the Vite config can supply any other name.
      const isRelative = ts.isStringLiteralLike(node) && node.text.startsWith('.');
      return isRelative && !this.isResolvedByVite(file, diagnostic);
    }
    // The engine is global while a game runs, and `typeof x` is how code asks whether there is an x.
    return node.getText(file) !== 'pc' && !ts.isTypeOfExpression(node.parent);
  }

  /** Attributes that are not required because of a mistake in the tag, which is ignored. */
  private mistakenTags(file: ts.SourceFile): CodeProblem[] {
    if (!MISTAKEN_REQUIRED.test(file.text)) return [];
    const path = this.pathOf(file.fileName);
    if (path.startsWith(RUNTIME_FOLDER)) return [];
    const problems: CodeProblem[] = [];
    const visit = (node: ts.Node): void => {
      ts.forEachChild(node, visit);
      if (!ts.isPropertyDeclaration(node) && !ts.isAccessor(node)) return;
      const tags = ts.getJSDocTags(node);
      const names = tags.map((tag) => tag.tagName.text.toLowerCase());
      if (!names.includes('attribute') || names.includes('required')) return;
      for (const { tagName } of tags) {
        if (!MISTAKEN_REQUIRED.test(`@${tagName.text}`)) continue;
        const { line, character } = file.getLineAndCharacterOfPosition(tagName.getStart(file));
        problems.push({
          severity: 'warning',
          message: `'@${tagName.text}' does nothing on an attribute. Did you mean '@required'?`,
          path,
          line: line + 1,
          column: character + 1,
        });
      }
    };
    visit(file);
    return problems;
  }

  private toProblem(
    file: ts.SourceFile,
    { start, messageText, category }: ts.Diagnostic,
    severity?: CodeProblem['severity'],
  ): CodeProblem {
    const { line, character } = file.getLineAndCharacterOfPosition(start ?? 0);
    return {
      severity: severity ?? (category === ts.DiagnosticCategory.Error ? 'error' : 'warning'),
      message: textOf(messageText),
      path: this.pathOf(file.fileName),
      line: line + 1,
      column: character + 1,
    };
  }
}

function isJs(name: string): boolean {
  return /\.[cm]?jsx?$/.test(name);
}

function isSupplied(name: string): boolean {
  const parts = name.split('/');
  return SUPPLIED.has(name.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!);
}

function textOf(message: ts.Diagnostic['messageText']): string {
  return ts.flattenDiagnosticMessageText(message, '\n');
}

/** The innermost node that starts at a position. Undefined in comments. */
function nodeAt(file: ts.SourceFile, position: number): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (position < node.pos || position >= node.end) return;
    if (node.getStart(file) === position) found = node;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(file, visit);
  return found;
}

function stampOf(path: string): string | null {
  try {
    const { mtimeMs, size } = statSync(path);
    return `${mtimeMs}:${size}`;
  } catch {
    return null;
  }
}

function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

function sortUnique(problems: readonly CodeProblem[]): CodeProblem[] {
  const unique = new Map(problems.map((p) => [JSON.stringify(p), p]));
  return [...unique.values()].sort(
    (a, b) => compare(a.path, b.path) || a.line - b.line || a.column - b.column,
  );
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
