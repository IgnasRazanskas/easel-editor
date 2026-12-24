import { expect, it } from 'vitest';
import { changesOf, nextVersion, releaseNotes, websiteOf } from './release-notes.mjs';

const hash = (digit) => String(digit).repeat(40);

it('lists only features and fixes, numbered through, with their commits', () => {
  const changes = changesOf([
    { hash: hash(1), subject: 'docs: describe the grid' },
    { hash: hash(2), subject: 'fix: start without a scene' },
    { hash: hash(3), subject: 'test(e2e): cover the grid' },
    { hash: hash(4), subject: 'feat(viewport)!: draw a grid' },
    { hash: hash(5), subject: 'chore(release): v0.1.0' },
    { hash: hash(6), subject: 'feat(ui): add tabs' },
    { hash: hash(7), subject: 'Merge branch feat: x' },
  ]);
  expect(releaseNotes(changes, null)).toBe(
    '## Features\n\n1. **viewport:** draw a grid (4444444)\n2. **ui:** add tabs (6666666)\n\n' +
      '## Fixes\n\n3. start without a scene (2222222)',
  );
  expect(releaseNotes(changes, 'https://github.com/a/b')).toContain(
    `1. **viewport:** draw a grid ([4444444](https://github.com/a/b/commit/${hash(4)}))`,
  );
  expect(releaseNotes([], null)).toBe('No new features or fixes.');
});

it('leaves out what was taken back, unless that was taken back too', () => {
  const feature = { hash: hash(1), subject: 'feat: add tabs' };
  const revert = {
    hash: hash(2),
    subject: 'Revert "feat: add tabs"',
    body: `This reverts commit ${hash(1)}.`,
  };
  const again = { hash: hash(3), subject: 'Reapply', body: `This reverts commit ${hash(2)}.` };
  expect(changesOf([revert, feature])).toEqual([]);
  expect(changesOf([again, revert, feature])).toHaveLength(1);
});

it('names the next version after what changed', () => {
  const [fix, feat] = [{ type: 'fix' }, { type: 'feat' }];
  expect(nextVersion('0.1.4', [fix])).toBe('0.1.5');
  expect(nextVersion('0.1.4', [fix, feat])).toBe('0.2.0');
  expect(nextVersion('0.1.4', [fix], 'major')).toBe('1.0.0');
  expect(nextVersion('0.1.4', [], '0.10.0')).toBe('0.10.0');
  expect(() => nextVersion('0.1.4', [], '0.1.4')).toThrow('not newer');
  expect(() => nextVersion('0.1.4', [], 'next')).toThrow('"next" is not');
});

it('finds the website of a repository on GitHub', () => {
  for (const remote of [
    'https://github.com/a/b.git',
    'https://user@github.com/a/b',
    'git@github.com:a/b.git',
    'ssh://git@github.com/a/b.git',
  ]) {
    expect(websiteOf(remote)).toBe('https://github.com/a/b');
  }
  expect(websiteOf('https://example.com/a/b.git')).toBeNull();
});
