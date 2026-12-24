import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from './create-project';
import { ensurePackageTypings, PACKAGES_DECLARATION_FILE } from './package-typings';
import { removePackage, registerPackage } from './packages';
import { link as linkPackage } from './packages.test-helpers';
import { ProjectSession } from './session';
import {
  ENGINE_TYPES_FOLDER,
  ensureEngineTypings,
  ensureTypings,
  TSCONFIG,
  TSCONFIG_FILE,
} from './typings';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-typings-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The TypeScript language service on a project, which is what Visual Studio Code runs. */
function languageService(project: string): ts.LanguageService {
  const config = ts.getParsedCommandLineOfConfigFile(
    join(project, TSCONFIG_FILE),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
  )!;
  return ts.createLanguageService({
    getCompilationSettings: () => config.options,
    getScriptFileNames: () => config.fileNames,
    getScriptVersion: () => '1',
    getScriptSnapshot: (file) => {
      const contents = ts.sys.readFile(file);
      return contents === undefined ? undefined : ts.ScriptSnapshot.fromString(contents);
    },
    getCurrentDirectory: () => project,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: (file) => ts.sys.fileExists(file),
    readFile: (file) => ts.sys.readFile(file),
    directoryExists: (folder) => ts.sys.directoryExists(folder),
  });
}

describe('TSCONFIG', () => {
  it('lets a code editor read JavaScript, Vite and the browser API of a project', () => {
    const { compilerOptions, include } = TSCONFIG;
    expect(compilerOptions.allowJs).toBe(true);
    expect(compilerOptions.moduleResolution).toBe('bundler');
    expect(compilerOptions.types).toEqual(['vite/client']);
    expect(compilerOptions.lib).toContain('DOM');
    // Errors in JavaScript are the user's to switch on.
    expect(compilerOptions.checkJs).toBe(false);
    expect(include).toEqual(['src']);
  });
});

describe('ensureTypings', () => {
  it('writes the tsconfig.json to a project that has no configuration', async () => {
    expect(await ensureTypings(root)).toBe(true);
    expect(JSON.parse(readFileSync(join(root, TSCONFIG_FILE), 'utf8'))).toEqual(TSCONFIG);
  });

  it.each(['tsconfig.json', 'jsconfig.json'])('keeps the %s of a project', async (name) => {
    writeFileSync(join(root, name), '{ "mine": true }');
    expect(await ensureTypings(root)).toBe(false);
    expect(readFileSync(join(root, name), 'utf8')).toBe('{ "mine": true }');
  });

  it('writes it once, and does not bring back a folder that is gone', async () => {
    expect(await ensureTypings(root)).toBe(true);
    expect(await ensureTypings(root)).toBe(false);
    expect(await ensureTypings(join(root, 'gone'))).toBe(false);
    expect(existsSync(join(root, 'gone'))).toBe(false);
  });
});

describe('ensureEngineTypings', () => {
  const types = (path = ''): string => join(root, ENGINE_TYPES_FOLDER, path);
  const write = (path: string, contents: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  };

  it('supplies the types of the engine to a project without it, once', async () => {
    expect(await ensureEngineTypings(root)).toBe(true);
    expect(readFileSync(types('index.d.ts'), 'utf8')).toContain('class Entity');
    expect(await ensureEngineTypings(root)).toBe(false);
    // Play takes the engine as installed only when this is there.
    expect(existsSync(join(root, 'node_modules/playcanvas'))).toBe(false);
  });

  it('comes with ensureTypings, also when the project has its own configuration', async () => {
    write('jsconfig.json', '{}');
    expect(await ensureTypings(root)).toBe(false);
    expect(existsSync(types('index.d.ts'))).toBe(true);
  });

  it('replaces the types that an older Easel wrote', async () => {
    write(`${ENGINE_TYPES_FOLDER}/package.json`, '{ "version": "1.0.0", "easel": true }');
    write(`${ENGINE_TYPES_FOLDER}/index.d.ts`, 'old');
    expect(await ensureEngineTypings(root)).toBe(true);
    expect(readFileSync(types('index.d.ts'), 'utf8')).not.toBe('old');
  });

  it('leaves types that are not from Easel', async () => {
    write(`${ENGINE_TYPES_FOLDER}/package.json`, '{ "name": "@types/playcanvas" }');
    expect(await ensureEngineTypings(root)).toBe(false);
    expect(existsSync(types('index.d.ts'))).toBe(false);
  });

  it('writes nothing where the engine is installed, also in a folder above', async () => {
    write('node_modules/playcanvas/package.json', '{}');
    mkdirSync(join(root, 'game'));
    expect(await ensureEngineTypings(root)).toBe(false);
    expect(await ensureEngineTypings(join(root, 'game'))).toBe(false);
    expect(existsSync(types())).toBe(false);
    expect(existsSync(join(root, 'game/node_modules'))).toBe(false);
  });
});

describe('a new project, before npm install', () => {
  it('completes and documents the PlayCanvas API in scripts', async () => {
    // TypeScript compares paths as they are, so not the short names of Windows.
    const project = join(realpathSync.native(root), 'Game');
    await createProject(project);
    const script = join(project, 'src/scripts/rotate.mjs').replaceAll('\\', '/');
    const source = readFileSync(script, 'utf8');
    const service = languageService(project);
    const after = (text: string): number => source.indexOf(text) + text.length;

    const completions = service.getCompletionsAtPosition(script, after('this.entity.'), {});
    expect(completions?.entries.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['rotateLocal', 'getPosition', 'findByName']),
    );
    const hover = service.getQuickInfoAtPosition(script, after('this.entity.rotateL'));
    expect(ts.displayPartsToString(hover?.documentation)).toMatch(/rotat/i);
  });
});

describe('ensurePackageTypings', () => {
  let game: string;
  let library: string;

  beforeEach(async () => {
    // TypeScript compares paths as they are, so not the short names of Windows.
    const base = realpathSync.native(root);
    vi.stubEnv('EASEL_USER_DATA_DIR', join(base, 'registry'));
    game = join(base, 'Game');
    library = join(base, "Ada's library");
    await createProject(game);
    mkdirSync(library);
  });

  afterEach(() => vi.unstubAllEnvs());

  const types = (path = ''): string => join(game, 'node_modules/@types/tween', path);
  const write = (path: string, contents: string): void => {
    mkdirSync(dirname(join(library, path)), { recursive: true });
    writeFileSync(join(library, path), contents);
  };
  const link = async (): Promise<void> => {
    registerPackage(game, 'tween', library, 'register');
    await linkPackage(game, 'tween');
    ensurePackageTypings(game);
  };
  /** The names that a code editor suggests at the end of a new script. */
  const complete = (source: string): string[] => {
    const script = join(game, 'src/scripts/test.js').replaceAll('\\', '/');
    writeFileSync(script, source);
    const completions = languageService(game).getCompletionsAtPosition(script, source.length, {});
    return completions?.entries.map((entry) => entry.name) ?? [];
  };

  it('completes what a package declares, also on the classes of the engine', async () => {
    write('index.js', 'export {};');
    write('package.json', '{ "types": "./types/main.d.ts" }');
    write('types/main.d.ts', "export * from './shared/entity';");
    write(
      'types/shared/entity.d.ts',
      `export declare const Ease: { OutBack: number };
      declare module 'playcanvas' { interface Entity { doMove(x: number): void } }`,
    );
    // Another engine, whose classes are not those of the game.
    write('node_modules/playcanvas/index.d.ts', 'export class Entity { wrong: true }');
    await link();
    expect(complete("import * as t from 'tween';\nt.Ease.")).toContain('OutBack');
    const entity = complete("import { Entity } from 'playcanvas';\nimport 'tween';\nnew Entity().");
    expect(entity).toEqual(expect.arrayContaining(['doMove', 'rotateLocal']));
    expect(existsSync(types('node_modules'))).toBe(false);
  });

  it('completes added methods and imports names, in a script without an import', async () => {
    write('index.js', 'export {};');
    write(
      'index.d.ts',
      `export declare const Ease: { OutBack: number };
      declare module 'playcanvas' { interface Entity { doMove(x: number): void } }`,
    );
    await link();
    const script = "import { Entity } from 'playcanvas';\n";
    expect(complete(`${script}new Entity().`)).toContain('doMove');
    const file = join(game, 'src/scripts/test.js').replaceAll('\\', '/');
    writeFileSync(file, `${script}Eas`);
    const preferences = { includeCompletionsForModuleExports: true };
    const service = languageService(game);
    const entry = service
      .getCompletionsAtPosition(file, script.length + 3, preferences)
      ?.entries.find(({ name }) => name === 'Ease');
    expect(entry?.source).toBe('tween');
  });

  it('gives TypeScript no errors in a script that uses a package', async () => {
    write('index.d.ts', 'export interface Options { x: number }\nexport default class Slide {}');
    await link();
    const script = join(game, 'src/scripts/test.ts').replaceAll('\\', '/');
    writeFileSync(
      script,
      `import Slide, { type Options } from 'tween';
      import * as all from 'tween';
      export const options: Options = { x: 1 };
      export const slides: Slide[] = [new Slide(), new all.default()];`,
    );
    const problems = languageService(game).getSemanticDiagnostics(script);
    expect(problems.map(({ messageText }) => messageText)).toEqual([]);
  });

  it('lists the linked packages in one file, and deletes it with the last link', async () => {
    const list = join(game, PACKAGES_DECLARATION_FILE);
    write('index.js', 'export {};');
    expect(existsSync(list)).toBe(false);
    await link();
    expect(readFileSync(list, 'utf8')).toContain("declare module 'tween'");
    removePackage(game, 'tween');
    ensurePackageTypings(game);
    expect(existsSync(list)).toBe(false);
  });

  it('leaves a file of the user in the place of that list', async () => {
    const list = join(game, PACKAGES_DECLARATION_FILE);
    writeFileSync(list, '// mine');
    write('index.js', 'export {};');
    await link();
    removePackage(game, 'tween');
    ensurePackageTypings(game);
    expect(readFileSync(list, 'utf8')).toBe('// mine');
  });

  it.each(['index.js', 'index.mjs', 'index.ts'])('completes the code of %s', async (index) => {
    write(index, 'export function slide() {}\nexport default { speed: 1 };');
    await link();
    expect(complete("import * as t from 'tween';\nt.")).toContain('slide');
    expect(complete("import t from 'tween';\nt.")).toContain('speed');
  });

  it('follows changes in the package, and writes nothing without them', async () => {
    write('index.d.ts', 'export const a: 1;');
    write('old.d.ts', '');
    await link();
    writeFileSync(types('index.d.ts'), 'not written again');
    ensurePackageTypings(game);
    expect(readFileSync(types('index.d.ts'), 'utf8')).toBe('not written again');
    write('index.d.ts', 'export const changed: 1;');
    rmSync(join(library, 'old.d.ts'));
    ensurePackageTypings(game);
    expect(readFileSync(types('index.d.ts'), 'utf8')).toContain('changed');
    expect(existsSync(types('old.d.ts'))).toBe(false);
  });

  it('takes them away with the link, and leaves other types', async () => {
    write('index.js', 'export {};');
    await link();
    const other = join(game, 'node_modules/@types/other');
    mkdirSync(other);
    removePackage(game, 'tween');
    ensurePackageTypings(game);
    expect(existsSync(types())).toBe(false);
    expect(existsSync(other)).toBe(true);
    expect(existsSync(join(game, ENGINE_TYPES_FOLDER))).toBe(true);
  });

  it('leaves types of the package that are not from Easel', async () => {
    write('index.js', 'export {};');
    mkdirSync(types(), { recursive: true });
    writeFileSync(types('index.d.ts'), 'mine');
    await link();
    expect(readFileSync(types('index.d.ts'), 'utf8')).toBe('mine');
  });

  it('keeps them while the package is away, and does not bring back a project', async () => {
    write('index.js', 'export {};');
    await link();
    rmSync(library, { recursive: true });
    ensurePackageTypings(game);
    expect(existsSync(types('index.d.ts'))).toBe(true);
    ensurePackageTypings(join(root, 'gone'));
    expect(existsSync(join(root, 'gone'))).toBe(false);
  });

  it('comes with opening the project and with returning to it', async () => {
    write('index.js', 'export {};');
    await link();
    rmSync(join(game, 'node_modules'), { recursive: true });
    const session = new ProjectSession({ name: 'Game', path: game });
    await session.contents();
    expect(existsSync(types('index.d.ts'))).toBe(true);
    rmSync(join(game, 'node_modules'), { recursive: true });
    await session.refresh();
    expect(existsSync(types('index.d.ts'))).toBe(true);
  });
});
