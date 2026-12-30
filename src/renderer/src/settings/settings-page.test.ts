// @vitest-environment jsdom
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type { SettingsBridge } from '../../../shared/ipc';
import { knownCodeEditor, type SettingsChange, type SettingsState } from '../../../shared/settings';
import { OTHER_PROGRAM, SettingsPage } from './settings-page';

let state: SettingsState;
let change: Mock<SettingsBridge['change']>;
let page: SettingsPage;

beforeEach(async () => {
  state = {
    codeEditor: { value: '', command: 'code', found: 'C:\\VS Code\\bin\\code.cmd' },
    sceneView: { lookSensitivity: 1, drawLessInBackground: true },
    monitorId: null,
    monitors: [
      { id: 27, label: '', width: 1440, height: 900, primary: false },
      { id: 0, label: 'Desk', width: 1920, height: 1080, primary: true },
    ],
    project: {
      name: 'Rocket',
      path: 'F:\\games\\rocket',
      startScene: null,
      defaultStartScene: 'public/scenes/Main.scene.json',
      scenes: ['public/levels/A.scene.json', 'public/scenes/Main.scene.json'],
    },
  };
  // Stands in for the main process: saves, then tells what the window shows now.
  change = vi.fn((made: SettingsChange) => {
    if (made.kind === 'code-editor') {
      const value = made.value.trim();
      const command = knownCodeEditor(value)?.command ?? value;
      state = { ...state, codeEditor: { value, command, found: null } };
    } else if (made.kind === 'look-sensitivity') {
      state = { ...state, sceneView: { ...state.sceneView, lookSensitivity: made.value } };
    } else if (made.kind === 'draw-less-in-background') {
      state = { ...state, sceneView: { ...state.sceneView, drawLessInBackground: made.value } };
    } else if (made.kind === 'monitor') {
      state = { ...state, monitorId: made.value };
    } else if (state.project) {
      state = { ...state, project: { ...state.project, startScene: made.path } };
    }
    return Promise.resolve(state);
  });
  page = new SettingsPage({
    open: () => Promise.resolve(),
    read: () => Promise.resolve(state),
    change,
    chooseProgram: () => Promise.resolve('C:\\Tools\\edit.exe'),
  });
  document.body.replaceChildren(page.element);
  await page.refresh();
});

const select = (id: string) => page.element.querySelector<HTMLSelectElement>(`#${id}`)!;
const programInput = () => page.element.querySelector<HTMLInputElement>('#settings-program')!;
const programRow = () => programInput().closest<HTMLElement>('.settings-row')!;
const status = () => page.element.querySelector('.settings-status')!.textContent;
const flush = () => new Promise((resolve) => setTimeout(resolve));
const tab = (id: string) => page.element.querySelector<HTMLButtonElement>(`#settings-tab-${id}`)!;
const shownPanels = () =>
  [...page.element.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
    .filter((panel) => !panel.hidden)
    .map((panel) => panel.id.replace('settings-panel-', ''));

function press(key: string): void {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

function choose(element: HTMLSelectElement | HTMLInputElement, value: string): void {
  element.value = value;
  element.dispatchEvent(new Event('change'));
}

it('shows Visual Studio Code, where it was found, and the default start scene', () => {
  expect(select('settings-code-editor').value).toBe('vscode');
  expect(programRow().hidden).toBe(true);
  expect(status()).toBe('Starts code: C:\\VS Code\\bin\\code.cmd');
  const scenes = select('settings-start-scene');
  expect([...scenes.options].map((option) => option.text)).toEqual([
    'Default (public/scenes/Main.scene.json)',
    'public/levels/A.scene.json',
    'public/scenes/Main.scene.json',
  ]);
  expect(scenes.value).toBe('');
});

it('saves a known editor as soon as it is chosen, and says if it is not installed', async () => {
  choose(select('settings-code-editor'), 'cursor');
  await flush();
  expect(change).toHaveBeenCalledWith({ kind: 'code-editor', value: 'cursor' });
  expect(status()).toMatch(/"cursor" was not found on the PATH/);
});

it('asks for a program for Other, and saves what is typed or browsed', async () => {
  choose(select('settings-code-editor'), OTHER_PROGRAM);
  expect(change).not.toHaveBeenCalled();
  expect(programRow().hidden).toBe(false);
  expect(status()).toMatch(/Until then, Visual Studio Code is used/);

  choose(programInput(), 'nvim-qt');
  await flush();
  expect(change).toHaveBeenLastCalledWith({ kind: 'code-editor', value: 'nvim-qt' });
  expect(select('settings-code-editor').value).toBe(OTHER_PROGRAM);

  page.element.querySelector<HTMLButtonElement>('.settings-button')!.click();
  await flush();
  expect(change).toHaveBeenLastCalledWith({
    kind: 'code-editor',
    value: 'C:\\Tools\\edit.exe',
  });
  expect(programInput().value).toBe('C:\\Tools\\edit.exe');
  expect(status()).toBe('C:\\Tools\\edit.exe does not exist.');
});

it('shows a program from the file as Other', async () => {
  const program = 'D:\\ed.exe';
  state = { ...state, codeEditor: { value: program, command: program, found: program } };
  await page.refresh();
  expect(select('settings-code-editor').value).toBe(OTHER_PROGRAM);
  expect(programInput().value).toBe('D:\\ed.exe');
  expect(status()).toBe('Starts D:\\ed.exe');
});

it('sets the start scene, and goes back to the default', async () => {
  choose(select('settings-start-scene'), 'public/levels/A.scene.json');
  await flush();
  expect(change).toHaveBeenLastCalledWith({
    kind: 'start-scene',
    path: 'public/levels/A.scene.json',
  });
  expect(select('settings-start-scene').value).toBe('public/levels/A.scene.json');
  choose(select('settings-start-scene'), '');
  await flush();
  expect(change).toHaveBeenLastCalledWith({ kind: 'start-scene', path: null });
});

it('keeps a start scene that is gone, marked as not found', async () => {
  state = { ...state, project: { ...state.project!, startScene: 'public/Old.scene.json' } };
  await page.refresh();
  const scenes = select('settings-start-scene');
  expect(scenes.selectedOptions[0]?.text).toBe('public/Old.scene.json (not found)');
});

it('shows one tab at a time, chosen by its button or with the arrow keys', () => {
  expect(shownPanels()).toEqual(['code-editor']);
  expect(tab('code-editor').getAttribute('aria-selected')).toBe('true');
  tab('project').click();
  expect(shownPanels()).toEqual(['project']);
  expect(tab('code-editor').getAttribute('aria-selected')).toBe('false');

  tab('project').focus();
  press('Home');
  expect(shownPanels()).toEqual(['code-editor']);
  expect(document.activeElement).toBe(tab('code-editor'));
  press('ArrowUp');
  expect(shownPanels()).toEqual(['project']);
  press('ArrowDown');
  expect(shownPanels()).toEqual(['code-editor']);
  press('ArrowDown');
  expect(shownPanels()).toEqual(['scene-view']);
});

it('shows the look sensitivity while it is dragged, and saves it when let go', async () => {
  const slider = page.element.querySelector<HTMLInputElement>('#settings-look-sensitivity')!;
  const value = () => page.element.querySelector('.settings-value')!.textContent;
  expect(slider.value).toBe('1');
  expect(value()).toBe('1.00×');

  slider.value = '0.4';
  slider.dispatchEvent(new Event('input'));
  expect(value()).toBe('0.40×');
  expect(change).not.toHaveBeenCalled();

  slider.dispatchEvent(new Event('change'));
  await flush();
  expect(change).toHaveBeenCalledWith({ kind: 'look-sensitivity', value: 0.4 });
  expect(slider.value).toBe('0.4');
});

it('turns drawing less in the background off and on, which is on at first', async () => {
  const id = '#settings-draw-less-in-background';
  const checkbox = page.element.querySelector<HTMLInputElement>(id)!;
  expect(checkbox.checked).toBe(true);
  for (const value of [false, true]) {
    checkbox.click();
    await flush();
    expect(change).toHaveBeenLastCalledWith({ kind: 'draw-less-in-background', value });
    expect(checkbox.checked).toBe(value);
  }
});

it('chooses a monitor in the launcher, keeps it while unplugged and allows automatic placement', async () => {
  state = { ...state, project: null };
  await page.refresh();
  tab('display').click();
  expect(shownPanels()).toEqual(['display']);
  const monitor = select('settings-monitor');
  expect([...monitor.options].map((option) => option.text)).toEqual([
    'Automatic',
    '1. Monitor · 1440 × 900',
    '2. Desk (primary) · 1920 × 1080',
  ]);
  expect(monitor.value).toBe('');
  choose(monitor, '0');
  await flush();
  expect(change).toHaveBeenLastCalledWith({ kind: 'monitor', value: 0 });
  state = { ...state, monitors: state.monitors.slice(0, 1) };
  await page.refresh();
  expect(monitor.selectedOptions[0]?.text).toBe('Saved monitor (disconnected)');
  choose(monitor, '');
  await flush();
  expect(change).toHaveBeenLastCalledWith({ kind: 'monitor', value: null });
  expect(monitor.options).toHaveLength(2);
});

it('has no project tab in the launcher, where none is open', async () => {
  tab('project').click();
  state = { ...state, project: null };
  await page.refresh();
  expect(tab('project').hidden).toBe(true);
  expect(shownPanels()).toEqual(['code-editor']);
});

it('shows why a change was not saved', async () => {
  const message = "Error invoking remote method 'easel:change-settings': Error: Denied";
  change.mockImplementationOnce(() => Promise.reject(new Error(message)));
  choose(select('settings-code-editor'), 'zed');
  await flush();
  expect(page.element.querySelector('.settings-error')!.textContent).toBe('Could not save: Denied');
});
