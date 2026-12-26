import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPackage } from './packages';
import { link, unlink, write } from './packages.test-helpers';
import { isTakenProperty, PACKAGE_SCRIPTS_FILE, SCRIPTS_DECLARATION_FILE } from './script-typings';
import { ProjectSession } from './session';
import { ensureEngineTypings, TSCONFIG } from './typings';

let base: string;
let game: string;
let session: ProjectSession;

beforeEach(async () => {
  // TypeScript compares paths as they are, so not the short names of Windows.
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'easel-script-typings-')));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(base, 'registry'));
  game = join(base, 'Game');
  write(game, { 'package.json': '{ "name": "game" }', 'src/main.js': '' });
  await ensureEngineTypings(game);
  session = new ProjectSession({ name: 'Game', path: game });
});

afterEach(async () => {
  await session.contents();
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const HEAD = "import { Script } from 'playcanvas';\n";
/** Starts a script that uses the others. */
const USE = `import type { AppBase, Entity } from 'playcanvas';
declare const app: AppBase;
declare const scripts: NonNullable<Entity['script']>;
declare const name: string;
`;

const generated = (): string => readFileSync(join(game, SCRIPTS_DECLARATION_FILE), 'utf8');

/** Writes files, as a code editor does, and goes back to Easel. */
async function scan(files: Record<string, string> = {}): Promise<void> {
  write(game, files);
  await session.refresh();
}

/** The files of TypeScript itself, which are large and the same for each check. */
const libraries = new Map<string, ts.SourceFile | undefined>();

function createHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options, true);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (file, languageVersion) => {
    if (!/\/lib\.[^/]*\.ts$/.test(file)) return read(file, languageVersion);
    if (!libraries.has(file)) libraries.set(file, read(file, languageVersion));
    return libraries.get(file);
  };
  return host;
}

interface Checked {
  /** The types of the variables. */
  types: Record<string, string>;
  errors: string[];
  /** The files with the functions that are called, which is where Ctrl+click goes. */
  calls: Record<string, string>;
}

/** Checks code in a script of the game the way a code editor does. */
function check(code: string): Checked {
  const file = join(game, 'src/use.ts').replaceAll('\\', '/');
  write(game, { 'src/use.ts': USE + code });
  const { compilerOptions } = TSCONFIG;
  // Vite and its types are not installed. TypeScript 6 is strict by default, and older ones are not.
  // Without `skipLibCheck`, errors in what Easel generates show too, as in games that leave it out.
  const changed = { types: [], strict: true, skipLibCheck: false };
  const config = { ...TSCONFIG, compilerOptions: { ...compilerOptions, ...changed } };
  const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, game);
  const program = ts.createProgram(fileNames, options, createHost(options));
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file)!;
  const types: Record<string, string> = {};
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name } of statement.declarationList.declarations) {
      const type = checker.getTypeAtLocation(name);
      types[name.getText()] = checker.typeToString(
        type,
        undefined,
        ts.TypeFormatFlags.NoTruncation,
      );
    }
  }
  const calls: Record<string, string> = {};
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const { name } = node.expression;
    const [declaration] = checker.getSymbolAtLocation(name)?.declarations ?? [];
    if (declaration) calls[name.text] = basename(declaration.getSourceFile().fileName);
  };
  visit(source);
  const checked = [SCRIPTS_DECLARATION_FILE, PACKAGE_SCRIPTS_FILE].flatMap(
    (path) => program.getSourceFile(join(game, path).replaceAll('\\', '/')) ?? [],
  );
  const found = [source, ...checked].flatMap((item) => [
    ...program.getSyntacticDiagnostics(item),
    ...program.getSemanticDiagnostics(item),
  ]);
  const errors = found.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
  return { types, errors, calls };
}

describe('the types of scripts', () => {
  it.each(['ts', 'mts', 'js', 'mjs'])('gives a name its class in a .%s file', async (extension) => {
    await scan({
      [`src/scripts/deep/chair.${extension}`]: `${HEAD}export class Chair extends Script {
        static scriptName = 'chair';
        sit() { return 1; }
      }`,
    });
    const { types, errors, calls } = check(`
      const chair = scripts.get('chair');
      const seat = scripts.get('chair')?.sit();
      const property = scripts.chair;
      const cast = scripts.get('chair') as import('playcanvas').Script | null;
    `);
    expect(types).toMatchObject({
      chair: 'Chair | null',
      seat: 'number | undefined',
      property: 'Chair | undefined',
    });
    expect(calls['sit']).toBe(`chair.${extension}`);
    expect(errors).toEqual([]);
    expect(check("scripts.get('chair')?.sitt();").errors).toEqual([
      "Property 'sitt' does not exist on type 'Chair'. Did you mean 'sit'?",
    ]);
  });

  it('leaves unknown names, variables and classes as they are', async () => {
    await scan({
      'src/scripts/chair.ts': `${HEAD}export class Chair extends Script { sit() {} }`,
    });
    const { types, errors } = check(`import { Chair } from './scripts/chair';
      const unknown = scripts.get('table');
      const variable = scripts.get(name);
      const byClass = scripts.get(Chair);
    `);
    expect(types).toMatchObject({
      unknown: 'Script | null',
      variable: 'Script | null',
      byClass: 'Chair | null',
    });
    expect(errors).toEqual([]);
  });

  it('follows the ways to export a class, and to name it', async () => {
    await scan({
      'src/scripts/a.ts': `${HEAD}export default class extends Script {
        static scriptName = 'my-door';
        open() {}
      }`,
      'src/scripts/b.js': `${HEAD}export const Lamp = class extends Script { light() {} };`,
      'src/scripts/c.ts': `${HEAD}class Bag<T> extends Script { item?: T; }\nexport { Bag as Sack };`,
      "src/scripts/it's.ts": `${HEAD}export class Move extends Script { go() {} }`,
      'public/turret.mjs': `${HEAD}export class Turret extends Script { fire2() {} }`,
    });
    const { types, errors } = check(`
      scripts.get('my-door')?.open();
      scripts.get('lamp')?.light();
      scripts.get('bag')?.item;
      scripts.get('move')?.go();
      scripts.get('turret')?.fire2();
      const method = scripts.move;
    `);
    expect(errors).toEqual([]);
    expect(types['method']).toMatch(/=> boolean$/); // that of the engine
  });

  it('knows the names that a script component has itself', async () => {
    await scan();
    const { types } = check(`type Own = typeof scripts;
      const names = null! as { [K in keyof Own]: K }[keyof Own];`);
    const names = [...types['names']!.matchAll(/"(\w+)"/g)].map(([, name]) => name);
    expect(names.length).toBeGreaterThan(5);
    expect(names.filter((name) => !isTakenProperty(name!))).toEqual([]);
  });

  it('leaves out classes that are not exported, and names that two scripts have', async () => {
    const chair = `${HEAD}export class Chair extends Script { sit() {} }`;
    await scan({
      'src/scripts/chair.ts': chair,
      'src/scripts/other.ts': chair,
      'src/scripts/hidden.ts': `${HEAD}class Hidden extends Script {}\nexport const x = 1;`,
      'src/scripts/spinner.js': "var Spinner = pc.createScript('spinner');",
      'src/scripts/door.ts': `${HEAD}export class Door extends Script {}`,
      // Not code of the game.
      'tools/door.ts': `${HEAD}export class Door extends Script {}`,
    });
    const { types, errors } = check(`
      const twice = scripts.get('chair');
      const hidden = scripts.get('hidden');
      const classic = scripts.get('spinner');
      const door = scripts.get('door');
    `);
    expect(types).toMatchObject({
      twice: 'Script | null',
      hidden: 'Script | null',
      classic: 'Script | null',
      door: 'Door | null',
    });
    expect(errors).toEqual([]);
  });

  it('keeps working while a file has a syntax error', async () => {
    await scan({
      'src/scripts/chair.ts': `${HEAD}export class Chair extends Script { sit() {} stand( }`,
      'src/scripts/broken.js': 'export class { ((',
      'src/scripts/door.ts': `${HEAD}export class Door extends Script { open() {} }`,
    });
    const { errors } = check("scripts.get('chair')?.sit();\nscripts.get('door')?.open();");
    expect(errors).toEqual([]);
  });

  it('follows scripts that are added, renamed and deleted, and is not written otherwise', async () => {
    const file = join(game, SCRIPTS_DECLARATION_FILE);
    await scan();
    expect(existsSync(file)).toBe(false);

    await scan({ 'src/scripts/chair.ts': `${HEAD}export class Chair extends Script {}` });
    expect(generated()).toContain("chair: import('../scripts/chair.js').Chair;");

    utimesSync(file, 1, 1);
    await scan({ 'src/scripts/chair.ts': `${HEAD}export class Chair extends Script { sit() {} }` });
    expect(statSync(file).mtimeMs).toBe(1000);

    await scan({ 'src/scripts/chair.ts': `${HEAD}export class Stool extends Script {}` });
    expect(generated()).toContain("stool: import('../scripts/chair.js').Stool;");
    expect(generated()).not.toContain('Chair;');

    rmSync(join(game, 'src/scripts/chair.ts'));
    await scan();
    expect(existsSync(file)).toBe(false);
  });

  it('leaves a file of the user in its place', async () => {
    await scan({
      [SCRIPTS_DECLARATION_FILE]: '// mine',
      'src/scripts/chair.ts': `${HEAD}export class Chair extends Script {}`,
    });
    expect(generated()).toBe('// mine');
  });
});

describe('the types of scripts with packages', () => {
  const install = async (name: string, files: Record<string, string>): Promise<void> => {
    write(join(base, name), files);
    registerPackage(game, name, join(base, name), 'register');
    await link(game, name);
  };
  const installNetwork = (): Promise<void> =>
    install('easel-net', {
      'package.json': '{ "types": "index.d.ts" }',
      'index.js': "import { NetworkScript } from './rules/script.js';\nexport { NetworkScript };",
      'rules/script.js': `${HEAD}export class NetworkScript extends Script {}`,
      'index.d.ts': `import { Script } from 'playcanvas';
        export class NetworkScript extends Script { readonly caller: number; }
        export class Network {
          findScripts<T extends NetworkScript = NetworkScript>(name: string): T[];
        }
        declare module 'playcanvas' { interface AppBase { network: Network } }`,
    });
  const chair = `import { NetworkScript } from 'easel-net';
    export class Chair extends NetworkScript {
      sit() { return this.app.network.findScripts('chair').length; }
    }`;

  it('types findScripts for scripts with rules', async () => {
    await installNetwork();
    await scan({
      'src/scripts/chair.ts': chair,
      'src/scripts/door.ts': `${HEAD}export class Door extends Script {}`,
    });
    const { types, errors } = check(`import type { Chair } from './scripts/chair';
      const chairs = app.network.findScripts('chair');
      const chair = scripts.get('chair');
      const doors = app.network.findScripts('door');
      const unknown = app.network.findScripts(name);
      const given = app.network.findScripts<Chair>('chair');
    `);
    expect(types).toMatchObject({
      chairs: 'Chair[]',
      chair: 'Chair | null',
      doors: 'NetworkScript[]',
      unknown: 'NetworkScript[]',
      given: 'Chair[]',
    });
    expect(errors).toEqual([]);
    expect(check("app.network.findScripts('chair')[0]?.sitt();").errors).toHaveLength(1);
  });

  it('gives games without it no errors', async () => {
    await scan({ 'src/scripts/door.ts': `${HEAD}export class Door extends Script {}` });
    expect(generated()).not.toContain('easel-net');
    expect(check("scripts.get('door');").errors).toEqual([]);
  });

  it('knows the scripts of packages, with what they have from the engine of the game', async () => {
    await installNetwork();
    await install('props', {
      'scripts/lamp.ts': `${HEAD}export class Lamp extends Script { light() { return 1; } }`,
      'scripts/bell.js': chair.replaceAll('chair', 'bell').replaceAll('Chair', 'Bell'),
    });
    await scan();
    expect(generated()).not.toContain('lamp'); // the path differs on each computer
    const { types, errors, calls } = check(`
      const lit = scripts.get('lamp')?.light();
      const entity = scripts.get('lamp')?.entity;
      const caller = app.network.findScripts('bell')[0]?.caller;
    `);
    expect(types).toMatchObject({
      lit: 'number | undefined',
      entity: 'Entity | undefined',
      caller: 'number',
    });
    expect(calls['light']).toBe('lamp.ts');
    expect(errors).toEqual([]);
    expect(check("scripts.get('lamp')?.lihgt();").errors).toHaveLength(1);

    await unlink(game, 'props');
    await unlink(game, 'easel-net');
    await scan();
    expect(existsSync(join(game, PACKAGE_SCRIPTS_FILE))).toBe(false);
    expect(existsSync(join(game, SCRIPTS_DECLARATION_FILE))).toBe(false);
  });
});
