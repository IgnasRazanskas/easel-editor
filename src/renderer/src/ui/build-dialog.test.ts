// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BuildFormat, BuildState } from '../../../shared/build';
import type { BuildBridge } from '../../../shared/ipc';
import { BuildDialog, type BuildContext } from './build-dialog';

const MAIN = 'public/scenes/Main.scene.json';
const LEVEL = 'public/scenes/Level.scene.json';

const state: BuildState = {
  scenes: [LEVEL, MAIN],
  excludedScenes: [],
  startScene: MAIN,
  format: 'folder',
  destinations: { folder: 'dist', zip: 'build/game.zip' },
};

const nothing = { files: [], bytes: 0 };
const read = vi.fn<BuildBridge['read']>();
const run = vi.fn<BuildBridge['run']>();
const chooseDestination = vi.fn<BuildBridge['chooseDestination']>();
const show = vi.fn<BuildBridge['show']>();
const save = vi.fn<BuildContext['save']>();
const remember = vi.fn<BuildContext['remember']>();
const notify = vi.fn<(message: string) => void>();
let dirty: boolean;
let saved: Record<BuildFormat, string>;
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
  dirty = false;
  saved = { folder: '', zip: '' };
  read.mockResolvedValue(state);
  run.mockResolvedValue({ path: 'C:\\game\\dist', files: 12, bytes: 2048, unused: nothing });
  save.mockResolvedValue(true);
  builds = new BuildDialog(
    { read, run, chooseDestination, show },
    {
      isDirty: () => dirty,
      save,
      settled: () => Promise.resolve(),
      destinations: () => saved,
      remember,
    },
    notify,
  );
});

afterEach(() => document.body.replaceChildren());

const dialog = (): HTMLDialogElement => document.querySelector('.build-dialog')!;
const submit = (): HTMLButtonElement => dialog().querySelector('[type="submit"]')!;
const destination = (): HTMLInputElement => dialog().querySelector('input:not([type])')!;
const selects = (): HTMLSelectElement[] => [...dialog().querySelectorAll('select')];
const boxes = (): HTMLInputElement[] => [
  ...dialog().querySelectorAll<HTMLInputElement>('[type="checkbox"]'),
];
const status = (): string => dialog().querySelector('[role="status"]')!.textContent;
const change = (element: HTMLElement, type = 'change'): void => {
  element.dispatchEvent(new Event(type));
};

it('builds the chosen scenes and start scene into a zip', async () => {
  await builds.open();
  const [start, output] = selects();
  expect([...start!.options].map((option) => option.text)).toEqual(['scenes/Level', 'scenes/Main']);
  expect(start!.value).toBe(MAIN);
  expect(destination().value).toBe('dist');

  // Leaving out the start scene moves the start to another one.
  boxes()[1]!.checked = false;
  change(boxes()[1]!);
  expect(start!.value).toBe(LEVEL);
  output!.value = 'zip';
  change(output!);
  expect(destination().value).toBe('build/game.zip');

  submit().click();
  await vi.waitFor(() => expect(status()).toContain('Built 12 files (2 KB) into C:\\game\\dist'));
  expect(run).toHaveBeenCalledWith({
    scenes: [LEVEL],
    startScene: LEVEL,
    format: 'zip',
    destination: 'build/game.zip',
  });
  expect(remember).toHaveBeenCalledWith({ folder: '', zip: '' });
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
  expect(remember).toHaveBeenCalledWith({ folder: 'D:\\site', zip: '' });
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
  await vi.waitFor(() => expect(status()).toContain('Built'));
  expect(unused.hidden).toBe(true);

  const files = ['old/crate.png', 'old/crate.mesh.glb'];
  run.mockResolvedValue({ path: 'x', files: 1, bytes: 1, unused: { files, bytes: 3072 } });
  submit().click();
  await vi.waitFor(() => expect(unused.hidden).toBe(false));
  expect(unused.querySelector('summary')!.textContent).toBe(
    'Left out 2 files that the game does not use (3 KB)',
  );
  expect([...unused.querySelectorAll('li')].map((item) => item.textContent)).toEqual(files);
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
      finish = () => resolve({ path: 'x', files: 1, bytes: 1, unused: nothing });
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
