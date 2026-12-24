import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newerReleases } from '../shared/updates';
import { REPOSITORY, Updates, type Request } from './updates';

// Each check starts Git a few times, which is slow on some computers.
vi.setConfig({ testTimeout: 60_000 });

/** For repositories that are not on GitHub, which only Git reads. */
const unused: Request = () => Promise.reject(new Error('not used'));

let root: string;
let remote: string;
let file: string;

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-updates-'));
  remote = join(root, 'remote');
  file = join(root, 'releases.json');
  execFileSync('git', ['init', '--quiet', '--initial-branch=master', remote]);
  inRemote(['config', 'uploadpack.allowFilter', 'true']); // like GitHub does
  inRemote(['commit', '--quiet', '--allow-empty', '-m', 'feat: start']);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

function inRemote(args: string[], input?: string): void {
  const config = ['user.name=Test', 'user.email=test@example.com', 'commit.gpgsign=false'];
  const options = ['-C', remote, ...config.flatMap((setting) => ['-c', setting])];
  execFileSync('git', [...options, '-c', 'tag.gpgsign=false', ...args], { input });
}

function release(version: string, notes: string): void {
  const args = ['tag', '--annotate', '--cleanup=verbatim', '--file=-', `v${version}`];
  inRemote(args, `Easel ${version}\n\n${notes}\n`);
}

it('reads the releases with their changelogs, the newest first', async () => {
  release('0.9.0', 'The first release of Easel.');
  release('0.10.0', '## Features\n\n1. **ui:** add ö (1234567)\n\n## Fixes\n\n2. stop (7654321)');
  inRemote(['tag', 'v0.11.0']); // not a release: it has no message
  inRemote(['tag', '--annotate', '-m', 'Other', 'vendor']);
  const updates = new Updates(file, '0.9.0', remote, unused);
  expect(updates.read().releases).toEqual([]);

  const changelog = await updates.check();
  expect(changelog.releases.map(({ version, notes }) => [version, notes])).toEqual([
    ['0.10.0', '## Features\n\n1. **ui:** add ö (1234567)\n\n## Fixes\n\n2. stop (7654321)'],
    ['0.9.0', 'The first release of Easel.'],
  ]);
  expect(Date.parse(changelog.releases[0]!.date)).toBeGreaterThan(0);
  expect(newerReleases(changelog).map(({ version }) => version)).toEqual(['0.10.0']);
  // It is there right away the next time, also after an update.
  const updated = new Updates(file, '0.10.0', remote, unused).read();
  expect(updated.releases).toEqual(changelog.releases);
  expect(newerReleases(updated)).toEqual([]);
});

it('finds nothing before the first release', async () => {
  const changelog = await new Updates(file, '0.1.0', remote, unused).check();
  expect(changelog).toMatchObject({ current: '0.1.0', releases: [] });
});

it('keeps what it knows when it cannot look', async () => {
  release('0.1.0', 'The first release of Easel.');
  const { releases } = await new Updates(file, '0.1.0', remote, unused).check();
  const updates = new Updates(file, '0.1.0', join(root, 'gone'), unused);
  await expect(updates.check()).rejects.toThrow();
  expect(updates.read().releases).toEqual(releases);
});

it('starts afresh when its file is damaged', () => {
  writeFileSync(file, '{ "releases": [{ "version": 1 }, null] }');
  expect(new Updates(file, '0.1.0', remote, unused).read().releases).toEqual([]);
});

it('reads the public list of GitHub without Git', async () => {
  vi.stubEnv('PATH', ''); // no Git
  const item = { published_at: '2026-12-24T12:00:00Z', draft: false, prerelease: false };
  const list = [
    { ...item, tag_name: 'v0.2.0', body: '## Fixes\r\n\r\n1. stop\r\n' },
    { ...item, tag_name: 'v0.10.0', body: null },
    { ...item, tag_name: 'v0.11.0-beta.1', body: 'Try it', prerelease: true },
    { ...item, tag_name: 'nightly', body: 'Other' },
  ];
  const request = vi.fn<Request>(() => Promise.resolve(Response.json(list)));
  const changelog = await new Updates(file, '0.2.0', REPOSITORY, request).check();
  expect(request.mock.calls[0]![0]).toBe(
    'https://api.github.com/repos/IgnasRazanskas/easel-editor/releases?per_page=100',
  );
  expect(changelog.releases).toEqual([
    { version: '0.10.0', date: item.published_at, notes: '' },
    { version: '0.2.0', date: item.published_at, notes: '## Fixes\r\n\r\n1. stop' },
  ]);

  // A repository that is not public looks like one that does not exist.
  const hidden: Request = () => Promise.resolve(new Response('{}', { status: 404 }));
  await expect(new Updates(file, '0.2.0', REPOSITORY, hidden).check()).rejects.toThrow(
    'not public',
  );
});

it('says when GitHub cannot be reached or refuses', async () => {
  const offline: Request = () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED'));
  await expect(new Updates(file, '0.1.0', REPOSITORY, offline).check()).rejects.toThrow(
    'Check your internet connection.',
  );
  const busy: Request = () => Promise.resolve(new Response('{}', { status: 403 }));
  await expect(new Updates(file, '0.1.0', REPOSITORY, busy).check()).rejects.toThrow('(403)');
});
