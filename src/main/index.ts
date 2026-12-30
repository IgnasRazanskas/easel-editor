import {
  app,
  BaseWindow,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  shell,
  type IpcMainEvent,
} from 'electron';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  IpcChannel,
  SCENE_FILE_EXTENSION,
  type EditorGame,
  type MenuAction,
  type OpenedFile,
  type OpenProject,
  type PackageCommand,
} from '../shared/ipc';
import {
  isProjectFile,
  movedPath,
  type AssetFile,
  type AssetsWritten,
  type CopyResult,
  type FileChange,
  type FileMove,
  type ImportResult,
  type ProjectFile,
  type ProjectInfo,
  type RecentProject,
} from '../shared/project';
import {
  isAgent,
  isChatMessage,
  isHistoryLimit,
  isHistoryPoint,
  isPermissionAnswer,
  readChatOptions,
  type ProjectHistory,
} from '../shared/claude';
import type { OpenScene } from '../shared/asset-uses';
import { isTaskChange } from '../shared/claude-tasks';
import type { NewProjectRequest, NewProjectState } from '../shared/new-project';
import type { PackageChangeResult } from '../shared/packages';
import { isCodePlace, type CodePlace } from '../shared/problems';
import { isLiveRequest } from '../shared/live-game';
import { isLivePictureRequest } from '../shared/live-picture';
import { asRecord } from '../shared/records';
import type { SettingsState } from '../shared/settings';
import { newerReleases } from '../shared/updates';
import {
  isVersionControlAction,
  type ChangedFile,
  type Commit,
  type ConflictVersions,
  type FileComparison,
  type VersionControlState,
} from '../shared/version-control';
import { applySettingsChange, isSettingsChange, readSettings } from './app-settings';
import { registerAssetScheme, serveAssets } from './asset-protocol';
import {
  formatsOf,
  isBuildOptions,
  readBuildState,
  rememberBuild,
  shownPath,
} from './build/build-actions';
import { removeBuild, storedBuildFolder } from './build/build-history';
import { openInCodeEditor } from './code-editor';
import { askToOpen, askToSave, showError } from './dialogs';
import { EditorWindow } from './editor-window';
import { buildMenu, menuActions, runMenuAction, type MenuActions } from './menu';
import { changePackage, isPackageChange, type FolderAction } from './package-actions';
import { registerPackageHooks } from './package-hooks';
import { getPreferencesFile, readSceneViewControls } from './preferences';
import { createProject, STARTER_SCENE } from './projects/create-project';
import { packageCatalog } from './projects/package-catalog';
import { developmentVersion, isNewerEasel, questionAboutNewer } from './projects/easel-version';
import {
  ENGINE_VERSION,
  installEngine,
  otherEngine,
  questionAboutEngine,
} from './projects/engine-version';
import {
  checkNewProject,
  freeName,
  isNewProjectRequest,
  NewProjectFolder,
  packagesForNew,
} from './projects/new-project';
import type { Question } from './projects/package-question';
import { moveOwnFolders, moveProject, moveTarget } from './projects/move-project';
import { isProjectOpen, markOpen } from './projects/open-marks';
import { resolveInside } from './projects/paths';
import { readProjectInfo } from './projects/project-info';
import { isPicture, readPicture, writePicture } from './projects/project-picture';
import { isRecoveryKind, isRecoveryPart } from './projects/recovery';
import { appIconFile, tileIcon } from './projects/app-icon';
import { ProjectRegistry } from './projects/registry';
import { ensurePackageTypings } from './projects/package-typings';
import { ensureScriptSnippets } from './projects/script-snippets';
import { ensureTypings } from './projects/typings';
import type { ProjectSession } from './projects/session';
import { ProjectSettings } from './projects/settings';
import { SettingsWindowHolder } from './settings-window';
import { REPOSITORY, Updates } from './updates';
import { createLauncherWindow } from './window';

// Lets tests run without touching the user's own project list.
const userData = process.env['EASEL_USER_DATA_DIR'];
if (userData) app.setPath('userData', userData);

registerAssetScheme();

const registry = new ProjectRegistry(join(app.getPath('userData'), 'projects.json'));

const newProjectFolder = new NewProjectFolder(join(app.getPath('userData'), 'new-project.json'));

/** The user's own choices for Easel, such as `codeEditor`. The Settings window writes it. */
const preferencesFile = getPreferencesFile();

const updates = new Updates(
  join(app.getPath('userData'), 'releases.json'),
  app.getVersion(),
  // Lets tests look for versions in a repository of their own.
  process.env['EASEL_REPOSITORY'] ?? REPOSITORY,
  (url, init) => net.fetch(url, init),
);

const settingsWindow = new SettingsWindowHolder();

// The app shows one of these at a time.
let launcher: BrowserWindow | null = null;
let editor: EditorWindow | null = null;
let isSwitchingProject = false;
/** Where the user chose to move a project. */
let chosenMove: { from: string; to: string } | null = null;
let isMovingProject = false;

const sceneFilters = [
  { name: 'Easel Scene', extensions: [SCENE_FILE_EXTENSION, 'json'] },
  { name: 'All Files', extensions: ['*'] },
];

// --- Projects --------------------------------------------------------------------------------

/** Shows the list of projects, instead of the editor. */
function showLauncher(): void {
  const next = createLauncherWindow();
  const previous = [launcher, editor?.window];
  launcher = next;
  editor = null;
  showMenu(); // without the commands of packages
  settingsWindow.close(); // it shows the settings of the project that was open
  next.on('close', (event) => {
    if (isMovingProject) event.preventDefault(); // or half a copy would stay on the other drive
  });
  next.on('closed', () => {
    if (launcher !== next) return;
    launcher = null;
    settingsWindow.close(); // or it would keep the app running
  });
  // Only now, because the app quits when its last window closes.
  for (const win of previous) win?.destroy();
}

/** The version of Easel that projects note. */
function runningVersion(): string {
  const version = app.getVersion();
  return app.isPackaged ? version : developmentVersion(version, updates.read().releases);
}

/** Asks before a project of a newer Easel is opened. Resolves to whether to open it. */
async function mayOpen({ path, name }: ProjectInfo): Promise<boolean> {
  const easel = new ProjectSettings(path).readEasel();
  const running = runningVersion();
  if (!easel || !isNewerEasel(easel, running)) return true;
  const { answers, ...question } = questionAboutNewer(name, easel, running);
  const options = {
    type: 'warning' as const,
    ...{ ...question, defaultId: 0, cancelId: answers.length - 1, noLink: true },
  };
  const parent = currentWindow();
  const { response } = await (parent
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options));
  const answer = answers[response];
  if (answer === 'download') await shell.openExternal(updates.read().downloads);
  return answer === 'open';
}

/**
 * Offers to install the PlayCanvas of Easel in a project that has another one. Before the editor
 * opens, so that no game uses the files. The project opens in any case.
 */
async function offerEngine({ path, name }: ProjectInfo): Promise<void> {
  const installed = otherEngine(path);
  const settings = new ProjectSettings(path);
  if (installed === null || settings.readSkippedEngine() === ENGINE_VERSION) return;
  const options = {
    type: 'question' as const,
    ...questionAboutEngine(name, installed),
    ...{ defaultId: 0, cancelId: 1, noLink: true },
    checkboxLabel: `Do not ask again for PlayCanvas ${ENGINE_VERSION}`,
  };
  const parent = currentWindow();
  const { response, checkboxChecked } = await (parent
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options));
  if (response !== 0) {
    if (checkboxChecked) settings.skipEngine(ENGINE_VERSION);
    settings.flush();
    return;
  }
  parent?.setProgressBar(2); // moves without an end, as nobody knows how long it takes
  try {
    await installEngine(path);
  } catch (error) {
    await showError(currentWindow(), 'Could not change the PlayCanvas of the project', error);
  } finally {
    if (parent && !parent.isDestroyed()) parent.setProgressBar(-1);
  }
}

/** Opens a project in the editor, instead of the launcher or the project that is open now. */
async function openProject(project: ProjectInfo): Promise<void> {
  // Loaded when needed: reading scripts takes the TypeScript compiler, which is slow to start.
  const { ProjectSession } = await import('./projects/session');
  await offerEngine(project);
  registry.add(project);
  const session = new ProjectSession(project);
  session.settings.noteEasel(runningVersion());
  const unmark = await markOpen(project.path);
  const next = new EditorWindow(session, (path, place) => showInCodeEditor(session, path, place));
  const previous = [launcher, editor?.window];
  editor = next;
  launcher = null;
  showMenu(); // the packages of this project add their commands once it is loaded
  settingsWindow.close(); // it shows the settings of the project that was open, if any
  next.window.on('closed', () => {
    unmark();
    if (editor !== next) return;
    editor = null;
    settingsWindow.close(); // or it would keep the app running
  });
  for (const win of previous) win?.destroy();
}

/**
 * Opens the project in the user's code editor.
 * @param path A file of it to show, or null for just the project.
 */
async function showInCodeEditor(
  session: ProjectSession,
  path: string | null,
  place?: CodePlace,
): Promise<void> {
  const file = path === null ? undefined : session.locate(path);
  // Projects from before Easel wrote one, or made elsewhere, get autocomplete for PlayCanvas too.
  await ensureTypings(session.project.path);
  await ensureScriptSnippets(session.project.path);
  ensurePackageTypings(session.project.path);
  await openInCodeEditor(preferencesFile, session.project.path, file, place);
}

async function openRegisteredProject(path: string): Promise<void> {
  const project = await readProjectInfo(findRegistered(path).path);
  if (await mayOpen(project)) await openProject(project);
}

/** Opens the folder of a project in the system's file manager. */
async function showProjectFolder(path: string): Promise<void> {
  const problem = await shell.openPath(findRegistered(path).path);
  if (problem) throw new Error(problem);
}

/** Moves the folder of a project to the Recycle Bin or Trash, and takes it off the list. */
async function deleteProject(path: string): Promise<void> {
  const project = findRegistered(path);
  await checkNotOpen(project);
  try {
    await shell.trashItem(resolve(project.path));
  } catch (error) {
    const trash = process.platform === 'win32' ? 'Recycle Bin' : 'Trash';
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${project.path} could not be moved to the ${trash}. Close the programs that use its files, ` +
        `such as a code editor or a terminal, and try again.\n\n${reason}`,
      { cause: error },
    );
  }
  registry.remove(project.path);
}

/** Throws if another Easel has the project open, which would lose its files. */
async function checkNotOpen({ path, name }: ProjectInfo): Promise<void> {
  if (!(await isProjectOpen(path))) return;
  throw new Error(`${name} is open in another Easel window. Close it there first.`);
}

/** Asks for the folder to move a project into. Resolves to where the project would be then. */
async function chooseMove(path: string): Promise<string | null> {
  const project = findRegistered(path);
  await checkNotOpen(project);
  const folder = await askToOpen(currentWindow(), {
    title: `Move ${project.name} Into`,
    buttonLabel: 'Choose Folder',
    defaultPath: dirname(resolve(project.path)),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (!folder) return null;
  const to = await moveTarget(project.path, folder);
  chosenMove = { from: project.path, to };
  return to;
}

/** Moves a project to the path that the user chose, and changes the list. */
async function moveChosenProject(path: string, to: unknown): Promise<void> {
  const project = findRegistered(path);
  const chosen = chosenMove;
  chosenMove = null;
  if (chosen?.from !== project.path || chosen.to !== to) throw new Error('Choose a folder first.');
  let leftover: unknown;
  isMovingProject = true;
  try {
    leftover = await moveProject(project.path, chosen.to, {
      trash: (folder) => shell.trashItem(resolve(folder)),
      check: () => checkNotOpen(project),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `It is still in ${project.path}. Close the programs that use its files, such as a code editor ` +
        'or a terminal, and try again. If it was played or built since Easel started, restart Easel ' +
        `first.\n\n${reason}`,
      { cause: error },
    );
  } finally {
    isMovingProject = false;
  }
  followProject(project.path, { path: chosen.to, name: project.name });
  if (leftover === null) return;
  await showError(
    currentWindow(),
    `${project.name} was moved, but its old folder is still there.`,
    new Error(`Delete ${project.path} yourself. The project is in ${chosen.to} now.`),
  );
}

/** Asks where a project is that was moved without Easel, and changes the list. */
async function locateProject(path: string): Promise<void> {
  const project = findRegistered(path);
  const folder = await askToOpen(currentWindow(), {
    title: `Find the Folder of ${project.name}`,
    buttonLabel: 'Choose Folder',
    defaultPath: projectsFolder(),
    properties: ['openDirectory'],
  });
  if (!folder) return;
  const found = await readProjectInfo(folder);
  if (registry.find(found.path)) throw new Error(`${found.path} is already in the list.`);
  if (found.name !== project.name && !(await isSameProject(project, found))) return;
  followProject(project.path, found);
}

async function isSameProject(project: ProjectInfo, found: ProjectInfo): Promise<boolean> {
  const options = {
    type: 'question' as const,
    message: `Is this ${project.name}?`,
    detail: `The project in ${found.path} is named ${found.name}.`,
    ...{ buttons: ['Use This Folder', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true },
  };
  const parent = currentWindow();
  const { response } = await (parent
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options));
  return response === 0;
}

/** Changes what Easel remembers about a project by its folder. */
function followProject(from: string, project: ProjectInfo): void {
  registry.relocate(from, project);
  try {
    moveOwnFolders(from, project.path);
  } catch (error) {
    // A damaged list of folders is reported where packages are used.
    console.error('Could not keep the package folders of the project', error);
  }
}

/** The launcher can only name projects on the list, so it cannot open or delete just any path. */
function findRegistered(path: string): ProjectInfo {
  const project = registry.find(path);
  if (!project) throw new Error(`${path} is not in the list of projects.`);
  return project;
}

async function canLeaveScene(): Promise<boolean> {
  if (!editor) return true;
  editor.gameView.window?.close();
  return editor.canDiscard();
}

async function leaveProject(): Promise<void> {
  if (await canLeaveScene()) showLauncher();
}

async function chooseProject(): Promise<void> {
  const folder = await askToOpen(currentWindow(), {
    title: 'Open Project',
    buttonLabel: 'Open Project',
    defaultPath: projectsFolder(),
    properties: ['openDirectory'],
  });
  if (!folder) return;
  const project = await readProjectInfo(folder);
  if ((await mayOpen(project)) && (await canLeaveScene())) await openProject(project);
}

/** What the New Project screen shows when it opens. */
function readNewProject(): NewProjectState {
  const folder = newProjectFolder.read() ?? projectsFolder();
  const { releases, downloads } = updates.read();
  const [newest] = newerReleases({ current: app.getVersion(), releases, downloads });
  return {
    name: freeName(folder),
    folder,
    easel: runningVersion(),
    engine: ENGINE_VERSION,
    newer: newest ? { version: newest.version, downloads } : null,
    packages: packagesForNew(),
  };
}

async function createNewProject(request: NewProjectRequest): Promise<void> {
  const { path, problem } = await checkNewProject(request.name, request.folder);
  if (problem !== null) throw new Error(problem);
  if (!(await canLeaveScene())) return;
  const project = await createProject(path, request.template);
  newProjectFolder.save(dirname(path));
  // Listed even if a package takes long and Easel is closed meanwhile.
  registry.add(project);
  await addPackages(project, request.packages);
  await openProject(project);
}

/** Adds packages to a new project. It can be used without those that do not work. */
async function addPackages({ path: root }: ProjectInfo, names: readonly string[]): Promise<void> {
  const parent = currentWindow();
  if (names.length === 0 || !parent) return;
  const notes: string[] = [];
  for (const name of names) {
    try {
      const result = await changePackage(
        { action: 'add', name },
        {
          root,
          chooseFolder: () => Promise.resolve(null),
          trash: (path) => shell.trashItem(path),
          projects: () => registry.list().map(({ path }) => path),
          ask: (question) => askAboutPackages(parent, question),
          askAboutEditor: () => Promise.resolve(false), // the editor asks once it is open
        },
      );
      if (result?.warning) notes.push(`${name}: ${result.warning}`);
    } catch (error) {
      notes.push(
        `${name} was not added: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (notes.length === 0) return;
  await dialog.showMessageBox(parent, {
    type: 'warning',
    message: 'The project was created, but not all went well with its packages',
    detail: `${notes.join('\n\n')}\n\nYou can add packages in the Package Manager.`,
  });
}

/** Where dialogs for projects start: next to the project that was opened last. */
function projectsFolder(): string {
  const [latest] = registry.list();
  const folder = latest && dirname(latest.path);
  return folder && existsSync(folder) ? folder : app.getPath('documents');
}

function currentWindow(): BrowserWindow | null {
  return editor?.window ?? launcher;
}

/** Runs something that may switch projects, one at a time, and shows what went wrong. */
async function switchProject(
  command: () => Promise<void>,
  problem = 'Could not open the project.',
): Promise<void> {
  if (isSwitchingProject) return;
  isSwitchingProject = true;
  try {
    await command();
  } catch (error) {
    await showError(currentWindow(), problem, error);
  } finally {
    isSwitchingProject = false;
  }
}

/** The scene a project was left with, or else the one it says to start with. */
async function readStartScene({ project, settings }: ProjectSession): Promise<OpenedFile | null> {
  const last = registry.find(project.path)?.lastScene;
  const { startScene = STARTER_SCENE } = settings.readShared();
  // The shared settings can come from someone else, so they only get to open scenes of the project.
  for (const path of [
    last && resolve(project.path, last),
    resolveInside(project.path, startScene),
  ]) {
    if (!path) continue;
    try {
      return { path, contents: await readFile(path, 'utf8') };
    } catch {
      // Moved or deleted.
    }
  }
  return null;
}

// --- Messages from the launcher --------------------------------------------------------------

function registerLauncherIpc(): void {
  const withPath = (
    path: unknown,
    command: (path: string) => Promise<void>,
    problem?: string,
  ): Promise<void> => {
    if (typeof path !== 'string') throw new TypeError('Expected the path of a project');
    return switchProject(() => command(path), problem);
  };
  ipcMain.handle(IpcChannel.ListProjects, async () =>
    Promise.all((await registry.recent()).map(withDetails)),
  );
  ipcMain.handle(IpcChannel.ReadNewProject, () => readNewProject());
  ipcMain.handle(IpcChannel.CheckNewProject, (_event, name: unknown, folder: unknown) =>
    checkNewProject(String(name), String(folder)),
  );
  ipcMain.handle(IpcChannel.ChooseNewProjectFolder, (_event, folder: unknown) =>
    askToOpen(currentWindow(), {
      title: 'Choose Where to Make the Project',
      buttonLabel: 'Choose Folder',
      defaultPath: typeof folder === 'string' && existsSync(folder) ? folder : projectsFolder(),
      properties: ['openDirectory', 'createDirectory'],
    }),
  );
  ipcMain.handle(IpcChannel.CreateProject, (_event, request: unknown) => {
    if (!isNewProjectRequest(request)) throw new TypeError('Expected a project to create');
    return switchProject(() => createNewProject(request), 'Could not create the project.');
  });
  ipcMain.handle(IpcChannel.ChooseProject, () => switchProject(chooseProject));
  ipcMain.handle(IpcChannel.OpenProject, (_event, path: unknown) =>
    withPath(path, openRegisteredProject),
  );
  ipcMain.handle(IpcChannel.ShowProjectFolder, (_event, path: unknown) =>
    withPath(path, showProjectFolder),
  );
  ipcMain.handle(IpcChannel.RemoveProject, (_event, path: unknown) => {
    if (typeof path === 'string') registry.remove(path);
  });
  ipcMain.handle(IpcChannel.DeleteProject, (_event, path: unknown) =>
    withPath(path, deleteProject, 'Could not delete the project.'),
  );
  ipcMain.handle(IpcChannel.ChooseProjectMove, async (_event, path: unknown) => {
    let to: string | null = null;
    const choose = async (from: string): Promise<void> => {
      to = await chooseMove(from);
    };
    await withPath(path, choose, 'Could not move the project.');
    return to;
  });
  ipcMain.handle(IpcChannel.MoveProject, (_event, path: unknown, to: unknown) =>
    withPath(path, (from) => moveChosenProject(from, to), 'Could not move the project.'),
  );
  ipcMain.handle(IpcChannel.LocateProject, (_event, path: unknown) =>
    withPath(path, locateProject, 'Could not use this folder.'),
  );
  ipcMain.handle(IpcChannel.ReadChangelog, () => updates.read());
  ipcMain.handle(IpcChannel.CheckForUpdates, () => updates.check());
}

// --- Messages from the Settings window -------------------------------------------------------

function registerSettingsIpc(): void {
  const requireSettingsWindow = (event: Pick<IpcMainEvent, 'sender'>): void => {
    if (!settingsWindow.isSender(event.sender)) throw new Error('Only the Settings window may ask');
  };
  const read = () => readSettings(preferencesFile, editor?.session ?? null);

  ipcMain.handle(IpcChannel.OpenSettings, () => settingsWindow.open(currentWindow()));
  ipcMain.handle(IpcChannel.ReadSettings, (event): Promise<SettingsState> => {
    requireSettingsWindow(event);
    return read();
  });
  ipcMain.handle(IpcChannel.ChangeSettings, (event, change: unknown): Promise<SettingsState> => {
    requireSettingsWindow(event);
    if (!isSettingsChange(change)) throw new TypeError('changeSettings expects a change');
    applySettingsChange(preferencesFile, editor?.session ?? null, change);
    return read();
  });
  ipcMain.handle(IpcChannel.ChooseCodeEditorProgram, (event): Promise<string | null> => {
    requireSettingsWindow(event);
    return askToOpen(settingsWindow.current, {
      title: 'Choose Code Editor',
      buttonLabel: 'Choose',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [
              { name: 'Programs', extensions: ['exe', 'cmd', 'bat'] },
              { name: 'All Files', extensions: ['*'] },
            ]
          : [],
    });
  });
}

// --- Messages from the editor ----------------------------------------------------------------

/** The editor a message came from. Null if it was closed or replaced in the meantime. */
function senderOf(event: Pick<IpcMainEvent, 'sender'>): EditorWindow | null {
  return editor?.window.webContents === event.sender ? editor : null;
}

function rememberScene(sender: EditorWindow | null, path: string): void {
  if (sender) registry.setLastScene(sender.session.project.path, path);
}

/** Remembers where the last scene went, so the project still opens with it. */
function followLastScene({ path }: ProjectInfo, moves: readonly FileMove[]): void {
  const scene = registry.find(path)?.lastScene;
  if (!scene) return;
  const folder = resolve(path, 'public');
  const below = relative(folder, resolve(path, scene)).split(sep).join('/');
  const next = movedPath(below, moves);
  if (next !== below) registry.setLastScene(path, join(folder, next));
}

/** The editor a request to change files came from. Throws if its project is no longer open. */
function requireSender(event: Pick<IpcMainEvent, 'sender'>): EditorWindow {
  const sender = senderOf(event);
  if (!sender) throw new Error('The project is no longer open');
  return sender;
}

/** Asks where a package is, or where to create it. @param root The folder of the open project. */
function askForPackageFolder(
  parent: BrowserWindow,
  root: string,
  action: FolderAction,
  name: string,
): Promise<string | null> {
  if (action === 'create' || action === 'edit-copy') {
    const label = action === 'create' ? 'Create Package' : 'Edit a Copy';
    return askToSave(parent, {
      title: label,
      defaultPath: join(dirname(root), name),
      buttonLabel: label,
      properties: ['createDirectory'],
    });
  }
  const titles = {
    locate: `Locate "${name}" for all projects`,
    'use-folder': `Choose the folder of "${name}" for this project`,
    register: 'Choose Package Folder',
  };
  return askToOpen(parent, {
    title: titles[action],
    defaultPath: dirname(root),
    properties: ['openDirectory'],
  });
}

/**
 * Asks something about the packages of a project. The last button cancels.
 * @param defaultId The button that Enter presses.
 */
async function askAboutPackages(
  parent: BrowserWindow,
  { message, detail, buttons }: Question,
  defaultId = 0,
): Promise<number> {
  const cancelId = buttons.length - 1;
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    ...{ buttons, message, detail, cancelId, defaultId, noLink: true },
  });
  return response;
}

function registerEditorIpc(): void {
  ipcMain.handle(IpcChannel.ListPackages, (event) =>
    packageCatalog(requireSender(event).session.project.path),
  );
  ipcMain.handle(
    IpcChannel.ChangePackage,
    async (event, change: unknown): Promise<PackageChangeResult | null> => {
      if (!isPackageChange(change)) throw new TypeError('changePackage expects a change');
      const sender = requireSender(event);
      const root = sender.session.project.path;
      const ask = async (question: Question, defaultId?: number): Promise<number> => {
        const answer = await askAboutPackages(sender.window, question, defaultId);
        if (senderOf(event) !== sender) throw new Error('The project is no longer open');
        return answer;
      };
      const result = await changePackage(change, {
        root,
        chooseFolder: async (action, name) => {
          const folder = await askForPackageFolder(sender.window, root, action, name);
          return senderOf(event) === sender ? folder : null;
        },
        trash: (path) => shell.trashItem(path),
        projects: () => registry.list().map(({ path }) => path),
        ask,
        // Code should not get to run because someone pressed Enter.
        askAboutEditor: async (question) => (await ask(question, 1)) === 0,
      });
      if (result && change.action !== 'check') await sender.reloadProject();
      return result;
    },
  );

  ipcMain.handle(IpcChannel.GetProject, async (event): Promise<OpenProject | null> => {
    const sender = senderOf(event);
    if (!sender) return null;
    const { session } = sender;
    const scene = await readStartScene(session);
    const last = registry.find(session.project.path)?.lastScene;
    const recovered = await sender.offerRecovery(last ? resolve(session.project.path, last) : null);
    // Last, so a newer scan cannot reach the editor before this one.
    const contents = await session.contents();
    session.modelsShown(contents);
    sender.isProjectShown = true;
    return {
      project: session.project,
      scene,
      recovered,
      userSettings: session.settings.readUser(),
      contents,
    };
  });

  ipcMain.handle(IpcChannel.OpenScene, async (event): Promise<OpenedFile | null> => {
    const sender = senderOf(event);
    const path = await askToOpen(sender?.window ?? null, {
      defaultPath: sender?.session.sceneFolder,
      properties: ['openFile'],
      filters: sceneFilters,
    });
    if (!path) return null;
    const contents = await readFile(path, 'utf8');
    rememberScene(sender, path);
    return { path, contents };
  });

  ipcMain.handle(IpcChannel.OpenSceneFile, async (event, path: unknown): Promise<OpenedFile> => {
    if (typeof path !== 'string') throw new TypeError('openSceneFile expects a path');
    const sender = requireSender(event);
    const file = resolveInside(sender.session.project.path, path);
    if (file === null || !file.endsWith(`.${SCENE_FILE_EXTENSION}`)) {
      throw new Error(`${path} is not a scene of this project`);
    }
    const contents = await readFile(file, 'utf8');
    rememberScene(sender, file);
    return { path: file, contents };
  });

  ipcMain.handle(IpcChannel.WriteRecovery, async (event, part: unknown) => {
    if (!isRecoveryPart(part)) throw new TypeError('recovery.write expects a part of a copy');
    await senderOf(event)?.recovery.write(part);
  });
  ipcMain.handle(IpcChannel.ClearRecovery, async (event, kind: unknown) => {
    if (!isRecoveryKind(kind)) throw new TypeError('recovery.clear expects scene or prefab');
    await senderOf(event)?.recovery.clear(kind);
  });

  ipcMain.handle(IpcChannel.SaveScene, async (event, path: unknown, contents: unknown) => {
    if (typeof path !== 'string' || typeof contents !== 'string') {
      throw new TypeError('saveScene expects a path and contents');
    }
    await writeFile(path, contents, 'utf8');
    const sender = senderOf(event);
    rememberScene(sender, path);
    void sender?.reloadProject().catch(console.error);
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
        defaultPath: join(sender?.session.sceneFolder ?? '', name),
        filters: sceneFilters,
      });
      if (!path) return null;
      await writeFile(path, contents, 'utf8');
      rememberScene(sender, path);
      void sender?.reloadProject().catch(console.error);
      return path;
    },
  );

  ipcMain.handle(IpcChannel.ReadScenesWithPrefabs, async (event): Promise<ProjectFile[]> => {
    return (await senderOf(event)?.session.readScenesWithPrefabs()) ?? [];
  });

  ipcMain.handle(IpcChannel.WriteProjectFile, async (event, file: unknown) => {
    const { path, contents } = (file ?? {}) as Partial<ProjectFile>;
    if (typeof path !== 'string' || typeof contents !== 'string') {
      throw new TypeError('writeProjectFile expects a path and contents');
    }
    const sender = requireSender(event);
    await sender.session.write({ path, contents });
    sender.updatePlayFile(path);
  });

  ipcMain.handle(IpcChannel.SetUnsavedAssets, (event, unsaved: unknown): void => {
    const { files, assets } = asRecord(unsaved);
    if (!Array.isArray(files) || !files.every(isProjectFile) || !isTextList(assets)) {
      throw new TypeError('setUnsavedAssets expects files with a path and contents, and assets');
    }
    requireSender(event).setUnsavedAssets({ files, assets });
  });

  ipcMain.handle(IpcChannel.CreateFolder, (event, path: unknown): Promise<FileChange> => {
    if (typeof path !== 'string') throw new TypeError('createFolder expects a path');
    return requireSender(event).session.createFolder(path);
  });

  ipcMain.handle(
    IpcChannel.CreateScript,
    (event, path: unknown, from: unknown): Promise<FileChange> => {
      if (typeof path !== 'string') throw new TypeError('createScript expects a path');
      const { session } = requireSender(event);
      if (from === undefined) return session.createScript(path);
      const { package: name, file } = asRecord(from);
      if (typeof name !== 'string' || typeof file !== 'string') {
        throw new TypeError('createScript expects a package and a file of it, or neither');
      }
      return session.createScript(path, { package: name, file });
    },
  );

  ipcMain.handle(
    IpcChannel.CreateFile,
    (event, path: unknown, contents: unknown, atlas: unknown): Promise<FileChange> => {
      if (atlas !== undefined && !(atlas instanceof Uint8Array)) {
        throw new TypeError('Expected PNG bytes');
      }
      if (typeof path !== 'string' || typeof contents !== 'string') {
        throw new TypeError('createFile expects a path and contents');
      }
      return requireSender(event).session.createFile(path, contents, atlas);
    },
  );

  ipcMain.handle(IpcChannel.WriteAssets, (event, files: unknown): Promise<AssetsWritten> => {
    if (!Array.isArray(files) || !files.every(isAssetFile)) {
      throw new TypeError('writeAssets expects files with a path and contents');
    }
    return requireSender(event).session.writeAssets(files);
  });

  ipcMain.on(IpcChannel.SetPackageCommands, (event, commands: unknown) => {
    if (senderOf(event) !== editor || !Array.isArray(commands)) return;
    showMenu(commands.filter(isPackageCommand));
  });

  ipcMain.handle(IpcChannel.ReadMenu, (event): MenuAction[] => {
    requireSender(event);
    return menuActions(Menu.getApplicationMenu()?.items ?? [], process.platform === 'darwin');
  });

  ipcMain.handle(IpcChannel.RunMenuAction, (event, id: unknown): void => {
    if (typeof id !== 'string') throw new TypeError('runMenuAction expects an id');
    runMenuAction(Menu.getApplicationMenu()?.items ?? [], id, requireSender(event).window);
  });

  ipcMain.handle(
    IpcChannel.ImportFiles,
    (event, paths: unknown, folder: unknown): Promise<ImportResult> => {
      if (!isTextList(paths) || !paths.every(isAbsolute) || typeof folder !== 'string') {
        throw new TypeError('importFiles expects a list of absolute paths and a folder');
      }
      return requireSender(event).session.importFiles(paths, folder);
    },
  );

  ipcMain.handle(IpcChannel.SplitModel, (event, path: unknown): Promise<ImportResult> => {
    if (typeof path !== 'string') throw new TypeError('splitModel expects a path');
    return requireSender(event).session.splitModel(path);
  });

  ipcMain.handle(
    IpcChannel.CopyFiles,
    (event, paths: unknown, folder: unknown): Promise<CopyResult> => {
      if (!isTextList(paths) || (folder !== null && typeof folder !== 'string')) {
        throw new TypeError('copyFiles expects a list of paths and an optional destination folder');
      }
      return requireSender(event).session.copy(paths, folder);
    },
  );

  ipcMain.handle(IpcChannel.MoveFiles, async (event, moves: unknown): Promise<FileChange> => {
    if (!Array.isArray(moves) || !moves.every(isFileMove)) {
      throw new TypeError('moveFiles expects a list of moves');
    }
    const { session } = requireSender(event);
    const change = await session.move(moves);
    followLastScene(session.project, change.moved);
    session.settings.followMoves(change.moved);
    return change;
  });

  ipcMain.handle(IpcChannel.AskBeforeDelete, (event, paths: unknown, open: unknown) => {
    if (!isTextList(paths) || (open !== undefined && !isOpenScene(open))) {
      throw new TypeError('askBeforeDelete expects a list of paths and the open scene');
    }
    return requireSender(event).deleteQuestion(paths, open);
  });

  ipcMain.handle(IpcChannel.DeleteFiles, (event, paths: unknown): Promise<FileChange> => {
    if (!isTextList(paths)) {
      throw new TypeError('deleteFiles expects a list of paths');
    }
    return requireSender(event).session.delete(paths, (path) => shell.trashItem(path));
  });

  ipcMain.handle(IpcChannel.ShowInExplorer, (event, path: unknown) => {
    if (typeof path !== 'string') throw new TypeError('showInExplorer expects a path');
    shell.showItemInFolder(requireSender(event).session.locate(path));
  });

  ipcMain.handle(IpcChannel.OpenInCodeEditor, async (event, path: unknown, place: unknown) => {
    if (path !== null && typeof path !== 'string') {
      throw new TypeError('openInCodeEditor expects a path, or null for the project');
    }
    if (place !== undefined && !isCodePlace(place)) {
      throw new TypeError('openInCodeEditor expects a line and column, or neither');
    }
    await showInCodeEditor(requireSender(event).session, path, place);
  });

  ipcMain.handle(IpcChannel.ReadCodeProblems, (event) => requireSender(event).codeCheck.read());

  ipcMain.on(IpcChannel.SaveUserSettings, (event, settings: unknown) => {
    if (typeof settings !== 'object' || settings === null) return;
    senderOf(event)?.session.settings.saveUser(settings);
  });

  ipcMain.handle(IpcChannel.SavePicture, (event, picture: unknown) => {
    if (!isPicture(picture)) throw new TypeError('savePicture expects a small JPEG');
    const sender = senderOf(event);
    if (sender) writePicture(sender.session.project.path, picture);
  });

  ipcMain.handle(IpcChannel.ReadSceneViewControls, () => readSceneViewControls(preferencesFile));

  ipcMain.handle(
    IpcChannel.Play,
    async (event, scene: unknown, instances: unknown, document: unknown, path: unknown) => {
      if (typeof scene !== 'string' || typeof document !== 'string') {
        throw new TypeError('play expects the contents of a scene and a name for it');
      }
      if (typeof path !== 'string' && path !== null) {
        throw new TypeError('play expects the path of the scene, or null');
      }
      if (instances !== 1 && instances !== 2) throw new TypeError('play expects 1 or 2 instances');
      await senderOf(event)?.play(scene, instances, document, path);
    },
  );

  ipcMain.handle(
    IpcChannel.UpdatePlay,
    (event, scene: unknown, document: unknown, pause: unknown): boolean => {
      if (typeof scene !== 'string' || typeof document !== 'string') {
        throw new TypeError('updatePlay expects the contents of a scene and its name');
      }
      if (typeof pause !== 'boolean' && pause !== null) {
        throw new TypeError('updatePlay expects whether to pause, or null');
      }
      return senderOf(event)?.updatePlay(scene, document, pause) ?? false;
    },
  );

  ipcMain.handle(
    IpcChannel.PlayInEditor,
    (event, scene: unknown, path: unknown): Promise<EditorGame | null> => {
      if (typeof scene !== 'string' || (typeof path !== 'string' && path !== null)) {
        throw new TypeError(
          'editorPlay.start expects the contents of a scene and its path or null',
        );
      }
      return requireSender(event).playInEditor(scene, path);
    },
  );
  ipcMain.on(IpcChannel.StopPlayInEditor, (event) => senderOf(event)?.gameView.end());
  ipcMain.on(IpcChannel.PausePlayInEditor, (event, isPaused: unknown) =>
    senderOf(event)?.gameView.setPaused(isPaused === true),
  );
  ipcMain.on(IpcChannel.StepPlayInEditor, (event) => senderOf(event)?.gameView.step());
  ipcMain.on(IpcChannel.RestartPlayInEditor, (event) => senderOf(event)?.gameView.restart());
  ipcMain.on(IpcChannel.AskLiveGame, (event, session: unknown, request: unknown) => {
    if (typeof session !== 'string' || !isLiveRequest(request)) return;
    senderOf(event)?.gameView.ask(session, request);
  });
  ipcMain.on(IpcChannel.LookAtLiveGame, (event, session: unknown, request: unknown) => {
    if (typeof session !== 'string' || !isLivePictureRequest(request)) return;
    senderOf(event)?.gameView.look(session, request);
  });

  /** What was built last, which is all the editor can ask to see. */
  let built: {
    window: EditorWindow;
    path: string;
    isZip: boolean;
    /** The folders of steps of packages, by their keys. */
    steps: Map<string, string | null>;
  } | null = null;

  const formats = formatsOf(process.platform);

  ipcMain.handle(IpcChannel.ReadBuild, (event) =>
    readBuildState(requireSender(event).session, formats),
  );

  ipcMain.handle(
    IpcChannel.ChooseBuildDestination,
    async (event, kind: unknown, current: unknown): Promise<string | null> => {
      const isKind = [...formats, 'step'].some((other) => other === kind);
      if (!isKind || typeof current !== 'string') {
        throw new TypeError('chooseDestination expects what to build and a path');
      }
      const sender = requireSender(event);
      const root = sender.session.project.path;
      const defaultPath = resolve(root, current);
      const path =
        kind === 'zip'
          ? await askToSave(sender.window, {
              title: 'Build Zip File',
              buttonLabel: 'Choose',
              defaultPath,
              filters: [{ name: 'Zip File', extensions: ['zip'] }],
            })
          : await askToOpen(sender.window, {
              title: 'Build Folder',
              buttonLabel: 'Choose',
              defaultPath,
              properties: ['openDirectory', 'createDirectory'],
            });
      return path === null ? null : shownPath(root, path);
    },
  );

  ipcMain.handle(IpcChannel.RunBuild, async (event, options: unknown) => {
    if (!isBuildOptions(options, formats)) throw new TypeError('run expects what to build');
    const sender = requireSender(event);
    await rememberBuild(sender.session, options);
    const result = await sender.build(options);
    if (!result) return null;
    // Only now, as a build that failed does not use up its version.
    sender.session.settings.setBuild({ version: options.version });
    built = {
      window: sender,
      path: result.path,
      isZip: options.format === 'zip',
      steps: new Map(result.steps.map(({ key, path }) => [key, path])),
    };
    return result;
  });

  ipcMain.handle(IpcChannel.CancelBuild, (event) => requireSender(event).cancelBuild());

  ipcMain.handle(IpcChannel.ShowBuild, async (event, what: unknown) => {
    if (!built || built.window !== senderOf(event)) return;
    if (typeof what !== 'string') throw new TypeError('show expects what was built');
    const path = what === 'game' ? built.path : built.steps.get(what);
    if (!path) return;
    if (what === 'game' && built.isZip) return shell.showItemInFolder(path);
    const problem = await shell.openPath(path);
    if (problem) throw new Error(problem);
  });

  ipcMain.handle(IpcChannel.ShowStoredBuild, async (event, version: unknown) => {
    if (typeof version !== 'string') throw new TypeError('showStored expects a version');
    const folder = storedBuildFolder(requireSender(event).session.project.path, version);
    const problem = await shell.openPath(folder);
    if (problem) throw new Error(problem);
  });

  ipcMain.handle(IpcChannel.RemoveStoredBuild, async (event, version: unknown) => {
    if (typeof version !== 'string') throw new TypeError('removeStored expects a version');
    await removeBuild(requireSender(event).session.project.path, version);
  });

  ipcMain.handle(
    IpcChannel.StartPhoneTest,
    (event, scene: unknown, path: unknown): Promise<string[]> => {
      if (typeof scene !== 'string' || (typeof path !== 'string' && path !== null)) {
        throw new TypeError('startPhoneTest expects a scene, and its path or null');
      }
      return requireSender(event).startPhoneTest(scene, path);
    },
  );

  ipcMain.handle(IpcChannel.StopPhoneTest, (event) => senderOf(event)?.stopPhoneTest());

  ipcMain.on(IpcChannel.SetDocumentState, (event, state: unknown) => {
    if (typeof state !== 'object' || state === null) return;
    const { title, dirty } = state as { title?: unknown; dirty?: unknown };
    senderOf(event)?.setDocumentState(String(title), dirty === true);
  });

  ipcMain.on(IpcChannel.SetAltMenuSuppressed, (event, suppressed: unknown) => {
    const sender = senderOf(event);
    if (sender) sender.altMenuSuppressed = suppressed === true;
  });
}

function registerVersionControlIpc(): void {
  const requirePath = (path: unknown): string => {
    if (typeof path !== 'string') throw new TypeError('Expected the path of a file');
    return path;
  };

  ipcMain.handle(IpcChannel.ReadVersionControl, (event): Promise<VersionControlState> => {
    return requireSender(event).session.repository.read();
  });
  ipcMain.handle(IpcChannel.CommitAgents, (event) => requireSender(event).claude.installedAgents());
  ipcMain.handle(IpcChannel.CommitMessage, async (event, agent: unknown, paths: unknown) => {
    if (!isAgent(agent) || !Array.isArray(paths) || paths.length === 0) {
      throw new TypeError('Expected an AI and checked files');
    }
    const { session, claude } = requireSender(event);
    const changes = await session.repository.describeChanges(paths.map(requirePath));
    return claude.commitMessage(agent, changes);
  });
  ipcMain.handle(IpcChannel.ReadHistory, (event, skip: unknown): Promise<Commit[]> => {
    if (!Number.isSafeInteger(skip) || (skip as number) < 0) {
      throw new TypeError('history expects how many commits to skip');
    }
    return requireSender(event).session.repository.history(skip as number);
  });
  ipcMain.handle(IpcChannel.ReadCommitFiles, (event, hash: unknown): Promise<ChangedFile[]> => {
    if (typeof hash !== 'string') throw new TypeError('commitFiles expects a commit');
    return requireSender(event).session.repository.commitFiles(hash);
  });
  ipcMain.handle(
    IpcChannel.CompareFile,
    (event, path: unknown, commit: unknown): Promise<FileComparison> => {
      if (commit !== null && typeof commit !== 'string') {
        throw new TypeError('compare expects a commit, or null');
      }
      return requireSender(event).session.repository.compare(requirePath(path), commit);
    },
  );
  ipcMain.handle(IpcChannel.ReadConflict, (event, path: unknown): Promise<ConflictVersions> => {
    return requireSender(event).session.repository.conflict(requirePath(path));
  });
  ipcMain.handle(IpcChannel.RunVersionControl, async (event, action: unknown): Promise<string> => {
    if (!isVersionControlAction(action)) throw new TypeError('run expects what to do');
    const sender = requireSender(event);
    const { session } = sender;
    const run = (): Promise<string> => session.repository.run(action);
    try {
      // A push changes no file, and saving should not have to wait for a server.
      return await (action.action === 'push' ? run() : session.inTurn(run));
    } finally {
      // Also after an error, which can leave some of it done.
      await sender.reloadProject().catch(console.error);
    }
  });
}

function registerClaudeIpc(): void {
  const requireId = (id: unknown): string => {
    if (typeof id !== 'string') throw new TypeError('Expected the id of a chat');
    return id;
  };

  ipcMain.handle(IpcChannel.ReadClaude, (event) => requireSender(event).claude.read());
  ipcMain.handle(IpcChannel.ReadModels, (event, agent: unknown) => {
    if (!isAgent(agent)) throw new TypeError('readModels expects an AI');
    return requireSender(event).claude.readModels(agent);
  });
  ipcMain.handle(IpcChannel.OpenChat, (event, id: unknown) =>
    requireSender(event).claude.open(requireId(id)),
  );
  ipcMain.handle(
    IpcChannel.SendChatMessage,
    (event, id: unknown, message: unknown, options: unknown) => {
      if (!isChatMessage(message)) throw new TypeError('send expects a message');
      const chat = id === null ? null : requireId(id);
      return requireSender(event).claude.send(chat, message, readChatOptions(options));
    },
  );
  ipcMain.handle(IpcChannel.DeleteQueuedMessage, (event, id: unknown, message: unknown) =>
    requireSender(event).claude.deleteQueued(requireId(id), requireId(message)),
  );
  ipcMain.handle(IpcChannel.ConfigureChat, (event, id: unknown, options: unknown) =>
    requireSender(event).claude.configure(requireId(id), readChatOptions(options)),
  );
  ipcMain.handle(IpcChannel.StopChat, (event, id: unknown) =>
    requireSender(event).claude.stop(requireId(id)),
  );
  ipcMain.handle(
    IpcChannel.AnswerClaude,
    (event, id: unknown, request: unknown, answer: unknown) => {
      if (typeof request !== 'string' || !isPermissionAnswer(answer)) {
        throw new TypeError('answer expects a request and an answer');
      }
      requireSender(event).claude.answer(requireId(id), request, answer);
    },
  );
  ipcMain.handle(IpcChannel.DeleteChat, (event, id: unknown) =>
    requireSender(event).claude.remove(requireId(id)),
  );
  ipcMain.handle(IpcChannel.ReadProjectHistory, (event) => requireSender(event).claude.history());
  ipcMain.handle(IpcChannel.GoBack, async (event, point: unknown): Promise<ProjectHistory> => {
    if (!isHistoryPoint(point)) throw new TypeError('goBack expects a version');
    const sender = requireSender(event);
    try {
      return await sender.claude.goBack(point);
    } finally {
      // Also after an error, which can leave some of it done.
      await sender.reloadProject().catch(console.error);
    }
  });
  ipcMain.handle(IpcChannel.SetHistoryLimit, (event, limit: unknown) => {
    if (!isHistoryLimit(limit)) throw new TypeError('setHistoryLimit expects how many to keep');
    return requireSender(event).claude.setHistoryLimit(limit);
  });
  ipcMain.handle(IpcChannel.ClearProjectHistory, (event) =>
    requireSender(event).claude.clearHistory(),
  );
  ipcMain.handle(IpcChannel.ChangeTasks, (event, change: unknown) => {
    if (!isTaskChange(change)) throw new TypeError('changeTasks expects what to do');
    return requireSender(event).claude.tasks.change(change);
  });
  ipcMain.on(IpcChannel.ClaudeToolResult, (event, id: unknown, result: unknown) => {
    const { text, isError } = asRecord(result);
    if (typeof id !== 'string' || typeof text !== 'string') return;
    senderOf(event)?.claudeTools.answer(id, { text, isError: isError === true });
  });
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isPackageCommand(value: unknown): value is PackageCommand {
  const { id, title, group, shortcut, menu } = asRecord(value);
  const isInMenu = menu === 'packages' || menu === 'file';
  return isInMenu && [id, title, group, shortcut].every((text) => typeof text === 'string');
}

function isAssetFile(value: unknown): value is AssetFile {
  const { path, contents } = asRecord(value);
  const isContents = typeof contents === 'string' || contents instanceof Uint8Array;
  return typeof path === 'string' && isContents;
}

function isOpenScene(value: unknown): value is OpenScene {
  const { path, contents } = (value ?? {}) as Partial<OpenScene>;
  return (path === null || typeof path === 'string') && typeof contents === 'string';
}

function isFileMove(value: unknown): value is FileMove {
  const { from, to } = (value ?? {}) as Partial<FileMove>;
  return typeof from === 'string' && typeof to === 'string';
}

// --- Application -----------------------------------------------------------------------------

/** Shows the menu of the application, with the commands of the packages in the open project. */
function showMenu(packageCommands: readonly PackageCommand[] = []): void {
  // Switching replaces the menu and destroys the window it is in. During the click, Electron still
  // uses both, which can crash the app.
  const switchAfterClick = (command: () => Promise<void>) => (): void => {
    setImmediate(() => void switchProject(command));
  };
  const actions: MenuActions = {
    getWindow: () => editor?.window ?? null,
    newProject: () =>
      currentWindow()?.webContents.send(IpcChannel.MenuCommand, { kind: 'new-project' }),
    openProject: switchAfterClick(chooseProject),
    showProjects: switchAfterClick(leaveProject),
    openSettings: () => settingsWindow.open(currentWindow()),
  };
  Menu.setApplicationMenu(buildMenu(actions, packageCommands));
  // That gives it to every open window, but its commands are for the editor only.
  for (const win of BaseWindow.getAllWindows()) {
    if (win !== editor?.window) win.removeMenu();
  }
}

/** A project of the launcher's list with its Easel, picture and app icon, if it has them. */
async function withDetails(project: RecentProject): Promise<RecentProject> {
  if (project.missing) return project;
  const file = appIconFile(project.path);
  const icon = file === null ? undefined : tileIcon(nativeImage.createFromPath(file));
  const picture = readPicture(project.path);
  const easel = new ProjectSettings(project.path).readEasel();
  return {
    ...project,
    ...((await isProjectOpen(project.path)) ? { isOpen: true } : {}),
    ...(picture === undefined ? {} : { picture }),
    ...(icon === undefined ? {} : { icon }),
    ...(easel
      ? { easel: { version: easel.version, isNewer: isNewerEasel(easel, runningVersion()) } }
      : {}),
  };
}

void app.whenReady().then(() => {
  registerLauncherIpc();
  registerEditorIpc();
  registerPackageHooks(requireSender);
  registerSettingsIpc();
  registerVersionControlIpc();
  registerClaudeIpc();
  serveAssets(() => editor?.session ?? null);
  showMenu();
  showLauncher();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) showLauncher();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
