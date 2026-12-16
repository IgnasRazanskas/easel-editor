import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProject, STARTER_SCENE } from './create-project';
import { ProjectScanner } from './scanner';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-create-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('createProject', () => {
  it('creates a project the editor can open', async () => {
    const folder = join(root, 'Cats & Dogs');
    expect(await createProject(folder)).toEqual({ path: folder, name: 'Cats & Dogs' });
    const read = (path: string): string => readFileSync(join(folder, path), 'utf8');

    const manifest = JSON.parse(read('package.json')) as Record<string, unknown>;
    expect(manifest['name']).toBe('cats-dogs');
    expect(manifest['dependencies']).toHaveProperty('playcanvas');
    expect(read('index.html')).toContain('<title>Cats &amp; Dogs</title>');
    expect(read('README.md')).toMatch(/^# Cats & Dogs\n/);
    expect(read('.gitignore')).toContain('node_modules');
    expect(existsSync(join(folder, STARTER_SCENE))).toBe(true);
    expect(JSON.parse(read('.easel/project.json'))).toEqual({ startScene: STARTER_SCENE });

    const { scripts, problems } = await new ProjectScanner(folder).scan();
    expect(problems).toEqual([]);
    expect(scripts.map((s) => s.name)).toEqual(['rotate']);
    expect(scripts[0]?.attributes).toMatchObject([
      { name: 'speed', type: 'number', default: 45, min: -360, max: 360 },
      { name: 'axis', type: 'vec3', default: [0, 1, 0] },
    ]);
  });

  it('does not touch a folder that has files in it', async () => {
    writeFileSync(join(root, 'thesis.txt'), 'important');
    await expect(createProject(root)).rejects.toThrow(/already has files/);
    expect(existsSync(join(root, 'package.json'))).toBe(false);
  });
});
