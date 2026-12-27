// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FORMER_PARTS } from '../../../shared/former-parts';
import type { PackagesBridge } from '../../../shared/ipc';
import type { CatalogPackage, PackageAction, PackageVersion } from '../../../shared/packages';
import { PackageManager } from './package-manager';

const URL = 'https://github.com/ada/sparks';
const version = (name: string): PackageVersion => ({
  name,
  commit: `${name}-commit`,
  date: '2026-03-04T12:00:00Z',
});
const V1 = version('v1.0.0');
const V2 = version('v2.0.0');
const MAIN: PackageVersion = { ...version('main'), branch: true };

const COVER = { image: 'cover.png', modified: 7 };

const tween: CatalogPackage = {
  name: 'tween',
  folder: 'D:/Tween',
  linked: true,
  available: true,
  modified: Date.parse('2026-05-06T12:00:00Z'),
  info: { title: 'Easy Tween', description: 'Moves things.', version: '1.2.0', thumbnail: COVER },
};
/** Online, and not downloaded. */
const sparks = (change: Partial<CatalogPackage['online']> = {}): CatalogPackage => ({
  name: 'sparks',
  folder: null,
  linked: false,
  available: false,
  online: {
    url: URL,
    versions: [V2, V1],
    checked: new Date().toISOString(),
    downloaded: null,
    ...change,
  },
});
/** With a version of its own in the open project. */
const used = (v: PackageVersion, change: Partial<CatalogPackage> = {}): CatalogPackage => ({
  ...sparks({ downloaded: v }),
  folder: 'C:/sparks',
  linked: true,
  available: true,
  url: URL,
  usedVersion: v.name,
  versionsHere: [v.name],
  ...change,
});

const list = vi.fn<PackagesBridge['list']>();
const change = vi.fn<PackagesBridge['change']>();
const beforeChange = vi.fn<(action: PackageAction) => Promise<void>>();
let manager: PackageManager;

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  list.mockReset().mockResolvedValue([sparks(), tween]);
  change.mockReset().mockResolvedValue({ name: 'sparks' });
  beforeChange.mockReset().mockResolvedValue(undefined);
  const findFormer = (): Promise<string[]> => Promise.resolve([]);
  manager = new PackageManager({ list, change, findFormer }, beforeChange);
});
afterEach(() => document.body.replaceChildren());

const dialog = () => document.querySelector<HTMLDialogElement>('.package-manager')!;
const details = () => dialog().querySelector('.package-details')!;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));
const buttons = (root: Element = details()) => [...root.querySelectorAll('button')];
const labels = () =>
  buttons()
    .filter((b) => !b.hidden)
    .map((b) => b.textContent);
const status = () => dialog().querySelector('[role="status"]')!.textContent;
const issue = () => dialog().querySelector('[role="alert"]')!.textContent;
const facts = () =>
  [...details().querySelectorAll('dt')].map(
    (dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`,
  );
const groups = () =>
  [...dialog().querySelectorAll('nav section')].map((section) => [
    section.querySelector('h3')!.textContent,
    ...[...section.querySelectorAll('strong')].map((name) => name.textContent),
  ]);

async function open(...items: CatalogPackage[]): Promise<void> {
  if (items.length > 0) list.mockResolvedValue(items);
  manager.open();
  await settle();
}
async function click(text: string, root: Element = dialog()): Promise<void> {
  const found = buttons(root).find((b) => (b.querySelector('strong') ?? b).textContent === text);
  if (!found) throw new Error(`No "${text}"`);
  found.click();
  await settle();
}
const type = (label: string, text: string): void => {
  details().querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!.value = text;
};

it('lists packages by where they are, and shows the chosen one', async () => {
  await open(sparks(), tween, { ...sparks(), name: 'fog', versionsHere: ['v1.0.0'] });
  expect(groups()).toEqual([
    ['In this project', 'Easy Tween'],
    ['On this computer', 'fog'],
    ['Not downloaded', 'sparks'],
  ]);
  expect(details().querySelector('h3')?.textContent).toBe('Easy Tween');
  expect(details().textContent).toContain('Moves things.');
  expect(details().querySelector('img')?.src).toBe('easel-asset://package/tween/cover.png?v=7');
  expect(facts()).toEqual([
    'Name in code: tween',
    'In this project: Yes',
    'Downloaded: Uses a folder of your own',
    'Version: 1.2.0',
    expect.stringMatching(/^Last update: .*2026/),
    'Source: Folder on this computer',
    'Folder: D:/Tween',
  ]);
  expect(labels()).toEqual(['Remove', 'Locate…', 'Add Editor Code']);

  const search = dialog().querySelector<HTMLInputElement>('[type="search"]')!;
  search.value = 'SPA';
  search.dispatchEvent(new Event('input'));
  expect(groups()).toEqual([['Not downloaded', 'sparks']]);
  search.value = '';
  search.dispatchEvent(new Event('input'));
  await click('sparks');
  expect(facts()).toEqual([
    'Name in code: sparks',
    'In this project: No',
    'Downloaded: No',
    expect.stringMatching(/^Last update: .*2026.* \(v2\.0\.0\)$/),
    expect.stringMatching(/^Last checked: ./),
    `Source: ${URL}`,
  ]);
  expect(labels()).toEqual(['Import', 'Check for Updates', 'Delete']);
  await click('fog');
  expect(facts()).toContain('Downloaded: v1.0.0');
  expect(change).not.toHaveBeenCalled();
});

it('imports the chosen version, and then offers to update it', async () => {
  await open(sparks());
  const select = (): HTMLSelectElement => details().querySelector('select')!;
  const choose = (name: string): void => {
    select().value = name;
    select().dispatchEvent(new Event('change'));
  };
  expect([...select().options].map((option) => option.value)).toEqual(['v2.0.0', 'v1.0.0']);
  expect(select().value).toBe('v2.0.0');
  choose('v1.0.0');
  list.mockResolvedValue([used(V1)]);
  await click('Import');
  expect(change).toHaveBeenLastCalledWith({ action: 'add', name: 'sparks', version: 'v1.0.0' });
  expect(status()).toBe('Imported "sparks" into this project.');
  expect(facts()).toEqual(
    expect.arrayContaining(['Downloaded: Yes', 'Version: v1.0.0', 'Update available: v2.0.0']),
  );
  expect(dialog().querySelector('nav button')?.textContent).toBe('sparksUpdatev1.0.0 → v2.0.0');
  const others = ['Remove', 'Use My Folder…', 'Edit a Copy…', 'Check for Updates'];
  expect(labels()).toEqual(['Update to v2.0.0', ...others]);
  choose('v1.0.0');
  expect(labels()).toEqual(others); // it has that one
  choose('v2.0.0');

  list.mockResolvedValue([used(V2)]);
  await click('Update to v2.0.0');
  expect(change).toHaveBeenLastCalledWith({ action: 'use', name: 'sparks', version: 'v2.0.0' });
  expect(status()).toBe('This project uses "sparks" v2.0.0.');
  expect(labels()).toEqual(others);
  choose('v1.0.0');
  await click('Downgrade to v1.0.0');
  expect(change).toHaveBeenLastCalledWith({ action: 'use', name: 'sparks', version: 'v1.0.0' });
});

it('asks for a version if a project uses a branch, and offers no package without one', async () => {
  const none = { versions: [], checked: new Date().toISOString() };
  await open(used(MAIN));
  expect(details().textContent).toContain('This project uses main at main-co, which is not a');
  expect(labels()[0]).toBe('Update to v2.0.0');
  await open(used(MAIN, { online: { url: URL, downloaded: MAIN, ...none } }));
  expect(details().textContent).toContain(
    'It stays the same until its author publishes a version.',
  );
  expect(labels()[0]).toBe('Remove');
  await open(sparks(none));
  expect(details().textContent).toContain('has not published a version yet');
  expect(labels()).toEqual(['Check for Updates', 'Delete']);
});

it('shows what is new in the versions, and opens those that the project does not have', async () => {
  const changelog = [
    { version: '2.0.0', notes: '- Shaking' },
    { version: '1.0.0', notes: 'The first.' },
  ];
  const releases = () =>
    [...details().querySelectorAll<HTMLDetailsElement>('.release')].map((release) => [
      release.open,
      ...[...release.querySelectorAll('.release-version, .release-tag, .release-notes')].map(
        (part) => part.textContent,
      ),
    ]);
  await open(used(V1, { changelog }));
  expect(releases()).toEqual([
    [true, 'v2.0.0', 'New', 'Shaking'],
    [false, 'v1.0.0', 'Used here', 'The first.'],
  ]);
  // What the user opened stays open when the list is read again.
  details().querySelectorAll('details')[1]!.open = true;
  await open();
  expect(releases().map(([isOpen]) => isOpen)).toEqual([true, true]);

  await open({ ...sparks(), changelog: changelog.slice(1) });
  expect(releases()).toEqual([
    [true, 'v2.0.0', 'No notes.'],
    [false, 'v1.0.0', 'The first.'],
  ]);
  const versions = [7, 6, 5, 4, 3, 2, 1].map((number) => version(`v${number}.0.0`));
  await open({ ...sparks({ versions }), changelog });
  expect(releases()).toHaveLength(5);
  await click('Show 2 Older Versions');
  expect(releases()).toHaveLength(7);
  await open(used(V1));
  expect(details().textContent).toContain('Its author has not written what is new');
  await open({ ...tween, changelog });
  expect(releases()[0]).toEqual([true, '2.0.0', 'Shaking']);
});

it('opens for a package that went missing, and downloads the version the project says', async () => {
  const item = used(V1, {
    ...sparks({ versions: [], checked: null }),
    ...{ linked: true, available: false, usedVersion: 'v1.5.0', versionsHere: [] },
  });
  list.mockResolvedValue([tween, item]);
  manager.update([tween, item]);
  await settle();
  expect(manager.button.textContent).toBe('Packages · 1 missing');
  expect(details().querySelector('h3')?.textContent).toBe('sparks');
  expect(labels()).toEqual(['Download', 'Remove', 'Use My Folder…', 'Check for Updates']);
  await click('Download');
  expect(change.mock.calls).toEqual([[{ action: 'use', name: 'sparks', version: null }]]);
});

it('uses a folder of the user in this project, or a copy of a version', async () => {
  await open(used(V1));
  await click('Edit a Copy…');
  expect(change).toHaveBeenLastCalledWith({ action: 'edit-copy', name: 'sparks' });
  list.mockResolvedValue([used(V1, { ...sparks(), linked: true, own: true, folder: 'D:/mine' })]);
  await click('Use My Folder…');
  expect(change).toHaveBeenLastCalledWith({ action: 'use-folder', name: 'sparks' });
  const shown = used(V1, { ...sparks(), linked: true, available: true, own: true, folder: 'D:/a' });
  delete shown.url;
  await open(shown);
  expect(details().textContent).toContain('This project uses your folder');
  expect(facts()).toContain('Downloaded: Uses your folder, in this project only');
  expect(labels()).toEqual([
    'Use This Version',
    'Remove',
    'Stop Using My Folder',
    'Add Editor Code',
    'Check for Updates',
  ]);
  await click('Stop Using My Folder');
  expect(change).toHaveBeenLastCalledWith({ action: 'use', name: 'sparks', version: null });
});

it('lets a project with the copy that older projects share choose a version', async () => {
  const shared = used(V2, { usedVersion: 'v1.0.0', versionsHere: [] });
  delete shared.url;
  await open(shared);
  expect(details().textContent).toContain('uses the copy of v2.0.0 that older projects share');
  expect(details().textContent).toContain('It says v1.0.0');
  await click('Use This Version');
  expect(change).toHaveBeenLastCalledWith({ action: 'use', name: 'sparks', version: 'v2.0.0' });
});

it('links a folder of the user, or a version instead of it', async () => {
  await open({ ...sparks(), folder: 'D:/sparks', available: true });
  expect(labels().slice(0, 3)).toEqual(['Import This Version', 'Import', 'Locate…']);
  await click('Import');
  expect(change).toHaveBeenLastCalledWith({ action: 'add', name: 'sparks' });
  await click('Import This Version');
  expect(change).toHaveBeenLastCalledWith({ action: 'add', name: 'sparks', version: 'v2.0.0' });
});

it('tells what is wrong with a package, and offers to get what it needs', async () => {
  const problems = ['Easy Tween 1.2.0 needs newer Easel files in this project.'];
  await open({ ...tween, problems, canFix: true });
  expect(dialog().querySelector('nav .missing')?.textContent).toBe('Needs attention');
  expect(details().textContent).toContain(problems[0]);
  list.mockResolvedValue([{ ...tween, problems: ['Easy Tween needs a newer Easel.'] }]);
  await click('Get What It Needs…');
  expect(change).toHaveBeenLastCalledWith({ action: 'add', name: 'tween' });
  expect(labels()).not.toContain('Get What It Needs…');
});

it('tells which other packages it needs, and which need it', async () => {
  const needs = [
    { name: 'net', version: '1.0.0' },
    { name: 'maps', version: '0.3.1', optional: true as const },
  ];
  await open({ ...tween, needs, neededBy: ['menus'], auto: true });
  expect(facts()).toEqual(
    expect.arrayContaining([
      'In this project: Yes, because another package needs it',
      'Needs: net 1.0.0 or a newer 1.x',
      'Also works with: maps 0.3.1 or a newer 0.3.x',
      'Needed by: menus',
    ]),
  );
  await open({ ...tween, auto: true });
  expect(facts()).toContain('In this project: Yes, but no package needs it anymore');
});

it('tells how many unused versions it removed', async () => {
  await open(tween);
  change.mockResolvedValue({ name: '', count: 2 });
  await click('Remove Unused Versions…');
  expect(change).toHaveBeenLastCalledWith({ action: 'clean' });
  expect(status()).toBe('Moved 2 versions to the trash.');
  expect(details().querySelector('h3')?.textContent).toBe('Easy Tween');
});

it('adds packages from Git, from a folder and as a new one', async () => {
  await open(tween);
  await click('Add from Git…');
  type('Repository address', ` ${URL} `);
  change.mockRejectedValueOnce(new Error("Error invoking remote method 'x': Error: Not found."));
  await click('Add');
  expect(issue()).toBe('Not found.');
  expect(dialog().inert).toBe(false);
  // What was typed is still there to correct.
  expect(details().querySelector('input')?.value).toBe(` ${URL} `);
  list.mockResolvedValue([tween, sparks()]);
  await click('Add');
  expect(change).toHaveBeenLastCalledWith({ action: 'add-url', url: URL, name: '' });
  expect(details().querySelector('h3')?.textContent).toBe('sparks');

  await click('New Package…');
  await click('Create Package…');
  expect(issue()).toContain('Enter a package name');
  type('Package name', 'fog');
  change.mockResolvedValueOnce(null); // cancelled
  await click('Create Package…');
  expect(change).toHaveBeenLastCalledWith({ action: 'create', name: 'fog' });
  expect(details().querySelector('input')?.value).toBe('fog');
  await click('Cancel');
  expect(details().querySelector('h3')?.textContent).toBe('sparks');

  await click('Add from Folder…');
  await click('Choose Folder…');
  expect(change).toHaveBeenLastCalledWith({ action: 'register', name: '' });
});

it('looks for updates by itself once in a while, and when asked', async () => {
  const old = '2026-01-01T00:00:00Z';
  // The address of the last one comes from the project, so it is not used without asking.
  const other = { ...sparks({ checked: null }), name: 'fog', linked: true };
  await open(used(V1, { online: sparks({ checked: old }).online }), other, tween);
  expect(change.mock.calls).toEqual([[{ action: 'check', names: ['sparks'] }]]);

  change.mockClear();
  await click('Check for Updates', dialog().querySelector('.package-toolbar')!);
  expect(change.mock.calls).toEqual([[{ action: 'check', names: ['fog', 'sparks'] }]]);
});

it('does nothing when it is no time for a change', async () => {
  await open(tween);
  beforeChange.mockRejectedValue(new Error('Leave prefab mode first.'));
  await click('Remove');
  expect(beforeChange).toHaveBeenCalledWith('remove');
  expect(issue()).toBe('Leave prefab mode first.');
  expect(change).not.toHaveBeenCalled();
});

it('shows the screenshots of a package, and one of them large', async () => {
  const screenshots = [
    { image: 'images/a.png', modified: 1, caption: 'Cutting a door' },
    { image: 'images/b.png', modified: 2 },
  ];
  const info = { ...tween.info, keywords: ['motion'], license: 'MIT', screenshots };
  list.mockResolvedValue([{ ...tween, info }, sparks()]);
  manager.open('tween');
  await settle();
  expect(facts()).toEqual(expect.arrayContaining(['License: MIT', 'Keywords: motion']));
  const small = [...details().querySelectorAll('.package-screenshots button')];
  expect(small.map((b) => (b as HTMLElement).title)).toEqual(['Cutting a door', 'Screenshot 2']);

  (small[0] as HTMLElement).click();
  const viewer = document.querySelector<HTMLDialogElement>('.screenshot-viewer')!;
  const shown = () => viewer.querySelector('img')!.src;
  expect(shown()).toBe('easel-asset://package/tween/images/a.png?v=1');
  expect(viewer.querySelector('figcaption')?.textContent).toBe('Cutting a door');
  const press = (key: string): boolean =>
    viewer.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  press('ArrowRight');
  expect(shown()).toBe('easel-asset://package/tween/images/b.png?v=2');
  expect(viewer.querySelector('figcaption')).toBeNull();
  press('ArrowRight');
  expect(shown()).toBe('easel-asset://package/tween/images/a.png?v=1');
  buttons(viewer).at(-1)!.click();
  expect(document.querySelector('.screenshot-viewer')).toBeNull();
});

it('finds packages by their keywords', async () => {
  list.mockResolvedValue([sparks(), { ...tween, info: { ...tween.info, keywords: ['motion'] } }]);
  manager.open();
  await settle();
  const search = dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
  search.value = 'Motion';
  search.dispatchEvent(new Event('input'));
  const found = [...dialog().querySelectorAll('nav strong')].map((title) => title.textContent);
  expect(found).toEqual(['Easy Tween']);
});

it('lets a package extend the editor, and turns that off', async () => {
  const maps = (allowed: boolean | null): CatalogPackage => ({
    ...tween,
    extendsEditor: true,
    editor: { version: 'a', allowed },
  });
  await open(maps(null));
  expect(facts()).toContain('Extends the editor: Yes, if you allow it');
  expect(labels()).toEqual(['Remove', 'Locate…', 'Allow in Editor…', 'Update Types']);
  change.mockResolvedValue({ name: 'tween' });
  list.mockResolvedValue([maps(true)]);
  await click('Allow in Editor…');
  expect(change).toHaveBeenLastCalledWith({ action: 'ask-editor', name: 'tween' });
  expect(status()).toBe('"tween" can extend the editor.');
  expect(facts()).toContain('Extends the editor: Yes');
  list.mockResolvedValue([maps(false)]);
  await click('Turn Off in Editor');
  expect(change).toHaveBeenLastCalledWith({ action: 'block-editor', name: 'tween' });
  expect(facts()).toContain('Extends the editor: Yes, but it is turned off');
});

it('shows the components of a package, and turns them off and on', async () => {
  const container = { type: 'tween:box', title: 'Box', property: 'box', fields: [] };
  const boxes: CatalogPackage = { ...tween, components: [container] };
  await open(boxes);
  expect(facts()).toContain('Adds components: Box');
  expect(labels()).toEqual(['Remove', 'Locate…', 'Turn Off in Editor', 'Add Editor Code']);
  change.mockResolvedValue({ name: 'tween' });
  list.mockResolvedValue([{ ...boxes, off: true }]);
  await click('Turn Off in Editor');
  expect(status()).toContain('It still works in games, and scenes keep its components.');
  expect(facts()).toContain('Adds components: Box (turned off)');
  list.mockResolvedValue([boxes]);
  await click('Turn On in Editor');
  expect(change).toHaveBeenLastCalledWith({ action: 'ask-editor', name: 'tween' });
  expect(status()).toBe('"tween" can extend the editor.');
});

it('adds and imports a package that was dragged from the website', async () => {
  list.mockResolvedValue([tween]);
  change.mockImplementation((made) => {
    // Each step changes what is there for the next one.
    if (made.action === 'add-url') list.mockResolvedValue([tween, sparks()]);
    if (made.action === 'add') list.mockResolvedValue([tween, used(V2)]);
    return Promise.resolve({ name: 'sparks' });
  });
  void manager.offer(URL);
  await settle();
  expect(details().textContent).toContain(URL);
  expect(details().textContent).toContain('Only add packages you trust');
  expect(change).not.toHaveBeenCalled();

  await click('Add to This Project');
  await vi.waitFor(() => expect(status()).toBe('Imported "sparks" into this project.'));
  expect(change.mock.calls).toEqual([
    [{ action: 'add-url', url: URL, name: '' }],
    [{ action: 'add', name: 'sparks' }],
  ]);
  expect(details().querySelector('h3')?.textContent).toBe('sparks');

  // Nothing is left to do the second time.
  change.mockClear();
  void manager.offer(URL.toUpperCase().replace('HTTPS://GITHUB.COM', 'https://github.com'));
  await settle();
  await click('Add to This Project');
  await vi.waitFor(() => expect(status()).toBe('"sparks" is in this project already.'));
  expect(change).not.toHaveBeenCalled();
});

it('does nothing with a dragged package that is not wanted, and asks for another name', async () => {
  await open(tween);
  void manager.offer(URL);
  await click('Cancel');
  expect(details().querySelector('h3')?.textContent).toBe('Easy Tween');
  expect(change).not.toHaveBeenCalled();

  void manager.offer(URL);
  change.mockRejectedValue(new Error('"sparks" is registered already. Choose another name.'));
  await click('Add to This Project');
  await vi.waitFor(() => expect(issue()).toContain('Choose another name'));
  const address = details().querySelector<HTMLInputElement>('[aria-label="Repository address"]')!;
  expect(address.value).toBe(URL);
  expect(change).toHaveBeenCalledOnce();
});

it('stays open when it is opened again right after it was closed', async () => {
  // Browsers send the event a moment after the window was closed.
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    setTimeout(() => this.dispatchEvent(new Event('close')));
  };
  await open(tween);
  dialog().close();
  let answer: boolean | null = null;
  void manager.offer(URL).then((isAdded) => (answer = isAdded));
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(dialog()?.open).toBe(true);
  expect(answer).toBeNull();
});

it('tells whether a package that the project needs was added, and closes then', async () => {
  const about = { title: 'This project needs Sparks', text: 'It was a part of Easel.' };
  const refused = manager.offer(URL, about);
  await settle();
  expect(details().querySelector('h3')?.textContent).toBe(about.title);
  expect(details().textContent).toContain(about.text);
  await click('Not Now');
  expect(await refused).toBe(false);
  expect(document.querySelector('.package-manager')).toBeNull();

  const closed = manager.offer(URL, about);
  dialog().close();
  expect(await closed).toBe(false);

  const added = manager.offer(URL, about);
  await settle();
  change.mockImplementation(() => {
    list.mockResolvedValue([used(V2)]);
    return Promise.resolve({ name: 'sparks' });
  });
  await click('Add to This Project');
  expect(await added).toBe(true);
  await vi.waitFor(() => expect(document.querySelector('.package-manager')).toBeNull());
});

it('finds the package of what Easel once had in a folder of the user', async () => {
  const { url, package: name } = FORMER_PARTS[0]!;
  list.mockResolvedValue([{ ...tween, name, linked: false }]);
  void manager.offer(url);
  await settle();
  await click('Add to This Project');
  await vi.waitFor(() => expect(change).toHaveBeenCalledOnce());
  expect(change).toHaveBeenCalledWith({ action: 'add', name });
});
