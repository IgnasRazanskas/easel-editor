import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProject, STARTER_SCENE } from './create-project';
import { ProjectScanner } from './scanner';
import { scriptSnippetsFile } from './script-snippets';
import { RECOMMENDED_EXTENSIONS, TSCONFIG } from './typings';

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
    expect(manifest['dependencies']).toHaveProperty('vue');
    expect(manifest['devDependencies']).toHaveProperty('@vitejs/plugin-vue');
    expect(read('src/main.js')).toContain('mountUi(app)');
    // The interface shows its loading screen while the engine downloads.
    expect(read('src/main.js')).toContain('showLoading(settings.loadingScreen)');
    expect(read('src/main.js')).toContain("import('./easel/startup.js')");
    expect(read('src/main.js')).not.toMatch(/^import .*easel\/(?:startup|load-scene)/m);
    expect(read('src/ui/README.md')).toContain('game.js');
    expect(read('src/ui/App.vue')).toContain('./screens/MainMenu.vue');
    expect(read('src/ui/screens/Loading.vue')).toContain('loading.progress');
    expect(read('src/ui/stores/game.js')).toContain('reactive');
    expect(JSON.parse(read('src/ui/locales/en-US.json'))).toMatchObject({
      startGame: 'Start game',
    });
    expect(JSON.parse(read('src/ui/locales/es-ES.json'))).toMatchObject({ startGame: 'Empezar' });
    expect(manifest['dependencies']).toHaveProperty('@dimforge/rapier3d-compat');
    expect(read('src/easel/physics.js')).toContain('@dimforge/rapier3d-compat');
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

  it.each([
    ['first-person', ['first-person']],
    ['empty', []],
  ] as const)('starts with the %s template', async (template, names) => {
    const folder = join(root, 'Game');
    await createProject(folder, template);
    const { scripts, problems } = await new ProjectScanner(folder).scan();
    expect(problems).toEqual([]);
    expect(scripts.map((script) => script.name)).toEqual(names);

    const scene = readFileSync(join(folder, STARTER_SCENE), 'utf8');
    const used = [...scene.matchAll(/"([\w/]+\.material\.json)"/g)].map(([, path]) => path!);
    for (const path of used) expect(existsSync(join(folder, 'public', path))).toBe(true);
    // Nothing is left of the cube of the basic template.
    for (const file of [
      'src/ui/stores/game.js',
      'src/ui/README.md',
      'README.md',
      'src/ui/App.vue',
    ]) {
      expect(readFileSync(join(folder, file), 'utf8')).not.toMatch(/turns|rotate|cube|\{\{/);
    }
    expect(existsSync(join(folder, 'src/ui/screens/Hud.vue'))).toBe(template === 'first-person');
  });

  it('sets the project up for a code editor that completes the PlayCanvas API', async () => {
    const folder = join(root, 'Game');
    await createProject(folder);
    const read = (path: string): string => readFileSync(join(folder, path), 'utf8');

    expect(JSON.parse(read('tsconfig.json'))).toEqual(TSCONFIG);
    expect(JSON.parse(read('.vscode/extensions.json'))).toEqual(RECOMMENDED_EXTENSIONS);
    expect(read('.vscode/easel.code-snippets')).toBe(scriptSnippetsFile());
    // The types of scene files, which the loader names in its comments.
    expect(read('src/easel/types.d.ts')).toContain('export interface EaselScene');
    expect(read('src/easel/load-scene.js')).toContain("import('./types').EaselScene");
    // A file of types is no script, so the editor does not look for scripts in it.
    const { scripts, problems } = await new ProjectScanner(folder).scan();
    expect(scripts.map((s) => s.path)).toEqual(['src/scripts/rotate.mjs']);
    expect(problems).toEqual([]);
  });

  it('does not touch a folder that has files in it', async () => {
    writeFileSync(join(root, 'thesis.txt'), 'important');
    await expect(createProject(root)).rejects.toThrow(/already has files/);
    expect(existsSync(join(root, 'package.json'))).toBe(false);
  });
});
