// @vitest-environment jsdom
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectsBridge } from '../../../shared/ipc';
import type { RecentProject } from '../../../shared/project';
import { Launcher } from './launcher';
import { sideBar, type LauncherPage } from './side-bar';

const DAY = 24 * 60 * 60_000;

let list: RecentProject[];
let projects: ProjectsBridge;
let launcher: Launcher;

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  const now = Date.now();
  list = [
    { path: 'F:\\games\\rocket', name: 'Rocket', lastOpened: now - 5 * DAY, missing: false },
    { path: 'F:\\games\\old', name: 'Old Game', lastOpened: now - 61 * DAY, missing: true },
  ];
  projects = {
    list: () => Promise.resolve(list),
    readNew: vi.fn(() => new Promise<never>(() => undefined)),
    checkNew: vi.fn(() => Promise.resolve({ path: '', problem: null })),
    chooseNewFolder: vi.fn(() => Promise.resolve(null)),
    create: vi.fn(() => Promise.resolve()),
    choose: vi.fn(() => Promise.resolve()),
    open: vi.fn(() => Promise.resolve()),
    remove: vi.fn((path: string) => {
      list = list.filter((p) => p.path !== path);
      return Promise.resolve();
    }),
    delete: vi.fn((path: string) => {
      list = list.filter((p) => p.path !== path);
      return Promise.resolve();
    }),
    chooseMove: vi.fn(() => Promise.resolve('D:\\work\\rocket')),
    move: vi.fn((path: string, to: string) => {
      list = list.map((p) => (p.path === path ? { ...p, path: to } : p));
      return Promise.resolve();
    }),
    locate: vi.fn(() => Promise.resolve()),
    showFolder: vi.fn(() => Promise.resolve()),
  };
  launcher = new Launcher(projects);
});

const rows = () => [...launcher.element.querySelectorAll<HTMLElement>('.project-row')];
const items = () => [...document.querySelectorAll<HTMLElement>('.menu-item')];
const openMenu = (row: HTMLElement | undefined): void =>
  row?.querySelector<HTMLElement>('.icon-button')?.click();
const pick = (row: HTMLElement | undefined, label: string): void => {
  openMenu(row);
  items()
    .find((item) => item.textContent === label)!
    .click();
};

it('lists the projects with when they were opened', async () => {
  await launcher.refresh();
  expect(rows().map((row) => row.textContent)).toEqual([
    'RocketF:\\games\\rocket5 days ago',
    'Old GameF:\\games\\oldFolder not found',
  ]);
});

it('opens a project, shows its folder and takes it off the list', async () => {
  await launcher.refresh();
  rows()[0]?.querySelector<HTMLElement>('.project-open')?.click();
  expect(projects.open).toHaveBeenCalledWith('F:\\games\\rocket');
  pick(rows()[0], 'Show folder');
  expect(projects.showFolder).toHaveBeenCalledWith('F:\\games\\rocket');
  pick(rows()[0], 'Remove from list');
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect(projects.remove).toHaveBeenCalledWith('F:\\games\\rocket');
});

it('only offers to find or remove a project whose folder is gone', async () => {
  await launcher.refresh();
  openMenu(rows()[1]);
  expect(items().map((item) => item.textContent)).toEqual(['Find folder…', 'Remove from list']);
  items()[0]?.click();
  expect(projects.locate).toHaveBeenCalledWith('F:\\games\\old');
});

it('moves a project after showing where it goes', async () => {
  await launcher.refresh();
  const dialog = () => document.querySelector('dialog');
  pick(rows()[0], 'Move project…');
  await vi.waitFor(() => expect(dialog()?.textContent).toContain('D:\\work\\rocket'));
  expect(projects.move).not.toHaveBeenCalled();
  dialog()!.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
  expect(projects.move).toHaveBeenCalledExactlyOnceWith('F:\\games\\rocket', 'D:\\work\\rocket');
  await vi.waitFor(() => expect(rows()[0]?.textContent).toContain('D:\\work\\rocket'));
  expect(dialog()).toBeNull();
});

it('neither moves nor deletes a project that another Easel has open', async () => {
  list = list.map((project) => ({ ...project, isOpen: true }));
  await launcher.refresh();
  openMenu(rows()[0]);
  const disabled = items().filter((item) => item.classList.contains('disabled'));
  expect(disabled.map((item) => item.textContent)).toEqual([
    'Open in another Easel window',
    'Move project…',
    'Delete project…',
  ]);
  for (const item of disabled) item.click();
  expect(projects.chooseMove).not.toHaveBeenCalled();
  expect(document.querySelector('dialog')).toBeNull();
});

it('deletes a project only after its name is typed', async () => {
  await launcher.refresh();
  const dialog = () => document.querySelector('dialog');
  const ask = (): void => pick(rows()[0], 'Delete project…');
  const agree = () => dialog()!.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const type = (text: string): void => {
    const input = dialog()!.querySelector('input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
  };

  ask();
  expect(dialog()!.textContent).toContain('F:\\games\\rocket');
  expect(agree().disabled).toBe(true);
  type('rocket');
  expect(agree().disabled).toBe(true);
  dialog()!
    .querySelector('form')!
    .dispatchEvent(new Event('submit', { cancelable: true }));
  [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
  expect(dialog()).toBeNull();
  expect(projects.delete).not.toHaveBeenCalled();

  ask();
  type('Rocket');
  expect(agree().disabled).toBe(false);
  agree().click();
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect(projects.delete).toHaveBeenCalledExactlyOnceWith('F:\\games\\rocket');
  expect(dialog()).toBeNull();
});

it('shows the app icon of a game in place of its initial', async () => {
  list = list.map((project) => ({ ...project, icon: 'data:image/png;base64,AA==' }));
  await launcher.refresh();
  const [first, gone] = rows();
  expect(first?.querySelector('.project-tile img')?.getAttribute('src')).toBe(list[0]?.icon);
  expect(first?.querySelector('[data-initial]')).toBeNull();
  // A folder that is gone still gets the warning.
  expect(gone?.querySelector('.project-tile img')).toBeNull();
});

it('shows the picture of a project rather than its app icon', async () => {
  const picture = 'data:image/jpeg;base64,/9j/';
  list = list.map((project) => ({ ...project, icon: 'data:image/png;base64,AA==', picture }));
  await launcher.refresh();
  const images = rows().map((row) => row.querySelector('.project-tile img')?.getAttribute('src'));
  expect(images).toEqual([picture, undefined]);
});

it('shows the Easel of a project, and marks one that is newer', async () => {
  const [rocket, old] = list as [RecentProject, RecentProject];
  list = [
    { ...rocket, easel: { version: '0.1.0', isNewer: false } },
    { ...old, missing: false, easel: { version: '0.3.0', isNewer: true } },
  ];
  await launcher.refresh();
  const versions = rows().map((row) => row.querySelector('.project-easel'));
  expect(versions.map((version) => version?.textContent)).toEqual(['Easel 0.1.0', 'Easel 0.3.0']);
  expect(versions.map((version) => version?.classList.contains('newer'))).toEqual([false, true]);
});

it('finds projects by their name', async () => {
  await launcher.refresh();
  const input = launcher.element.querySelector('input')!;
  const search = (text: string): (string | undefined)[] => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    const shown = rows().filter((row) => !row.hidden);
    return shown.map((row) => row.querySelector('.project-name')?.textContent);
  };
  const noMatch = launcher.element.querySelector<HTMLElement>('.project-no-match')!;
  expect(noMatch.hidden).toBe(true);
  expect(search('OLD')).toEqual(['Old Game']);
  // A list that is read again stays searched.
  list = [...list, { path: 'F:\\games\\gold', name: 'Gold', lastOpened: 0, missing: false }];
  await launcher.refresh();
  expect(rows().map((row) => row.hidden)).toEqual([true, false, false]);
  expect(search('chess')).toEqual([]);
  expect(noMatch.hidden).toBe(false);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(rows().every((row) => !row.hidden)).toBe(true);
});

it('switches between pages', () => {
  const page = (title: string): LauncherPage => ({
    title,
    icon: 'folder',
    element: document.createElement('main'),
    badge: document.createElement('span'),
  });
  const pages = [page('Projects'), page("What's New")];
  const openSettings = vi.fn();
  const [first, second, settings] = sideBar(pages, openSettings).querySelectorAll('button');
  expect(pages.map(({ element }) => element.hidden)).toEqual([false, true]);
  second?.click();
  expect(pages.map(({ element }) => element.hidden)).toEqual([true, false]);
  expect(second?.getAttribute('aria-current')).toBe('page');
  expect(first?.hasAttribute('aria-current')).toBe(false);
  settings?.click();
  expect(openSettings).toHaveBeenCalledOnce();
  expect(pages[1]?.element.hidden).toBe(false);
});

it('explains how to add projects when there are none', async () => {
  list = [];
  await launcher.refresh();
  expect(launcher.element.querySelector<HTMLElement>('.launcher-empty')?.hidden).toBe(false);
  const [choose, create] = launcher.element.querySelectorAll<HTMLElement>('.launcher-button');
  choose?.click();
  create?.click();
  expect(projects.choose).toHaveBeenCalledOnce();
  expect(projects.readNew).toHaveBeenCalledOnce();
});

it('keeps the rows when nothing changed, so clicks are not lost', async () => {
  await launcher.refresh();
  const [first] = rows();
  await launcher.refresh();
  expect(rows()[0]).toBe(first);
});
