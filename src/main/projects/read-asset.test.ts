import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assetPathOf, assetUrl } from '../../shared/asset-url';
import { readAsset } from './read-asset';

let project: string;
let folder: string;

beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), 'easel-assets-'));
  folder = join(project, 'public');
  await mkdir(join(folder, 'my textures'), { recursive: true });
  await writeFile(join(folder, 'my textures', '100% wood #1.png'), 'wood');
  await writeFile(join(project, 'secret.json'), '{}');
});

afterEach(() => rm(project, { recursive: true, force: true }));

describe('assets in the editor', () => {
  it('have an address that keeps every character of their path', () => {
    const path = 'my textures/100% wood #1?.png';
    expect(assetPathOf(assetUrl(path, 5))).toBe(path);
    expect(assetUrl('a/b.png', 5)).toBe('easel-asset://project/a/b.png?v=5');
    expect(assetPathOf('https://project/a/b.png')).toBeNull();
    expect(assetPathOf('easel-asset://project/%E0%A4%A.png')).toBeNull();
  });

  it('are read from the public folder', async () => {
    const response = await readAsset(assetUrl('my textures/100% wood #1.png', 1), folder);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(await response.text()).toBe('wood');
    expect((await readAsset(assetUrl('gone.png', 1), folder)).status).toBe(404);
  });

  it('are not read from anywhere else', async () => {
    const outside = 'easel-asset://project/..%2Fsecret.json';
    expect((await readAsset(outside, folder)).status).toBe(403);
    expect((await readAsset(assetUrl(join(project, 'secret.json'), 1), folder)).status).toBe(403);
    expect((await readAsset(assetUrl('a.png', 1), null)).status).toBe(403);
  });
});
