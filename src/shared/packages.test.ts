import { expect, it } from 'vitest';
import {
  compareVersions,
  describeNeed,
  fitsVersion,
  isVersionName,
  packageUpdate,
  suggestedVersion,
  type PackageVersion,
} from './packages';

const version = (name: string, commit = name): PackageVersion => ({ name, commit, date: '' });
const main = (commit: string): PackageVersion => ({ ...version('main', commit), branch: true });

it('orders versions like semantic versioning', () => {
  const names = ['v2.0.0', 'v2.0.0-beta.2', '1.10', 'v2.0.0-beta.10', 'v1.9.3', '2.0.1+build'];
  expect(names.sort(compareVersions)).toEqual([
    'v1.9.3',
    '1.10',
    'v2.0.0-beta.2',
    'v2.0.0-beta.10',
    'v2.0.0',
    '2.0.1+build',
  ]);
  const others = ['main', 'release-1.0', 'v1.2.3.4', 'tween@1.0.0', ''];
  expect(others.filter(isVersionName)).toEqual([]);
});

it('suggests the newest version that is not a preview, or else what there is', () => {
  const preview = version('v2.0.0-beta.1');
  expect(suggestedVersion([preview, version('v1.0.0-rc'), main('a')])).toBe(preview);
  expect(suggestedVersion([preview, version('v1.0.0'), main('a')])?.name).toBe('v1.0.0');
  expect(suggestedVersion([main('a')])?.name).toBe('main');
  expect(suggestedVersion([])).toBeUndefined();
});

it('finds updates of versions, and of a branch by its latest change', () => {
  const versions = [version('v3.0.0-beta'), version('v2.0.0'), version('v1.0.0'), main('new')];
  const update = (downloaded: PackageVersion | null): string | undefined =>
    packageUpdate({ url: '', checked: null, versions, downloaded })?.name;
  expect(update(null)).toBeUndefined();
  expect(update(version('v1.0.0'))).toBe('v2.0.0');
  expect(update(version('v2.0.0'))).toBeUndefined();
  expect(update(version('v3.0.0-beta'))).toBeUndefined();
  expect(update(version('v0.9.0'))).toBe('v2.0.0'); // its tag was deleted
  expect(update(main('old'))).toBe('main');
  expect(update(main('new'))).toBeUndefined();
});

it('takes newer versions that work alike for one that is needed', () => {
  const fitting = (needed: string, versions: string[]): string[] =>
    versions.filter((version) => fitsVersion(version, needed));
  expect(
    fitting('1.2.0', [
      'v1.1.9',
      '1.2.0-beta.1',
      'v1.2.0',
      '1.2',
      '1.10.3',
      '2.0.0-beta.1',
      '2.0.0',
    ]),
  ).toEqual(['v1.2.0', '1.2', '1.10.3']);
  expect(fitting('0.3.1', ['0.3.0', '0.3.1', '0.3.9', '0.4.0', '1.0.0'])).toEqual([
    '0.3.1',
    '0.3.9',
  ]);
  expect(fitting('2.0.0-beta.1', ['2.0.0-beta.2', '2.1.0'])).toEqual(['2.0.0-beta.2', '2.1.0']);
  expect(fitting('1.0.0', ['main', ''])).toEqual([]);
  expect(describeNeed('1.2.0')).toBe('1.2.0 or a newer 1.x');
  expect(describeNeed('0.3.1')).toBe('0.3.1 or a newer 0.3.x');
});
