// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectsBridge } from '../../../shared/ipc';
import type { NewProjectState } from '../../../shared/new-project';
import { openNewProject } from './new-project';

const state: NewProjectState = {
  name: 'My Game',
  folder: 'F:\\Projects',
  easel: '0.1.1',
  engine: '2.24.4',
  newer: null,
  packages: [
    { name: 'map-prototyper', title: 'Map Prototyper', description: 'Builds maps' },
    { name: 'navmesh', title: 'Nav Mesh' },
  ],
};

let projects: ProjectsBridge;
const create = vi.fn(() => Promise.resolve());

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
  create.mockClear();
  projects = {
    readNew: () => Promise.resolve(state),
    checkNew: (name: string, folder: string) =>
      Promise.resolve({
        path: `${folder}\\${name}`,
        problem: name === 'Taken' ? 'There is already a folder named Taken here.' : null,
      }),
    chooseNewFolder: () => Promise.resolve('D:\\Games'),
    create,
  } as Partial<ProjectsBridge> as ProjectsBridge;
});

afterEach(() => document.body.replaceChildren());

const find = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(`.new-project ${selector}`)!;
const place = () => find('.new-project-place').textContent;
const submit = () => find<HTMLButtonElement>('button[type="submit"]');
const type = (label: string, text: string): void => {
  const input = find<HTMLInputElement>(`input[aria-label="${label}"]`);
  input.value = text;
  input.dispatchEvent(new Event('input'));
};

it('creates a project with what was chosen', async () => {
  await openNewProject(projects);
  await vi.waitFor(() => expect(place()).toBe('Makes the folder F:\\Projects\\My Game'));
  expect(find('footer').textContent).toContain('Easel 0.1.1 · PlayCanvas 2.24.4');

  type('Name', 'Rocket');
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Browse…')!.click();
  await vi.waitFor(() => expect(place()).toBe('Makes the folder D:\\Games\\Rocket'));
  find('input[value="first-person"]').click();
  find('input[value="navmesh"]').click();
  submit().click();
  expect(create).toHaveBeenCalledWith({
    name: 'Rocket',
    folder: 'D:\\Games',
    template: 'first-person',
    packages: ['navmesh'],
  });
});

it('does not create a project where there is one, and stays open for another try', async () => {
  await openNewProject(projects);
  type('Name', 'Taken');
  await vi.waitFor(() => expect(place()).toContain('already'));
  expect(submit().disabled).toBe(true);
  type('Name', 'Free');
  await vi.waitFor(() => expect(submit().disabled).toBe(false));
  submit().click();
  expect(find('.new-project-content').hidden).toBe(true);
  await vi.waitFor(() => expect(find('.new-project-content').hidden).toBe(false));
});

it('opens only once', async () => {
  await Promise.all([openNewProject(projects), openNewProject(projects)]);
  await openNewProject(projects);
  expect(document.querySelectorAll('.new-project')).toHaveLength(1);
});
