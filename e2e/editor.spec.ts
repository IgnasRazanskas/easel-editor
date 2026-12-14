import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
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
  await page.locator('.asset-tile', { hasText: 'Cylinder' }).dragTo(canvas);
  await expect(hierarchyRows()).toHaveText(['Cylinder']);
  await expect(page.getByRole('textbox', { name: 'Position Y' })).toHaveValue('0');
});

test('reparents by dragging in the Hierarchy', async () => {
  await page.locator('.asset-tile', { hasText: 'Cube' }).dblclick();
  await page.locator('.asset-tile', { hasText: 'Sphere' }).dblclick();
  const sphere = hierarchyRows().filter({ hasText: 'Sphere' });
  const cube = hierarchyRows().filter({ hasText: 'Cube' });
  await sphere.dragTo(cube);
  await expect(sphere).toHaveAttribute('aria-level', '2');
  await expect(cube).toHaveAttribute('aria-expanded', 'true');
});
