// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type {
  BuildDestinations,
  BuildProgress,
  BuildResult,
  BuildState,
  StoredBuild,
} from '../../../shared/build';
import type { BuildBridge } from '../../../shared/ipc';
import { readOptionFields } from '../../../shared/component-types';
import { BuildDialog, type BuildContext } from './build-dialog';
import type { PackageStep } from './build-steps';

const MAIN = 'public/scenes/Main.scene.json';
const LEVEL = 'public/scenes/Level.scene.json';

const stored = (version: string, server: StoredBuild['server'] = null): StoredBuild => ({
  version,
  date: Date.now(),
  minified: true,
  scenes: ['scenes/Main.scene.json'],
  startScene: 'scenes/Main.scene.json',
  game: { files: 12, bytes: 2048 },
  server,
  steps: [],
});

const state: BuildState = {
  lastVersion: null,
  builds: [],
  scenes: [LEVEL, MAIN],
  excludedScenes: [],
  startScene: MAIN,
  format: 'folder',
  minify: true,
  server: null,
  destinations: { folder: 'dist', zip: 'build/game.zip', server: 'build/server' },
  steps: {},
};

const result: BuildResult = {
  stored: stored('0.0.1'),
  path: 'C:\\game\\dist',
  files: 12,
  bytes: 2048,
  unused: { files: [], bytes: 0 },
  server: null,
  steps: [],
};
const read = vi.fn<BuildBridge['read']>();
const run = vi.fn<BuildBridge['run']>();
const cancel = vi.fn<BuildBridge['cancel']>();
const chooseDestination = vi.fn<BuildBridge['chooseDestination']>();
const show = vi.fn<BuildBridge['show']>();
const showStored = vi.fn<BuildBridge['showStored']>();
const removeStored = vi.fn<BuildBridge['removeStored']>();
const save = vi.fn<BuildContext['save']>();
const remember = vi.fn<BuildContext['remember']>();
const notify = vi.fn<(message: string) => void>();
let tell: ((progress: BuildProgress) => void) | null;
const onProgress = (listener: (progress: BuildProgress) => void) => {
  tell = listener;
  return () => (tell = null);
};
let dirty: boolean;
let saved: BuildDestinations;
let steps: PackageStep[];
let savedSteps: Record<string, string>;
let builds: BuildDialog;

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  vi.resetAllMocks();
  tell = null;
  dirty = false;
  saved = { folder: '', zip: '', server: '' };
  steps = [];
  savedSteps = {};
  read.mockResolvedValue(state);
  run.mockResolvedValue(result);
  save.mockResolvedValue(true);
  show.mockResolvedValue();
  builds = new BuildDialog(
    { read, run, cancel, onProgress, chooseDestination, show, showStored, removeStored },
    {
      isDirty: () => dirty,
      save,
      settled: () => Promise.resolve(),
      destinations: () => saved,
      steps: () => steps,
      stepDestinations: () => savedSteps,
      remember,
    },
    notify,
  );
});

afterEach(() => document.body.replaceChildren());

const dialog = (): HTMLDialogElement => document.querySelector('.build-dialog')!;
const submit = (): HTMLButtonElement => dialog().querySelector('[type="submit"]')!;
const destination = (): HTMLInputElement => dialog().querySelector('input:not([type])')!;
const boxes = (): HTMLInputElement[] => [
  ...dialog().querySelectorAll<HTMLInputElement>('.build-scenes [type="checkbox"]'),
];
const results = (): string[] =>
  [...dialog().querySelectorAll('.build-result > div')].map((text) => text.textContent);
const status = (): string => dialog().querySelector('[role="status"]')!.textContent;
const change = (element: HTMLElement, type = 'change'): void => {
  element.dispatchEvent(new Event(type));
};

it('shows how far a build is, and can cancel it until it replaces the last one', async () => {
  let finish: (result: BuildResult | null) => void = () => undefined;
  run.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  cancel.mockResolvedValue();
  await builds.open();
  const button = [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!;
  expect(button.hidden).toBe(true);
  submit().click();
  await vi.waitFor(() => expect(tell).not.toBeNull());
  expect([button.hidden, button.disabled]).toEqual([false, false]);
  const progress = { title: 'Building the server', message: '', part: null, canCancel: true };
  tell!(progress);
  expect(status()).toBe('Building the server…');
  tell!({ ...progress, message: 'For Linux', part: 0.459 });
  expect(status()).toBe('Building the server: For Linux 45%');
  expect(dialog().style.getPropertyValue('--build-part')).toBe('0.459');
  tell!({ ...progress, canCancel: false });
  expect(button.disabled).toBe(true);
  tell!(progress);
  button.click();
  expect(cancel).toHaveBeenCalledOnce();
  expect([status(), button.disabled]).toEqual(['Stopping…', true]);
  finish(null);
  await vi.waitFor(() => expect(button.hidden).toBe(true));
  expect(status()).toBe('Cancelled. The last build is as it was.');
  expect([results(), tell]).toEqual([[], null]);
});

it('builds the chosen scenes and start scene into a zip', async () => {
  await builds.open();
  const start = dialog().querySelector('select');
  expect([...start!.options].map((option) => option.text)).toEqual(['scenes/Level', 'scenes/Main']);
  expect(start!.value).toBe(MAIN);
  expect(destination().value).toBe('dist');

  // Leaving out the start scene moves the start to another one.
  boxes()[1]!.checked = false;
  change(boxes()[1]!);
  expect(start!.value).toBe(LEVEL);
  expect(dialog().querySelector('.build-count')!.textContent).toBe('1 of 2');
  dialog().querySelector<HTMLInputElement>('[type="radio"][value="zip"]')!.click();
  expect(destination().value).toBe('build/game.zip');

  submit().click();
  await vi.waitFor(() => expect(results()).toEqual(['Game12 files, 2 KBC:\\game\\dist']));
  expect(status()).toBe('Built version 0.0.1.');
  expect(run).toHaveBeenCalledWith({
    version: '0.0.1',
    overwrite: false,
    scenes: [LEVEL],
    startScene: LEVEL,
    format: 'zip',
    destination: 'build/game.zip',
    server: null,
    minify: true,
    steps: [],
  });
  expect(remember).toHaveBeenCalledWith({ folder: '', zip: '', server: '' }, {});
  expect(save).not.toHaveBeenCalled();
});

it('needs a scene, and remembers a destination that was chosen', async () => {
  chooseDestination.mockResolvedValue('D:\\site');
  await builds.open();
  for (const box of boxes()) {
    box.checked = false;
    change(box);
  }
  expect(submit().disabled).toBe(true);
  expect(status()).toBe('Choose at least one scene.');
  boxes()[0]!.checked = true;
  change(boxes()[0]!);
  expect([submit().disabled, status()]).toEqual([false, '']);

  [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Choose…')!.click();
  await vi.waitFor(() => expect(destination().value).toBe('D:\\site'));
  expect(chooseDestination).toHaveBeenCalledWith('folder', 'dist');
  submit().click();
  await vi.waitFor(() => expect(run).toHaveBeenCalled());
  expect(remember).toHaveBeenCalledWith({ folder: 'D:\\site', zip: '', server: '' }, {});
});

it('saves an unsaved scene first, and does not build if that is cancelled', async () => {
  dirty = true;
  save.mockResolvedValueOnce(false);
  await builds.open();
  expect(submit().textContent).toBe('Save and Build');
  submit().click();
  await vi.waitFor(() => expect(submit().disabled).toBe(false));
  expect(run).not.toHaveBeenCalled();

  save.mockImplementation(() => {
    dirty = false;
    return Promise.resolve(true);
  });
  submit().click();
  await vi.waitFor(() => expect(run).toHaveBeenCalled());
  await vi.waitFor(() => expect(submit().textContent).toBe('Build'));
});

it('lists the assets that were left out', async () => {
  await builds.open();
  const unused = dialog().querySelector<HTMLElement>('.build-unused')!;
  submit().click();
  await vi.waitFor(() => expect(results()).toHaveLength(1));
  expect(unused.hidden).toBe(true);

  const files = ['old/crate.png', 'old/crate.mesh.glb'];
  run.mockResolvedValue({ ...result, unused: { files, bytes: 3072 } });
  submit().click();
  await vi.waitFor(() => expect(unused.hidden).toBe(false));
  expect(unused.querySelector('summary')!.textContent).toBe(
    'Left out 2 files that the game does not use (3 KB)',
  );
  expect([...unused.querySelectorAll('li')].map((item) => item.textContent)).toEqual(files);
});

it('builds the server of a multiplayer game too, unless it is left out', async () => {
  await builds.open();
  const serverFields = (): HTMLElement => dialog().querySelector('.build-server')!;
  expect(serverFields().hidden).toBe(true);
  dialog().close();

  const systems = ['Windows', 'Linux'];
  read.mockResolvedValue({ ...state, server: { isIncluded: true, systems } });
  await builds.open();
  expect(serverFields().hidden).toBe(false);
  expect(serverFields().textContent).toContain('Windows and Linux');
  const box = serverFields().querySelector<HTMLInputElement>('[type="checkbox"]')!;
  const folder = dialog().querySelector<HTMLInputElement>('[aria-label="Server destination"]')!;
  expect([box.checked, folder.value]).toEqual([true, 'build/server']);
  folder.value = ' ';
  change(folder, 'input');
  expect(submit().disabled).toBe(true);
  folder.value = 'D:\\server';
  change(folder, 'input');

  const built = { path: 'D:\\server', bytes: 4096, systems, missing: [] };
  run.mockResolvedValue({ ...result, server: built });
  submit().click();
  await vi.waitFor(() => expect(results()[1]).toBe('ServerFor Windows and Linux, 4 KBD:\\server'));
  expect(run.mock.lastCall![0].server).toEqual({ destination: 'D:\\server' });
  expect(remember).toHaveBeenCalledWith({ folder: '', zip: '', server: 'D:\\server' }, {});
  show.mockResolvedValue();
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Show Server')!.click();
  expect(show).toHaveBeenCalledWith('server');

  box.checked = false;
  change(box);
  expect(folder.closest<HTMLElement>('.build-field')!.hidden).toBe(true);
  submit().click();
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  expect(run.mock.lastCall![0].server).toBeNull();
});

it('keeps the code readable if asked to', async () => {
  await builds.open();
  dialog().querySelector<HTMLInputElement>('[aria-label="Minify"]')!.checked = false;
  submit().click();
  await vi.waitFor(() => expect(run).toHaveBeenCalled());
  expect(run.mock.lastCall![0].minify).toBe(false);
});

const version = (): HTMLInputElement => dialog().querySelector('[aria-label="Version"]')!;
const click = (name: string, within: ParentNode = dialog()): void => {
  const buttons = [...within.querySelectorAll('button')];
  buttons.find((b) => b.textContent === name || b.ariaLabel === name || b.title === name)!.click();
};
const question = (): HTMLElement | null => dialog().querySelector('.settings-confirm');
const rows = (): string[] =>
  [...dialog().querySelectorAll('.build-history li strong')].map((row) => row.textContent);

it('counts the version up, by the step that is chosen', async () => {
  read.mockResolvedValue({ ...state, lastVersion: '1.2.3', builds: [stored('1.2.4')] });
  await builds.open();
  // Not one that is there already.
  expect(version().value).toBe('1.2.5');
  dialog().querySelector<HTMLInputElement>('[value="major"]')!.click();
  expect(version().value).toBe('2.0.0');
  dialog().querySelector<HTMLInputElement>('[value="minor"]')!.click();
  expect(version().value).toBe('1.3.0');

  version().value = '1.3';
  change(version(), 'input');
  expect([submit().disabled, dialog().querySelector(':checked[name="build-step"]')]).toEqual([
    true,
    null,
  ]);
  version().value = '3.0.0';
  change(version(), 'input');
  run.mockResolvedValue({ ...result, stored: stored('3.0.0') });
  submit().click();
  await vi.waitFor(() => expect(version().value).toBe('3.0.1'));
  expect(run.mock.lastCall![0]).toMatchObject({ version: '3.0.0', overwrite: false });
  expect(rows()).toEqual(['3.0.0', '1.2.4']);
});

it('asks before it replaces a build', async () => {
  read.mockResolvedValue({ ...state, lastVersion: '0.0.2', builds: [stored('0.0.2')] });
  run.mockResolvedValue({ ...result, stored: stored('0.0.2') });
  await builds.open();
  version().value = '0.0.2';
  change(version(), 'input');
  submit().click();
  expect(question()!.textContent).toContain('Replace build 0.0.2?');
  click('Cancel', question()!);
  await Promise.resolve();
  expect(question()).toBeNull();
  expect(run).not.toHaveBeenCalled();

  submit().click();
  click('Replace', question()!);
  await vi.waitFor(() => expect(run).toHaveBeenCalled());
  expect(run.mock.lastCall![0]).toMatchObject({ version: '0.0.2', overwrite: true });
  await vi.waitFor(() => expect(version().value).toBe('0.0.3'));
  expect(rows()).toEqual(['0.0.2']);
});

it('lists the builds, with what each has, and deletes them after asking', async () => {
  const server = { bytes: 1024, systems: ['Windows', 'Linux'] };
  const kept = [stored('0.0.2', server), stored('0.0.1')];
  read.mockResolvedValue({ ...state, lastVersion: '0.0.2', builds: kept });
  showStored.mockResolvedValue();
  await builds.open();
  click('History');
  expect(submit().hidden).toBe(true);
  expect(dialog().querySelector('.build-history-total')!.textContent).toBe('2 builds, 5 KB');
  const parts = [...dialog().querySelectorAll('.build-parts span')].map((part) =>
    part.getAttribute('aria-label'),
  );
  expect(parts).toEqual([
    'Web build: 12 files, 2 KB',
    'Server for Windows, Linux: 1 KB',
    'Web build: 12 files, 2 KB',
    'No server',
  ]);
  click('Show 0.0.1 in Folder');
  expect(showStored).toHaveBeenCalledWith('0.0.1');

  click('Delete 0.0.2');
  click('Cancel', question()!);
  await Promise.resolve();
  expect(removeStored).not.toHaveBeenCalled();
  removeStored.mockRejectedValueOnce(new Error('It is running'));
  click('Delete 0.0.2');
  click('Delete', question()!);
  await vi.waitFor(() =>
    expect(dialog().querySelector('.build-history [role="alert"]')!.textContent).toBe(
      'It is running',
    ),
  );
  expect(rows()).toEqual(['0.0.2', '0.0.1']);

  removeStored.mockResolvedValue();
  for (const name of ['0.0.2', '0.0.1']) {
    click(`Delete ${name}`);
    click('Delete', question()!);
    await vi.waitFor(() => expect(rows()).not.toContain(name));
  }
  expect(dialog().querySelector('.build-history')!.textContent).toContain('No builds yet');
});

it('says why a build failed', async () => {
  run.mockRejectedValue(
    new Error("Error invoking remote method 'easel:run-build': Error: broken config"),
  );
  await builds.open();
  submit().click();
  await vi.waitFor(() =>
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe('broken config'),
  );
  expect(submit().disabled).toBe(false);
});

it('can be closed while building, and tells when that is done', async () => {
  let finish = (): void => undefined;
  run.mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve({ ...result, files: 1 });
    }),
  );
  await builds.open();
  const first = dialog();
  submit().click();
  dialog().close();
  await builds.open();
  expect(dialog()).toBe(first);
  expect(submit().disabled).toBe(true);
  dialog().close();
  finish();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('1 file')));

  await builds.open();
  expect(dialog()).not.toBe(first);
  expect(read).toHaveBeenCalledTimes(2);
});

it('has the steps of packages with their options, and shows what they made', async () => {
  const fields = readOptionFields([
    { name: 'maxDepth', type: 'number', default: 3, min: 1, max: 9 },
    { name: 'kind', type: 'string', options: ['oak', { value: 'fir', label: 'Fir tree' }] },
    { name: 'withRoots', type: 'boolean' },
  ]);
  const icon = (): SVGElement => document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const step = { packageTitle: 'Trees', description: 'Lists them.', isOn: true, fields, icon };
  steps = [
    { ...step, key: 'trees/list', title: 'Tree List', folder: 'build/trees' },
    { ...step, key: 'trees/about', title: 'About', folder: null, fields: [], isOn: false },
  ];
  savedSteps = { 'maps/a': 'D:/maps' };
  // The package has no such kind anymore.
  const options = { maxDepth: 5, kind: 'elm' };
  read.mockResolvedValue({ ...state, steps: { 'trees/list': { isOn: true, options } } });
  const warnings = ['One is ill.'];
  const path = 'C:\\game\\build\\trees';
  run.mockResolvedValue({
    ...result,
    steps: [
      {
        key: 'trees/list',
        title: 'Tree List',
        path,
        files: 1,
        bytes: 10,
        details: 'Oaks',
        warnings,
      },
    ],
  });
  await builds.open();
  const section = dialog().querySelector('.build-step')!;
  expect(section.textContent).toContain('Max Depth');
  const [depth, roots, place] = section.querySelectorAll('input');
  const kind = section.querySelector('select')!;
  expect([depth!.value, kind.value, place!.value]).toEqual(['5', '0', 'build/trees']);
  depth!.value = '20';
  change(depth!);
  expect(depth!.value).toBe('9');
  roots!.checked = true;
  change(roots!);
  kind.selectedIndex = 1;
  change(kind);
  place!.value = '';
  change(place!, 'input');
  expect(submit().disabled).toBe(true);
  place!.value = 'D:/trees';
  change(place!, 'input');

  submit().click();
  await vi.waitFor(() => expect(status()).toBe('Built version 0.0.1.'));
  expect(run.mock.calls[0]![0].steps).toEqual([
    {
      ...{ key: 'trees/list', title: 'Tree List', isOn: true, destination: 'D:/trees' },
      options: { maxDepth: 9, kind: 'fir', withRoots: true },
    },
    { key: 'trees/about', title: 'About', isOn: false, options: {}, destination: null },
  ]);
  const places = { 'trees/list': 'D:/trees', 'maps/a': 'D:/maps' };
  expect(remember).toHaveBeenCalledWith(saved, places);
  expect(results().at(-1)).toContain('Tree ListOaks, 10 bytes');
  expect(dialog().querySelector('[role="alert"]')!.textContent).toBe('Tree List: One is ill.');
  dialog().querySelectorAll<HTMLButtonElement>('.build-result button')[1]!.click();
  expect(show).toHaveBeenCalledWith('trees/list');
});
