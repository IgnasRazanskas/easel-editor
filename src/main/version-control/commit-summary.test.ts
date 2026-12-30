import { expect, it } from 'vitest';
import type { ChangedFile } from '../../shared/version-control';
import { summarizeFiles } from './commit-summary';

it('counts whole batches by change and type, with a few examples from the largest folders', () => {
  const files: ChangedFile[] = [];
  for (let i = 0; i < 1000; i++) {
    const path = `public/Forest/Oak${i}.png`;
    files.push({ path, status: 'added' }, { path: path + '.meta', status: 'added' });
    files.push({ path: `public/Hero/Body${i}.mesh.glb`, status: 'changed' });
  }
  files.push({ path: 'public/Old.glb', status: 'deleted' });
  const { summary, candidates } = summarizeFiles(files);
  expect(summary).toContain('added images: 1000');
  expect(summary).toContain('added metadata: 1000');
  expect(summary).toContain('changed meshes: 1000');
  expect(summary).toContain('deleted models: 1');
  expect(summary).toContain('public/Forest/');
  expect(summary).toContain('public/Hero/');
  expect(summary).not.toContain('.meta');
  expect(summary.length).toBeLessThan(500);
  expect(candidates).toEqual([]);
});

it('reserves excerpts for code ahead of notes and leaves JSON and sidecars out', () => {
  const paths = ['game.meta.json', 'room.scene.json', 'model.gltf', 'hero.png.meta', 'lib.min.js'];
  for (let i = 0; i < 50; i++) paths.push(`notes-${i}.txt`);
  paths.push('src/walk.mjs');
  const files = paths.map((path): ChangedFile => ({ path, status: 'changed' }));
  const { candidates } = summarizeFiles(files);
  expect(candidates).toHaveLength(8);
  expect(candidates[0]!.path).toBe('src/walk.mjs');
  expect(candidates.slice(1).every(({ path }) => path.endsWith('.txt'))).toBe(true);
});
