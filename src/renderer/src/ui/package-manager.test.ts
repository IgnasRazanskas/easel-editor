// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
    versions: [V2, V1, MAIN],
    checked: new Date().toISOString(),
    downloaded: null,
    ...change,
  },
});
const downloaded = (v: PackageVersion, change: Partial<CatalogPackage> = {}): CatalogPackage => ({
  ...sparks({ downloaded: v }),
  folder: 'C:/sparks',
  available: true,
  ...change,
});

const list = vi.fn<PackagesBridge['list']>();
const change = vi.fn<PackagesBridge['change']>();
const beforeChange = vi.fn<(action: PackageAction, name: string) => Promise<void>>();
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
  manager = new PackageManager({ list, change }, beforeChange);
});
afterEach(() => document.body.replaceChildren());

const dialog = () => document.querySelector<HTMLDialogElement>('.package-manager')!;
const details = () => dialog().querySelector('.package-details')!;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));
const buttons = (root: Element = details()) => [...root.querySelectorAll('button')];
const labels = () => buttons().map((b) => b.textContent);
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
  await open(sparks(), tween, { ...downloaded(V2), name: 'fog' });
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
  await click('sparks');
  expect(facts()).toEqual([
    'Name in code: sparks',
    'In this project: No',
    'Downloaded: No',
    expect.stringMatching(/^Last update: .*2026.* \(v2\.0\.0\)$/),
    expect.stringMatching(/^Last checked: ./),
    `Source: ${URL}`,
  ]);
  expect(labels()).toEqual(['Download', 'Check for Updates', 'Delete']);
  expect(change).not.toHaveBeenCalled();
});

it('downloads the chosen version, and then offers to import it', async () => {
  await open(sparks());
  const select = details().querySelector('select')!;
  expect([...select.options].map((option) => option.value)).toEqual(['v2.0.0', 'v1.0.0', 'main']);
  expect(select.value).toBe('v2.0.0');
  select.value = 'v1.0.0';
  select.dispatchEvent(new Event('change'));
  list.mockResolvedValue([downloaded(V1)]);
  await click('Download');
  expect(change).toHaveBeenLastCalledWith({
    action: 'download',
    name: 'sparks',
    version: 'v1.0.0',
  });
  expect(status()).toBe('Downloaded "sparks".');
  expect(facts()).toContain('Downloaded: Yes');
  expect(facts()).toContain('Version: v1.0.0');
  expect(facts()).toContain('Update available: v2.0.0');
  expect(dialog().querySelector('nav .update')?.textContent).toBe('Update to v2.0.0');
  expect(labels()).toEqual(['Update', 'Import', 'Check for Updates', 'Delete']);
  await click('Import');
  expect(change).toHaveBeenLastCalledWith({ action: 'add', name: 'sparks' });

  list.mockResolvedValue([downloaded(V2)]);
  await click('Update');
  expect(change).toHaveBeenLastCalledWith({
    action: 'download',
    name: 'sparks',
    version: 'v2.0.0',
  });
  expect(labels()).toContain('Download Again');
});

it('opens for a package that went missing, and downloads the version the project used', async () => {
  const linked = { linked: true, usedVersion: 'v1.5.0' };
  const item = { ...sparks({ versions: [], checked: null }), ...linked };
  list.mockResolvedValue([tween, item]);
  manager.update([tween, item]);
  await settle();
  expect(manager.button.textContent).toBe('Packages · 1 missing');
  expect(details().querySelector('h3')?.textContent).toBe('sparks');
  expect(labels()).toEqual(['Download', 'Remove', 'Locate…', 'Check for Updates']);
  await click('Download');
  expect(change.mock.calls).toEqual([[{ action: 'download', name: 'sparks', version: 'v1.5.0' }]]);

  await open(downloaded(V2, linked));
  expect(details().textContent).toContain('last used with v1.5.0');
  await click('Use v2.0.0');
  expect(change).toHaveBeenLastCalledWith({ action: 'add', name: 'sparks' });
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
  await open(downloaded(V1, { online: sparks({ checked: old }).online }), other, tween);
  expect(change.mock.calls).toEqual([[{ action: 'check', names: ['sparks'] }]]);

  change.mockClear();
  await click('Check for Updates', dialog().querySelector('.package-toolbar')!);
  expect(change.mock.calls).toEqual([[{ action: 'check', names: ['fog', 'sparks'] }]]);
});

it('does nothing when it is no time for a change', async () => {
  await open(tween);
  beforeChange.mockRejectedValue(new Error('Leave prefab mode first.'));
  await click('Remove');
  expect(beforeChange).toHaveBeenCalledWith('remove', 'tween');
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

it('adds, downloads and imports a package that was dragged from the website', async () => {
  list.mockResolvedValue([tween]);
  change.mockImplementation((made) => {
    // Each step changes what is there for the next one.
    if (made.action === 'add-url') list.mockResolvedValue([tween, sparks()]);
    if (made.action === 'download') list.mockResolvedValue([tween, downloaded(V2)]);
    if (made.action === 'add') list.mockResolvedValue([tween, downloaded(V2, { linked: true })]);
    return Promise.resolve({ name: 'sparks' });
  });
  manager.offer(URL);
  await settle();
  expect(details().textContent).toContain(URL);
  expect(details().textContent).toContain('Only add packages you trust');
  expect(change).not.toHaveBeenCalled();

  await click('Add to This Project');
  await vi.waitFor(() => expect(status()).toBe('Imported "sparks" into this project.'));
  expect(change.mock.calls).toEqual([
    [{ action: 'add-url', url: URL, name: '' }],
    [{ action: 'download', name: 'sparks', version: null }],
    [{ action: 'add', name: 'sparks' }],
  ]);
  expect(details().querySelector('h3')?.textContent).toBe('sparks');

  // Nothing is left to do the second time.
  change.mockClear();
  manager.offer(URL.toUpperCase().replace('HTTPS://GITHUB.COM', 'https://github.com'));
  await settle();
  await click('Add to This Project');
  await vi.waitFor(() => expect(status()).toBe('"sparks" is in this project already.'));
  expect(change).not.toHaveBeenCalled();
});

it('does nothing with a dragged package that is not wanted, and asks for another name', async () => {
  await open(tween);
  manager.offer(URL);
  await click('Cancel');
  expect(details().querySelector('h3')?.textContent).toBe('Easy Tween');
  expect(change).not.toHaveBeenCalled();

  manager.offer(URL);
  change.mockRejectedValue(new Error('"sparks" is registered already. Choose another name.'));
  await click('Add to This Project');
  await vi.waitFor(() => expect(issue()).toContain('Choose another name'));
  const address = details().querySelector<HTMLInputElement>('[aria-label="Repository address"]')!;
  expect(address.value).toBe(URL);
  expect(change).toHaveBeenCalledOnce();
});
