import { app, BrowserWindow, ipcMain, Menu, type IpcMainEvent } from 'electron';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { IpcChannel, SCENE_FILE_EXTENSION, type OpenedFile, type OpenProject } from '../shared/ipc';
import type { ProjectInfo } from '../shared/project';
import { askToOpen, askToSave, showError } from './dialogs';
import { EditorWindow } from './editor-window';
import { buildMenu } from './menu';
import { createProject, STARTER_SCENE } from './projects/create-project';
import { readProjectInfo } from './projects/project-info';
import { ProjectRegistry } from './projects/registry';

// Lets tests run without touching the user's own project list.
const userData = process.env['EASEL_USER_DATA_DIR'];
if (userData) app.setPath('userData', userData);

const registry = new ProjectRegistry(join(app.getPath('userData'), 'projects.json'));

let editor: EditorWindow | null = null;
let isSwitchingProject = false;

const sceneFilters = [
  { name: 'Easel Scene', extensions: [SCENE_FILE_EXTENSION, 'json'] },
  { name: 'All Files', extensions: ['*'] },
];

// --- Projects --------------------------------------------------------------------------------

/** Opens the editor for a project, instead of the one that is open now. */
async function showEditor(project: ProjectInfo | null): Promise<void> {
  // Loaded when needed: reading scripts takes the TypeScript compiler, which is slow to start.
  const { ProjectSession } = await import('./projects/session');
  const previous = editor;
  const next = new EditorWindow(project && new ProjectSession(project));
  editor = next;
  next.window.on('closed', () => {
    if (editor === next) editor = null;
  });
  // Only now, because the app quits when its last window closes.
  previous?.window.destroy();
}

async function openProject(project: ProjectInfo): Promise<void> {
  registry.add(project);
  await showEditor(project);
}

async function canLeaveScene(): Promise<boolean> {
  return !editor || editor.canDiscard();
}

async function chooseProject(): Promise<void> {
  const folder = await askToOpen(editor?.window ?? null, {
    title: 'Open Project',
    buttonLabel: 'Open Project',
    defaultPath: projectsFolder(),
    properties: ['openDirectory'],
  });
  if (!folder) return;
  const project = await readProjectInfo(folder);
  if (await canLeaveScene()) await openProject(project);
}

async function chooseNewProject(): Promise<void> {
  const folder = await askToSave(editor?.window ?? null, {
    title: 'New Project',
    buttonLabel: 'Create Project',
    nameFieldLabel: 'Project name:',
    defaultPath: join(projectsFolder(), 'My Game'),
    properties: ['createDirectory'],
  });
  if (folder && (await canLeaveScene())) await openProject(await createProject(folder));
}

/** Where dialogs for projects start: next to the project that was opened last. */
function projectsFolder(): string {
  const [latest] = registry.list();
  const folder = latest && dirname(latest.path);
  return folder && existsSync(folder) ? folder : app.getPath('documents');
}

/** Runs something that may switch projects, one at a time, and shows what went wrong. */
async function switchProject(command: () => Promise<void>): Promise<void> {
  if (isSwitchingProject) return;
  isSwitchingProject = true;
  try {
    await command();
  } catch (error) {
    await showError(editor?.window ?? null, 'Could not open the project.', error);
  } finally {
    isSwitchingProject = false;
  }
}

/** The scene a project was left with, or the one new projects start with. */
async function readStartScene(project: ProjectInfo): Promise<OpenedFile | null> {
  for (const scene of [registry.find(project.path)?.lastScene, STARTER_SCENE]) {
    if (!scene) continue;
    const path = resolve(project.path, scene);
    try {
      return { path, contents: await readFile(path, 'utf8') };
    } catch {
      // Moved or deleted.
    }
  }
  return null;
}

// --- Messages from the editor ----------------------------------------------------------------

/** The editor a message came from. Null if it was closed or replaced in the meantime. */
function senderOf(event: Pick<IpcMainEvent, 'sender'>): EditorWindow | null {
  return editor?.window.webContents === event.sender ? editor : null;
}

function rememberScene(sender: EditorWindow | null, path: string): void {
  if (sender?.session) registry.setLastScene(sender.session.project.path, path);
}

function registerIpc(): void {
  ipcMain.handle(IpcChannel.GetProject, async (event): Promise<OpenProject | null> => {
    const session = senderOf(event)?.session;
    if (!session) return null;
    const scene = await readStartScene(session.project);
    // Last, so a newer scan cannot reach the editor before this one.
    return { project: session.project, scene, contents: await session.contents() };
  });

  ipcMain.handle(IpcChannel.OpenScene, async (event): Promise<OpenedFile | null> => {
    const sender = senderOf(event);
    const path = await askToOpen(sender?.window ?? null, {
      defaultPath: sender?.session?.sceneFolder,
      properties: ['openFile'],
      filters: sceneFilters,
    });
    if (!path) return null;
    const contents = await readFile(path, 'utf8');
    rememberScene(sender, path);
    return { path, contents };
  });

  ipcMain.handle(IpcChannel.SaveScene, async (event, path: unknown, contents: unknown) => {
    if (typeof path !== 'string' || typeof contents !== 'string') {
      throw new TypeError('saveScene expects a path and contents');
    }
    await writeFile(path, contents, 'utf8');
    rememberScene(senderOf(event), path);
  });

  ipcMain.handle(
    IpcChannel.SaveSceneAs,
    async (event, suggestedName: unknown, contents: unknown): Promise<string | null> => {
      if (typeof suggestedName !== 'string' || typeof contents !== 'string') {
        throw new TypeError('saveSceneAs expects a name and contents');
      }
      const sender = senderOf(event);
      const name = `${basename(suggestedName)}.${SCENE_FILE_EXTENSION}`;
      const path = await askToSave(sender?.window ?? null, {
        defaultPath: join(sender?.session?.sceneFolder ?? '', name),
        filters: sceneFilters,
      });
      if (!path) return null;
      await writeFile(path, contents, 'utf8');
      rememberScene(sender, path);
      return path;
    },
  );

  ipcMain.on(IpcChannel.SetDocumentState, (event, state: unknown) => {
    if (typeof state !== 'object' || state === null) return;
    const { title, dirty } = state as { title?: unknown; dirty?: unknown };
    senderOf(event)?.setDocumentState(String(title), dirty === true);
  });

  ipcMain.on(IpcChannel.SetAltMenuSuppressed, (event, suppressed: unknown) => {
    const sender = senderOf(event);
    if (sender) sender.altMenuSuppressed = suppressed === true;
  });

  ipcMain.handle(IpcChannel.ConfirmDiscard, async (event): Promise<boolean> => {
    return (await senderOf(event)?.canDiscard()) ?? true;
  });
}

// --- Application -----------------------------------------------------------------------------

void app.whenReady().then(async () => {
  registerIpc();
  Menu.setApplicationMenu(
    buildMenu({
      getWindow: () => editor?.window ?? null,
      newProject: () => void switchProject(chooseNewProject),
      openProject: () => void switchProject(chooseProject),
    }),
  );
  await showEditor(null);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void showEditor(null);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
