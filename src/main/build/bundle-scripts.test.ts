import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ScriptBundle } from '../../shared/script-bundle';
import { createProject } from '../projects/create-project';
import { registerPackage } from '../projects/packages';
import { link } from '../projects/packages.test-helpers';
import { bundleScripts } from './bundle-scripts';

let root: string;
let game: string;
let folder: string;

function write(base: string, path: string, content: string): void {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), content);
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-bundle-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'user'));
  [game, folder] = [join(root, 'game'), join(root, 'bots')];
  await createProject(game);
  registerPackage(game, 'bots', folder, 'create');
  await link(game, 'bots');
  const about = { name: 'bots', version: '1.0.0', easel: { api: 2, scriptTags: ['shown'] } };
  write(folder, 'package.json', JSON.stringify(about));
  write(folder, 'index.js', `export { Script as Bot } from 'playcanvas';`);
  write(
    folder,
    'robot/start.js',
    `export class Bot { constructor(name) { this.name = name; } }
     export const start = (types) => { globalThis.types = types; };`,
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

interface Bot {
  name: string;
  [name: string]: unknown;
}

it('puts the scripts of a package together without what only pages have', async () => {
  write(game, 'src/scripts/Panel.vue', '<template>Not JavaScript</template>');
  write(game, 'src/scripts/page.ts', `document.title = 'Page'; export const title = 1;`);
  write(
    game,
    'src/scripts/guard.ts',
    `import { Bot as Base } from 'bots';
import { Vec3 } from 'playcanvas';
import panel from './Panel.vue';
import { title } from './page';
class Watch extends Map { update() { return 'runs'; } }
export class Guard extends Base {
  private readonly from: Vec3 = new Vec3(1, 2, 3);
  update(dt: number) {
    if (dt > 0) return [title, panel];
  }
  /** @shown */
  wave() { return [title, panel]; }
  nameChanged(name: string) { return title; }
  changed() { return 'kept' + new Watch().update(); }
  think(to = 2) {
    const [first] = [to].filter((value) => value > 1);
    if (first === undefined) throw new Error('No place');
    return new Vec3().lerp(this.from, Vec3.ZERO, 1 / first).x;
  }
}`,
  );
  write(
    game,
    'src/scripts/enemies/boss.js',
    `import { Guard } from '../guard'; class Guard2 extends Guard { think() { return 5; } }
     export { Guard2 as Boss };`,
  );
  // The code of a component, next to what describes it.
  write(folder, 'components/wing.json', '{ "type": "bots:wing", "property": "wing" }');
  write(
    folder,
    'game/wing.ts',
    `import { Bot } from 'bots'; import about from '../components/wing.json';
     export class Wing extends Bot { static kind: string = about.type; }`,
  );
  write(
    game,
    'src/scripts/player.ts',
    `import { Script } from 'playcanvas'; document.title = 'Player'; export class Player extends Script {}`,
  );
  const without = ['update', '*Changed', '@shown'];
  const options = { entry: 'robot/start.js', extends: 'Bot', without };
  const { code, map, file, scripts } = await bundleScripts(
    game,
    'bots',
    options,
    join(root, 'made'),
  );
  expect([readFileSync(file, 'utf8'), readFileSync(`${file}.map`, 'utf8')]).toEqual([code, map]);
  expect(scripts).toEqual([
    { name: 'Wing', path: 'bots/game/wing.ts' },
    { name: 'Guard2', path: 'src/scripts/enemies/boss.js' },
    { name: 'Guard', path: 'src/scripts/guard.ts' },
  ]);
  const page: { types?: (new (name: string) => Bot)[] } = {};
  runInNewContext(code, page);
  const [Wing, Boss, Guard] = page.types!;
  expect((Wing as unknown as Bot)['kind']).toBe('bots:wing');
  expect([Boss!.name, Guard!.name]).toEqual(['Guard2', 'Guard']);
  const guard = new Guard!('Ada') as Bot & Record<string, (value?: unknown) => unknown>;
  expect([guard.name, guard.think!(), guard.changed!()]).toEqual(['Ada', 0.5, 'keptruns']);
  expect([guard.update!(1), guard.wave!(), guard.nameChanged!()]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);

  // Where the mistake is in the script of the game.
  let stack = '';
  try {
    guard.think!(1);
  } catch (error) {
    stack = (error as Error).stack!;
  }
  const [, line, column] = /:(\d+):(\d+)\)?$/m.exec(stack.split('\n    at ')[1]!)!;
  const payload = JSON.parse(map) as ConstructorParameters<typeof SourceMap>[0] & {
    ignoreList: number[];
  };
  const place = new SourceMap(payload).findEntry(Number(line) - 1, Number(column) - 1);
  expect(place).toMatchObject({
    originalSource: 'src/scripts/guard.ts',
    originalLine: 16, // counted from 0
    originalColumn: 35,
  });
  const ignored = payload.ignoreList.map((index) => payload.sources[index]);
  expect(ignored).toContain('bots/robot/start.js');
  // The engine that comes with Easel can be anywhere, also on another drive than the game.
  expect(payload.sources.find((path) => path?.includes('vec3'))).toMatch(
    /^node_modules\/playcanvas\//,
  );
  expect(ignored).not.toContain('src/scripts/guard.ts');
});

it('says what a program without a page cannot have', async () => {
  const settings = { importMap: { imports: { far: 'https://example.com/far.js' } } };
  write(game, 'public/game-settings.json', JSON.stringify(settings));
  write(
    game,
    'src/scripts/guard.ts',
    `import { Bot } from 'bots'; import { far } from 'far';
     export class Guard extends Bot { think() { return far; } }`,
  );
  const options = { entry: 'robot/start.js', extends: 'Bot' };
  const bundle = (more: object = {}): Promise<ScriptBundle> =>
    bundleScripts(game, 'bots', { ...options, ...more }, join(root, 'made'));
  await expect(bundle()).rejects.toThrow('“far” of the import map');
  const other = bundle({ entry: 'robot/none.js' });
  await expect(other).rejects.toThrow('has no file robot/none.js');
  // Nothing needs it here.
  const { scripts } = await bundle({ without: ['think'] });
  expect(scripts).toHaveLength(1);
});
