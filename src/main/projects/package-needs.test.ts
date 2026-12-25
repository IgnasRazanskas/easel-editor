import { expect, it } from 'vitest';
import { FORMER_PARTS } from '../../shared/former-parts';
import { readPackageNeeds } from './package-needs';

const voice = { url: 'https://github.com/ada/voice', version: '1.2.0' };

it('needs nothing without the object, whatever npm is told', () => {
  const nothing = { dependencies: [], problems: [] };
  expect(readPackageNeeds({})).toEqual(nothing);
  const npm = {
    name: 'tween',
    dependencies: { lodash: '^4.0.0' },
    peerDependencies: { playcanvas: '^2.24.0' },
    devDependencies: { vitest: '^5.1.2' },
    engines: { node: '>=22' },
  };
  expect(readPackageNeeds(npm)).toEqual(nothing);
});

it('reads the api version and what the package depends on', () => {
  const easel = {
    api: 2,
    dependencies: {
      voice: { ...voice, url: 'github.com/ada/voice.git' },
      maps: { url: 'https://example.com/maps', version: 'v0.3', optional: true },
    },
    later: 'something that a newer Easel knows',
  };
  expect(readPackageNeeds({ name: '@ada/inventory', easel })).toEqual({
    api: 2,
    name: 'inventory',
    dependencies: [
      { name: 'voice', ...voice, optional: false },
      { name: 'maps', url: 'https://example.com/maps', version: '0.3', optional: true },
    ],
    problems: [],
  });
});

it('reads what the editor code of a package does outside of the window', () => {
  const read = (uses: unknown) => readPackageNeeds({ name: 'inventory', easel: { api: 2, uses } });
  expect(read(['build', 'programs', 'build']).uses).toEqual(['programs', 'build']);
  expect(read([]).uses).toBeUndefined();
  for (const uses of ['programs', ['internet']]) {
    expect(read(uses).problems).toEqual([
      '"easel.uses" has to be a list with programs, files, build, ai in it.',
    ]);
  }
});

it('only takes a module of the package that prepares builds', () => {
  const problemsOf = (prepare: unknown, uses = ['programs']): string[] =>
    readPackageNeeds({ name: 'inventory', easel: { api: 2, prepare, uses } }).problems;
  expect(problemsOf('build/prepare.mjs')).toEqual([]);
  expect(problemsOf('prepare.js', [])).toEqual([expect.stringContaining('"programs"')]);
  for (const path of [
    '../other.js',
    '/prepare.js',
    'C:/prepare.js',
    'prepare.ts',
    'a/../b.js',
    5,
  ]) {
    expect(problemsOf(path)).toEqual([expect.stringContaining('has to be a module')]);
  }
});

it('only takes tags for scripts that Easel does not read itself', () => {
  const problemsOf = (scriptTags: unknown): string[] =>
    readPackageNeeds({ name: 'inventory', easel: { api: 2, scriptTags } }).problems;
  expect(problemsOf(['server', 'my-tag'])).toEqual([]);
  for (const tags of ['server', ['@server'], ['attribute'], [5]]) {
    expect(problemsOf(tags)).toEqual([expect.stringContaining('has to be a list of names')]);
  }
});

it('takes templates for scripts that are scripts of the package', () => {
  const read = (scriptTemplates: unknown) =>
    readPackageNeeds({ name: 'bots', easel: { api: 2, scriptTemplates } });
  const bot = { title: 'Bot', file: 'templates/bot.ts' };
  expect(read([{ ...bot, more: 1 }])).toMatchObject({ scriptTemplates: [bot], problems: [] });
  for (const wrong of [
    'templates/bot.ts',
    [{ file: 'templates/bot.ts' }],
    ...['../bot.ts', '/bot.ts', 'C:/bot.ts', 'a/../bot.ts', 'bot.d.ts', 'bot.json'].map((file) => [
      { ...bot, file },
    ]),
  ]) {
    const { scriptTemplates, problems } = read(wrong);
    expect(scriptTemplates).toBeUndefined();
    expect(problems).toEqual([expect.stringContaining('"easel.scriptTemplates" has to be')]);
  }
});

it('needs a name that works everywhere', () => {
  const problemsOf = (name: unknown): string[] =>
    readPackageNeeds({ name, easel: { api: 2 } }).problems;
  for (const name of [undefined, 5, 'My Bag']) {
    expect(problemsOf(name)).toEqual([expect.stringContaining('"name" has to be')]);
  }
  for (const name of ['script', 'easel-bag']) {
    expect(problemsOf(name)).toEqual([expect.stringContaining('is reserved')]);
  }
  // The packages of what Easel once had itself.
  for (const part of FORMER_PARTS) expect(problemsOf(part.package)).toEqual([]);
  expect(readPackageNeeds({ name: 'My Bag' }).problems).toEqual([]);
});

it('names the field that is wrong, and still reads the others', () => {
  const problemsOf = (easel: unknown): string[] =>
    readPackageNeeds({ name: 'inventory', easel }).problems;
  expect(problemsOf(2)).toEqual(['"easel" has to be an object.']);
  for (const api of [undefined, 1, 2.5, '2']) {
    expect(problemsOf({ api })).toEqual(['"easel.api" has to be a whole number of 2 or more.']);
  }
  expect(problemsOf({ api: 2, dependencies: ['voice'] })).toEqual([
    '"easel.dependencies" has to be an object.',
  ]);
  const { dependencies, problems } = readPackageNeeds({
    name: 'inventory',
    easel: {
      api: 2,
      dependencies: {
        voice,
        'Voice Chat': voice,
        inventory: voice,
        a: '^1.0.0',
        b: { ...voice, version: '^1.0.0' },
        c: { ...voice, url: 'git@github.com:ada/voice.git' },
        d: { ...voice, optional: 'yes' },
      },
    },
  });
  expect(dependencies.map(({ name }) => name)).toEqual(['voice']);
  expect(problems).toEqual([
    expect.stringMatching(/^"easel\.dependencies\.Voice Chat": Use 1–64 lowercase/),
    '"easel.dependencies.inventory": A package cannot need itself.',
    '"easel.dependencies.a": It needs "url", the address of its repository.',
    '"easel.dependencies.b": It needs "version", the oldest one that works, such as "1.0.0".',
    expect.stringMatching(/^"easel\.dependencies\.c": Enter the https address/),
    '"easel.dependencies.d": "optional" has to be true or false.',
  ]);
});
