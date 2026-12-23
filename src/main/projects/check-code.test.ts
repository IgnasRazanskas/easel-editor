import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CodeChecker } from './check-code';
import { createProject } from './create-project';

let temp: string;
let root: string;

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'easel-check-'));
  root = join(temp, 'game');
  mkdirSync(root);
});

afterEach(() => {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

function write(path: string, contents: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

/** The problems as `severity path:line:column message`. */
function check(checker = new CodeChecker(root)): string[] {
  return checker
    .check()
    .map((p) => `${p.severity} ${p.path}:${p.line}:${p.column} ${p.message.split('\n')[0]}`);
}

it('finds nothing wrong in a new project', { timeout: 60_000 }, async () => {
  await createProject(root);
  expect(check()).toEqual([]);
});

it('finds type errors in TypeScript, without installed packages', { timeout: 30_000 }, () => {
  write(
    'src/scripts/spin.ts',
    `import { Script } from 'playcanvas';
import App from '../App.vue';
import '../style.css';
export class Spin extends Script {
  speed: number = 'fast';
  update(dt: number) {
    this.entity.rotat(0, dt, 0);
    return [App, import.meta.env.DEV];
  }
}`,
  );
  write('src/App.vue', '<template />');
  write('src/style.css', '');
  expect(check()).toEqual([
    `error src/scripts/spin.ts:5:3 Type 'string' is not assignable to type 'number'.`,
    `error src/scripts/spin.ts:7:17 Property 'rotat' does not exist on type 'Entity'. Did you mean 'rotate'?`,
  ]);
});

it('finds syntax errors and likely mistakes in JavaScript', { timeout: 30_000 }, () => {
  write('src/broken.js', 'export const a = ;\n');
  write('src/exports.js', 'export const speed = 1;\n');
  write(
    'src/scripts/walk.mjs',
    `import { Script, Vec5 } from 'playcanvas';
import { sped } from '../exports.js';
import { gone } from './gone.js';
import plugin from 'virtual:anything';
export class Walk extends Script {
  /** @type {Whatever} */
  target;
  update(dt) {
    this.anything = 'is fine';
    this.missing.is.not.known;
    this.entity.translateLocal(0, 0, sped * delta);
    if (typeof steamworks !== 'undefined') return new pc.Vec3(plugin, gone, Vec5);
  }
}`,
  );
  const problems = check();
  expect(problems[0]).toBe('error src/broken.js:1:18 Expression expected.');
  expect(problems.slice(1).map((p) => p.split(' ').slice(0, 2).join(' '))).toEqual([
    'warning src/scripts/walk.mjs:1:18',
    'warning src/scripts/walk.mjs:2:10',
    'warning src/scripts/walk.mjs:3:22',
    'warning src/scripts/walk.mjs:11:45',
  ]);
  expect(problems.at(-1)).toContain(`Cannot find name 'delta'.`);
});

it('warns about @requires on an attribute, also in TypeScript', { timeout: 30_000 }, () => {
  write(
    'src/scripts/a.mjs',
    `import { Script } from 'playcanvas';
export class A extends Script {
  /** @attribute @type {Entity} @requires */
  target;
  /**
   * @attribute
   * @type {Entity}
   * @require
   */
  other;
  /** @attribute @type {Entity} @required */
  right;
  /** @requires physics */
  notAnAttribute;
}`,
  );
  write('src/scripts/b.ts', 'export class B {\n  /** @attribute @requires */\n  speed = 1;\n}\n');
  const message = "does nothing on an attribute. Did you mean '@required'?";
  expect(check()).toEqual([
    `warning src/scripts/a.mjs:3:34 '@requires' ${message}`,
    `warning src/scripts/a.mjs:8:7 '@require' ${message}`,
    `warning src/scripts/b.ts:2:19 '@requires' ${message}`,
  ]);
});

it('checks the scripts in public, but not libraries there', { timeout: 30_000 }, () => {
  write(
    'public/scripts/old.js',
    `var Old = pc.createScript('old');\nOld.prototype.update = function () { speeed; };\n`,
  );
  write('public/lib/library.js', 'whatever();\n');
  expect(check()).toEqual([`warning public/scripts/old.js:2:38 Cannot find name 'speeed'.`]);
});

it('follows changes, also of files that did not exist', { timeout: 30_000 }, () => {
  write('src/a.js', `import { b } from './b.js';\nexport const a = b;\n`);
  const checker = new CodeChecker(root);
  expect(check(checker)).toHaveLength(1);
  expect(checker.check()).toBe(checker.check());
  write('src/b.js', 'export const b = 1;\n');
  expect(check(checker)).toEqual([]);
  write('src/b.js', 'export const other = 1;\n');
  expect(check(checker)).toHaveLength(1);
});

it('uses the configuration of the project, also when it is split', { timeout: 30_000 }, () => {
  write('tsconfig.json', '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }');
  const options = { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', types: [] };
  write(
    'tsconfig.app.json',
    JSON.stringify({ compilerOptions: { ...options, checkJs: true }, include: ['src'] }),
  );
  write('src/a.js', `/** @type {number} */\nexport const a = 'text';\n`);
  expect(check()).toEqual([
    `error src/a.js:2:14 Type 'string' is not assignable to type 'number'.`,
  ]);

  write('tsconfig.json', '{ "include": ["src"');
  expect(check()).toEqual([`error tsconfig.json:1:20 ']' expected.`]);
});
