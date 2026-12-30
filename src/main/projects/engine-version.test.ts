import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ENGINE_VERSION, engineCommand, otherEngine, questionAboutEngine } from './engine-version';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-engine-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, data: object): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), JSON.stringify(data));
}

const install = (version: string): void =>
  write('node_modules/playcanvas/package.json', { version });

it('names one exact version, which new projects get too', () => {
  expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
});

it('finds an installed engine that is not that of Easel', () => {
  write('package.json', { dependencies: { playcanvas: '^2.0.0' } });
  expect(otherEngine(root)).toBeNull();
  install(ENGINE_VERSION);
  expect(otherEngine(root)).toBeNull();
  install('2.0.0');
  expect(otherEngine(root)).toBe('2.0.0');
  expect(otherEngine(join(root, 'games/one'))).toBe('2.0.0');
});

it('leaves an engine alone that is a folder or a fork', () => {
  install('2.0.0');
  for (const playcanvas of ['file:../engine', 'someone/engine#main']) {
    write('package.json', { dependencies: { playcanvas } });
    expect(otherEngine(root)).toBeNull();
  }
});

it('offers an update only for an older engine', () => {
  expect(questionAboutEngine('Rocket', '2.0.0').buttons).toEqual(['Update', 'Not Now']);
  expect(questionAboutEngine('Rocket', '99.0.0').buttons[0]).toBe(`Use ${ENGINE_VERSION}`);
});

it('installs with the package manager of the project', () => {
  const engine = `playcanvas@${ENGINE_VERSION}`;
  expect(engineCommand(root)).toEqual({ name: 'npm', args: ['install', '--save-exact', engine] });
  write('pnpm-lock.yaml', {});
  expect(engineCommand(root)).toEqual({ name: 'pnpm', args: ['add', '--save-exact', engine] });
});
