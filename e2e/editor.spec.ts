import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { AppBase, Entity, RenderComponent, SoundInstance3d } from 'playcanvas';
import type { Physics } from '../src/main/projects/template/src/easel/physics.js';
import { TestBuffer } from '../src/shared/models/test-model';
import { parseGlb } from '../src/shared/models/gltf';

let app: ElectronApplication;
/** The launcher at first, then the editor. */
let page: Page;
/** Holds the app's data and the projects of one test. */
let temp: string;

function launchArgs(): string[] {
  if (!process.env['CI']) return ['.'];
  // From a virtual display on Linux, only EGL reaches a graphics card. See scripts/release-tests.mjs.
  if (process.env['EASEL_E2E_GPU']) return ['--no-sandbox', '--use-angle=gl-egl', '.'];
  // The computers of GitHub have no graphics card, so WebGL is drawn in software.
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  // Those with Linux cannot use Chromium's sandbox.
  if (process.platform === 'linux') args.push('--no-sandbox');
  return [...args, '.'];
}

const spinScript = (attribute: string): string => `
import { Script } from 'playcanvas';
export class Spin extends Script {
  static scriptName = 'spin';
  /** @attribute */
  ${attribute} = 3;
}
`;

function writeProjectFile(path: string, contents: string | Buffer): void {
  const file = join(temp, 'Test Game', path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

/** Saves the shown tab of Game Settings, which stays open, and closes it. */
async function saveGameSettings(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: /^Save \d+ changes?$/ }).click();
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
}

/** Makes the next file dialogs return this path. */
async function answerDialogs(path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: chosen });
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] });
  }, path);
}

/** Drops the changes of a scene that another one replaces, and saves those of a prefab. */
async function answerSaveQuestions(): Promise<void> {
  const question = page.getByRole('dialog', { name: /^Save changes to / });
  await page.addLocatorHandler(question, async () => {
    const isPrefab = (await question.textContent())?.includes('The prefab has') ?? false;
    const answer = isPrefab ? 'Save' : "Don't Save";
    await question.getByRole('button', { name: answer, exact: true }).click();
  });
}

/** Does something that replaces the window, and continues with the new one. */
async function switchWindow(action: () => Promise<void>): Promise<void> {
  const opened = app.waitForEvent('window');
  await action().catch((error: unknown) => {
    // The old window can be gone before Playwright has seen the click finish.
    if (!page.isClosed()) throw error;
  });
  page = await opened;
  await answerSaveQuestions();
  // An editor cannot be used until its project is open.
  await page.locator('.toolbar, .launcher').first().waitFor({ state: 'attached' });
  await expect(page.locator('.editor-loading')).toHaveCount(0);
}

/** Creates a project in a new folder with the New Project screen, and opens it. */
async function createProject(folder: string): Promise<void> {
  await clickMenu('file.new-project');
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(basename(folder));
  await dialog.getByRole('textbox', { name: 'Location' }).fill(dirname(folder));
  await switchWindow(() => dialog.getByRole('button', { name: 'Create Project' }).click());
}

/** Starts the app, which shows the launcher. */
async function launch(): Promise<void> {
  const env = {
    ...process.env,
    EASEL_USER_DATA_DIR: join(temp, 'user-data'),
    // Only the test of the changelog makes this repository.
    EASEL_REPOSITORY: join(temp, 'easel'),
  };
  app = await electron.launch({ args: launchArgs(), env });
  // Answer "Discard Changes" to the unsaved-changes prompt so closing never blocks.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0;
    dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
  });
  page = await app.firstWindow();
  await answerSaveQuestions();
}

test.beforeEach(async () => {
  temp = mkdtempSync(join(tmpdir(), 'easel-e2e-'));
  writeProjectFile('package.json', '{ "name": "test-game" }');
  writeProjectFile('src/scripts/spin.mjs', spinScript('speed'));
  await launch();
  await answerDialogs(join(temp, 'Test Game'));
  await switchWindow(() => page.getByRole('button', { name: 'Open Project' }).click());
  await page.locator('.viewport-canvas').waitFor();
});

test.afterEach(async () => {
  await app.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

const hierarchyRows = () => page.locator('.hierarchy .tree [role="treeitem"]');
const inspector = () => page.locator('.inspector');
/** The button of a field for a file, which is labelled with its field and what it has. */
const referenceField = (label: string) =>
  inspector().locator(`.object-field[aria-label^="${label}: "]`);
async function chooseFile(label: string, name: string): Promise<void> {
  await referenceField(label).click();
  await page.locator('.add-search').fill(name);
  const exact = page.getByText(name, { exact: true });
  await page.locator('.add-item').filter({ has: exact }).first().click();
}
const positionX = () => page.getByRole('textbox', { name: 'Position X' });

/** Clicks a native menu item; synthetic key presses do not reach menu accelerators. */
async function clickMenu(id: string): Promise<void> {
  await app.evaluate(({ Menu }, itemId) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(itemId);
    if (!item) throw new Error(`No menu item ${itemId}`);
    (item.click as () => void)();
  }, id);
}

/**
 * HTML drag and drop with real mouse steps. A single jump (like locator.dragTo) is sometimes
 * missed by Chromium's drag detection.
 */
async function dragOver(source: Locator, target: Locator): Promise<void> {
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.move(to.x + to.width / 2 + 1, to.y + to.height / 2, { steps: 2 });
}

async function dragAndDrop(source: Locator, target: Locator): Promise<void> {
  await dragOver(source, target);
  await page.mouse.up();
}

/** Chooses a gizmo space from the toolbar's menu, such as `Local`. */
async function chooseSpace(label: string): Promise<void> {
  await page.getByRole('button', { name: 'Gizmo space' }).click();
  await page.getByRole('menuitemradio', { name: label }).click();
}

async function canvasCenter(): Promise<{ x: number; y: number }> {
  const canvas = page.locator('.viewport-canvas');
  // It gets the new size of its panel a moment later.
  await expect
    .poll(() =>
      canvas.evaluate((view) => {
        const { clientWidth, clientHeight } = view.parentElement!;
        return view.clientWidth === clientWidth && view.clientHeight === clientHeight;
      }),
    )
    .toBe(true);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Scene view is not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('shows the Unity-style layout', async () => {
  for (const name of ['Hierarchy', 'Scene', 'Inspector', 'Project']) {
    await expect(page.getByRole('region', { name })).toBeVisible();
  }
  await expect(page.locator('.asset-tile')).toHaveCount(7);
  await expect(inspector()).toContainText('Nothing selected');
});

test('shows camera speed at the scene center until 500 ms after the last speed scroll', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  const canvas = page.locator('.viewport-canvas');
  const overlay = page.locator('.camera-speed-overlay');
  const center = await canvasCenter();
  const start = new Date('2025-01-01T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));

  await expect(overlay).toBeHidden();
  await page.mouse.move(center.x, center.y);
  await page.mouse.wheel(0, -100);
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveText('1.15x');
  const box = (await overlay.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - center.x)).toBeLessThan(1);
  expect(Math.abs(box.y + box.height / 2 - center.y)).toBeLessThan(1);

  await page.clock.runFor(250);
  // The wheel still reaches the scene directly under the visible indicator.
  await expect(overlay).toHaveCSS('pointer-events', 'none');
  await page.mouse.wheel(0, 100);
  await expect(overlay).toHaveText('1.00x');
  await page.clock.runFor(499);
  await expect(overlay).toBeVisible();
  await page.clock.runFor(1);
  await expect(overlay).toBeHidden();

  await canvas.press('f');
  await canvas.dispatchEvent('wheel', { deltaY: -100 });
  await expect(overlay).toBeHidden();
});

test('adds a built-in cube with a Transform and a Mesh Renderer', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await expect(hierarchyRows().first()).toHaveClass(/selected/);
  await expect(page.locator('.component-title')).toHaveText(['Transform', 'Mesh Renderer']);
  // The Transform can be copied but not removed.
  await page.locator('[data-type="transform"] .icon-button').click();
  await expect(page.locator('.menu-item')).toHaveText([
    'Copy Component',
    'Paste Component Values',
    'Paste Component As New',
  ]);
  await page.keyboard.press('Escape');
  // Only what the cube does not have yet. Scripts are in folders, and the search is ready to type.
  await page.getByRole('button', { name: 'Add Component' }).click();
  await expect(page.locator('.add-search')).toBeFocused();
  await expect(page.locator('.add-row .add-label')).toHaveText([
    'Animation',
    'Audio',
    'Physics',
    'Rendering',
    'Scripts',
    'UI',
  ]);
  await page.locator('.add-row', { hasText: 'Scripts' }).click();
  await expect(page.locator('.add-row .add-label')).toHaveText(['Spin']);
});

test('an empty GameObject has only a Transform', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Create Empty' }).click();
  await expect(hierarchyRows()).toHaveText(['GameObject']);
  await expect(page.locator('.component-title')).toHaveText(['Transform']);
});

test('selects a mesh by clicking it and moves it with the gizmo', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  const center = await canvasCenter();

  // Clicking empty space clears the selection.
  await page.mouse.click(center.x - 250, center.y - 150);
  await expect(inspector()).toContainText('Nothing selected');

  // The camera looks at the origin, where the cube is.
  await page.mouse.click(center.x, center.y);
  await expect(hierarchyRows().first()).toHaveClass(/selected/);
  await expect(positionX()).toHaveValue('0');

  // Drag the gizmo's centre handle, which moves in the view plane.
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 60, center.y, { steps: 6 });
  await page.mouse.move(center.x + 120, center.y, { steps: 6 });
  await page.mouse.up();
  await expect(positionX()).not.toHaveValue('0');
});

test('edits the transform from the inspector', async () => {
  await page.locator('.asset-tile', { hasText: 'Sphere' }).dblclick();
  await positionX().fill('2.5');
  await positionX().press('Enter');
  await expect(positionX()).toHaveValue('2.5');
  await expect(page.locator('.scene-row')).toHaveText('Untitled*');
});

test('saves a scene and opens it again', async () => {
  const file = join(temp, 'Arena.scene.json');
  await answerDialogs(file);

  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await clickMenu('file.save-as');
  await expect(page.locator('.scene-row')).toHaveText('Arena');
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { objects: { name: string }[] };
  expect(saved.objects.map((o) => o.name)).toEqual(['Cube']);

  await clickMenu('file.new');
  await expect(hierarchyRows()).toHaveCount(0);
  await clickMenu('file.open');
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await expect(page.locator('.scene-row')).toHaveText('Arena');
});

test('adds a script of the project and follows changes to it', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.project-folders .tree-row', { hasText: 'scripts' }).click();
  await hierarchyRows().first().click();
  await page.locator('.asset-tile', { hasText: 'spin.mjs' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to Selected Objects' }).click();
  await expect(page.getByRole('textbox', { name: 'Speed' })).toHaveValue('3');

  // The folder is read again when the window gets focus.
  writeProjectFile('src/scripts/spin.mjs', spinScript('turnsPerMinute'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await expect(page.getByRole('textbox', { name: 'Turns Per Minute' })).toHaveValue('3');
  await expect(page.locator('.notification')).toHaveText('Scripts reloaded');
});

test('lists opened projects in the launcher and reopens their last scene', async () => {
  await answerDialogs(join(temp, 'Test Game', 'public', 'Arena.scene.json'));
  mkdirSync(join(temp, 'Test Game', 'public'));
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await clickMenu('file.save-as');
  await expect(page.locator('.scene-row')).toHaveText('Arena');

  await switchWindow(() => clickMenu('file.projects'));
  const row = page.locator('.project-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Test Game');
  await expect(row).toContainText('just now');

  await switchWindow(() => row.locator('.project-open').click());
  await expect(page.locator('.scene-row')).toHaveText('Arena');
  await expect(hierarchyRows()).toHaveText(['Cube']);

  await switchWindow(() => clickMenu('file.projects'));
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Remove from list' }).click();
  await expect(page.locator('.project-row')).toHaveCount(0);
  expect(existsSync(join(temp, 'Test Game', 'package.json'))).toBe(true);
});

test('says in the list of projects that there is a new version of Easel', async () => {
  const repository = join(temp, 'easel');
  const inRepository = (...args: string[]): void => {
    const user = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
    const unsigned = ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];
    execFileSync('git', ['-C', repository, ...user, ...unsigned, ...args]);
  };
  mkdirSync(repository);
  inRepository('init', '--quiet');
  inRepository('commit', '--quiet', '--allow-empty', '-m', 'feat: add everything');
  inRepository('tag', '--annotate', '-m', 'Easel 999.0.0', '-m', '1. **ui:** add tabs', 'v999.0.0');

  await switchWindow(() => clickMenu('file.projects'));
  await expect(page.locator('.changelog-update')).toContainText('Easel 999.0.0');
  await expect(page.locator('.changelog-bubble')).toHaveText('1');
  await expect(page.locator('.project-row')).toBeVisible();
  await page.getByRole('button', { name: "What's New" }).click();
  await expect(page.locator('.project-row')).toBeHidden();
  await expect(page.locator('.changelog').getByRole('listitem')).toHaveText('ui: add tabs');
});

test('has a menu bar in the editor, and not in the list of projects', async () => {
  test.skip(process.platform === 'darwin', 'a Mac has one menu bar for all windows');
  const hasMenuBar = (): Promise<boolean> =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMenuBarVisible());
  expect(await hasMenuBar()).toBe(true);
  await switchWindow(() => clickMenu('file.projects'));
  await expect.poll(hasMenuBar).toBe(false);
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect.poll(hasMenuBar).toBe(true);

  await app.close();
  await launch();
  expect(await hasMenuBar()).toBe(false);
});

test('opens a project the way it was left, also after a restart', async () => {
  await answerDialogs(join(temp, 'Test Game', 'public', 'Arena.scene.json'));
  mkdirSync(join(temp, 'Test Game', 'public'));
  // The icon of a camera shows where the view is.
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await positionX().fill('2');
  await positionX().press('Enter');
  await clickMenu('file.save-as');
  await expect(page.locator('.scene-row')).toHaveText('Arena');
  const marker = () => page.locator('.component-icon[data-icon="camera"]').boundingBox();
  const before = await marker();

  await page.getByRole('radio', { name: 'Wireframe' }).click();
  await chooseSpace('Local');
  await page.getByRole('radio', { name: 'Rotate' }).click();
  await page.locator('.project-folders .tree-row', { hasText: 'scripts' }).click();
  await page.getByRole('slider', { name: 'Zoom' }).fill('0');
  const center = await canvasCenter();
  await page.mouse.move(center.x - 150, center.y - 100);
  await page.mouse.wheel(0, -300);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(center.x - 50, center.y - 60, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(100); // drawn
  const left = await marker();
  expect(left).not.toEqual(before);

  const expectAsLeft = async (): Promise<void> => {
    await expect(page.locator('.scene-row')).toHaveText('Arena');
    await expect(page.getByRole('radio', { name: 'Wireframe' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Gizmo space' })).toHaveText('Local');
    await expect(page.getByRole('radio', { name: 'Rotate' })).toBeChecked();
    await expect(page.getByRole('slider', { name: 'Zoom' })).toHaveValue('0');
    await expect(page.locator('.breadcrumb')).toHaveText('Assets › scripts');
    await expect.poll(marker).toEqual(left);
  };
  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expectAsLeft();

  // Closing right after a change is in time.
  await chooseSpace('Global');
  await expect(page.getByRole('button', { name: 'Gizmo space' })).toHaveText('Global');
  await chooseSpace('Local');
  await app.close();
  await launch();
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expectAsLeft();

  // Only what is shared would be committed.
  const folder = join(temp, 'Test Game');
  writeProjectFile('.easel/project.json', '{}');
  expect(existsSync(join(folder, '.easel', 'user.json'))).toBe(true);
  execFileSync('git', ['init', '--quiet'], { cwd: folder });
  const list = ['ls-files', '--others', '--exclude-standard', '.easel'];
  const files = execFileSync('git', list, { cwd: folder, encoding: 'utf8' });
  expect(files.trim().split('\n')).toEqual(['.easel/.gitignore', '.easel/project.json']);
});

test('starts with the scene that the project says, if none was opened before', async () => {
  const scene = { format: 'easel-scene', version: 1, name: 'Lobby', objects: [], scripts: {} };
  writeProjectFile('public/levels/Lobby.scene.json', JSON.stringify(scene));
  writeProjectFile('.easel/project.json', '{ "startScene": "public/levels/Lobby.scene.json" }');
  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect(page.locator('.scene-row')).toHaveText('Lobby');
});

test('chooses the code editor and the start scene in the Settings window', async () => {
  const scene = { format: 'easel-scene', version: 1, name: 'Lobby', objects: [], scripts: {} };
  writeProjectFile('public/levels/Lobby.scene.json', JSON.stringify(scene));
  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());

  const opened = app.waitForEvent('window');
  await clickMenu('file.settings');
  const settings = await opened;
  const readFile = (path: string) => () => {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch {
      return null;
    }
  };

  await settings.getByLabel('Editor', { exact: true }).selectOption('cursor');
  await expect
    .poll(readFile(join(temp, 'user-data', 'preferences.json')))
    .toEqual({ codeEditor: 'cursor' });

  await settings.getByRole('tab', { name: 'Project' }).click();
  await settings.getByLabel('Start scene').selectOption('public/levels/Lobby.scene.json');
  await expect
    .poll(readFile(join(temp, 'Test Game', '.easel', 'project.json')))
    .toMatchObject({ startScene: 'public/levels/Lobby.scene.json' });
});

test('opens the project list, Settings, editor and Play on the chosen monitor after restart', async () => {
  const { id, oldPlace } = await app.evaluate(({ screen }) => {
    const primary = screen.getPrimaryDisplay();
    const { x, y } = primary.workArea;
    return {
      id: screen.getAllDisplays().find((display) => display.id !== primary.id)?.id ?? primary.id,
      oldPlace: { x, y, width: 920, height: 640 },
    };
  });
  const monitors = () =>
    app.evaluate(({ BrowserWindow, screen }) =>
      BrowserWindow.getAllWindows().map((win) => screen.getDisplayMatching(win.getBounds()).id),
    );
  const opened = app.waitForEvent('window');
  await clickMenu('file.settings');
  const settings = await opened;
  await settings.getByRole('tab', { name: 'Display' }).click();
  await settings.getByLabel('Monitor', { exact: true }).selectOption(String(id));
  await expect
    .poll(() => {
      const file = join(temp, 'user-data', 'preferences.json');
      return (
        existsSync(file) &&
        (JSON.parse(readFileSync(file, 'utf8')) as { monitorId: number }).monitorId
      );
    })
    .toBe(id);
  await settings.close();
  await app.close();

  // Both windows were last used on the primary display.
  writeFileSync(
    join(temp, 'user-data', 'windows.json'),
    JSON.stringify({ editor: oldPlace, play: oldPlace }),
  );
  await launch();
  await expect.poll(monitors).toEqual([id]);
  const reopened = app.waitForEvent('window');
  await page.getByRole('button', { name: 'Settings…' }).click();
  const fromLauncher = await reopened;
  await fromLauncher.getByRole('tab', { name: 'Display' }).click();
  await expect(fromLauncher.getByLabel('Monitor', { exact: true })).toHaveValue(String(id));
  await expect.poll(monitors).toEqual([id, id]);
  await fromLauncher.close();
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect.poll(monitors).toEqual([id]);
  await playSingle();
  await expect.poll(monitors).toEqual([id, id]);
});

test('creates a project with a starter scene', async () => {
  const folder = join(temp, 'New Game');
  await createProject(folder);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  await expect(hierarchyRows()).toHaveText(['Camera', 'Ground', 'Cube', 'Sun']);
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as object;
  expect(manifest).toMatchObject({ name: 'new-game', scripts: { dev: 'vite' } });
});

test('plays the Vue menu and HUD with live edits and separate game input', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  const host = game.locator('#game-ui');
  await game.evaluate(() => {
    const { pc } = window as unknown as { pc: { app: AppBase } };
    pc.app.mouse!.on('mousedown', () => (document.body.dataset.down = 'yes'));
    pc.app.mouse!.on('mouseup', () => (document.body.dataset.up = 'yes'));
  });
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(host.locator('strong')).toHaveText(/\d+\.[1-9]/);
  await expect(game.locator('body')).not.toHaveAttribute('data-down');
  await expect(game.locator('body')).not.toHaveAttribute('data-up');

  const hud = join(root, 'src/ui/screens/Hud.vue');
  writeFileSync(hud, readFileSync(hud, 'utf8').replace("{{ t('turns') }}", 'Spins'));
  await expect(host).toContainText('Spins');
  // The counter is decorative. Its pixels belong to the game.
  const counter = (await host.locator('strong').boundingBox())!;
  await game.mouse.click(counter.x + 2, counter.y + 2);
  await expect(game.locator('body')).toHaveAttribute('data-down', 'yes');
  await expect(game.locator('body')).toHaveAttribute('data-up', 'yes');
  await host.getByRole('button', { name: 'Menu' }).click();
  await expect(host.getByRole('button', { name: 'Start game' })).toBeVisible();
});

function systemFont(): Buffer {
  const path = [
    join(process.env['WINDIR'] ?? 'C:/Windows', 'Fonts/arial.ttf'),
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
  ].find((candidate) => existsSync(candidate));
  test.skip(!path, 'No system TrueType font available');
  return readFileSync(path!);
}

test('preloads a generated PlayCanvas font from a TrueType file', async () => {
  writeProjectFile('public/fonts/Title.ttf', systemFont());
  writeProjectFile('public/game-settings.json', JSON.stringify({ preload: ['fonts/Title.ttf'] }));
  const game = await playSingle();
  await expect(game.locator('#loading-screen')).toHaveCount(0);
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc?: { app: AppBase } };
        const asset = pc?.app.assets.find('fonts/Title.ttf');
        const font = asset?.resource as
          { textures: unknown[]; data: { chars: Record<string, unknown> } } | undefined;
        return [asset?.type, font?.textures.length, !!font?.data.chars['A']];
      }),
    )
    .toEqual(['font', 1, true]);
});

test('clicks and scrolls world buttons through the Vue overlay', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const file = join(root, 'public/scenes/Controls.scene.json');
  writeFileSync(
    file,
    JSON.stringify({
      format: 'easel-scene',
      version: 1,
      name: 'Controls',
      scripts: {},
      objects: [
        {
          id: 'camera',
          name: 'Camera',
          parent: null,
          components: [{ type: 'transform', position: [0, 0, 5] }, { type: 'camera' }],
        },
        {
          id: 'panel',
          name: 'Panel',
          parent: null,
          components: [{ type: 'transform', scale: [0.01, 0.01, 0.01] }, { type: 'screen' }],
        },
        {
          id: 'view',
          name: 'View',
          parent: 'panel',
          components: [{ type: 'transform' }, { type: 'element', height: 64, mask: true }],
        },
        {
          id: 'list',
          name: 'List',
          parent: 'view',
          components: [
            { type: 'transform' },
            { type: 'element', kind: 'group', height: 128, anchor: [0, 1, 0, 1], pivot: [0, 1] },
            { type: 'layout-group', orientation: 'vertical' },
          ],
        },
        ...['First', 'Second'].map((name) => ({
          id: name,
          name,
          parent: 'list',
          components: [{ type: 'transform' }, { type: 'element', height: 64 }, { type: 'button' }],
        })),
      ],
    }),
  );
  await answerDialogs(file);
  await clickMenu('file.open');
  await expect(page.locator('.scene-row')).toHaveText('Controls');
  await hierarchyRows().getByText('View', { exact: true }).click();
  await inspector().getByRole('button', { name: 'Add Component' }).click();
  await page.locator('.add-row').getByText('UI', { exact: true }).click();
  await page.locator('.add-row').getByText('Scroll View', { exact: true }).click();
  await inspector().getByLabel('Content: None').click();
  const list = page.getByText('List', { exact: true });
  await page.locator('.add-item').filter({ has: list }).click();
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await game.evaluate(() => {
    const { pc } = window as unknown as { pc: { app: AppBase } };
    for (const name of ['First', 'Second']) {
      const target = pc.app.root.findByName(name) as Entity;
      target.button!.on('click', () => (document.body.dataset.clicked = name));
    }
    for (const name of ['mousedown', 'mouseup', 'mousewheel']) {
      pc.app.mouse!.on(name, () => (document.body.dataset.raw = name));
    }
  });
  const canvas = game.locator('#game');
  await canvas.click();
  await expect(game.locator('body')).toHaveAttribute('data-clicked', 'First');
  await game.mouse.wheel(0, 160);
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        return (pc.app.root.findByName('View') as Entity).scrollview!.scroll.y;
      }),
    )
    .toBe(1);
  await canvas.click();
  await expect(game.locator('body')).toHaveAttribute('data-clicked', 'Second');
  await expect(game.locator('body')).not.toHaveAttribute('data-raw');
  // Release a game press over a world control without stranding the mouse button.
  await game.mouse.move(12, 12);
  await game.mouse.down();
  await expect(game.locator('body')).toHaveAttribute('data-raw', 'mousedown');
  await canvas.hover();
  await game.mouse.up();
  await expect(game.locator('body')).toHaveAttribute('data-raw', 'mouseup');
});

test('edits a world screen label and renders translated glyphs in Play', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const file = join(root, 'public/scenes/Sign.scene.json');
  writeFileSync(join(root, 'public/Label.ttf'), systemFont());
  writeFileSync(
    file,
    JSON.stringify({
      format: 'easel-scene',
      version: 1,
      name: 'Sign',
      scripts: {},
      objects: [
        {
          id: 'camera',
          name: 'Camera',
          parent: null,
          components: [{ type: 'transform', position: [0, 0, 5] }, { type: 'camera' }],
        },
        {
          id: 'panel',
          name: 'Panel',
          parent: null,
          components: [{ type: 'transform', scale: [0.02, 0.02, 0.02] }, { type: 'screen' }],
        },
        {
          id: 'label',
          name: 'Label',
          parent: 'panel',
          components: [{ type: 'transform' }, { type: 'element', kind: 'text', font: 'Label.ttf' }],
        },
      ],
    }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await answerDialogs(file);
  await clickMenu('file.open');
  await expect(page.locator('.scene-row')).toHaveText('Sign');
  await hierarchyRows().getByText('Label', { exact: true }).click();
  await inspector().getByLabel('Translation Key').fill('title');
  await inspector().getByLabel('Translation Key').press('Enter');
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await game.locator('#game-ui select').selectOption('es-ES');
  const label = await game.evaluate(() => {
    const { pc } = window as unknown as { pc: { app: AppBase } };
    const element = (pc.app.root.findByName('Label') as Entity).element!;
    const font = element.font as unknown as { data: { chars: Record<string, unknown> } };
    return [element.screen?.name, element.text, !!font.data.chars['Ó'], element.textWidth];
  });
  expect(label.slice(0, 3)).toEqual(['Panel', 'Órbita', true]);
  expect(label[3]).toBeGreaterThan(0);
});

test('resizes and moves a UI Element with the rect gizmo', async () => {
  const path = 'public/scenes/Rect.scene.json';
  writeProjectFile(
    path,
    JSON.stringify({
      format: 'easel-scene',
      version: 1,
      name: 'Rect',
      scripts: {},
      objects: [
        {
          id: 'sign',
          name: 'Sign',
          parent: null,
          components: [{ type: 'transform', scale: [0.02, 0.02, 0.02] }, { type: 'screen' }],
        },
        {
          id: 'box',
          name: 'Box',
          parent: 'sign',
          components: [{ type: 'transform' }, { type: 'element' }],
        },
      ],
    }),
  );
  await answerDialogs(join(temp, 'Test Game', path));
  await clickMenu('file.open');
  await expect(page.locator('.scene-row')).toHaveText('Rect');
  await hierarchyRows().getByText('Box', { exact: true }).click();

  const gizmo = page.locator('.rect-gizmo');
  await expect(gizmo).toBeVisible();
  const handles = gizmo.locator('.rect-gizmo-handle');
  await expect(handles).toHaveCount(8);
  const width = inspector().getByRole('textbox', { name: 'Width', exact: true });
  await expect(width).toHaveValue('160');
  const middleOf = async (index: number) => {
    const box = (await handles.nth(index).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const drag = async (from: { x: number; y: number }, dx: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y, { steps: 4 });
    await page.mouse.move(from.x + dx, from.y, { steps: 4 });
    await page.mouse.up();
  };

  // Handles go counterclockwise from the bottom left, so the top right corner is the fifth.
  const bottomLeft = await middleOf(0);
  const topRight = await middleOf(4);
  await drag(topRight, (topRight.x - bottomLeft.x) / 4);
  await expect.poll(async () => Number(await width.inputValue())).toBeGreaterThan(180);
  await expect.poll(async () => Number(await positionX().inputValue())).toBeGreaterThan(5);
  // The opposite corner stays where it was.
  const stayed = await middleOf(0);
  expect(Math.abs(stayed.x - bottomLeft.x)).toBeLessThan(2);
  expect(Math.abs(stayed.y - bottomLeft.y)).toBeLessThan(2);

  // Dragging inside moves the Element without resizing it.
  const resized = await width.inputValue();
  const movedX = Number(await positionX().inputValue());
  const [bottom, top] = [await middleOf(1), await middleOf(5)];
  // Halfway between the middle and the right edge, away from the pivot and the handles.
  const right = await middleOf(3);
  const center = { x: (bottom.x + top.x) / 2, y: (bottom.y + top.y) / 2 };
  const inside = { x: (center.x + right.x) / 2, y: (center.y + right.y) / 2 };
  await drag(inside, -60);
  await expect.poll(async () => Number(await positionX().inputValue())).toBeLessThan(movedX - 5);
  await expect(width).toHaveValue(resized);

  // Each drag is one undo step.
  await page.locator('.viewport-canvas').focus();
  await page.keyboard.press('Control+Z');
  await expect.poll(async () => Number(await positionX().inputValue())).toBeCloseTo(movedX, 3);
  await page.keyboard.press('Control+Z');
  await expect(width).toHaveValue('160');
  await expect(positionX()).toHaveValue('0');

  // A click inside with nothing else under it keeps the Element selected; one outside clears it.
  const [leftEdge, rightEdge] = [await middleOf(7), await middleOf(3)];
  await page.mouse.click((leftEdge.x * 3 + rightEdge.x) / 4, (leftEdge.y * 3 + rightEdge.y) / 4);
  await expect(hierarchyRows().getByText('Box', { exact: true })).toBeVisible();
  await expect(inspector()).not.toContainText('Nothing selected');
  await expect(gizmo).toBeVisible();
  const canvas = (await page.locator('.viewport-canvas').boundingBox())!;
  await page.mouse.click(canvas.x + 10, canvas.y + canvas.height - 10);
  await expect(inspector()).toContainText('Nothing selected');
  await expect(gizmo).toBeHidden();
});

test('shares live translations between Vue and PlayCanvas text Elements', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  const host = game.locator('#game-ui');
  const language = host.getByRole('combobox');
  await expect(language).toHaveValue('en-US');
  const elementText = (locale?: string) =>
    game.evaluate((locale) => {
      const { pc } = window as unknown as { pc: { app: AppBase } };
      const cube = pc.app.root.findByName('Cube') as Entity;
      if (!cube.element) {
        cube.addComponent('element', { type: 'text' });
        cube.element!.key = 'startGame';
      }
      if (locale) pc.app.i18n.locale = locale;
      return cube.element!.text;
    }, locale);
  expect(await elementText()).toBe('Start game');
  await language.selectOption('es-ES');
  await expect(host.getByRole('button')).toHaveText('Empezar');
  expect(await elementText()).toBe('Empezar');
  const spanish = join(root, 'src/ui/locales/es-ES.json');
  writeFileSync(spanish, readFileSync(spanish, 'utf8').replace('Empezar', 'Jugar'));
  await expect(host.getByRole('button')).toHaveText('Jugar');
  expect(await elementText()).toBe('Jugar');
  // A new language appears automatically. Missing keys use the same fallback in both UIs.
  writeFileSync(join(root, 'src/ui/locales/fr-FR.json'), '{"languageName":"Français"}');
  await language.selectOption({ label: 'Français' });
  await expect(host.getByRole('button')).toHaveText('Start game');
  expect(await elementText()).toBe('Start game');
  await language.selectOption('es-ES');
  await host.getByRole('button').click();
  await expect(host).toContainText('Vueltas');
  expect(await elementText('en-US')).toBe('Start game');
  await expect(host).toContainText('Turns');
});

// Let the generated Vite config load the same packages as after npm install.
function gameConfig(root: string) {
  // A new project has only the engine's types there, for code editors.
  rmSync(join(root, 'node_modules'), { recursive: true, force: true });
  symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'), 'junction');
  return { root, logLevel: 'error' as const };
}

test('links a package from an existing folder without changing its files', async () => {
  const folder = join(temp, 'Effects');
  mkdirSync(join(folder, 'scripts'), { recursive: true });
  const path = join(folder, 'scripts/spin.ts');
  writeFileSync(path, spinScript('amount').replace("'spin'", "'effect'"));
  await answerDialogs(folder);
  await clickMenu('file.packages');
  const manager = page.getByRole('dialog', { name: 'Package Manager' });
  await manager.getByRole('button', { name: 'Add from Folder…' }).click();
  const choose = manager.getByRole('button', { name: 'Choose Folder…' });
  await manager.getByLabel('Package name').fill('playcanvas');
  await choose.click();
  await expect(manager.getByRole('alert')).toContainText('reserved');
  // Without a name, the package gets that of its folder.
  await manager.getByLabel('Package name').fill('');
  await choose.click();
  await manager.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(manager.getByRole('status')).toContainText('Imported "effects"');
  await manager.getByRole('button', { name: 'Close' }).click();
  await page.locator('[data-key="folder:__packages/effects/scripts"]').click();
  await expect(page.locator('.asset-tile')).toHaveText('spin.ts');
  expect(existsSync(join(folder, 'index.js'))).toBe(false);
  expect(readFileSync(path, 'utf8')).toContain("'effect'");
});

test('links a package, locates it after a move and shares the engine in Play, dev and builds', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const folder = join(temp, 'Library Sources');
  await answerDialogs(folder);
  await page.getByRole('button', { name: 'Packages', exact: true }).click();
  const manager = page.getByRole('dialog', { name: 'Package Manager' });
  const click = (name: string) => manager.getByRole('button', { name, exact: true }).click();
  await click('New Package…');
  await manager.getByLabel('Package name').fill('tween');
  await click('Create Package…');
  await expect(manager.getByRole('button', { name: 'Import', exact: true })).toBeVisible();
  await expect(manager.getByRole('heading', { name: 'Tween', exact: true })).toBeVisible();
  writeFileSync(join(folder, 'index.js'), 'export const tween = (n) => n * 2;');
  writeFileSync(join(folder, 'assets/number.json'), '21');
  const badge = (scale: number) =>
    JSON.stringify({
      format: 'easel-prefab',
      version: 1,
      objects: [
        {
          id: 'badge',
          name: 'Badge',
          parent: null,
          components: [
            { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [scale, 1, 1] },
          ],
        },
      ],
    });
  writeFileSync(join(folder, 'assets/Badge.prefab.json'), badge(1));
  writeFileSync(
    join(folder, 'scripts/slide.ts'),
    `
    import { Script } from 'playcanvas';
    import { tween } from 'tween';
    export class Slide extends Script {
      static scriptName = 'slide';
      async initialize() {
        const n: number = await (await fetch('/__packages/tween/assets/number.json')).json();
        document.body.dataset.result = [this.entity.name, tween(n), Script === window.pc.Script].join(',');
      }
    }
  `,
  );
  mkdirSync(join(root, 'public/scripts'));
  writeFileSync(
    join(root, 'public/scripts/api.mjs'),
    `
    import { tween } from 'tween';
    document.body.dataset.api = tween(5);
  `,
  );
  await click('Import');
  await expect(manager.getByRole('button', { name: 'Remove' })).toBeVisible();
  await click('Close');
  const linked = page.locator('.project-folders [data-key="folder:__packages/tween/assets"]');
  await linked.click();
  await expect(page.locator('.asset-tile')).toHaveText(['Badge', 'number.json']);
  const moved = join(temp, 'Moved library');
  renameSync(folder, moved);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await expect(manager).toContainText('Missing folder');
  await answerDialogs(moved);
  await click('Locate…');
  await expect(manager).not.toContainText('Missing folder');
  await click('Close');
  await linked.click();
  await page.locator('.asset-tile', { hasText: 'Badge' }).click({ button: 'right' });
  await page.locator('.menu-label').getByText('Add to Scene', { exact: true }).click();
  await expect(hierarchyRows().getByText('Badge', { exact: true })).toBeVisible();
  await hierarchyRows().getByText('Cube', { exact: true }).click();
  await inspector().getByRole('button', { name: 'Add Component' }).click();
  await page.keyboard.type('slide');
  await page.locator('.add-item', { hasText: 'Slide' }).click();
  await clickMenu('file.save');
  await expect
    .poll(() => readFileSync(join(root, 'public/scenes/Main.scene.json'), 'utf8'))
    .toContain('script:slide');
  // Another project edits this prefab. The saved instance in Main still has scale 1.
  writeFileSync(join(moved, 'assets/Badge.prefab.json'), badge(2));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await hierarchyRows().getByText('Badge', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Scale X' })).toHaveValue('2');
  const game = await playSingle();
  const verify = async () => {
    await expect(game.locator('body')).toHaveAttribute('data-result', 'Cube,42,true', {
      timeout: 15000,
    });
    await expect(game.locator('body')).toHaveAttribute('data-api', '10');
    expect(
      await game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        return pc.app.root.findByName('Badge')?.getLocalScale().x;
      }),
    ).toBe(2);
  };
  await verify();
  const vite = await import('vite');
  const config = gameConfig(root);
  const previous = process.env.EASEL_USER_DATA_DIR;
  process.env.EASEL_USER_DATA_DIR = join(temp, 'user-data');
  try {
    const dev = await vite.createServer({
      ...config,
      server: {
        host: '127.0.0.1',
        port: 0,
        fs: { allow: [root, join(process.cwd(), 'node_modules')] },
      },
    });
    try {
      await dev.listen();
      await game.goto(dev.resolvedUrls!.local[0]!);
      await verify();
    } finally {
      await dev.close();
    }
    await vite.build(config);
  } finally {
    if (previous === undefined) delete process.env.EASEL_USER_DATA_DIR;
    else process.env.EASEL_USER_DATA_DIR = previous;
  }
  const preview = await vite.preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  try {
    await game.goto(preview.resolvedUrls!.local[0]!);
    await verify();
  } finally {
    await preview.close();
  }
  await game.close();
  await clickMenu('file.packages');
  await click('Remove');
  await expect(linked).toHaveCount(0);
  expect(readFileSync(join(moved, 'assets/number.json'), 'utf8')).toBe('21');
  expect(existsSync(join(root, 'public/__packages'))).toBe(false);
});

test('previews Rapier colliders and drops a cube in Play, Vite dev and a build', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const add = async (label: string): Promise<void> => {
    await inspector().getByRole('button', { name: 'Add Component' }).click();
    await page.locator('.add-row').getByText('Physics', { exact: true }).click();
    await page.locator('.add-row').getByText(label, { exact: true }).click();
  };
  await hierarchyRows().getByText('Ground', { exact: true }).click();
  await add('Collider');
  const canvas = page.locator('.viewport-canvas');
  const enabled = inspector().getByLabel('Collider enabled');
  await enabled.uncheck();
  const plain = await canvas.screenshot();
  await enabled.check();
  await expect.poll(async () => plain.equals(await canvas.screenshot())).toBe(false);
  await page.getByRole('button', { name: 'Gizmo options' }).click();
  await page.getByRole('checkbox', { name: 'Colliders' }).uncheck();
  await page.keyboard.press('Escape');
  await expect.poll(async () => plain.equals(await canvas.screenshot())).toBe(true);

  await hierarchyRows().getByText('Cube', { exact: true }).click();
  await inspector().getByLabel('Position Y').fill('3');
  await add('Collider');
  await add('Rigidbody');
  await clickMenu('file.scene-settings');
  const settings = page.getByRole('dialog', { name: 'Scene Settings' });
  await settings.getByRole('button', { name: 'Physics', exact: true }).click();
  await settings.getByLabel('Gravity Y').fill('-6.25');
  await settings.getByRole('button', { name: 'Save 1 change' }).click();
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(settings).toHaveCount(0);
  await clickMenu('file.save');
  await expect(page.locator('.scene-row')).toHaveText('Main');
  const game = await playSingle();
  const landed = () =>
    game.evaluate(() => {
      const { pc } = window as unknown as { pc?: { app: AppBase & { physics: Physics } } };
      const cube = pc?.app.root.findByName('Cube');
      return [pc?.app.physics?.world.gravity.y, cube && Math.round(cube.getPosition().y * 10)];
    });
  await expect.poll(landed, { timeout: 15000 }).toEqual([-6.25, 10]);

  const vite = await import('vite');
  const config = gameConfig(root);
  const dev = await vite.createServer({
    ...config,
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: { allow: [root, join(process.cwd(), 'node_modules')] },
    },
  });
  try {
    await dev.listen();
    await game.goto(dev.resolvedUrls!.local[0]!);
    await expect.poll(landed, { timeout: 15000 }).toEqual([-6.25, 10]);
    await game.goto('about:blank');
  } finally {
    await dev.close();
  }
  await vite.build(config);
  const preview = await vite.preview({
    root,
    preview: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  try {
    await game.goto(preview.resolvedUrls!.local[0]!);
    await expect.poll(landed, { timeout: 15000 }).toEqual([-6.25, 10]);
  } finally {
    await preview.close();
  }
});

test('runs a built project with the same settings, helpers and imported engine as Play', async () => {
  const root = join(temp, 'New Game');
  await createProject(root);
  await expect(page.locator('.scene-row')).toHaveText('Main');
  mkdirSync(join(root, 'public/scripts'));
  writeFileSync(join(root, 'public/number.json'), '{"value":20}');
  writeFileSync(join(root, 'public/math.mjs'), 'export const twice = x => 2 * x;');
  writeFileSync(join(root, 'public/vendor.js'), 'window.total += 2;');
  writeFileSync(
    join(root, 'src/scripts/init.ts'),
    `
    import { twice } from 'math';
    window.total = twice(window.pc.app.assets.find('number.json').resource.value);
  `,
  );
  writeFileSync(
    join(root, 'public/scripts/check.mjs'),
    `
    import { Script } from 'playcanvas';
    window.shared = Script === window.pc.Script;
  `,
  );
  const settings = {
    resolution: 'fixed',
    width: 720,
    maxPixelRatio: 1,
    importMap: { imports: { math: '/math.mjs' } },
    preload: ['number.json'],
    scriptOrder: ['src/scripts/init.ts'],
  };
  writeFileSync(join(root, 'public/game-settings.json'), JSON.stringify(settings));

  const vite = await import('vite');
  await vite.build(gameConfig(root));
  const server = await vite.preview({
    root,
    preview: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  try {
    const url = server.resolvedUrls!.local[0]!;
    const scriptOrder = [...settings.scriptOrder, new URL('vendor.js', url).href];
    const config = JSON.stringify({ ...settings, scriptOrder });
    writeFileSync(join(root, 'dist/game-settings.json'), config);
    writeFileSync(join(root, 'public/game-settings.json'), config);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
    await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
    await expect(page.locator('.asset-tile', { hasText: 'number.json' })).toBeVisible();
    const game = await playSingle();
    const result = () =>
      game.evaluate(() => {
        const { total, shared, pc } = window as unknown as {
          total: number;
          shared: boolean;
          pc?: { app: AppBase };
        };
        return [total, shared, pc?.app.root.findByName('Cube')?.name];
      });
    await expect(game.locator('#message')).toHaveText('');
    await expect.poll(result).toEqual([42, true, 'Cube']);
    await expect(game.getByRole('button', { name: 'Start game' })).toBeVisible();
    await game.goto(url);
    await expect(game.locator('#app')).toHaveAttribute('width', '720');
    await expect.poll(result).toEqual([42, true, 'Cube']);
    await game.locator('#game-ui select').selectOption('es-ES');
    await game.getByRole('button', { name: 'Empezar' }).click();
    await expect(game.locator('#game-ui strong')).toHaveText(/\d+,[1-9]/);
  } finally {
    await server.close();
  }
});

test('saves game settings and uses them in Play', async () => {
  await clickMenu('file.game-settings');
  const dialog = page.getByRole('dialog', { name: 'Game Settings' });
  await dialog.getByLabel('Resolution').selectOption('fixed');
  await dialog.getByLabel('Width').fill('640');
  await dialog.getByLabel('Max pixel ratio').fill('1');
  await dialog.getByLabel('Keyboard').uncheck();
  await dialog.getByRole('button', { name: 'Save 4 changes' }).click();
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await dialog.getByLabel('Height').fill('480');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toHaveCount(0);
  await clickMenu('file.game-settings');
  await expect(dialog.getByLabel('Width')).toHaveValue('640');
  await expect(dialog.getByLabel('Height')).toHaveValue('720');
  await dialog.getByRole('button', { name: 'Close' }).click();
  const game = await playSingle();
  await expect(game.locator('#game')).toHaveAttribute('width', '640', { timeout: 30000 });
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc?: { app: { keyboard: unknown } } };
        return !!pc && !pc.app.keyboard;
      }),
    )
    .toBe(true);
});

test('previews moving particles and sends edited curves and gradients to Play', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Particle System' }).click();
  const enabled = inspector().getByLabel('Particle System enabled');
  await enabled.uncheck();
  const canvas = page.locator('.viewport-canvas');
  const empty = await canvas.screenshot();
  await enabled.check();
  await expect.poll(async () => empty.equals(await canvas.screenshot())).toBe(false);
  const frame = await canvas.screenshot();
  await expect.poll(async () => frame.equals(await canvas.screenshot())).toBe(false);
  await enabled.uncheck();
  await expect.poll(async () => empty.equals(await canvas.screenshot())).toBe(true);
  await enabled.check();

  const button = (name: string) => inspector().getByRole('button', { name, exact: true });
  await button('Smoke').click();
  await button('Size').click();
  await button('Add Size key').click();
  await page.keyboard.press('Delete');
  await expect(button('Size key 3')).toHaveCount(0);
  await button('Add Size key').click();
  const graph = inspector().locator('.curve-editor:popover-open .curve-plot');
  const box = (await graph.boundingBox())!;
  await button('Size key 2').hover();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.5, { steps: 4 });
  await page.mouse.up();
  const time = inspector().getByLabel('Size Time', { exact: true });
  expect(Number(await time.inputValue())).toBeCloseTo(0.75, 2);
  await page.keyboard.press('Control+Z');
  await expect(time).toHaveValue('0.5');
  await inspector().getByLabel('Size Value', { exact: true }).fill('2');
  await inspector().getByLabel('Size Value', { exact: true }).press('Enter');
  await page.keyboard.press('Escape');
  await button('Color').click();
  await button('Add Color stop').click();
  await button('Stop Color').click();
  await inspector().getByRole('textbox', { name: 'Hex' }).fill('#00ff00');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await button('Restart Preview').click();
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await inspector().getByLabel('Position Z').fill('5');
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        const object = pc?.app?.root.findByName('Particle System') as Entity;
        const system = object?.particlesystem;
        return {
          lifetime: system?.lifetime,
          size: system?.scaleGraph?.value(0.5),
          color: system?.colorGraph?.value(0.5),
          playing: system?.isPlaying(),
        };
      }),
    )
    .toEqual({ lifetime: 3, size: 2, color: [0, 1, 0], playing: true });
});

test('edits named sounds and plays spatial audio from the camera listener', async () => {
  // A second of silent mono PCM at 8 kHz, so the real decoder can load a small fixture.
  const wav = Buffer.alloc(8044, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(8036, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(8000, 40);
  writeProjectFile('public/motor.wav', wav);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
  await expect(page.locator('.asset-tile', { hasText: 'motor.wav' })).toBeVisible();
  await hierarchyRows().getByText('Cube', { exact: true }).click();
  await page.getByRole('button', { name: 'Add Component' }).click();
  await page.locator('.add-row').getByText('Audio', { exact: true }).click();
  await page.locator('.add-row').getByText('Sound', { exact: true }).click();
  await inspector().getByLabel('3D Sound').check();
  await inspector().getByRole('button', { name: 'Add Slot' }).click();
  await inspector().getByRole('button', { name: 'Rename Slot' }).click();
  const rename = inspector().locator('.inline-rename');
  await rename.fill('Motor');
  await rename.press('Enter');
  await chooseFile('Audio', 'motor.wav');
  await inspector().getByLabel('Volume', { exact: true }).fill('0.4');
  await inspector().getByLabel('Pitch', { exact: true }).fill('1.5');
  await inspector().getByLabel('Loop', { exact: true }).check();
  await inspector().getByLabel('Autoplay', { exact: true }).check();
  await inspector().getByLabel('Reference Distance').fill('2');
  await inspector().getByLabel('Max Distance').fill('18');
  await inspector().getByLabel('Rolloff Factor').fill('0.7');
  await inspector().getByRole('button', { name: 'Add Slot' }).click();
  await inspector().getByRole('button', { name: 'Remove slot Slot', exact: true }).click();

  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await positionX().fill('4');
  await page.getByRole('button', { name: 'Add Component' }).click();
  await page.locator('.add-row').getByText('Audio', { exact: true }).click();
  await page.locator('.add-row').getByText('Audio Listener', { exact: true }).click();
  const file = join(temp, 'Test Game', 'public', 'Sounds.scene.json');
  await answerDialogs(file);
  await clickMenu('file.save-as');
  await expect(page.locator('.scene-row')).toHaveText('Sounds');
  await clickMenu('file.new');
  await clickMenu('file.open');
  await expect(hierarchyRows()).toHaveText(['Cube', 'Camera']);

  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await game.locator('#game').click();
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        const cube = pc.app.root.findByName('Cube') as Entity;
        const camera = pc.app.root.findByName('Camera') as Entity;
        const sound = cube?.sound;
        const slot = sound?.slot('Motor');
        const voice = slot?.instances[0] as SoundInstance3d | undefined;
        return {
          slots: Object.keys(sound?.slots ?? {}),
          playing: slot?.isPlaying,
          volume: voice?.volume,
          pitch: voice?.pitch,
          loop: voice?.loop,
          refDistance: voice?.refDistance,
          maxDistance: voice?.maxDistance,
          rollOffFactor: voice?.rollOffFactor,
          listening: camera?.audiolistener?.enabled,
          listenerX: pc.app.soundManager.listener.getPosition().x,
        };
      }),
    )
    .toEqual({
      slots: ['Motor'],
      playing: true,
      volume: 0.4,
      pitch: 1.5,
      loop: true,
      refDistance: 2,
      maxDistance: 18,
      rollOffFactor: 0.7,
      listening: true,
      listenerX: 4,
    });
});

test('displays and picks PLY and SOG splats and applies scene quality settings in Play', async () => {
  // Each fixture contains one large point at the origin.
  const ply = 'point.ply';
  const sog = 'point.sog';
  for (const file of [ply, sog]) {
    writeProjectFile('public/' + file, readFileSync(join('e2e', 'fixtures', file)));
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
  await expect(page.locator('.asset-tile', { hasText: sog })).toBeVisible();
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Create Empty' }).click();
  await page.getByRole('button', { name: 'Add Component' }).click();
  await page.locator('.add-row').getByText('Rendering', { exact: true }).click();
  await page.locator('.add-row').getByText('GSplat', { exact: true }).click();

  const canvas = page.locator('.viewport-canvas');
  const selected = page.locator('.hierarchy [role="treeitem"].selected');
  const selectAtCenter = async (): Promise<void> => {
    const center = await canvasCenter();
    await canvas.click({ position: { x: 5, y: 5 } });
    await expect(selected).toHaveCount(0);
    await expect
      .poll(async () => {
        await page.mouse.click(center.x, center.y);
        return selected.allTextContents();
      })
      .toEqual(['GameObject']);
  };
  await chooseFile('Splat', ply);
  await selectAtCenter();
  await chooseFile('Splat', 'None');
  const center = await canvasCenter();
  await canvas.click({ position: { x: 5, y: 5 } });
  await page.mouse.click(center.x, center.y);
  await expect(selected).toHaveCount(0);
  await hierarchyRows().getByText('GameObject', { exact: true }).click();
  await chooseFile('Splat', sog);
  await selectAtCenter();
  await page.locator('.asset-tile', { hasText: sog }).click();
  await page.keyboard.press('F2');
  await page.keyboard.type('scan');
  await page.keyboard.press('Enter');
  await expect(page.locator('.asset-tile', { hasText: 'scan.sog' })).toBeVisible();
  await hierarchyRows().getByText('GameObject', { exact: true }).click();
  await expect(referenceField('Splat')).toHaveAttribute('aria-label', 'Splat: scan.sog');
  await inspector().getByLabel('Cast Shadows', { exact: true }).check();

  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const cameraZ = page.getByRole('textbox', { name: 'Position Z' });
  await cameraZ.fill('5');
  await cameraZ.press('Enter');
  await clickMenu('file.scene-settings');
  const settings = page.getByRole('dialog', { name: 'Scene Settings' });
  await settings.getByRole('button', { name: 'GSplat', exact: true }).click();
  await settings.getByLabel('Splat Sorting').selectOption('cpu');
  await settings.getByLabel('Min Pixel Size').fill('3.5');
  await settings.getByLabel('Min Contribution (GPU)').fill('4');
  await settings.getByLabel('Opacity Cutoff').fill('0.12');
  await settings.getByRole('button', { name: 'Save 4 changes' }).click();
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(settings).toHaveCount(0);

  const file = join(temp, 'Test Game', 'public', 'Splats.scene.json');
  await answerDialogs(file);
  await clickMenu('file.save-as');
  await expect(page.locator('.scene-row')).toHaveText('Splats');
  await clickMenu('file.new');
  await clickMenu('file.open');
  await expect(hierarchyRows()).toHaveText(['GameObject', 'Camera']);

  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  expect(
    await game.evaluate(() => {
      const { pc } = window as unknown as {
        pc: { app: AppBase; GSPLAT_RENDERER_RASTER_CPU_SORT: number };
      };
      const scan = pc.app.root.findByName('GameObject') as Entity;
      const { gsplat } = pc.app.scene;
      return {
        splats: scan.gsplat?.resource?.numSplats,
        shadows: scan.gsplat?.castShadows,
        cpuSort: gsplat.renderer === pc.GSPLAT_RENDERER_RASTER_CPU_SORT,
        minPixelSize: gsplat.minPixelSize,
        minContribution: gsplat.minContribution,
        alphaClipForward: gsplat.alphaClipForward,
      };
    }),
  ).toEqual({
    splats: 1,
    shadows: true,
    cpuSort: true,
    minPixelSize: 3.5,
    minContribution: 4,
    alphaClipForward: 0.12,
  });
  await expect
    .poll(async () => {
      const bytes = await game.locator('#game').screenshot();
      return game.evaluate(async (png) => {
        const image = await createImageBitmap(
          await (await fetch('data:image/png;base64,' + png)).blob(),
        );
        const canvas = new OffscreenCanvas(1, 1);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, image.width >> 1, image.height >> 1, 1, 1, 0, 0, 1, 1);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        return g! > r! + 40 && g! > b! + 40;
      }, bytes.toString('base64'));
    })
    .toBe(true);
});

test('builds a skybox from scene settings and draws a spot light in Play', async () => {
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    return canvas.toDataURL().split(',')[1]!;
  });
  mkdirSync(join(temp, 'Test Game', 'public'), { recursive: true });
  writeFileSync(join(temp, 'Test Game', 'public', 'face.png'), Buffer.from(png, 'base64'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
  await expect(page.locator('.asset-tile', { hasText: 'face.png' })).toBeVisible();
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await page.getByRole('button', { name: 'Add Component' }).click();
  await page.locator('.add-row', { hasText: 'Rendering' }).click();
  await page.locator('.add-row', { hasText: 'Light' }).click();
  await inspector().getByLabel('Type', { exact: true }).selectOption('spot');
  await inspector().getByLabel('Outer Cone').fill('26');
  await chooseFile('Cookie', 'face.png');
  await clickMenu('file.scene-settings');
  const dialog = page.getByRole('dialog', { name: 'Scene Settings' });
  await dialog.getByLabel('Exposure').fill('1.5');
  await dialog.getByRole('button', { name: 'Save 1 change' }).click();
  await dialog.getByRole('button', { name: 'Skybox' }).click();
  for (const face of ['+X', '-X', '+Y', '-Y', '+Z', '-Z'])
    await dialog.getByRole('combobox', { name: face, exact: true }).selectOption('face.png');
  await dialog.getByLabel('Intensity').fill('2');
  await dialog.getByRole('button', { name: 'Save 7 changes' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        const { scene, root } = pc.app;
        return [
          scene.skybox?.cubemap,
          scene.skybox?.width,
          scene.skyboxIntensity,
          scene.exposure,
          (root.findComponent('light') as { outerConeAngle: number } | null)?.outerConeAngle,
          (root.findComponent('light') as { cookie?: { width: number } } | null)?.cookie?.width,
        ];
      }),
    )
    .toEqual([true, 4, 2, 1.5, 26, 4]);
});

test('bakes static lighting and occlusion once and restores the texture in Play', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await inspector().getByLabel('Lightmapped').check();
  await page.getByRole('button', { name: 'Add Component' }).click();
  await page.locator('.add-row', { hasText: 'Rendering' }).click();
  await page.locator('.add-row', { hasText: 'Light' }).click();
  await inspector().getByLabel('Bake', { exact: true }).check();
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await clickMenu('file.scene-settings');
  const dialog = page.getByRole('dialog', { name: 'Scene Settings' });
  await dialog.getByRole('button', { name: 'Baking' }).click();
  await dialog.getByLabel('AO Samples').fill('4');
  await dialog.getByText('Bake Lightmaps', { exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled({
    timeout: 15000,
  });
  await dialog.getByRole('button', { name: 'Close' }).click();
  const file = join(temp, 'Test Game', 'public', 'Lit.scene.json');
  await answerDialogs(file);
  await clickMenu('file.save-as');
  await expect(page.locator('.scene-row')).toHaveText('Lit');
  const saved = JSON.parse(readFileSync(file, 'utf8')) as {
    settings: { lightmap: string };
    objects: { id: string }[];
  };
  const maps = JSON.parse(readFileSync(join(dirname(file), saved.settings.lightmap), 'utf8')) as {
    maps: Record<string, { parts: { size: number; data: string }[] }>;
  };
  const part = maps.maps[saved.objects[0]!.id]!.parts[0]!;
  const bytes = Buffer.from(part.data, 'base64');
  expect(bytes.length).toBe(part.size ** 2 * 4);
  expect(bytes.some((b, i) => i % 4 !== 3 && b > 0)).toBe(true);
  await clickMenu('file.new');
  await clickMenu('file.open');
  await expect(hierarchyRows()).toHaveText(['Cube', 'Camera']);
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as {
          pc: { app: AppBase; MeshInstance: { lightmapParamNames: string[] } };
        };
        const render = pc.app.root.findComponent('render') as RenderComponent;
        const parameter = render.meshInstances[0]!.getParameter(
          pc.MeshInstance.lightmapParamNames[0]!,
        ) as { data: { width: number } } | undefined;
        return [parameter?.data.width, render.lightmapped, pc.app.lightmapper?.stats.lightmapCount];
      }),
    )
    .toEqual([part.size, false, 0]);
  await game.close();
  await clickMenu('file.scene-settings');
  await dialog.getByRole('button', { name: 'Baking' }).click();
  await dialog.getByText('Clear Lightmaps').click();
  await dialog.getByRole('button', { name: 'Save 1 change' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await clickMenu('file.save');
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('"lightmap": null');
  expect(existsSync(join(dirname(file), saved.settings.lightmap))).toBe(true);
});

test('loads plain code in order with mapped imports from source and public modules', async () => {
  writeProjectFile('src/scripts/setup.ts', "import { value } from 'math'; window.order = [value];");
  writeProjectFile('public/lib/math.mjs', 'export const value = 42;');
  writeProjectFile(
    'public/scripts/check.mjs',
    "import { value } from 'math'; window.order.push(value + 1);",
  );
  writeProjectFile('public/scripts/global.js', 'window.order.push(44);');
  writeProjectFile(
    'public/game-settings.json',
    JSON.stringify({
      scriptOrder: ['src/scripts/setup.ts'],
      importMap: { imports: { math: '/lib/math.mjs' } },
    }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await expect
    .poll(async () => {
      await clickMenu('file.game-settings');
      await page.getByRole('button', { name: 'Scripts', exact: true }).click();
      const text = await page.getByLabel('Import map').inputValue();
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      return text;
    })
    .toContain('math');
  const game = await playSingle();
  await expect
    .poll(() => game.evaluate(() => (window as unknown as { order: number[] }).order))
    .toEqual([42, 43, 44]);
});

test('groups scripts and drags them into the load order', async () => {
  writeProjectFile('public/scripts/first.js', '(window.order ??= []).push(1);');
  writeProjectFile('public/scripts/second.js', '(window.order ??= []).push(2);');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  const dialog = page.getByRole('dialog', { name: 'Game Settings' });
  // The new files are listed once the folder has been read again.
  await expect
    .poll(async () => {
      await clickMenu('file.game-settings');
      await dialog.getByRole('button', { name: 'Scripts', exact: true }).click();
      const count = await dialog.locator('.script-row', { hasText: 'public/scripts/' }).count();
      await dialog.getByRole('button', { name: 'Close' }).click();
      return count;
    })
    .toBe(2);
  await clickMenu('file.game-settings');
  await dialog.getByRole('button', { name: 'Scripts', exact: true }).click();
  const second = dialog.locator('.script-row', { hasText: 'public/scripts/second.js' });
  const first = dialog.locator('.script-row', { hasText: 'public/scripts/first.js' });
  await second.dragTo(first, { targetPosition: { x: 40, y: 2 } });
  await dialog.getByLabel('Group name', { exact: true }).fill('Setup');
  await dialog.getByLabel('Group name', { exact: true }).press('Enter');
  await first.dragTo(dialog.locator('.script-group-header'));
  await expect(dialog.locator('.script-group .script-path')).toHaveText([
    'public/scripts/first.js',
  ]);
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Boot');
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).press('Enter');
  await saveGameSettings(dialog);
  const saved = JSON.parse(
    readFileSync(join(temp, 'Test Game', 'public/game-settings.json'), 'utf8'),
  ) as { scriptOrder: string[]; scriptGroups: unknown };
  expect(saved.scriptGroups).toEqual([{ name: 'Boot', scripts: ['public/scripts/first.js'] }]);
  expect(saved.scriptOrder.slice(0, 2)).toEqual([
    'public/scripts/first.js',
    'public/scripts/second.js',
  ]);

  await clickMenu('file.game-settings');
  await dialog.getByRole('button', { name: 'Scripts', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Boot' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('preloads an unused asset before helper code and shows progress until the scene is ready', async () => {
  writeProjectFile('public/data.json', '{"score":17}');
  writeProjectFile(
    'src/scripts/read.js',
    `
    window.startScore = window.pc.app.assets.find('data.json').resource.score;
    await new Promise(resolve => window.continueLoading = resolve);
  `,
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
  await expect(page.locator('.asset-tile', { hasText: 'data.json' })).toBeVisible();
  await clickMenu('file.game-settings');
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Loading', { exact: true }).first().click();
  await dialog.getByLabel('Title').fill('Preparing');
  await dialog.getByLabel('data.json').check();
  await saveGameSettings(dialog);
  const game = await playSingle();
  await expect(game.locator('#loading-screen')).toContainText('Preparing 25%');
  await expect
    .poll(() => game.evaluate(() => (window as unknown as { startScore: number }).startScore))
    .toBe(17);
  await game.evaluate(() =>
    (window as unknown as { continueLoading: () => void }).continueLoading(),
  );
  await expect(game.locator('#loading-screen')).toHaveCount(0);
});

test('creates a render layer and assigns it to a mesh in Play', async () => {
  await clickMenu('file.game-settings');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Render Layers' }).click();
  await dialog.getByLabel('Layer name').fill('Effects');
  await dialog.getByLabel('Layer name').press('Enter');
  await dialog.getByLabel('Effects transparent sort').selectOption('none');
  await saveGameSettings(dialog);
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await inspector().getByLabel('World').uncheck();
  await inspector().getByLabel('Effects').check();
  const game = await playSingle();
  await expect(game.locator('#message')).toContainText('No camera');
  expect(
    await game.evaluate(() => {
      const { pc } = window as unknown as { pc: { app: AppBase } };
      const mesh = pc.app.root.findComponent('render') as RenderComponent;
      return mesh.layers.map((id) => pc.app.scene.layers.getLayerById(id)?.name);
    }),
  ).toEqual(['Effects']);
});

test('combines two cubes in one batch on the first frame', async () => {
  await clickMenu('file.game-settings');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Batch Groups' }).click();
  await dialog.getByLabel('Batch group name').fill('Blocks');
  await dialog.getByLabel('Batch group name').press('Enter');
  await saveGameSettings(dialog);
  for (let i = 0; i < 2; i++) {
    await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
    await inspector().getByLabel('Batch Group').selectOption('Blocks');
  }
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const game = await playSingle();
  await expect(game.locator('#message')).toHaveText('');
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        return [
          pc.app.root.findComponents('render').length,
          pc.app.scene.layers.getLayerByName('World')?.meshInstances.length,
        ];
      }),
    )
    .toEqual([2, 1]);
});

async function playSingle(): Promise<Page> {
  const opened = app.waitForEvent('window');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const game = await opened;
  await expect(game.locator('#game')).toBeVisible({ timeout: 30_000 });
  return game;
}

/** Picks how many instances each Play window runs from the menu of the arrow next to Play. */
async function chooseInstances(label: '1 instance' | '2 instances'): Promise<void> {
  await page.getByRole('button', { name: 'Play instances' }).click();
  await page.getByRole('menuitemradio', { name: label }).click();
}

async function playPair(start: () => Promise<void>) {
  await expect(page.getByRole('button', { name: 'Play instances' })).toHaveAttribute(
    'title',
    /: 1\./,
  );
  await chooseInstances('2 instances');
  await start();
  // Playwright lists pages, including both games and the divider. Find their native window.
  await expect
    .poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length))
    .toBe(2);
  await expect
    .poll(() => app.windows().filter((game) => game.url().includes('/__easel/play/')).length)
    .toBe(2);
  const win = await app.evaluateHandle(({ BaseWindow }) =>
    BaseWindow.getAllWindows().find((win) => win.contentView.children.length === 3)!,
  );
  const urls = await win.evaluate((win) =>
    win.contentView.children
      .slice(0, 2)
      .map((view) => (view as Electron.WebContentsView).webContents.getURL()),
  );
  const panes = urls.map((url) => app.windows().find((game) => game.url() === url)!);
  for (const game of panes) {
    await expect(game.getByRole('button', { name: /Console/ })).toBeVisible({ timeout: 30_000 });
    expect(await game.evaluate(() => 'easel' in window)).toBe(false);
  }
  return { win, left: panes[0]!, right: panes[1]! };
}

test('keeps Play cookies and storage per player across restarts and layouts', async () => {
  const first = await playSingle();
  await first.evaluate(() => {
    document.cookie = 'player=one; Max-Age=3600; Path=/';
    localStorage.setItem('save', 'first');
  });
  const saved = (game: Page) =>
    game.evaluate(() => [document.cookie, localStorage.getItem('save')]);
  const second = await playSingle();
  expect(await saved(second)).toEqual(['', null]);
  await second.evaluate(() => {
    document.cookie = 'player=two; Max-Age=3600; Path=/';
    localStorage.setItem('save', 'second');
  });
  expect(await saved(first)).toEqual(['player=one', 'first']);

  await app.close();
  await launch();
  await switchWindow(() => page.locator('.project-row .project-open').click());
  const { win, left, right } = await playPair(() => clickMenu('edit.play'));
  expect(await saved(left)).toEqual(['player=one', 'first']);
  expect(await saved(right)).toEqual(['player=two', 'second']);

  // A concurrent window uses player 3. Closing the pair frees both original players.
  await chooseInstances('1 instance');
  const third = await playSingle();
  expect(await saved(third)).toEqual(['', null]);
  await win.evaluate((win) => win.close());
  await expect.poll(() => left.isClosed() && right.isClosed()).toBe(true);
  expect(await saved(await playSingle())).toEqual(['player=one', 'first']);
  expect(await saved(await playSingle())).toEqual(['player=two', 'second']);
});

test('keeps the dragged Play split proportional when the window resizes', async () => {
  const { win, left, right } = await playPair(() => clickMenu('edit.play'));
  const widths = () => Promise.all([left, right].map((game) => game.evaluate(() => innerWidth)));
  await win.evaluate((win) => win.setContentSize(1006, 600));
  await expect.poll(widths).toEqual([500, 500]);
  await right.locator('#game').click();
  const drag = (dx: number) =>
    win.evaluate((win, dx) => {
      const divider = win.contentView.children[2] as Electron.WebContentsView;
      const contents = divider.webContents;
      contents.focus();
      const press = { button: 'left', x: 2, y: 100, clickCount: 1 } as const;
      contents.sendInputEvent({ type: 'mouseDown', ...press });
      contents.sendInputEvent({
        type: 'mouseMove',
        modifiers: ['leftbuttondown'],
        x: 2 + dx,
        y: 100,
      });
      contents.sendInputEvent({ type: 'mouseUp', ...press });
    }, dx);
  await drag(-200);
  await expect.poll(widths).toEqual([300, 700]);
  await win.evaluate((win) => win.setContentSize(806, 600));
  await expect.poll(widths).toEqual([240, 560]);
  await expect
    .poll(() => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL()))
    .toBe(right.url());

  await drag(600);
  await expect.poll(widths).toEqual([720, 80]);
  await drag(-800);
  await expect.poll(widths).toEqual([80, 720]);
});

test('plays side by side with independent developer tools and reload', async () => {
  const { win, left, right } = await playPair(() =>
    page.getByRole('button', { name: 'Play', exact: true }).click(),
  );
  await win.evaluate((win) => win.setContentSize(1001, 600));
  const size = (game: Page) => game.evaluate(() => [innerWidth, innerHeight]);
  await expect.poll(() => size(left)).toEqual([498, 600]);
  await expect.poll(() => size(right)).toEqual([497, 600]);

  const press = async (game: Page, key: string): Promise<void> => {
    await game.locator('#game').click();
    await expect
      .poll(() => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL()))
      .toBe(game.url());
    await app.evaluate(({ webContents }, keyCode) => {
      const focused = webContents.getFocusedWebContents()!;
      focused.sendInputEvent({ type: 'keyDown', keyCode });
      focused.sendInputEvent({ type: 'keyUp', keyCode });
    }, key);
  };
  await press(right, 'F12');
  await expect(right.getByRole('button', { name: /Console/ })).toBeHidden();
  await expect(left.getByRole('button', { name: /Console/ })).toBeVisible();
  await app.evaluate(({ webContents }) => {
    for (const contents of webContents.getAllWebContents()) {
      if (contents.isDevToolsOpened()) contents.closeDevTools();
    }
  });
  await expect(right.getByRole('button', { name: /Console/ })).toBeVisible();

  await right.evaluate(() => document.body.setAttribute('data-alive', 'yes'));
  await left.evaluate(() => document.body.setAttribute('data-alive', 'yes'));
  await press(left, 'F5');
  await expect(left.locator('body')).not.toHaveAttribute('data-alive', 'yes');
  await expect(left.getByRole('button', { name: /Console/ })).toBeVisible();
  await expect(right.locator('body')).toHaveAttribute('data-alive', 'yes');

  // Choose Inspect from the native context menu, which Playwright cannot click itself.
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function () {
      const inspect = this.items.find((item) => item.label === 'Inspect')!;
      (inspect.click as () => void)();
    };
  });
  await left.locator('#game').click({ button: 'right' });
  await expect(left.getByRole('button', { name: /Console/ })).toBeHidden();
  await expect(right.getByRole('button', { name: /Console/ })).toBeVisible();
  await switchWindow(() => clickMenu('file.projects'));
  await expect.poll(() => left.isClosed() && right.isClosed()).toBe(true);
});

test('plays the unsaved scene in windows of their own, as often as you like', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await page.getByRole('button', { name: 'Add Component' }).click();
  await page.keyboard.type('spin');
  await page.locator('.add-item', { hasText: 'Spin' }).click();
  await expect(page.getByRole('textbox', { name: 'Speed' })).toHaveValue('3');

  /** Clicks Play and waits until the script runs in the new window. */
  const play = async (): Promise<Page> => {
    const game = await playSingle();
    await expect(game.locator('#message')).toHaveText('', { timeout: 30_000 });
    const speed = await game.evaluate(() => {
      interface GameEntity {
        script?: { get: (name: string) => { speed: number } | null };
      }
      const { pc } = window as unknown as {
        pc: { app: { root: { findByName: (name: string) => GameEntity | null } } };
      };
      return pc.app.root.findByName('Camera')?.script?.get('spin')?.speed;
    });
    expect(speed).toBe(3);
    // Game code must not reach the editor's files.
    expect(await game.evaluate(() => 'easel' in window)).toBe(false);
    return game;
  };

  const first = await play();
  const second = await play();
  expect(app.windows()).toHaveLength(3);
  await first.close();
  await expect(second.locator('#game')).toBeVisible();

  // The games close with the project.
  await switchWindow(() => clickMenu('file.projects'));
  await expect.poll(() => app.windows().length).toBe(1);
});

test('shows edits in an open Play window without a restart', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await expect(hierarchyRows()).toHaveText(['Cube']);
  const game = await playSingle();
  await expect(game.locator('#message')).toContainText('No camera', { timeout: 30_000 });
  await game.evaluate(() => document.body.setAttribute('data-alive', 'yes'));
  const place = () =>
    game.evaluate(() => {
      const { pc } = window as unknown as { pc: { app: AppBase } };
      return pc.app.root.findByName('Cube')?.getPosition().x;
    });
  await positionX().fill('4');
  await expect.poll(place).toBe(4);
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await expect(game.locator('#message')).toHaveText('');
  await expect(game.locator('body')).toHaveAttribute('data-alive', 'yes');
});

test('previews a mesh while dragging and only adds it on drop', async () => {
  const canvas = page.locator('.viewport-canvas');
  const source = page.locator('.asset-tile', { hasText: 'Cylinder' });
  const center = await canvasCenter();
  // Compare the rendered mesh itself, without the placement ring.
  const image = () => canvas.screenshot({ style: '.drop-marker { visibility: hidden }' });
  const empty = await image();
  await dragOver(source, canvas);
  await expect(page.locator('.drop-marker')).toBeVisible();
  await expect.poll(async () => empty.equals(await image())).toBe(false);
  const first = await image();
  await page.mouse.move(center.x + 90, center.y, { steps: 5 });
  await expect.poll(async () => first.equals(await image())).toBe(false);
  await expect(hierarchyRows()).toHaveCount(0);
  await expect(page.locator('.scene-row')).toHaveText('Untitled');

  const tile = (await source.boundingBox())!;
  await page.mouse.move(tile.x + 5, tile.y + 5, { steps: 5 });
  await expect.poll(async () => empty.equals(await image())).toBe(true);
  await page.mouse.move(center.x + 90, center.y, { steps: 5 });
  await expect.poll(async () => empty.equals(await image())).toBe(false);
  await page.mouse.up();
  await expect(hierarchyRows()).toHaveText(['Cylinder']);
  await expect(page.getByRole('textbox', { name: 'Position Y' })).toHaveValue('0');
  await expect(positionX()).not.toHaveValue('0');
  await page.keyboard.press('Control+Z');
  await expect(hierarchyRows()).toHaveCount(0);
  await expect.poll(async () => empty.equals(await image())).toBe(true);
});

test('previews and drops a prefab on the ground or on the mesh under the cursor', async () => {
  writeProjectFile(
    'public/Crate.prefab.json',
    JSON.stringify({
      format: 'easel-prefab',
      version: 1,
      objects: [
        {
          id: 'a3d0c1e2-5b6f-4a7c-8d9e-0f1a2b3c4d01',
          name: 'Crate',
          parent: null,
          components: [
            { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
            { type: 'mesh-renderer', mesh: 'builtin:cube' },
          ],
        },
      ],
    }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  const prefab = page.locator('.asset-tile.prefab', { hasText: 'Crate' });
  const canvas = page.locator('.viewport-canvas');
  await expect(prefab).toBeVisible();
  const empty = await canvas.screenshot();
  await dragOver(prefab, canvas);
  await expect.poll(async () => empty.equals(await canvas.screenshot())).toBe(false);
  await expect(page.locator('.drop-marker')).toHaveCount(0);
  await expect(hierarchyRows()).toHaveCount(0);
  await page.mouse.up();
  await expect(hierarchyRows()).toHaveText(['Crate']);
  const positionY = page.getByRole('textbox', { name: 'Position Y' });
  await expect(positionY).toHaveValue('0');
  await page.keyboard.press('Control+Z');
  await expect(hierarchyRows()).toHaveCount(0);

  await page.locator('.project-folders .tree-row').filter({ hasText: 'Built-in' }).click();
  const cube = page.locator('.asset-tile', { hasText: 'Cube' });
  await cube.dblclick();
  await cube.dblclick();
  await expect(hierarchyRows()).toHaveText(['Cube', 'Cube (1)']);
  await positionY.fill('2');
  await positionY.press('Enter');
  await page.locator('.view-gizmo [data-part="top"] text').click();
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  await expect(prefab).toBeVisible();
  const surface = await canvas.screenshot();
  await dragOver(prefab, canvas);
  await expect.poll(async () => surface.equals(await canvas.screenshot())).toBe(false);
  await expect(hierarchyRows()).toHaveText(['Cube', 'Cube (1)']);
  await page.mouse.up();
  await expect(hierarchyRows()).toHaveText(['Cube', 'Cube (1)', 'Crate']);
  await expect.poll(async () => Number(await positionY.inputValue())).toBeCloseTo(2.5);

  await page.keyboard.press('Control+Z');
  await page.locator('.view-gizmo-label').click();
  await page.getByRole('radio', { name: 'Wireframe' }).click();
  await dragAndDrop(prefab, canvas);
  await expect(hierarchyRows()).toHaveText(['Cube', 'Cube (1)', 'Crate']);
  await expect.poll(async () => Number(await positionY.inputValue())).toBeCloseTo(2.5);
});

async function solidImage(color: string): Promise<Buffer> {
  const data = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 8, 8);
    return canvas.toDataURL();
  }, color);
  return Buffer.from(data.split(',')[1]!, 'base64');
}

test('packs selected images and marks the correct pixels in a sprite', async () => {
  writeProjectFile('public/run10.png', await solidImage('#ff0000'));
  writeProjectFile('public/run2.png', await solidImage('#00ff00'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  const tile = (key: string) => page.locator(`.asset-tile[data-key="${key}"]`);
  await tile('run10.png').click();
  await tile('run2.png').click({ modifiers: ['ControlOrMeta'] });
  await tile('run2.png').click({ button: 'right' });
  await page.getByText('Pack Texture Atlas', { exact: true }).click();
  await expect(tile('Atlas.sprite.json')).toBeVisible();
  const path = join(temp, 'Test Game', 'public', 'Atlas.sprite.json');
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    frames: { name: string; rect: number[]; source: string }[];
  };
  expect(data.frames.map((frame) => frame.name)).toEqual(['run2', 'run10']);
  expect(data.frames.map((frame) => frame.source)).toEqual(['run2.png', 'run10.png']);
  const png = readFileSync(join(temp, 'Test Game', 'public', 'Atlas.png')).toString('base64');
  const colors = await page.evaluate(
    async ({ png, frames }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return frames.map(({ rect }) =>
        Array.from(ctx.getImageData(rect[0]!, image.height - rect[1]! - 1, 1, 1).data),
      );
    },
    { png, frames: data.frames },
  );
  expect(colors).toEqual([
    [0, 255, 0, 255],
    [255, 0, 0, 255],
  ]);
  await tile('run2.png').click({ button: 'right' });
  await page.getByText('Create Sprite', { exact: true }).click();
  await expect(tile('run2.sprite.json')).toBeVisible();
  await tile('run2.sprite.json').dblclick();
  const editor = page.getByRole('dialog', { name: 'Sprite Editor' });
  await editor.getByLabel('Columns').fill('2');
  await editor.getByText('Replace frames').click();
  await editor.getByLabel('Mode').selectOption('sliced');
  await editor.getByLabel('Left', { exact: true }).fill('4');
  await editor.getByText('Apply').click();
  await expect(editor.getByRole('alert')).toContainText('center pixel');
  await editor.getByLabel('Left', { exact: true }).fill('1');
  await editor.getByLabel('Pivot X').fill('0.25');
  await editor.getByText('Later').click();
  await editor.getByText('Apply').click();
  await expect(editor).toHaveCount(0);
  await clickMenu('file.save');
  const sprite = join(temp, 'Test Game', 'public', 'run2.sprite.json');
  const read = (): unknown => {
    try {
      return JSON.parse(readFileSync(sprite, 'utf8'));
    } catch {
      return null; // It is being written.
    }
  };
  await expect.poll(read).toMatchObject({
    mode: 'sliced',
    frames: [
      { rect: [4, 0, 4, 8] },
      { rect: [0, 0, 4, 8], pivot: [0.25, 0.5], border: [1, 0, 0, 0] },
    ],
  });
  await page.keyboard.press('Control+Z');
  await clickMenu('file.save');
  await expect.poll(read).toMatchObject({ mode: 'simple', frames: [{ rect: [0, 0, 8, 8] }] });
});

test('shows a selected sprite in the scene and plays its frames in the game', async () => {
  writeProjectFile('public/hero.png', await solidImage('#ff00ff'));
  writeProjectFile(
    'public/Hero.sprite.json',
    JSON.stringify({
      format: 'easel-sprite',
      version: 1,
      texture: 'hero.png',
      pixelsPerUnit: 4,
      frames: [
        { name: 'idle', rect: [0, 0, 4, 8] },
        { name: 'walk', rect: [4, 0, 4, 8] },
      ],
    }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  const hero = page.locator('.asset-tile[data-key="Hero.sprite.json"]');
  await dragAndDrop(hero, page.locator('.viewport-canvas'));
  await expect(referenceField('Sprite')).toHaveAttribute('aria-label', 'Sprite: Hero');
  await page.keyboard.press('Control+Z');
  await expect(hierarchyRows()).toHaveCount(0);
  await hero.click({ button: 'right' });
  await page.getByText('Add to Scene', { exact: true }).click();
  await inspector().getByLabel('Frame', { exact: true }).selectOption('1');
  await inspector().getByLabel('Animated', { exact: true }).check();
  await inspector().getByLabel('Loop', { exact: true }).uncheck();
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  await inspector().getByLabel('Position Z').fill('5');
  const game = await playSingle();
  await expect
    .poll(() =>
      game.evaluate(() => {
        const { pc } = window as unknown as { pc: { app: AppBase } };
        const sprite = (pc?.app?.root.findByName('Hero') as Entity)?.sprite;
        return [sprite?.sprite?.frameKeys, sprite?.frame, sprite?.currentClip?.isPlaying];
      }),
    )
    .toEqual([['idle', 'walk'], 1, false]);
  // The unlit sprite should be visible without any scene lights.
  await expect
    .poll(async () => {
      const bytes = await game.locator('#game').screenshot();
      return game.evaluate(async (png) => {
        const image = await createImageBitmap(
          await (await fetch('data:image/png;base64,' + png)).blob(),
        );
        const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
        ctx.drawImage(image, image.width >> 1, image.height >> 1, 1, 1, 0, 0, 1, 1);
        image.close();
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return r! > g! + 100 && b! > g! + 100;
      }, bytes.toString('base64'));
    })
    .toBe(true);
});

test('updates a texture and the cubemaps that use it when the image changes', async () => {
  const faces = Array<string>(6).fill('face.png');
  writeProjectFile(
    'public/Sky.scene.json',
    JSON.stringify({
      format: 'easel-scene',
      version: 1,
      name: 'Sky',
      settings: { skybox: faces },
      objects: [],
    }),
  );
  writeProjectFile(
    'public/Lamp.prefab.json',
    JSON.stringify({
      format: 'easel-prefab',
      version: 1,
      objects: [
        {
          id: 'lamp',
          name: 'Lamp',
          parent: null,
          components: [{ type: 'light', lightType: 'point', cookieFaces: faces }],
        },
      ],
    }),
  );
  const replace = async (color: string) => {
    writeProjectFile('public/face.png', await solidImage(color));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  };
  await replace('red');
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  const images = page.locator('.asset-thumb img');
  await expect(images).toHaveCount(3);
  const before = await images.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('src')));
  expect(new Set(before).size).toBe(2);
  await replace('blue');
  await expect
    .poll(() =>
      images.evaluateAll(
        (nodes, old) => nodes.filter((node) => !old.includes(node.getAttribute('src'))).length,
        before,
      ),
    )
    .toBe(3);
});

test('renders materials, models, meshes and prefabs and follows their texture dependencies', async () => {
  const data = new TestBuffer();
  const POSITION = data.floats('VEC3', [-1, -1, 0, 1, -1, 0, 0, 1, 0], {
    min: [-1, -1, 0],
    max: [1, 1, 0],
  });
  const triangle = data.glb({
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION } }] }],
  });
  writeProjectFile('public/Triangle.glb', Buffer.from(triangle));
  writeProjectFile('public/Part.mesh.glb', Buffer.from(triangle));
  writeProjectFile('public/Broken.glb', 'bad');
  const { json, binary } = parseGlb(triangle);
  json.buffers![0]!.uri = 'positions.bin';
  writeProjectFile('public/Linked.gltf', JSON.stringify(json));
  writeProjectFile('public/positions.bin', Buffer.from(binary!));
  writeProjectFile(
    'public/Paint.material.json',
    JSON.stringify({
      format: 'easel-material',
      version: 1,
      unlit: true,
      colorMap: 'paint.png',
    }),
  );
  writeProjectFile(
    'public/Box.prefab.json',
    JSON.stringify({
      format: 'easel-prefab',
      version: 1,
      objects: [
        { id: 'root', name: 'Root', parent: null, components: [] },
        {
          id: 'box',
          name: 'Box',
          parent: 'root',
          components: [
            { type: 'transform', position: [100, 0, 0] },
            { type: 'mesh-renderer', mesh: 'builtin:cube', materials: ['Paint.material.json'] },
          ],
        },
      ],
    }),
  );
  const replace = async (color: string) => {
    writeProjectFile('public/paint.png', await solidImage(color));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  };
  await replace('red');
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  const pixel = (path: string) =>
    page.locator(`.asset-tile[data-key="${path}"] img`).evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.drawImage(img, 0, 0, 100, 100);
      return [...ctx.getImageData(50, 50, 1, 1).data];
    });
  await expect(page.locator('.asset-thumb img')).toHaveCount(6);
  await expect(page.locator('.asset-tile[data-key="Broken.glb"] svg')).toBeVisible();
  for (const path of ['Triangle.glb', 'Part.mesh.glb', 'Linked.gltf'])
    expect((await pixel(path))[3]).toBe(255);
  for (const path of ['Box.prefab.json', 'Paint.material.json'])
    expect(await pixel(path)).toEqual([255, 0, 0, 255]);
  await replace('blue');
  for (const path of ['Box.prefab.json', 'Paint.material.json'])
    await expect.poll(() => pixel(path)).toEqual([0, 0, 255, 255]);
  await page.locator('.asset-tile[data-key="Paint.material.json"]').click();
  await chooseFile('Color Map', 'None');
  for (const path of ['Box.prefab.json', 'Paint.material.json'])
    await expect.poll(() => pixel(path)).toEqual([255, 255, 255, 255]);
});

test('previews a material only over a mesh and drops it into the Inspector slot', async () => {
  writeProjectFile(
    'public/Red.material.json',
    JSON.stringify({
      format: 'easel-material',
      version: 1,
      color: [1, 0, 0],
      unlit: true,
    }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  const source = page.locator('.asset-tile', { hasText: 'Red' });
  const canvas = page.locator('.viewport-canvas');
  const center = await canvasCenter();
  const away = { x: center.x + 100, y: center.y };
  await page.mouse.click(away.x, away.y);
  await expect(inspector()).toContainText('Nothing selected');
  const original = await canvas.screenshot();
  await dragOver(source, canvas);
  await expect.poll(async () => original.equals(await canvas.screenshot())).toBe(false);
  const preview = await canvas.screenshot();
  await page.mouse.move(away.x, away.y, { steps: 5 });
  await expect.poll(async () => original.equals(await canvas.screenshot())).toBe(true);
  await page.mouse.move(center.x, center.y, { steps: 5 });
  await expect.poll(async () => preview.equals(await canvas.screenshot())).toBe(true);
  await page.mouse.up();
  await hierarchyRows().first().click();
  const slot = referenceField('Material');
  await expect(slot).toHaveAttribute('aria-label', 'Material: Red');
  await canvas.focus();
  await page.keyboard.press('Control+Z');
  await hierarchyRows().first().click();
  await expect(slot).toHaveAttribute('aria-label', 'Material: Default');
  await canvas.focus();
  await page.keyboard.press('Control+Y');
  await hierarchyRows().first().click();
  await expect(slot).toHaveAttribute('aria-label', 'Material: Red');
});

test('previews a Hierarchy move without changing the object until release', async () => {
  const canvas = page.locator('.viewport-canvas');
  const center = await canvasCenter();
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  const row = hierarchyRows().first();
  await expect(positionX()).toHaveValue('0');
  const original = await canvas.screenshot();
  await dragOver(row, canvas);
  await page.mouse.move(center.x + 90, center.y, { steps: 5 });
  await expect.poll(async () => original.equals(await canvas.screenshot())).toBe(false);
  await expect(page.locator('.drop-marker')).toHaveCount(0);
  await expect(positionX()).toHaveValue('0');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(async () => original.equals(await canvas.screenshot())).toBe(true);
  await expect(positionX()).toHaveValue('0');

  await dragOver(row, canvas);
  await page.mouse.move(center.x + 90, center.y, { steps: 5 });
  await page.mouse.up();
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await expect(positionX()).not.toHaveValue('0');
  await page.keyboard.press('Control+Z');
  await expect(positionX()).toHaveValue('0');
});

test('reparents by dragging in the Hierarchy', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.asset-tile', { hasText: 'Sphere' }).dblclick();
  const sphere = hierarchyRows().filter({ hasText: 'Sphere' });
  const cube = hierarchyRows().filter({ hasText: 'Cube' });
  await dragAndDrop(sphere, cube);
  await expect(sphere).toHaveAttribute('aria-level', '2');
  await expect(cube).toHaveAttribute('aria-expanded', 'true');
});

test('moves a component to another object by dragging, and copies it while C is held', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Create Empty' }).click();
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  const empty = hierarchyRows().filter({ hasText: 'GameObject' });
  const cube = hierarchyRows().filter({ hasText: 'Cube' });
  const header = page.locator('[data-type="mesh-renderer"] .component-header');
  const titles = page.locator('.component-title');

  // Pressed during the drag, so the browser has to report keys while dragging.
  await dragOver(header, empty);
  await page.keyboard.down('c');
  await expect(empty).toHaveClass(/drop-inside/);
  await expect(page.locator('.component-drag-ghost')).toHaveText('Copy Mesh Renderer');
  await page.mouse.up();
  await page.keyboard.up('c');
  await expect(titles).toHaveText(['Transform', 'Mesh Renderer']);
  await empty.click();
  await expect(titles).toHaveText(['Transform', 'Mesh Renderer']);

  // Undo selects what was selected before that step.
  await page.keyboard.press('Control+Z');
  await expect(cube).toHaveClass(/selected/);
  await empty.click();
  await expect(titles).toHaveText(['Transform']);
  await cube.click();
  await dragAndDrop(header, empty);
  await expect(titles).toHaveText(['Transform']);
  await expect(cube).toHaveClass(/selected/);
  await empty.click();
  await expect(titles).toHaveText(['Transform', 'Mesh Renderer']);
});

test('makes a prefab by dragging an object to a folder, and a variant of it', async () => {
  const folders = page.locator('.project-folders .tree-row');
  const prefabFile = (name: string) =>
    join(temp, 'Test Game', 'public', 'enemies', `${name}.prefab.json`);
  writeProjectFile('public/enemies/notes.txt', 'Enemies');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await folders.filter({ hasText: 'enemies' }).click();

  // Next to its name, dragging a row that is not selected would draw a box.
  const name = hierarchyRows().first().locator('.tree-label');
  await dragAndDrop(name, page.locator('.asset-grid'));
  await expect(page.locator('.asset-tile.prefab')).toHaveText(['Cube']);
  await expect(hierarchyRows().first()).toHaveClass(/prefab/);
  await expect.poll(() => existsSync(prefabFile('Cube'))).toBe(true);

  // Dragging it there again asks what to do.
  await dragAndDrop(name, folders.filter({ hasText: 'enemies' }));
  await expect(page.locator('.menu-label')).toHaveText([
    'Replace Cube',
    'Create Variant of Cube',
    'Create New Prefab',
    'Cancel',
  ]);
  await page.locator('.menu-item', { hasText: 'Create Variant of Cube' }).click();
  await expect(page.locator('.asset-tile.prefab')).toHaveText(['Cube', 'Cube Variant']);
  await expect.poll(() => existsSync(prefabFile('Cube Variant'))).toBe(true);

  // A prefab can be dragged back into the scene.
  const prefab = page.locator('.asset-tile.prefab').first();
  await dragAndDrop(prefab, page.locator('.viewport-canvas'));
  await expect(hierarchyRows()).toHaveText(['Cube', 'Cube (1)']);
  await expect(page.locator('.prefab-overrides')).toHaveText('No Overrides');
});

test('creates, renames, moves and deletes files and folders in the Project panel', async () => {
  const onDisk = (path: string): boolean => existsSync(join(temp, 'Test Game', 'public', path));
  const folders = page.locator('.project-folders .tree-row');
  const tile = (name: string) => page.locator('.asset-tile', { hasText: name });
  const details = inspector().locator('.project-details');
  writeProjectFile('public/grass.txt', 'x'.repeat(2048));
  // Deletes for real, so tests do not fill the trash.
  await app.evaluate(({ BrowserWindow, shell }) => {
    shell.trashItem = (path) =>
      process.getBuiltinModule('node:fs').promises.rm(path, { recursive: true });
    BrowserWindow.getAllWindows()[0]!.emit('focus');
  });

  // What is built in comes last, after a gap.
  await expect(folders).toHaveText(['Assets', 'scripts', 'Built-in']);
  await folders.filter({ hasText: 'Assets' }).click();
  await expect(details).toContainText('2 files');

  await page.locator('.asset-grid').click({ button: 'right', position: { x: 300, y: 100 } });
  await page.locator('.menu-item', { hasText: 'New Folder' }).click();
  await page.locator('.inline-rename').fill('textures');
  await page.keyboard.press('Enter');
  await expect(folders).toHaveText(['Assets', 'scripts', 'textures', 'Built-in']);
  expect(onDisk('textures')).toBe(true);

  await tile('grass.txt').click();
  await expect(details).toContainText('Text (TXT)');
  await expect(details).toContainText('2 KB');
  await page.keyboard.press('F2');
  await page.keyboard.type('moss'); // only the name is selected, so the extension stays
  await page.keyboard.press('Enter');
  await expect(tile('moss.txt')).toBeVisible();

  await dragAndDrop(tile('moss.txt'), tile('textures'));
  await expect(tile('moss.txt')).toHaveCount(0);
  expect(onDisk('textures/moss.txt')).toBe(true);
  await tile('textures').click();
  await expect(details).toContainText('1 file');

  await page.keyboard.press('Delete');
  const question = page.getByRole('dialog', { name: 'Delete "textures"?' });
  await expect(question).toContainText('Nothing in the project uses it.');
  await question.getByRole('button', { name: /^Move to (Recycle Bin|Trash)$/ }).click();
  await expect(folders).toHaveText(['Assets', 'scripts', 'Built-in']);
  expect(onDisk('textures')).toBe(false);

  // Scripts are moved like any other file, but stay where the game builds them.
  await tile('scripts').dblclick();
  await page.locator('.asset-grid').click({ button: 'right', position: { x: 300, y: 100 } });
  await page.locator('.menu-item', { hasText: 'New Folder' }).click();
  await page.locator('.inline-rename').fill('props');
  await page.keyboard.press('Enter');
  await expect(folders).toHaveText(['Assets', 'scripts', 'props', 'Built-in']);
  await dragAndDrop(tile('spin.mjs'), tile('props'));
  await expect(tile('spin.mjs')).toHaveCount(0);
  expect(onDisk('../src/scripts/props/spin.mjs')).toBe(true);
  await tile('props').dblclick();
  await dragAndDrop(tile('spin.mjs'), folders.filter({ hasText: 'Assets' }));
  await expect(page.locator('.notification').last()).toContainText('cannot be moved out of');
  expect(onDisk('../src/scripts/props/spin.mjs')).toBe(true);
});

test('shows files of the project in the file manager', async () => {
  // Records the paths instead of opening a window.
  await app.evaluate(({ shell }) => {
    const shown: string[] = [];
    Object.assign(globalThis, { shown });
    shell.showItemInFolder = (path) => void shown.push(path);
  });
  const shown = () => app.evaluate(() => (globalThis as unknown as { shown: string[] }).shown);
  const show = async (target: Locator): Promise<void> => {
    await target.click({ button: 'right' });
    await page.locator('.menu-item', { hasText: 'Show in Explorer' }).click();
  };

  await page.locator('.project-folders .tree-row', { hasText: 'scripts' }).click();
  await show(page.locator('.asset-tile', { hasText: 'spin.mjs' }));
  await show(page.locator('.project-folders .tree-row', { hasText: 'scripts' }));
  await expect
    .poll(shown)
    .toEqual([
      join(temp, 'Test Game', 'src', 'scripts', 'spin.mjs'),
      join(temp, 'Test Game', 'src', 'scripts'),
    ]);
});

test('zooms and searches the files of the Project panel', async () => {
  const zoom = page.getByRole('slider', { name: 'Zoom' });
  const cube = page.locator('.asset-tile', { hasText: 'Cube' });
  const boxes = async () => {
    const [first, second] = await page.locator('.asset-tile').all();
    return [(await first!.boundingBox())!, (await second!.boundingBox())!] as const;
  };
  const widths: number[] = [];
  for (const level of ['1', '2', '3']) {
    await zoom.fill(level);
    const [first, second] = await boxes();
    expect(second.y).toBe(first.y); // side by side
    widths.push(first.width);
  }
  expect(widths).toEqual([60, 76, 112]);
  await expect(cube.locator('.asset-thumb img')).toHaveCSS('width', '92px');

  // All the way to the left, each entry has a row of its own.
  await zoom.fill('0');
  const [first, second] = await boxes();
  expect(second.x).toBe(first.x);
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  expect(first.height).toBe(20);

  await expect(cube.locator('.asset-thumb img')).toHaveCSS('width', '16px');
  const search = page.getByRole('searchbox', { name: 'Search', exact: true });
  await search.fill('sp');
  await expect(page.locator('.asset-tile')).toHaveText(['Sphere', 'spin.mjs']);
  await expect(page.locator('.asset-tile', { hasText: 'Sphere' }).locator('img')).toBeVisible();
  await search.press('Escape');
  await expect(cube.locator('img')).toBeVisible();
});

/** Adds two cubes: "Cube" at the origin and "Cube (1)" at x = 3. */
async function addTwoCubes(): Promise<void> {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await positionX().fill('3');
  await positionX().press('Enter');
}

const selectedNames = () => page.locator('.hierarchy .tree [role="treeitem"].selected');

test('drag-selects several objects in the scene view and Ctrl+clicks to deselect one', async () => {
  await addTwoCubes();
  const box = (await page.locator('.viewport-canvas').boundingBox())!;
  const center = await canvasCenter();

  await page.mouse.click(box.x + 10, box.y + 10);
  await expect(selectedNames()).toHaveCount(0);

  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.move(box.x + box.width - 5, box.y + box.height - 5, { steps: 5 });
  await expect(page.locator('.marquee.active')).toBeVisible();
  await page.mouse.up();
  await expect(selectedNames()).toHaveText(['Cube', 'Cube (1)']);
  await expect(page.locator('.selection-count')).toHaveText('2 objects');
  // The two cubes differ in X, so the Inspector shows a dash for it.
  await expect(positionX()).toHaveAttribute('placeholder', '—');

  // Ctrl+click the cube at the origin to take it out of the selection. The gizmo sits between
  // the two cubes, so click the cube's left edge.
  await page.keyboard.down('Control');
  await page.mouse.click(center.x - 15, center.y + 5);
  await page.keyboard.up('Control');
  await expect(selectedNames()).toHaveText(['Cube (1)']);
});

/** Drags from one point to another and checks that a box is shown meanwhile. */
async function dragBox(from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await expect(page.locator('.marquee.active')).toBeVisible();
}

test('drag-selects rows in the Hierarchy, from below them or next to a name', async () => {
  for (const name of ['Cube', 'Sphere', 'Capsule', 'Cone']) {
    await page.locator('.asset-tile', { hasText: name }).dblclick();
  }
  const row = async (index: number) => (await hierarchyRows().nth(index).boundingBox())!;
  const [first, second, last] = [await row(0), await row(1), await row(3)];

  await dragBox({ x: last.x + 200, y: last.y + 80 }, { x: last.x + 60, y: second.y + 10 });
  await page.mouse.up();
  await expect(selectedNames()).toHaveText(['Sphere', 'Capsule', 'Cone']);

  // The first row is not selected, so this does not drag the row itself.
  await dragBox({ x: first.x + 200, y: first.y + 5 }, { x: first.x + 100, y: second.y + 10 });
  await expect(selectedNames()).toHaveText(['Cube', 'Sphere']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.marquee.active')).toHaveCount(0);
  await page.mouse.up();
  await expect(selectedNames()).toHaveText(['Sphere', 'Capsule', 'Cone']);
  await expect(hierarchyRows()).toHaveText(['Cube', 'Sphere', 'Capsule', 'Cone']);

  // Selected rows are still dragged together.
  await dragAndDrop(hierarchyRows().nth(2), hierarchyRows().first());
  await expect(hierarchyRows().nth(1)).toHaveAttribute('aria-level', '2');
  await expect(hierarchyRows().nth(3)).toHaveAttribute('aria-level', '2');
});

test('drag-selects files in the Project panel and moves them together', async () => {
  for (const name of ['a', 'b', 'c']) writeProjectFile(`public/${name}.txt`, name);
  mkdirSync(join(temp, 'Test Game', 'public', 'texts'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
  const tiles = page.locator('.asset-tile', { hasNotText: 'scripts' });
  await expect(tiles).toHaveText(['texts', 'a.txt', 'b.txt', 'c.txt']);
  const selected = page.locator('.asset-tile.selected');

  const a = (await tiles.nth(1).boundingBox())!;
  const b = (await tiles.nth(2).boundingBox())!;
  const below = { x: a.x + 5, y: a.y + a.height + 15 };
  await dragBox(below, { x: b.x + 20, y: b.y + 40 });
  await page.mouse.up();
  await expect(selected).toHaveText(['a.txt', 'b.txt']);
  await expect(inspector()).toContainText('2 selected');

  // Ctrl adds to the selection.
  const c = (await tiles.nth(3).boundingBox())!;
  await page.keyboard.down('Control');
  await dragBox({ x: c.x + 20, y: below.y }, { x: c.x + 30, y: c.y + 40 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(selected).toHaveText(['a.txt', 'b.txt', 'c.txt']);

  await dragAndDrop(tiles.nth(2), tiles.first());
  await expect(tiles).toHaveText(['texts']);
  expect(existsSync(join(temp, 'Test Game', 'public', 'texts', 'c.txt'))).toBe(true);
});

test('clears the Project file selection when clicking an empty Scene view', async () => {
  await page.locator('.project-folders .tree-row', { hasText: 'scripts' }).click();
  const script = page.locator('.asset-tile', { hasText: 'spin.mjs' });
  await script.click();
  await expect(script).toHaveClass(/\bselected\b/);
  await expect(inspector()).toContainText('src/scripts/spin.mjs');

  await page.locator('.viewport-canvas').click();
  await expect(inspector()).toContainText('Nothing selected');
  await expect(script).not.toHaveClass(/\bselected\b/);
  await expect(script).toHaveAttribute('aria-selected', 'false');
});

test('duplicates in the focused panel and clears the previous selection', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.project-folders .tree-row', { hasText: 'scripts' }).click();
  const cube = hierarchyRows().first();
  await cube.click();
  await expect(cube).toHaveAttribute('aria-selected', 'true');
  await expect(positionX()).toBeVisible();

  const script = page.locator('.asset-tile', { hasText: 'spin.mjs' });
  await script.click();
  await expect(inspector()).toContainText('src/scripts/spin.mjs');
  await expect(positionX()).toHaveCount(0);
  await page.keyboard.press('Control+d');
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await expect(cube).toHaveAttribute('aria-selected', 'false');
  await expect(cube).not.toHaveClass(/\bselected\b/);
  const copy = page.locator('.asset-tile', { hasText: 'spin 1.mjs' });
  await expect(copy).toHaveAttribute('aria-selected', 'true');
  await expect(script).toHaveAttribute('aria-selected', 'false');

  // The Inspector's shortcuts follow the selected file.
  await inspector().locator('.details-title').click();
  await page.keyboard.press('F2');
  await expect(page.locator('.project .inline-rename')).toHaveValue('spin 1.mjs');
  await page.keyboard.press('Escape');
  await cube.click();
  await expect(positionX()).toBeVisible();
  await expect(page.locator('.project-details')).toHaveCount(0);
  await expect(script).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('Control+d');
  await expect(hierarchyRows()).toHaveCount(2);

  // The arrow of a folder hides the folders in it.
  const folders = page.locator('.project-folders .tree-row');
  await folders.first().locator('.tree-caret').click();
  await expect(folders).toHaveText(['Assets', 'Built-in']);
  await folders.first().locator('.tree-caret').click();
  await expect(folders).toHaveText(['Assets', 'scripts', 'Built-in']);
});

test('copies Project files between folders using menus and shortcuts', async () => {
  writeProjectFile('public/source/notes.txt', 'notes');
  writeProjectFile('public/source/other.txt', 'other');
  writeProjectFile('public/target/notes.txt', 'keep');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  const folder = (name: string) => page.locator('.project-folders .tree-row', { hasText: name });
  const tile = (name: string) => page.locator('.asset-tile').filter({ hasText: name });
  const menu = (name: string) =>
    page.locator('.menu-item', { has: page.getByText(name, { exact: true }) });
  const file = (path: string) => readFileSync(join(temp, 'Test Game', 'public', path), 'utf8');

  await folder('source').click();
  await tile('notes.txt').click();
  await tile('other.txt').click({ modifiers: ['Control'] });
  await tile('notes.txt').click({ button: 'right' });
  await menu('Copy').click();
  await folder('target').click();
  await page.keyboard.press('Control+V');
  await expect(page.locator('.asset-tile.selected')).toHaveText(['notes 1.txt', 'other.txt']);
  expect(file('target/notes.txt')).toBe('keep');
  expect(file('target/notes 1.txt')).toBe('notes');
  expect(file('target/other.txt')).toBe('other');

  await tile('notes 1.txt').click();
  await page.keyboard.press('Control+C');
  await folder('source').click({ button: 'right' });
  await menu('Paste').click();
  await expect(tile('notes 1.txt')).toHaveClass(/\bselected\b/);
  expect(file('source/notes 1.txt')).toBe('notes');

  await tile('other.txt').click({ button: 'right' });
  await menu('Duplicate').click();
  await expect(tile('other 1.txt')).toHaveClass(/\bselected\b/);
  expect(file('source/other 1.txt')).toBe('other');
});

test('Ctrl+click and Shift+click select several rows in the Hierarchy', async () => {
  for (const name of ['Cube', 'Sphere', 'Capsule']) {
    await page.locator('.asset-tile', { hasText: name }).dblclick();
  }
  await hierarchyRows().filter({ hasText: 'Cube' }).click();
  await hierarchyRows()
    .filter({ hasText: 'Capsule' })
    .click({ modifiers: ['Shift'] });
  await expect(selectedNames()).toHaveText(['Cube', 'Sphere', 'Capsule']);
  await hierarchyRows()
    .filter({ hasText: 'Sphere' })
    .click({ modifiers: ['Control'] });
  await expect(selectedNames()).toHaveText(['Cube', 'Capsule']);

  await page.keyboard.press('Delete');
  await expect(hierarchyRows()).toHaveText(['Sphere']);
});

test('navigates and folds the Hierarchy with the arrow keys', async () => {
  for (const name of ['Cube', 'Capsule']) {
    await page.locator('.asset-tile', { hasText: name }).dblclick();
  }
  const cube = hierarchyRows().filter({ hasText: 'Cube' });
  await cube.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create Empty', exact: true }).click();
  const child = hierarchyRows().filter({ hasText: 'GameObject' });
  await expect(child).toHaveAttribute('aria-level', '2');

  await page.locator('.hierarchy .scene-row').click();
  await panelTab('Hierarchy').click();
  await page.keyboard.press('ArrowDown');
  await expect(selectedNames()).toHaveText(['Cube']);
  await page.keyboard.press('ArrowLeft');
  await expect(cube).toHaveAttribute('aria-expanded', 'false');
  await expect(child).toHaveCount(0);

  await page.keyboard.press('ArrowDown');
  await expect(selectedNames()).toHaveText(['Capsule']);
  await page.keyboard.press('ArrowUp');
  await expect(selectedNames()).toHaveText(['Cube']);
  await page.keyboard.press('ArrowRight');
  await expect(cube).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(selectedNames()).toHaveText(['GameObject']);
  await page.keyboard.press('ArrowLeft');
  await expect(selectedNames()).toHaveText(['Cube']);

  const search = page.getByRole('searchbox', { name: 'Search Hierarchy' });
  await search.fill('gameobject');
  await page.keyboard.press('ArrowDown');
  await expect(selectedNames()).toHaveText(['Cube']);
  await cube.click();
  await page.keyboard.press('ArrowDown');
  await expect(selectedNames()).toHaveText(['GameObject']);
  await page.locator('.viewport-canvas').focus();
  await page.keyboard.press('ArrowUp');
  await expect(selectedNames()).toHaveText(['GameObject']);
});

test('undoes and redoes edits, including inspector values', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await positionX().fill('4');
  await positionX().press('Enter');
  await page.locator('.viewport-canvas').focus();

  await page.keyboard.press('Control+Z');
  await expect(positionX()).toHaveValue('0');
  await page.keyboard.press('Control+Z');
  await expect(hierarchyRows()).toHaveCount(0);
  await expect(page.locator('.scene-row')).toHaveText('Untitled');

  await page.keyboard.press('Control+Y');
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await page.keyboard.press('Control+Shift+Z');
  await expect(positionX()).toHaveValue('4');
});

test('edits an inspector color and dismisses its picker without clearing the selection', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const swatch = inspector().getByRole('button', { name: 'Background', exact: true });
  const alpha = inspector().getByRole('textbox', { name: 'Background Alpha' });
  const picker = page.getByRole('dialog', { name: 'Background color picker' });
  const hex = picker.getByRole('textbox', { name: 'Hex' });
  const green = picker.getByRole('textbox', { name: 'Background Green' });

  await alpha.fill('0.5');
  await swatch.click();
  const swatchBox = (await swatch.boundingBox())!;
  const pickerBox = (await picker.boundingBox())!;
  expect(pickerBox.x + pickerBox.width).toBeCloseTo(swatchBox.x + swatchBox.width, 0);
  expect(
    Math.min(
      Math.abs(pickerBox.y - swatchBox.y - swatchBox.height),
      Math.abs(swatchBox.y - pickerBox.y - pickerBox.height),
    ),
  ).toBeCloseTo(4, 0);
  await expect(hex).toHaveValue('#bfbfbf');
  await hex.fill('#12');
  await hex.fill('#123456');
  await expect(green).toHaveValue('52');
  await hex.fill('#654321');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(swatch).toBeFocused();
  await expect(alpha).toHaveValue('0.5');

  await page.keyboard.press('Control+Z');
  await swatch.click();
  await expect(hex).toHaveValue('#bfbfbf');
  await hex.fill('#0000ff');
  await green.fill('300');
  await expect(hex).toHaveValue('#00ffff');
  await inspector().getByText('Background', { exact: true }).click();
  await expect(picker).toBeHidden();

  await swatch.click();
  await expect(hex).toHaveValue('#00ffff');
  await picker.click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(swatch).toBeVisible();

  for (const key of ['Enter', 'Escape']) {
    await swatch.click();
    await green.press(key);
    await expect(picker).toBeHidden();
    await expect(swatch).toBeFocused();
  }

  await swatch.click();
  await swatch.click();
  await expect(picker).toBeHidden();
});

test('selects a color visually and undoes a drag in one step', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const swatch = inspector().getByRole('button', { name: 'Background', exact: true });
  const picker = page.getByRole('dialog', { name: 'Background color picker' });
  const hex = picker.getByRole('textbox', { name: 'Hex' });
  const hue = picker.getByRole('slider', { name: 'Hue' });
  const plane = picker.getByRole('group', { name: 'Saturation and value' });

  await swatch.click();
  await hex.fill('#0000ff');
  await expect(hue).toHaveValue('240');
  const bounds = (await plane.boundingBox())!;
  expect(bounds.height).toBeCloseTo(bounds.width, 0);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await expect(hex).not.toHaveValue('#0000ff');
  await page.mouse.move(bounds.x + bounds.width + 2, bounds.y + bounds.height + 2, { steps: 4 });
  await page.mouse.up();
  await expect(hex).toHaveValue('#000000');
  await expect(hue).toHaveValue('240');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();

  await page.keyboard.press('Control+Z');
  await swatch.click();
  await expect(hex).toHaveValue('#0000ff');
  await hue.press('Home');
  await expect(hex).toHaveValue('#ff0000');
  await plane.press('ArrowLeft');
  await expect(hex).toHaveValue('#ff0303');
});

test('keeps the color picker beside its swatch in a short window', async () => {
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    window.setMinimumSize(900, 500);
    window.setContentSize(1000, 520);
  });
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const swatch = inspector().getByRole('button', { name: 'Background', exact: true });
  const picker = page.getByRole('dialog', { name: 'Background color picker' });

  // In the middle there is no room for the picker above the swatch or below it.
  await swatch.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await swatch.click();
  const anchor = (await swatch.boundingBox())!;
  const popup = (await picker.boundingBox())!;
  expect(popup.x + popup.width + 4).toBeCloseTo(anchor.x, 0);
  expect(popup.y + popup.height / 2).toBeCloseTo(anchor.y + anchor.height / 2, 0);
  await expect(picker).toBeInViewport({ ratio: 1 });

  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Space');
  await expect(page.locator('.toolbar')).toBeHidden();
  await swatch.click();
  await expect(picker).toBeInViewport({ ratio: 1 });
});

test('dismisses the material color picker on any outside mouse press and allows flying', async () => {
  writeProjectFile(
    'public/Red.material.json',
    JSON.stringify({ format: 'easel-material', version: 1, color: [1, 0, 0] }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.project-folders .tree-row').filter({ hasText: 'Assets' }).click();
  await page.locator('.asset-tile', { hasText: 'Red' }).click();
  const swatch = inspector().getByRole('button', { name: 'Color', exact: true });
  const picker = page.getByRole('dialog', { name: 'Color color picker', exact: true });
  const canvas = page.locator('.viewport-canvas');
  const center = await canvasCenter();
  const outside = { x: center.x + 120, y: center.y };

  // A gizmo handle can intercept the press before the Scene view takes focus.
  await swatch.click();
  await page.mouse.move(center.x, center.y);
  await page.mouse.down({ button: 'right' });
  await expect(picker).toBeHidden();
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('.menu-layer')).toBeVisible(); // a click without moving opens the menu
  await page.keyboard.press('Escape');

  await swatch.click();
  await expect(picker.getByRole('textbox', { name: 'Hex' })).toBeFocused();
  await page.mouse.move(outside.x, outside.y);
  await page.mouse.down({ button: 'right' });
  await expect(picker).toBeHidden();
  await expect(canvas).toBeFocused();
  const before = await canvas.screenshot();
  await page.keyboard.down('d');
  await expect.poll(async () => before.equals(await canvas.screenshot())).toBe(false);
  await page.keyboard.up('d');
  await page.mouse.up({ button: 'right' });

  for (const button of ['middle', 'left'] as const) {
    await swatch.click();
    await expect(picker).toBeVisible();
    await page.mouse.move(outside.x, outside.y);
    await page.mouse.down({ button });
    await expect(picker).toBeHidden();
    await page.mouse.up({ button });
  }
});

test('chooses the gizmo space from a menu, and switches to Global with X', async () => {
  const button = page.getByRole('button', { name: 'Gizmo space' });
  await expect(button).toHaveText('Global');
  await button.click();
  await expect(page.getByRole('menuitemradio')).toHaveText([
    'Global',
    'Local',
    'Normal',
    'View',
    'Parent',
  ]);
  await expect(page.getByRole('menuitemradio', { name: 'Global' })).toBeChecked();
  await page.getByRole('menuitemradio', { name: 'View' }).click();
  await expect(page.getByRole('menu', { name: 'Gizmo spaces' })).toBeHidden();
  await expect(button).toHaveText('View');
  await page.locator('.viewport-canvas').focus();
  await page.keyboard.press('x');
  await expect(button).toHaveText('Global');
  await page.keyboard.press('x');
  await expect(button).toHaveText('View');
  await chooseSpace('Global');
});

test('locks and hides the pointer while looking around with the right mouse button', async () => {
  const center = await canvasCenter();
  const isLocked = () => page.evaluate(() => document.pointerLockElement !== null);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(center.x + 40, center.y + 10, { steps: 4 });
  await expect.poll(isLocked).toBe(true);
  await page.mouse.up({ button: 'right' });
  await expect.poll(isLocked).toBe(false);
});

test('switches to Iso at the depth of the mesh in the center of the Scene view', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await page.locator('.view-gizmo [data-part="front"] text').click();
  const projection = page.locator('.view-gizmo-label');
  await expect(projection).toHaveText('Front · Persp');
  await projection.click();
  await expect(projection).toHaveText('Front · Iso');

  const settings = join(temp, 'Test Game', '.easel', 'user.json');
  await expect
    .poll(() => {
      if (!existsSync(settings)) return undefined;
      const saved = JSON.parse(readFileSync(settings, 'utf8')) as {
        scenes: Record<string, { camera?: { distance: number } }>;
      };
      return saved.scenes['']?.camera?.distance;
    })
    .toBeCloseTo(11.5); // The cube's front face is half a unit in front of the default pivot.
});

test('keeps Alt from reaching the menu bar while the pointer is over the scene view', async () => {
  // A key swallowed before the menu bar sees it never reaches the page either, so count what
  // the page receives. Playwright's keyboard skips Electron's input hooks, so send native input.
  await page.evaluate(() => {
    const w = window as unknown as { keys: string[] };
    w.keys = [];
    window.addEventListener('keydown', (e) => w.keys.push(e.key));
  });
  const keysSeen = () => page.evaluate(() => (window as unknown as { keys: string[] }).keys);

  /** Presses Alt, then Shift as a marker; input arrives in order, so once Shift is seen, so is Alt. */
  const altReachesPage = async (): Promise<boolean> => {
    const before = (await keysSeen()).length;
    await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents;
      for (const keyCode of ['Alt', 'Shift']) {
        contents.sendInputEvent({ type: 'keyDown', keyCode });
        contents.sendInputEvent({ type: 'keyUp', keyCode });
      }
    });
    await expect.poll(async () => (await keysSeen()).slice(before)).toContain('Shift');
    return (await keysSeen()).slice(before).includes('Alt');
  };

  // The scene view tells the main process asynchronously, so allow a moment after hovering.
  await page.locator('.viewport-canvas').hover();
  await expect.poll(altReachesPage).toBe(false);
  await page.locator('.hierarchy').hover();
  await expect.poll(altReachesPage).toBe(true);
});

test('copies a parent with its children and pastes it', async () => {
  for (const name of ['Cube', 'Sphere']) {
    await page.locator('.asset-tile', { hasText: name }).dblclick();
  }
  await dragAndDrop(hierarchyRows().filter({ hasText: 'Sphere' }), hierarchyRows().first());
  await expect(hierarchyRows()).toHaveText(['Cube', 'Sphere']);

  await hierarchyRows().first().click();
  await page.keyboard.press('Control+C');
  await page.keyboard.press('Control+V');
  await expect(hierarchyRows()).toHaveText(['Cube', 'Sphere', 'Cube (1)', 'Sphere']);
  await expect(selectedNames()).toHaveText(['Cube (1)']);

  await page.keyboard.press('Control+Z');
  await expect(hierarchyRows()).toHaveText(['Cube', 'Sphere']);
});

test('copies component values from the component menu', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.asset-tile', { hasText: 'Sphere' }).dblclick();
  await hierarchyRows().filter({ hasText: 'Cube' }).click();
  await positionX().fill('4');
  await positionX().press('Enter');

  await page.locator('[data-type="transform"] .component-header').click({ button: 'right' });
  await page.locator('.menu-item', { hasText: 'Copy Component' }).click();
  await hierarchyRows().filter({ hasText: 'Sphere' }).click();
  await expect(positionX()).toHaveValue('0');
  await page.locator('[data-type="transform"] .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Paste Component Values' }).click();
  await expect(positionX()).toHaveValue('4');
});

test('Ctrl+A selects what the focused panel holds and never the interface', async () => {
  for (const name of ['Cube', 'Sphere']) {
    await page.locator('.asset-tile', { hasText: name }).dblclick();
  }
  const selectedText = () => page.evaluate(() => window.getSelection()?.toString() ?? '');

  await hierarchyRows().first().click();
  await page.keyboard.press('Control+A');
  await expect(selectedNames()).toHaveText(['Cube', 'Sphere']);
  expect(await selectedText()).toBe('');

  // In the Project panel it selects the entries, and the objects are not selected anymore.
  await page.locator('.project .breadcrumb').click();
  await page.keyboard.press('Control+A');
  await expect(page.locator('.asset-tile.selected')).toHaveCount(7);
  await expect(selectedNames()).toHaveCount(0);
  expect(await selectedText()).toBe('');

  // In the Scene view it selects every object.
  await page.locator('.viewport-canvas').click({ position: { x: 5, y: 5 } });
  await expect(selectedNames()).toHaveCount(0);
  await page.keyboard.press('Control+A');
  await expect(selectedNames()).toHaveText(['Cube', 'Sphere']);
});

test('draws the scene as a wireframe, where clicking a face still selects', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  const center = await canvasCenter();
  await page.mouse.click(center.x - 250, center.y - 150);
  await expect(inspector()).toContainText('Nothing selected');
  const canvas = page.locator('.viewport-canvas');
  const shaded = await canvas.screenshot();

  await page.getByRole('radio', { name: 'Wireframe' }).click();
  await expect.poll(async () => shaded.equals(await canvas.screenshot())).toBe(false);

  // Between the edges of a face.
  await page.mouse.click(center.x + 9, center.y + 23);
  await expect(hierarchyRows().first()).toHaveClass(/selected/);

  await page.mouse.click(center.x - 250, center.y - 150);
  await page.getByRole('radio', { name: 'Material Preview' }).click();
  await expect.poll(async () => shaded.equals(await canvas.screenshot())).toBe(true);
});

test('toggles the Scene view grid and remembers its visibility', async () => {
  const grid = () => page.getByRole('button', { name: 'Grid', exact: true });
  const canvas = () => page.locator('.viewport-canvas');
  await expect(grid()).toHaveAttribute('aria-pressed', 'true');
  const withGrid = await canvas().screenshot();

  await grid().click();
  await expect(grid()).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => withGrid.equals(await canvas().screenshot())).toBe(false);
  const withoutGrid = await canvas().screenshot();
  await expect(page.locator('.view-gizmo')).toBeVisible();

  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect(grid()).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => withoutGrid.equals(await canvas().screenshot())).toBe(true);
  await grid().click();
  await expect(grid()).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => withGrid.equals(await canvas().screenshot())).toBe(true);
});

test('outlines overlapping selected meshes together and separated meshes individually', async () => {
  const cube = page.locator('.asset-tile', { hasText: 'Cube' });
  const canvas = page.locator('.viewport-canvas');

  // Count contiguous runs of orange on a horizontal line through the cubes' centers.
  const outlineEdges = async (): Promise<number[]> => {
    const screenshot = await canvas.screenshot();
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${data}`)).blob(),
      );
      const surface = new OffscreenCanvas(image.width, image.height);
      const context = surface.getContext('2d')!;
      context.drawImage(image, 0, 0);
      image.close();
      const { data: pixels } = context.getImageData(
        0,
        Math.floor(surface.height / 2),
        surface.width,
        1,
      );
      const edges: number[] = [];
      let previous = false;
      for (let x = 0; x < surface.width; x++) {
        const [r, g, b] = [pixels[x * 4]!, pixels[x * 4 + 1]!, pixels[x * 4 + 2]!];
        const orange = r > 165 && r - g > 40 && g - b > 45;
        if (orange && !previous) edges.push(x);
        previous = orange;
      }
      return edges;
    }, screenshot.toString('base64'));
  };

  await cube.dblclick();
  await page.locator('.view-gizmo [data-part="front"] text').click();
  const projection = page.locator('.view-gizmo-label');
  await expect(projection).toHaveText(/Front.*Persp/);
  await projection.click();
  await expect(projection).toHaveText(/Front.*Iso/);
  await page.getByRole('button', { name: 'Gizmos', exact: true }).click();
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect.poll(outlineEdges).toHaveLength(2);
  const [left, right] = await outlineEdges();

  await cube.dblclick();
  await positionX().fill('0.6');
  await positionX().press('Enter');
  const selectBoth = () =>
    hierarchyRows()
      .first()
      .click({ modifiers: ['Control'] });
  await selectBoth();
  await expect(selectedNames()).toHaveCount(2);
  await expect
    .poll(async () => {
      const edges = await outlineEdges();
      return edges.length === 2 ? edges[1]! - edges[0]! : 0;
    })
    .toBeGreaterThan(right! - left!);

  await hierarchyRows().last().click();
  await positionX().fill('2');
  await positionX().press('Enter');
  await selectBoth();
  await expect.poll(outlineEdges).toHaveLength(4);
  await page.getByRole('radio', { name: 'Wireframe' }).click();
  await expect.poll(outlineEdges).toHaveLength(4);
  await hierarchyRows().first().locator('.tree-eye').click();
  await expect.poll(outlineEdges).toHaveLength(0);
  await hierarchyRows().first().locator('.tree-eye').click();
  await expect.poll(outlineEdges).toHaveLength(4);

  await canvas.focus();
  await page.keyboard.press('Escape');
  await expect.poll(outlineEdges).toHaveLength(0);
});

test('marks a camera with an icon in the scene view, which selects it', async () => {
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const marker = page.locator('.component-icon[data-icon="camera"]');
  await expect(marker).toHaveClass(/selected/);
  const center = await canvasCenter();

  await page.mouse.click(center.x - 250, center.y - 150);
  await expect(inspector()).toContainText('Nothing selected');
  await expect(marker).toBeVisible();
  await expect(marker).not.toHaveClass(/selected/);

  // The camera is at the origin, which the view looks at. Off centre, to miss where a gizmo was.
  await page.mouse.click(center.x + 8, center.y - 8);
  await expect(hierarchyRows().first()).toHaveClass(/selected/);
  await expect(marker).toHaveClass(/selected/);

  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Create Empty' }).click();
  await expect(marker).toHaveCount(1);
});

test('marks lights, particle systems, sounds and listeners, each with its own switch', async () => {
  const add = async (...entries: string[]): Promise<void> => {
    await page.locator('.hierarchy .panel-toolbar .icon-button').click();
    for (const entry of entries) {
      await page
        .locator('.menu-item')
        .filter({ has: page.getByText(entry, { exact: true }) })
        .click();
    }
  };
  const marker = (name: string) => page.locator(`.component-icon[data-icon="${name}"]`);
  const kinds = [
    { entries: ['Light', 'Point Light'], icon: 'light', option: 'Light Icons' },
    { entries: ['Particle System'], icon: 'particles', option: 'Particle System Icons' },
    { entries: ['Audio', 'Sound'], icon: 'sound', option: 'Sound Icons' },
    { entries: ['Audio', 'Audio Listener'], icon: 'audioListener', option: 'Audio Listener Icons' },
  ];
  for (const { entries, icon } of kinds) {
    await add(...entries);
    await expect(marker(icon)).toHaveClass(/selected/);
    // Out of the way of the next one, which starts at the origin too.
    await positionX().fill(String(kinds.findIndex((kind) => kind.icon === icon) * 2 - 3));
    await positionX().press('Enter');
  }

  // Clicking an icon selects its object.
  const center = await canvasCenter();
  await page.mouse.click(center.x - 250, center.y - 150);
  await expect(selectedNames()).toHaveCount(0);
  const box = (await marker('light').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(marker('light')).toHaveClass(/selected/);
  await expect(selectedNames()).toHaveCount(1);

  for (const { icon, option } of kinds) {
    await page.getByRole('button', { name: 'Gizmo options' }).click();
    await page.getByRole('checkbox', { name: option }).uncheck();
    await page.keyboard.press('Escape');
    await expect(marker(icon)).toHaveCount(0);
  }
});

test('hides Scene view gizmos individually and remembers the choices', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Camera' }).click();
  const marker = page.locator('.component-icon[data-icon="camera"]');
  const viewGizmo = () => page.locator('.view-gizmo');
  const canvas = page.locator('.viewport-canvas');
  const master = () => page.getByRole('button', { name: 'Gizmos', exact: true });
  const options = () => page.getByRole('button', { name: 'Gizmo options' });
  const menu = page.getByRole('group', { name: 'Gizmo options' });
  const hideGizmo = async (name: string): Promise<void> => {
    await options().click();
    const arrow = (await options().boundingBox())!;
    const popup = (await menu.boundingBox())!;
    expect(popup.y).toBeCloseTo(arrow.y + arrow.height + 4, 0);
    expect(popup.x + popup.width).toBeCloseTo(arrow.x + arrow.width, 0);
    await page.getByRole('checkbox', { name }).uncheck();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  };
  const center = await canvasCenter();
  await expect(marker).toBeVisible();
  await expect(viewGizmo()).toBeVisible();
  const withHandles = await canvas.screenshot();

  await hideGizmo('Transform Handles');
  await expect(marker).toHaveClass(/selected/);
  await expect.poll(async () => withHandles.equals(await canvas.screenshot())).toBe(false);
  const withFrustum = await canvas.screenshot();

  await hideGizmo('Camera Frustums');
  await expect.poll(async () => withFrustum.equals(await canvas.screenshot())).toBe(false);
  await expect(marker).toBeVisible();

  await page.mouse.click(center.x - 250, center.y - 150);
  await expect(inspector()).toContainText('Nothing selected');
  await hideGizmo('Camera Icons');
  await expect(marker).toHaveCount(0);
  await page.mouse.click(center.x, center.y);
  await expect(selectedNames()).toHaveText(['Cube']);

  // A marquee covering the hidden icon and cube must select only the cube.
  await page.mouse.click(center.x - 250, center.y - 150);
  await expect(selectedNames()).toHaveCount(0);
  await page.mouse.move(center.x - 20, center.y - 20);
  await page.mouse.down();
  await page.mouse.move(center.x + 20, center.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect(selectedNames()).toHaveText(['Cube']);

  await master().click();
  await expect(viewGizmo()).toBeHidden();
  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect(master()).toHaveAttribute('aria-pressed', 'false');
  await expect(viewGizmo()).toBeHidden();
  await master().click();
  await expect(viewGizmo()).toBeVisible();
  await options().click();
  for (const name of ['Transform Handles', 'Camera Frustums', 'Camera Icons']) {
    await expect(page.getByRole('checkbox', { name })).not.toBeChecked();
  }
  await expect(page.getByRole('checkbox', { name: 'View Gizmo' })).toBeChecked();
});

test('turns shadows on and off in the scene view', async () => {
  const enter = async (name: string, value: string): Promise<void> => {
    const field = page.getByRole('textbox', { name });
    await field.fill(value);
    await field.press('Enter');
  };
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await enter('Position Y', '2');
  await page.locator('.asset-tile', { hasText: 'Plane' }).dblclick();
  await enter('Scale X', '8');
  await enter('Scale Z', '8');
  await page.locator('.hierarchy .panel-toolbar .icon-button').click();
  await page.locator('.menu-item', { hasText: 'Light' }).hover();
  await page.locator('.menu-item', { hasText: 'Directional Light' }).click();
  await inspector().getByLabel('Cast Shadows').check();
  const center = await canvasCenter();
  await page.mouse.click(center.x - 250, center.y - 250);
  await expect(inspector()).toContainText('Nothing selected');
  const canvas = page.locator('.viewport-canvas');
  const unshadowed = await canvas.screenshot();

  // Shadows are drawn in Rendered mode, and the menu of the draw modes can turn them off.
  await page.getByRole('radio', { name: 'Rendered' }).click();
  await expect.poll(async () => unshadowed.equals(await canvas.screenshot())).toBe(false);
  await page.getByRole('button', { name: 'Draw mode options' }).click();
  await page.getByRole('checkbox', { name: 'Shadows' }).click();
  await page.keyboard.press('Escape'); // the menu covers some of the picture
  await expect.poll(async () => unshadowed.equals(await canvas.screenshot())).toBe(true);
});

const panelTab = (name: string) => page.getByRole('tab', { name, exact: true });
const panel = (name: string) => page.getByRole('region', { name });

/** Drags the tab of a panel to a point in another panel, as a share of that panel's size. */
async function dragTab(name: string, target: Locator, x: number, y: number): Promise<void> {
  const from = (await panelTab(name).boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width * x, to.y + to.height * y, { steps: 8 });
  await expect(page.locator('.dock-preview')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.dock-preview')).toHaveCount(0);
}

test('moves the Animation Graph tab and resizes its side panels in a narrow dock', async () => {
  writeProjectFile(
    'public/Robot.animgraph.json',
    JSON.stringify({ format: 'easel-anim-graph', version: 1, states: [{ name: 'Idle' }] }),
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  const openGraph = async (): Promise<void> => {
    await page.locator('.project-folders .tree-row', { hasText: 'Assets' }).click();
    await page.locator('.asset-tile', { hasText: 'Robot' }).dblclick();
  };
  const graphBar = () => page.getByRole('tablist').filter({ has: panelTab('Animation Graph') });
  const idle = () => page.getByRole('button', { name: 'Idle, start' });
  await openGraph();
  await expect(graphBar().getByRole('tab')).toHaveText(['Scene', 'Animation Graph']);
  await expect(panel('Scene')).toBeHidden();
  await expect(panel('Project')).toBeVisible();
  await idle().click();
  await page.keyboard.press('F2');
  await expect(page.locator('.graph-side input[aria-label="Name"]')).toBeFocused();
  await page.keyboard.press('Enter');

  await dragTab('Animation Graph', panel('Inspector'), 0.5, 0.5);
  await expect(panel('Scene')).toBeVisible();
  const graphPanel = panel('Animation Graph');
  const parameters = graphPanel.getByRole('region', { name: 'Parameters' });
  const layers = graphPanel.getByRole('region', { name: 'Layers' });
  const canvas = graphPanel.locator('.graph-canvas');
  const selection = graphPanel.getByRole('region', { name: 'Selection' });
  expect((await graphPanel.boundingBox())!.width).toBeLessThan(460);
  const [leftBefore, centerBefore, rightBefore] = await Promise.all([
    parameters.boundingBox(),
    canvas.boundingBox(),
    selection.boundingBox(),
  ]);
  expect(leftBefore!.x).toBeLessThan(centerBefore!.x);
  expect(centerBefore!.x).toBeLessThan(rightBefore!.x);
  // The layers are above the parameters.
  expect((await layers.boundingBox())!.y).toBe(centerBefore!.y);
  expect(leftBefore!.y).toBeGreaterThan(centerBefore!.y);
  expect(rightBefore!.y).toBe(centerBefore!.y);

  for (const [name, dx] of [
    ['Parameters', 16],
    ['Selection', -16],
  ] as const) {
    const handle = (await graphPanel.getByRole('separator', { name }).boundingBox())!;
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y);
    await page.mouse.up();
  }
  expect((await parameters.boundingBox())!.width).toBeCloseTo(leftBefore!.width + 16, 0);
  expect((await selection.boundingBox())!.width).toBeCloseTo(rightBefore!.width + 16, 0);
  expect((await canvas.boundingBox())!.width).toBeCloseTo(centerBefore!.width - 32, 0);

  await idle().click();
  await panelTab('Inspector').click();
  await openGraph();
  await expect(graphBar().getByRole('tab')).toHaveText(['Inspector', 'Animation Graph']);
  await expect(idle()).toBeVisible();

  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect(graphBar().getByRole('tab')).toHaveText(['Inspector', 'Animation Graph']);
  await expect(panel('Animation Graph')).toContainText('Double-click');
  await openGraph();
  await idle().click();
  await page.keyboard.press('Escape');
  await expect(panelTab('Animation Graph')).toHaveCount(0);
  await expect(panel('Inspector')).toBeVisible();
});

test('closes a dock tab and restores it from the empty part of another tab bar', async () => {
  await panelTab('Scene').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close Tab' }).click();
  await expect(panelTab('Scene')).toHaveCount(0);

  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  const bar = page.getByRole('tablist').filter({ has: panelTab('Inspector') });
  await expect(bar).toBeVisible();
  await expect(panelTab('Scene')).toHaveCount(0);
  await bar.click({ button: 'right', position: { x: 200, y: 12 } });
  await expect(page.getByRole('menuitem', { name: 'Close Tab' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Add Tab' }).hover();
  await page.getByRole('menuitem', { name: 'Scene' }).click();
  await expect(bar.getByRole('tab')).toHaveText(['Inspector', 'Scene']);
  await expect(page.locator('.viewport-canvas')).toBeVisible();
  await expect(panel('Inspector')).toBeHidden();
});

test('docks panels as tabs and next to each other, and remembers that', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();

  // The Inspector in the same area as the Hierarchy.
  await dragTab('Inspector', panel('Hierarchy'), 0.5, 0.5);
  await expect(panel('Inspector')).toBeVisible();
  await expect(panel('Hierarchy')).toBeHidden();
  await expect(positionX()).toHaveValue('0');
  await panelTab('Hierarchy').click();
  await expect(panel('Hierarchy')).toBeVisible();
  await expect(panel('Inspector')).toBeHidden();
  await expect(hierarchyRows()).toHaveText(['Cube']);

  // The Project panel to the right of the Scene, which still draws and can be clicked.
  await dragTab('Project', panel('Scene'), 0.9, 0.5);
  const scene = (await panel('Scene').boundingBox())!;
  const project = (await panel('Project').boundingBox())!;
  expect(project.x).toBeGreaterThanOrEqual(scene.x + scene.width);
  expect(project.y).toBe(scene.y);
  const center = await canvasCenter();
  await page.mouse.click(center.x - 150, center.y - 150);
  await expect(hierarchyRows().first()).not.toHaveClass(/selected/);
  await page.mouse.click(center.x, center.y);
  await expect(hierarchyRows().first()).toHaveClass(/selected/);

  // F2 needs the Hierarchy, so it comes to the front.
  await panelTab('Inspector').click();
  await page.keyboard.press('F2');
  await expect(page.locator('.hierarchy .inline-rename')).toBeFocused();
  await page.keyboard.press('Escape');

  // Escape puts a tab back.
  const tab = (await panelTab('Scene').boundingBox())!;
  await page.mouse.move(tab.x + 10, tab.y + 10);
  await page.mouse.down();
  await page.mouse.move(project.x + project.width / 2, project.y + project.height / 2, {
    steps: 5,
  });
  await expect(page.locator('.dock-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.dock-preview')).toHaveCount(0);
  await page.mouse.up();
  await expect(panel('Project')).toBeVisible();

  // Another window starts with the same arrangement.
  await switchWindow(() => clickMenu('file.projects'));
  await switchWindow(() => page.locator('.project-row .project-open').click());
  await expect(panel('Hierarchy')).toBeVisible();
  await expect(panel('Inspector')).toBeHidden();

  await clickMenu('view.reset-layout');
  for (const name of ['Hierarchy', 'Scene', 'Inspector', 'Project']) {
    await expect(panel(name)).toBeVisible();
  }
});

test('resizes areas, and keeps panels scrolled when they are moved', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await hierarchyRows().first().click(); // else Ctrl+D is for the files
  for (let i = 0; i < 40; i++) await page.keyboard.press('Control+D');
  const tree = page.locator('.hierarchy .tree-scroll');
  await tree.evaluate((element) => (element.scrollTop = 50));

  const before = (await panel('Hierarchy').boundingBox())!;
  const scene = (await panel('Scene').boundingBox())!;
  await page.mouse.move(scene.x - 1, scene.y + 100);
  await page.mouse.down();
  await page.mouse.move(scene.x + 79, scene.y + 100, { steps: 4 });
  await page.mouse.up();
  expect((await panel('Hierarchy').boundingBox())!.width).toBeCloseTo(before.width + 80, 0);

  await dragTab('Hierarchy', panel('Inspector'), 0.5, 0.5);
  await panelTab('Inspector').click();
  await panelTab('Hierarchy').click();
  expect(await tree.evaluate((element) => element.scrollTop)).toBe(50);
});

test('opens a tab while something is dragged over it', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await dragTab('Project', panel('Scene'), 0.5, 0.5);
  await expect(panel('Scene')).toBeHidden();

  const tile = (await page.locator('.asset-tile', { hasText: 'Sphere' }).boundingBox())!;
  const tab = (await panelTab('Scene').boundingBox())!;
  await page.mouse.move(tile.x + 20, tile.y + 20);
  await page.mouse.down();
  await page.mouse.move(tile.x + 30, tile.y + 30, { steps: 4 });
  await page.mouse.move(tab.x + 10, tab.y + 10, { steps: 8 });
  await expect(panel('Scene')).toBeVisible();
  const center = await canvasCenter();
  await page.mouse.move(center.x, center.y, { steps: 8 });
  await page.mouse.up();
  await expect(hierarchyRows()).toHaveText(['Cube', 'Sphere']);
});

test('fills the window with the panel under the mouse on Shift+Space', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  // The panel that was used last is not the one that fills the window.
  await page.locator('.project-folders .tree-row', { hasText: 'scripts' }).click();
  await page.locator('.asset-tile', { hasText: 'spin.mjs' }).click();
  const before = await canvasCenter();
  await page.mouse.move(before.x - 150, before.y - 100);

  await page.keyboard.press('Shift+Space');
  for (const name of ['Hierarchy', 'Inspector', 'Project']) {
    await expect(panel(name)).toBeHidden();
  }
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(panelTab('Scene')).toBeHidden();
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(await panel('Scene').boundingBox()).toEqual({ x: 0, y: 0, ...size });

  // The view follows: the cube is in the middle of it, and keys mean objects, not files.
  await page.mouse.click(40, 80);
  const center = await canvasCenter();
  await page.mouse.click(center.x, center.y);
  await expect(hierarchyRows().first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Shift+Space');
  await expect(panel('Project')).toBeVisible();
  await expect.poll(canvasCenter).toEqual(before);
  await expect(hierarchyRows()).toHaveCount(0);
  await expect(page.locator('.asset-tile', { hasText: 'spin.mjs' })).toBeVisible();

  // Holding the keys is the same as pressing them.
  await page.locator('.asset-tile').first().hover();
  await page.keyboard.down('Shift');
  await page.keyboard.down('Space');
  await expect(panel('Scene')).toBeHidden();
  expect(await panel('Project').boundingBox()).toEqual({ x: 0, y: 0, ...size });
  await page.waitForTimeout(600);
  await page.keyboard.up('Space');
  await page.keyboard.up('Shift');
  await expect(panel('Scene')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(panel('Scene')).toBeVisible();

  // A space in a name is only that.
  await page.getByRole('searchbox', { name: 'Search', exact: true }).click();
  await page.keyboard.press('Shift+Space');
  await expect(panel('Scene')).toBeVisible();
});

test('commits, switches branches and merges a scene by object', async () => {
  const scene = 'public/Level.scene.json';
  const writeScene = (door: number, lamp: number): void => {
    const objects = Object.entries({ Door: door, Lamp: lamp }).map(([name, x]) => {
      const transform = { type: 'transform', position: [x, 0, 0], rotation: [0, 0, 0] };
      return { id: name, name, parent: null, components: [{ ...transform, scale: [1, 1, 1] }] };
    });
    const contents = { format: 'easel-scene', version: 1, name: 'Level', objects };
    writeProjectFile(scene, JSON.stringify(contents, null, 2));
  };
  const git = (...args: string[]): void => {
    execFileSync('git', ['-C', join(temp, 'Test Game'), ...args]);
  };
  const said = (text: string | RegExp) =>
    expect(page.locator('.versions-footer')).toContainText(text);
  const click = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click();
  const message = page.getByLabel('Commit message', { exact: true });

  writeScene(0, 0);
  await answerDialogs(join(temp, 'Test Game', scene));
  await clickMenu('file.open');
  await expect(hierarchyRows()).toHaveText(['Door', 'Lamp']);
  await clickMenu('view.version-control');
  await click('Start Version Control');
  await said('Made a repository');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  git('config', 'user.name', 'Ada');
  git('config', 'user.email', 'ada@example.com');
  git('config', 'commit.gpgsign', 'false');
  await click('Look for changes');
  await message.fill('First version');
  await click(/^Commit \d+ Files$/);
  await said(/Committed \d+ files/);

  // One branch moves the door in the editor, the other moves both objects.
  await click('New Branch…');
  await page.getByLabel('Name of the new branch').fill('swamp');
  await page.keyboard.press('Enter');
  await said('Made the branch swamp');
  await hierarchyRows().first().click();
  await positionX().fill('4');
  await positionX().press('Enter');
  await message.fill('Move the door');
  await click('Save and Commit');
  await said(`Committed ${scene}`);
  await page.getByLabel('Branch', { exact: true }).selectOption('main');
  await said('Switched to main.');
  await hierarchyRows().first().click();
  await expect(positionX()).toHaveValue('0');
  writeScene(7, 3);
  await click('Look for changes');
  await page.locator('.version-file', { hasText: 'Level' }).click();
  await expect(page.locator('.version-objects')).toContainText(
    'Transform › Position0, 0, 0→7, 0, 0',
  );
  await message.fill('Move both');
  await click('Commit 1 File');
  await said(`Committed ${scene}`);

  await click('Merge…');
  await click('Merge');
  await said('1 file needs a decision to merge swamp.');
  await expect(page.locator('.version-conflict legend')).toHaveText('Door › Transform › Position');
  await page.locator('.version-conflict').getByLabel('swamp').check();
  await click('Resolve');
  await said(`Settled ${scene}.`);
  await click('Finish Merge');
  await said('Merged swamp into main.');
  await hierarchyRows().first().click();
  await expect(positionX()).toHaveValue('4');
  await hierarchyRows().nth(1).click();
  await expect(positionX()).toHaveValue('3');

  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.locator('.version-commit')).toHaveCount(4);
});

/** A package that uses each part of what packages can add to the editor. */
const TOWN_PACKAGE = `import type { Easel, Vec3 } from './easel';

export function activate(easel: Easel): void {
  const { scene, sceneView, ui } = easel;
  let height = easel.storage.get('height', 3);
  const field = ui.number('Height', {
    value: height,
    onChange: (value) => easel.storage.set('height', (height = value)),
  });
  const houses = () => scene.objects().filter(({ tags }) => tags.includes('house'));
  let place: Vec3 | null = null;

  sceneView.addTool({
    id: 'house',
    title: 'House',
    hint: 'Drag on the ground.',
    shortcut: 'B',
    pointerDown: (pointer) => (place = pointer.onGround()),
    pointerMove: (pointer) => {
      if (pointer.isDown && place) place = pointer.onGround();
    },
    pointerUp: () => {
      if (!place) return;
      const [x, , z] = place;
      const wall = { name: 'Wall', components: [{ type: 'mesh-renderer', mesh: 'builtin:cube' }] };
      const house = { name: 'House', tags: ['house'], position: [x, height / 2, z] as Vec3 };
      scene.select(scene.create([{ ...house, scale: [2, height, 2], children: [wall] }]));
      place = null;
    },
    cancel: () => (place = null),
    wheel: (steps) => {
      if (!place) return false;
      easel.storage.set('height', (height += Math.round(steps)));
      field.value = height;
      return true;
    },
    draw: (draw) => {
      if (place) draw.label(place, height + ' m');
    },
  });
  sceneView.addSection({
    id: 'houses',
    title: 'Houses',
    mount: (element) => element.append(field.element),
  });
  easel.inspector.addSection({
    id: 'about',
    title: 'About',
    when: ([object]) => object?.tags.includes('house') ?? false,
    mount: (element, objects) => element.append('Selected: ' + objects.length),
  });
  easel.commands.add({
    id: 'clear',
    title: 'Delete All Houses',
    run: () => scene.delete(houses().map(({ id }) => id)),
  });
}
`;

test('lets a package add tools, panels and commands to the editor', async () => {
  // The mouse of whoever is at the computer would take part in the drags.
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) win.setIgnoreMouseEvents(true);
  });
  const folder = join(temp, 'town');
  mkdirSync(join(folder, 'editor'), { recursive: true });
  writeFileSync(join(folder, 'package.json'), '{ "name": "town", "displayName": "Town Builder" }');
  const entry = join(folder, 'editor/index.ts');
  writeFileSync(entry, TOWN_PACKAGE);
  await answerDialogs(folder);
  await clickMenu('file.packages');
  const manager = page.getByRole('dialog', { name: 'Package Manager' });
  await manager.getByRole('button', { name: 'Add from Folder…' }).click();
  await manager.getByRole('button', { name: 'Choose Folder…' }).click();
  // The question whether it may extend the editor is answered with Allow, see launch().
  await manager.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(manager.getByText('Extends the editor')).toBeVisible();
  await manager.getByRole('button', { name: 'Close' }).click();

  // A tab along the right edge opens its sections, which float over the view.
  const sidebar = page.getByRole('complementary', { name: 'Scene view sidebar' });
  const tab = sidebar.getByRole('button', { name: 'Town Builder' });
  const houses = sidebar.getByRole('region', { name: 'Houses' });
  const canvas = page.locator('.viewport-canvas');
  const box = (await canvas.boundingBox())!;
  const tabBox = (await tab.boundingBox())!;
  expect(tabBox.height).toBeGreaterThan(tabBox.width * 2);
  expect(Math.abs(box.x + box.width - tabBox.x - tabBox.width)).toBeLessThan(2);
  await expect(houses).toBeHidden();
  await tab.click();
  await expect(houses).toBeVisible();
  const panel = (await page.locator('.scene-sidebar-panel').boundingBox())!;
  expect(panel.height).toBeLessThan(box.height / 2);
  expect((await canvas.boundingBox())!).toEqual(box);

  // The tool has the mouse to itself. The wheel changes the height, and not the speed of the camera.
  const hint = page.locator('.scene-tool-hint');
  const tool = page.getByRole('button', { name: 'House', exact: true });
  const label = page.locator('.scene-label');
  const height = sidebar.getByRole('textbox', { name: 'Height' });
  await expect(hint).toBeHidden();
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toHaveText('Drag on the ground.');
  const drag = async (): Promise<void> => {
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.65);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.7, { steps: 5 });
  };
  await drag();
  await expect(hint).toBeHidden(); // it is only there while the mouse is over the button
  await expect(label).toHaveText('3 m');
  await page.mouse.wheel(0, -200);
  await expect(label).toHaveText('5 m');
  await expect(height).toHaveValue('5');
  await expect(page.locator('.camera-speed-overlay')).toBeHidden();
  await page.mouse.up();
  await expect(hierarchyRows()).toHaveText(['House', 'Wall']);
  await expect(page.getByRole('textbox', { name: 'Scale Y' })).toHaveValue('5');
  await expect(inspector().locator('[data-section="town/about"]')).toContainText('Selected: 1');

  // Escape takes back a drag, and leaves the tool after that.
  await drag();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(tool).toHaveAttribute('aria-pressed', 'false');
  await expect(hierarchyRows()).toHaveCount(2);

  // A press on the button of a tool is not also a click on the scene behind it, which is empty.
  await tool.dblclick();
  await expect(tool).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(300); // What is under a click is found a few frames later.
  await expect(inspector().locator('[data-section="town/about"]')).toContainText('Selected: 1');

  // Commands are in the menu of the window, and can be undone.
  await clickMenu('package:town/clear');
  await expect(hierarchyRows()).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(hierarchyRows()).toHaveCount(2);
  await page.keyboard.press('b');
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('b');
  await expect(tool).toHaveAttribute('aria-pressed', 'false');

  // N closes and opens the tab that was used last.
  await page.keyboard.press('n');
  await expect(houses).toBeHidden();
  await page.keyboard.press('n');
  await expect(houses).toBeVisible();

  // It starts again when its code changes. An imported style sheet and a panel come with it.
  writeFileSync(join(folder, 'editor/rooms.css'), '.rooms { color: rgb(1, 2, 3); }');
  writeFileSync(
    join(folder, 'editor/rooms.ts'),
    `import './rooms.css';
    import type { Easel } from './easel';
    export function addRooms(easel: Easel): void {
      easel.views.add({ id: 'rooms', title: 'Rooms', mount: (element) => {
        const count = easel.scene.objects().length;
        element.append(Object.assign(document.createElement('b'), {
          className: 'rooms',
          textContent: count + ' objects, height ' + easel.storage.get('height', 0),
        }));
      } });
      easel.sceneView.overlay.addComponent('render', { type: 'sphere' });
    }`,
  );
  const start = 'export function activate(easel: Easel): void {';
  writeFileSync(
    entry,
    `import { addRooms } from './rooms';\n${TOWN_PACKAGE.replace(start, `${start} addRooms(easel);`)}`,
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await expect(page.getByText('Town Builder reloaded')).toBeVisible();
  const rooms = page.locator('.rooms');
  await expect(rooms).toHaveText('2 objects, height 5');
  await expect(rooms).toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(page.locator('.scene-tool')).toHaveCount(1);

  // A mistake is in the Console, and nothing of the package stays.
  writeFileSync(entry, TOWN_PACKAGE.replace(start, `${start} throw new Error('No town');`));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit('focus'));
  await expect(page.locator('.status-bar')).toContainText('No town');
  await expect(rooms).toHaveCount(0);
  await expect(page.locator('.scene-tool')).toHaveCount(0);
  await expect(sidebar).toBeHidden();
  await expect(hierarchyRows()).toHaveCount(2);
});

test('finds actions of the menus, panels and buttons with Ctrl+T', async () => {
  const search = page.getByRole('combobox', { name: 'Find an action' });
  const find = async (text: string): Promise<void> => {
    await clickMenu('view.find-action');
    await search.fill(text);
  };
  const first = page.locator('.action-row').first();

  await find('point ligt');
  await expect(first).toHaveText(/^Point LightGameObject › Light/);
  await search.press('Enter');
  await expect(search).toHaveCount(0);
  await expect(hierarchyRows().last()).toHaveText('Point Light');

  // A menu item that only the main process can run, and one that the editor runs.
  await find('duplicate');
  await search.press('Enter');
  await expect(hierarchyRows().last()).toHaveText(/^Point Light.+1/);
  const zoom = (): Promise<number> =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.zoomLevel);
  const before = await zoom();
  await find('zoom in');
  await search.press('Enter');
  await expect.poll(zoom).toBeGreaterThan(before);
  await find('actual size');
  await search.press('Enter');
  await expect.poll(zoom).toBe(0);

  await find('wireframe');
  await search.press('Enter');
  await expect(page.getByRole('radio', { name: 'Wireframe' })).toBeChecked();

  // New projects open the Built-in folder, where nothing can be made.
  await find('new material');
  await search.press('Enter');
  await expect(page.locator('.asset-tile.selected')).toHaveAttribute('data-key', /New Material/);
  await page.keyboard.press('Escape');
  await hierarchyRows().last().click();

  // The same keys close it, and so does Escape, which does not deselect then.
  await clickMenu('view.find-action');
  await expect(search).toBeFocused();
  await clickMenu('view.find-action');
  await expect(search).toHaveCount(0);
  await clickMenu('view.find-action');
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(positionX()).toBeVisible();
});
