// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { ProjectsBridge } from '../../../shared/ipc';
import type { RecentProject } from '../../../shared/project';
import { Launcher } from './launcher';

const DAY = 24 * 60 * 60_000;

let list: RecentProject[];
let projects: ProjectsBridge;
let launcher: Launcher;

beforeEach(() => {
  const now = Date.now();
  list = [
    { path: 'F:\\games\\rocket', name: 'Rocket', lastOpened: now - 5 * DAY, missing: false },
    { path: 'F:\\games\\old', name: 'Old Game', lastOpened: now - 61 * DAY, missing: true },
  ];
  projects = {
    list: () => Promise.resolve(list),
    create: vi.fn(() => Promise.resolve()),
    choose: vi.fn(() => Promise.resolve()),
    open: vi.fn(() => Promise.resolve()),
    remove: vi.fn((path: string) => {
      list = list.filter((p) => p.path !== path);
      return Promise.resolve();
    }),
    showFolder: vi.fn(() => Promise.resolve()),
  };
  launcher = new Launcher(projects);
});

const rows = () => [...launcher.element.querySelectorAll<HTMLElement>('.project-row')];
const buttonsOf = (row: HTMLElement | undefined) => [...(row?.querySelectorAll('button') ?? [])];

it('lists the projects with when they were opened', async () => {
  await launcher.refresh();
  expect(rows().map((row) => row.textContent)).toEqual([
    'RocketF:\\games\\rocket5 days ago',
    'Old GameF:\\games\\oldFolder not found~2 months ago',
  ]);
});

it('opens a project, shows its folder and takes it off the list', async () => {
  await launcher.refresh();
  const [open, showFolder, remove] = buttonsOf(rows()[0]);
  open?.click();
  expect(projects.open).toHaveBeenCalledWith('F:\\games\\rocket');
  showFolder?.click();
  expect(projects.showFolder).toHaveBeenCalledWith('F:\\games\\rocket');
  remove?.click();
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect(projects.remove).toHaveBeenCalledWith('F:\\games\\rocket');
});

it('only offers to remove a project whose folder is gone', async () => {
  await launcher.refresh();
  expect(buttonsOf(rows()[1]).map((b) => b.disabled)).toEqual([true, true, false]);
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

it('explains how to add projects when there are none', async () => {
  list = [];
  await launcher.refresh();
  expect(launcher.element.querySelector<HTMLElement>('.launcher-empty')?.hidden).toBe(false);
  const [choose, create] = launcher.element.querySelectorAll<HTMLElement>('.launcher-button');
  choose?.click();
  create?.click();
  expect(projects.choose).toHaveBeenCalledOnce();
  expect(projects.create).toHaveBeenCalledOnce();
});

it('keeps the rows when nothing changed, so clicks are not lost', async () => {
  await launcher.refresh();
  const [first] = rows();
  await launcher.refresh();
  expect(rows()[0]).toBe(first);
});
