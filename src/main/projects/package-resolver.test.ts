import { expect, it } from 'vitest';
import { isVersionName, type PackageVersion } from '../../shared/packages';
import { readPackageNeeds } from './package-needs';
import { PackageConflict, resolvePackages, type PackageSource } from './package-resolver';
import type { PackageState } from './package-states';

const urlOf = (name: string): string => `https://packages.test/${name}`;

/** `needs` is like `{ voice: '1.2.0' }`, where `voice?` is optional. */
function state(name: string, version: string, needs: Record<string, string> = {}): PackageState {
  const dependencies = Object.fromEntries(
    Object.entries(needs).map(([key, needed]) => {
      const other = key.replace('?', '');
      return [other, { url: urlOf(other), version: needed, optional: key.endsWith('?') }];
    }),
  );
  return {
    name,
    title: name.charAt(0).toUpperCase() + name.slice(1),
    version,
    url: urlOf(name),
    pin: { name: version, commit: `${name}@${version}` },
    needs: readPackageNeeds({ name, easel: { api: 2, dependencies } }),
  };
}

/** Repositories with these versions. The order does not matter. */
function repositories(...published: PackageState[]): PackageSource {
  const versionsAt = (url: string): PackageVersion[] =>
    published
      .filter((item) => item.url === url)
      .map(({ pin }) => ({
        ...pin!,
        date: '',
        ...(isVersionName(pin!.name) ? {} : { branch: true }),
      }))
      .sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true })) as PackageVersion[];
  return {
    versions: (url) => Promise.resolve(versionsAt(url)),
    has: (url, commit) => Promise.resolve(versionsAt(url).some((v) => v.commit === commit)),
    describe: (_name, url, version) =>
      Promise.resolve(
        published.find((item) => item.url === url && item.pin!.commit === version.commit)!,
      ),
    folder: () => undefined,
  };
}

/** The versions of all packages after a change. */
async function resolve(
  current: PackageState[],
  chosen: PackageState,
  source = repositories(),
): Promise<Record<string, string>> {
  const { packages } = await resolvePackages(current, chosen, source);
  return Object.fromEntries([...packages.values()].map((item) => [item.name, item.version]));
}

const auto = (item: PackageState): PackageState => ({ ...item, auto: true });
const folder = ({ pin: _pin, ...item }: PackageState): PackageState => ({
  ...item,
  isFolder: true,
});

it('adds what a package needs, and what that needs, once each', async () => {
  const source = repositories(
    state('voice', '1.2.0', { net: '1.0.0' }),
    state('voice', '1.3.0', { net: '1.1.0' }),
    state('voice', '2.0.0'),
    state('net', '1.1.0'),
    state('net', '1.4.0'),
    state('net', '1.5.0-beta.1'),
  );
  const chosen = state('inventory', '1.0.0', { net: '1.0.0', voice: '1.2.0', 'maps?': '1.0.0' });
  const { packages, warnings } = await resolvePackages([state('tween', '1.0.0')], chosen, source);
  const all = [...packages.values()].map((item) => [item.name, item.version, item.auto]);
  expect(all).toEqual([
    ['tween', '1.0.0', undefined],
    ['inventory', '1.0.0', undefined],
    ['net', '1.4.0', true],
    ['voice', '1.3.0', true],
  ]);
  expect(warnings).toEqual([]);
});

it('keeps what the project has if it fits, and else takes a newer one', async () => {
  const source = repositories(state('net', '1.1.0'), state('net', '1.4.0'), state('net', '0.3.5'));
  const chosen = (needed: string) => state('inventory', '1.0.0', { net: needed });
  expect(await resolve([state('net', '1.1.0')], chosen('1.0.0'), source)).toMatchObject({
    net: '1.1.0',
  });
  expect(await resolve([state('net', '1.1.0')], chosen('1.2.0'), source)).toMatchObject({
    net: '1.4.0',
  });
  // Another line can only take the place of one that the user did not choose.
  expect(await resolve([auto(state('net', '1.1.0'))], chosen('0.3.1'), source)).toMatchObject({
    net: '0.3.5',
  });
  await expect(resolve([state('net', '1.1.0')], chosen('0.3.1'), source)).rejects.toThrow(
    'Inventory 1.0.0 needs Net 0.3.1 or a newer 0.3.x. This project uses Net 1.1.0. Nothing was changed.',
  );
});

it('explains two packages that need versions that do not fit', async () => {
  const chat = state('chat', '0.4.0', { net: '2.0.0' });
  const project = [state('inventory', '1.3.0', { net: '1.2.0' }), auto(state('net', '1.2.0'))];
  await expect(resolve(project, chat)).rejects.toThrow(
    'Inventory 1.3.0 needs Net 1.2.0 or a newer 1.x. Chat 0.4.0 needs Net 2.0.0 or a newer 2.x. ' +
      'A project has one version of a package, and none fits both. Nothing was changed.',
  );
});

it('has only the message of a conflict in what Electron shows', () => {
  expect(String(new PackageConflict('They do not fit.'))).toBe(
    'Error: They do not fit. Nothing was changed.',
  );
});

it('refuses a version of a package that others cannot use', async () => {
  const project = [state('inventory', '1.3.0', { net: '1.2.0' }), state('net', '1.2.0')];
  await expect(resolve(project, state('net', '2.0.0'))).rejects.toThrow(
    'Inventory 1.3.0 needs Net 1.2.0 or a newer 1.x. This project would get Net 2.0.0.',
  );
  await expect(resolve(project, state('net', '1.1.0'))).rejects.toThrow('would get Net 1.1.0');
  expect(await resolve(project, state('net', '1.9.0'))).toMatchObject({ net: '1.9.0' });
});

it('checks an optional package only if the project has it', async () => {
  const chosen = state('inventory', '1.0.0', { 'net?': '1.2.0' });
  expect(await resolve([], chosen)).toEqual({ inventory: '1.0.0' });
  await expect(resolve([state('net', '2.0.0')], chosen)).rejects.toThrow('uses Net 2.0.0');
  const source = repositories(state('net', '1.3.0'));
  expect(await resolve([state('net', '1.0.0')], chosen, source)).toMatchObject({ net: '1.3.0' });
});

it('tells which version is missing, or needs a newer Easel', async () => {
  const chosen = state('inventory', '1.0.0', { net: '1.2.0' });
  await expect(resolve([], chosen, repositories(state('net', '1.1.0')))).rejects.toThrow(
    'Inventory 1.0.0 needs net 1.2.0 or a newer 1.x. There is none to use. The newest version at https://packages.test/net is 1.1.0.',
  );
  const later = state('net', '1.3.0');
  later.needs.api = 99;
  await expect(resolve([], chosen, repositories(later))).rejects.toThrow(
    'There is none to use. Net 1.3.0 needs a newer Easel.',
  );
  const older = repositories(later, state('net', '1.2.5'), state('net', '1.4.0-beta.1'));
  expect(await resolve([], chosen, older)).toMatchObject({ net: '1.2.5' });
  const preview = repositories(state('net', '1.4.0-beta.1'));
  expect(await resolve([], chosen, preview)).toMatchObject({ net: '1.4.0-beta.1' });
});

it('uses the branch of a repository without versions, with the version it says', async () => {
  const onBranch = (version: string): PackageState => ({
    ...state('net', version),
    pin: { name: 'main', commit: 'latest' },
  });
  const chosen = state('inventory', '1.0.0', { net: '1.2.0' });
  const source = repositories(onBranch('1.2.0'));
  expect(await resolve([], chosen, source)).toMatchObject({ net: '1.2.0' });
  await expect(resolve([], chosen, repositories(onBranch('')))).rejects.toThrow('none to use');
});

it('refuses two packages with one name, but not one with two addresses', async () => {
  const other = { ...state('net', '1.2.0'), url: 'https://packages.test/renamed' };
  const chosen = state('inventory', '1.0.0', { net: '1.0.0' });
  await expect(resolve([other], chosen)).rejects.toThrow(
    'Inventory 1.0.0 needs Net from https://packages.test/net, but this project has the one from https://packages.test/renamed.',
  );
  const source = repositories(state('net', '1.2.0'));
  expect(await resolve([other], chosen, source)).toMatchObject({ net: '1.2.0' });
});

it('refuses packages that need each other', async () => {
  const source = repositories(
    state('voice', '1.0.0', { inventory: '1.0.0' }),
    state('a', '1.0.0', { b: '1.0.0' }),
    state('b', '1.0.0', { c: '1.0.0' }),
    state('c', '1.0.0', { a: '1.0.0' }),
  );
  await expect(
    resolve([], state('inventory', '1.0.0', { voice: '1.0.0' }), source),
  ).rejects.toThrow('Inventory and Voice need each other');
  await expect(resolve([], state('a', '1.0.0', { b: '1.0.0' }), source)).rejects.toThrow(
    'A, B, C need each other in a circle',
  );
});

it('only warns about folders that the user works on', async () => {
  const mine = folder(state('net', '3.0.0'));
  const chosen = state('inventory', '1.0.0', { net: '1.0.0' });
  const result = await resolvePackages([mine], chosen, repositories());
  expect(result.packages.get('net')).toBe(mine);
  expect(result.warnings).toEqual([
    'Inventory 1.0.0 needs Net 1.0.0 or a newer 1.x. This project has Net 3.0.0.',
  ]);

  // Its own needs do not keep other packages from working either.
  const working = folder(state('inventory', '1.0.0', { net: '2.0.0' }));
  const project = [state('voice', '1.0.0', { net: '1.0.0' }), state('net', '1.0.0')];
  const other = await resolvePackages(project, working, repositories());
  expect(other.packages.get('net')!.version).toBe('1.0.0');
  expect(other.warnings).toEqual([
    'Inventory 1.0.0 needs Net 2.0.0 or a newer 2.x. This project has Net 1.0.0.',
  ]);

  // One with the name of what is needed takes its place.
  const source = { ...repositories(state('net', '1.0.0')), folder: () => mine };
  const added = await resolvePackages([], chosen, source);
  expect(added.packages.get('net')).toMatchObject({ isFolder: true, auto: true, version: '3.0.0' });
});

it('leaves out what only a version needed that is not used after all', async () => {
  const source = repositories(
    state('voice', '1.0.0', { old: '1.0.0' }),
    state('voice', '1.5.0-beta.1'),
    state('old', '1.0.0'),
    state('net', '1.0.0', { voice: '1.5.0-beta.1' }),
  );
  const chosen = state('inventory', '1.0.0', { voice: '1.0.0', net: '1.0.0' });
  expect(await resolve([], chosen, source)).toEqual({
    inventory: '1.0.0',
    voice: '1.5.0-beta.1',
    net: '1.0.0',
  });
});

it('can change a project with problems that have nothing to do with the change', async () => {
  const broken = state('chat', '1.0.0', { gone: '1.0.0' });
  expect(await resolve([broken], state('tween', '1.0.0'))).toEqual({
    chat: '1.0.0',
    tween: '1.0.0',
  });
});
