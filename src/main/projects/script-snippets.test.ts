import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectScripts, indexScriptFile } from './script-parser';
import {
  ensureScriptSnippets,
  SCRIPT_SNIPPETS,
  SCRIPT_SNIPPETS_FILE,
  scriptSnippetsFile,
} from './script-snippets';

/** What a snippet leaves in the code when nothing is filled in. */
function expand(prefix: string): string {
  const { body } = SCRIPT_SNIPPETS.find((snippet) => snippet.prefix === prefix)!;
  return body
    .join('\n')
    .replace(/\$\{\d+:([^}]*)\}/g, '$1')
    .replace(/\$\{\d+\|([^,|]*)[^}]*\}/g, '$1')
    .replace(/\$\d+/g, '');
}

/** The tags that TypeScript suggests in a comment, with the `@`. */
function builtInTags(): string[] {
  const source = '/** @ */\nlet a;';
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ allowJs: true, noLib: true }),
    getScriptFileNames: () => ['a.js'],
    getScriptVersion: () => '1',
    getScriptSnapshot: () => ts.ScriptSnapshot.fromString(source),
    getCurrentDirectory: () => '',
    getDefaultLibFileName: () => 'lib.d.ts',
    fileExists: (file) => file === 'a.js',
    readFile: () => source,
  });
  const completions = service.getCompletionsAtPosition('a.js', source.indexOf('@') + 1, {});
  return completions!.entries.map(({ name }) => `@${name.replace('@', '')}`);
}

describe('SCRIPT_SNIPPETS', () => {
  it('completes, with what TypeScript suggests, every tag of attributes', () => {
    const builtIn = builtInTags();
    const own = SCRIPT_SNIPPETS.map(({ prefix }) => prefix);
    const documented = readFileSync('docs/scripts.md', 'utf8').match(/^\| `@.*?\|/gm)!;
    const tags = documented.flatMap((cell) => cell.match(/@\w+/g)!);
    expect(tags).toContain('@required');
    expect([...builtIn, ...own]).toEqual(expect.arrayContaining(tags));
    expect(own.filter((prefix) => builtIn.includes(prefix))).toEqual([]);
  });

  it('writes what Easel reads', () => {
    const source = `import { Script } from 'playcanvas';
      export class Test extends Script {
        ${expand('attribute')}
        /**
         * ${expand('@attribute')}
         * ${expand('@title')}
         * ${expand('@range')}
         * ${expand('@step')}
         */
        size = 1;
        /**
         * @attribute
         * @type {Asset}
         * ${expand('@resource')}
         * ${expand('@required')}
         */
        image;
      }`;
    const { scripts, problems } = collectScripts([indexScriptFile('src/scripts/a.mjs', source)]);
    expect(problems).toEqual([]);
    expect(scripts[0]?.attributes).toMatchObject([
      { name: 'speed', type: 'number', default: 1, description: 'What it does.' },
      { name: 'size', title: 'Title', min: 0, max: 10, step: 0.1 },
      { name: 'image', type: 'asset', assetType: 'texture', required: true },
    ]);
  });
});

describe('ensureScriptSnippets', () => {
  let root: string;
  let file: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'easel-snippets-'));
    file = join(root, SCRIPT_SNIPPETS_FILE);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes a file that Visual Studio Code can read, once', async () => {
    expect(await ensureScriptSnippets(root)).toBe(true);
    expect(await ensureScriptSnippets(root)).toBe(false);
    const parsed = ts.parseConfigFileTextToJson(file, readFileSync(file, 'utf8'));
    expect(parsed.error).toBeUndefined();
    expect(parsed.config).toMatchObject({
      'Easel @required': { scope: 'javascript,typescript', prefix: '@required' },
    });
  });

  it('replaces the file of another Easel, but not for its line endings', async () => {
    await ensureScriptSnippets(root);
    const windows = scriptSnippetsFile().replaceAll('\n', '\r\n');
    writeFileSync(file, windows);
    expect(await ensureScriptSnippets(root)).toBe(false);
    writeFileSync(file, windows.replace('@required', '@older'));
    expect(await ensureScriptSnippets(root)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(scriptSnippetsFile());
  });

  it('leaves a file that the user made their own, and the others there', async () => {
    mkdirSync(join(root, '.vscode'));
    writeFileSync(join(root, '.vscode/settings.json'), '{}');
    writeFileSync(file, '{}');
    expect(await ensureScriptSnippets(root)).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe('{}');
    expect(readFileSync(join(root, '.vscode/settings.json'), 'utf8')).toBe('{}');
  });

  it('does not bring back a project that is gone', async () => {
    expect(await ensureScriptSnippets(join(root, 'gone'))).toBe(false);
    expect(existsSync(join(root, 'gone'))).toBe(false);
  });
});
