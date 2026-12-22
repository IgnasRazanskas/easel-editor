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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProject } from './create-project';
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
