import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PNG, robotGlb } from '../../shared/models/test-model';
import { ProjectSession } from './session';

let base: string;
/** The project's folder, and one elsewhere on the computer. */
let root: string;
let desktop: string;
let session: ProjectSession;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'easel-import-'));
  root = join(base, 'game');
  desktop = join(base, 'desktop');
  mkdirSync(join(root, 'public'), { recursive: true });
  session = new ProjectSession({ path: root, name: 'Game' });
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function write(folder: string, path: string, contents: string | Uint8Array = ''): string {
  const file = join(folder, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
  return file;
}

const listed = (folder = 'public'): string[] =>
  (readdirSync(join(root, folder), { recursive: true }) as string[])
    .map((path) => path.replaceAll('\\', '/'))
    .sort();

/** The smallest model: a triangle, with its data in a file of its own. */
function triangleGltf(buffer: string): string {
  return JSON.stringify({
    asset: { version: '2.0' },
    nodes: [{ name: 'Triangle', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ uri: buffer, byteLength: 36 }],
  });
}

describe('importing files', () => {
  it('copies files and folders, and numbers the names that are taken', async () => {
    write(root, 'public/textures/wood.png', 'old');
    const sources = [
      write(desktop, 'wood.png', 'new'),
      write(desktop, 'Oak.material.json', '{}'),
      join(desktop, 'sounds'),
    ];
    write(root, 'public/textures/Oak.material.json', '{}');
    write(desktop, 'sounds/doors/creak.ogg');
    write(desktop, 'sounds/.hidden');
    write(desktop, 'sounds/Thumbs.db');
    const result = await session.importFiles(sources, 'textures');
    expect(result).toMatchObject({ problem: null, warnings: [] });
    expect(result.added.sort()).toEqual([
      'textures/Oak 1.material.json',
      'textures/sounds',
      'textures/wood 1.png',
    ]);
    expect(listed('public/textures')).toEqual([
      'Oak 1.material.json',
      'Oak.material.json',
      'sounds',
      'sounds/doors',
      'sounds/doors/creak.ogg',
      'wood 1.png',
      'wood.png',
    ]);
    expect(readFileSync(join(root, 'public/textures/wood.png'), 'utf8')).toBe('old');
  });

  it('splits a model into a folder of its own, with the settings of its images', async () => {
    write(root, 'public/wood.png');
    const settings = { textures: { 'wood.png': { srgb: false } } };
    write(root, 'public/texture-settings.json', JSON.stringify(settings));
    const glb = write(desktop, 'Robot.glb', robotGlb());
    const result = await session.importFiles([glb], 'models');
    expect(result).toMatchObject({ problem: null, added: ['models/Robot'], warnings: [] });
    expect(listed('public/models/Robot')).toContain('Robot.prefab.json');
    expect(listed('public/models/Robot')).toContain('Body.mesh.glb');
    expect(listed('public/models/Robot')).not.toContain('Robot.glb');
    expect(readFileSync(join(root, 'public/models/Robot/skin.png'))).toEqual(Buffer.from(PNG));
    expect(result.contents.textureSettings).toEqual({
      'models/Robot/skin.png': { filter: 'nearest', wrapU: 'clamp', mipmaps: false },
      'wood.png': { srgb: false },
    });

    // Again, it goes next to the first one, and its parts refer to each other.
    const again = await session.importFiles([glb], 'models');
    expect(again.added).toEqual(['models/Robot 1']);
    const prefab = readFileSync(join(root, 'public/models/Robot 1/Robot.prefab.json'), 'utf8');
    expect(prefab).toContain('"models/Robot 1/Body.mesh.glb"');
    const ids = again.contents.prefabs.map(({ contents }) => contents.slice(0, 200));
    expect(new Set(ids).size).toBe(2);
  });

  it('takes the files of a .gltf along, and does not copy them too', async () => {
    write(desktop, 'set/triangle.gltf', triangleGltf('data/the%20buffer.bin'));
    write(desktop, 'set/data/the buffer.bin', new Uint8Array(36));
    write(desktop, 'set/readme.txt');
    const result = await session.importFiles([join(desktop, 'set')], '');
    expect(result).toMatchObject({ problem: null, added: ['set'] });
    expect(listed()).toEqual([
      'set',
      'set/data',
      'set/readme.txt',
      'set/triangle',
      'set/triangle/triangle.mesh.glb',
      'set/triangle/triangle.prefab.json',
    ]);
  });

  it('says why files cannot be imported, and imports the others', async () => {
    write(base, 'secret.bin', new Uint8Array(36));
    const sources = [
      write(desktop, 'broken.glb', 'nothing'),
      write(desktop, 'lost.gltf', triangleGltf('lost.bin')),
      write(desktop, 'spy.gltf', triangleGltf('../secret.bin')),
      write(desktop, 'Hero.fbx'),
      join(desktop, 'gone.png'),
      write(desktop, 'fine.png'),
    ];
    const { added, problem } = await session.importFiles(sources, '');
    expect(added).toEqual(['fine.png']);
    expect(listed()).toEqual(['fine.png']);
    expect(problem?.split('\n')).toEqual([
      'gone.png cannot be read.',
      'broken.glb could not be imported. It is damaged.',
      'lost.gltf could not be imported. lost.bin, which it uses, is not next to it.',
      'spy.gltf could not be imported. ../secret.bin, which it uses, is elsewhere.',
      expect.stringContaining('Hero.fbx cannot be used.'),
    ]);
  });

  it('only takes code into the scripts folder', async () => {
    const sources = [
      write(desktop, 'walk.mjs', 'export {};'),
      write(desktop, 'skin.png'),
      write(desktop, 'Robot.glb', robotGlb()),
    ];
    const { added, problem } = await session.importFiles(sources, '../src/scripts');
    expect(added).toEqual(['../src/scripts/walk.mjs']);
    expect(problem?.split('\n')).toHaveLength(2);
    expect(listed('src/scripts')).toEqual(['walk.mjs']);
  });

  it('does not write outside of the assets, or copy a folder into itself', async () => {
    const file = write(desktop, 'a.png');
    expect((await session.importFiles([file], '../other')).problem).toMatch(/not in the assets/);
    expect(existsSync(join(root, 'other'))).toBe(false);
    mkdirSync(join(root, 'public/a/b'), { recursive: true });
    const { problem } = await session.importFiles([join(root, 'public/a')], 'a/b');
    expect(problem).toMatch(/into itself/);
  });

  it('splits a model that is in the project already', async () => {
    write(root, 'public/models/Robot.glb', robotGlb());
    const { added, problem } = await session.splitModel('models/Robot.glb');
    expect(problem).toBeNull();
    expect(added).toEqual(['models/Robot']);
    expect(listed('public/models')).toContain('Robot.glb');
    expect(() => session.splitModel('../../other.glb')).toThrow(/not in the assets/);
  });
});
