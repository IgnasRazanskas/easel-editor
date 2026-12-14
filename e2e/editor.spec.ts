import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let app: ElectronApplication;
let page: Page;

function launchArgs(): string[] {
  const args: string[] = [];
  if (process.env['CI']) {
    // CI machines have no GPU, so render WebGL in software.
    args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
    // Linux CI runners cannot use Chromium's sandbox.
    if (process.platform === 'linux') args.push('--no-sandbox');
  }
  return [...args, '.'];
}

test.beforeEach(async () => {
  app = await electron.launch({ args: launchArgs() });
  // Answer "Discard Changes" to the unsaved-changes prompt so closing never blocks.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0;
    dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
  });
  page = await app.firstWindow();
  await page.locator('.viewport-canvas').waitFor();
});

test.afterEach(async () => {
  await app.close();
});

const hierarchyRows = () => page.locator('.hierarchy .tree [role="treeitem"]');
const inspector = () => page.locator('.inspector');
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
async function dragAndDrop(source: Locator, target: Locator): Promise<void> {
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.move(to.x + to.width / 2 + 1, to.y + to.height / 2, { steps: 2 });
  await page.mouse.up();
}

async function canvasCenter(): Promise<{ x: number; y: number }> {
  const box = await page.locator('.viewport-canvas').boundingBox();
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

test('adds a built-in cube with a Transform and a Mesh Renderer', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await expect(hierarchyRows()).toHaveText(['Cube']);
  await expect(hierarchyRows().first()).toHaveClass(/selected/);
  await expect(page.locator('.component-title')).toHaveText(['Transform', 'Mesh Renderer']);
  // The Transform cannot be removed, so it has no options button.
  await expect(page.locator('[data-type="transform"] .icon-button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add Component' })).toBeDisabled();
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
  const file = join(mkdtempSync(join(tmpdir(), 'easel-e2e-')), 'Arena.scene.json');
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: path });
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, file);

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

test('drops a built-in mesh from the Project panel into the scene view', async () => {
  const canvas = page.locator('.viewport-canvas');
  await dragAndDrop(page.locator('.asset-tile', { hasText: 'Cylinder' }), canvas);
  await expect(hierarchyRows()).toHaveText(['Cylinder']);
  await expect(page.getByRole('textbox', { name: 'Position Y' })).toHaveValue('0');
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

test('switches gizmos between Global and Local space', async () => {
  const toggle = page.getByRole('button', { name: 'Gizmo space' });
  await expect(toggle).toHaveText('Global');
  await toggle.click();
  await expect(toggle).toHaveText('Local');
  await page.locator('.viewport-canvas').focus();
  await page.keyboard.press('x');
  await expect(toggle).toHaveText('Global');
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
