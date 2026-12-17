import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ensureTypings, TSCONFIG, TSCONFIG_FILE } from './typings';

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
