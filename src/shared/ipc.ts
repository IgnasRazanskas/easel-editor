/**
 * Contract between the Electron main process and the editor UI (renderer).
 * Both sides import these types, so a change here is type-checked end to end.
 */

import type { DeleteQuestion, OpenScene } from './asset-uses';
import type { NewProjectPlace, NewProjectRequest, NewProjectState } from './new-project';
import type {
  BuildDestinations,
  BuildOptions,
  BuildProgress,
  BuildResult,
  BuildState,
  BuildStepAnswer,
  BuildStepCall,
  StepFolder,
} from './build';
import type {
  AgentId,
  Chat,
  ChatMessage,
  ChatOptions,
  ChatUpdate,
  ClaudeModel,
  ClaudeState,
  HistoryPoint,
  PauseAnswer,
  PermissionAnswer,
  ProjectHistory,
  ToolResult,
} from './claude';
import type { TaskChange, TaskList } from './claude-tasks';
import type { ObjectAction } from './object-actions';
import type { ScriptBundle, ScriptBundleOptions } from './script-bundle';
import type { LiveMessage, LiveRequest } from './live-game';
import type { LivePictureRequest } from './live-picture';
import type { PackagesInPlay } from './package-play';
import type { PackageTool } from './package-tools';
import type {
  CatalogPackage,
  NewScriptTemplate,
  PackageChange,
  PackageChangeResult,
} from './packages';
import type { CodeCheckState, CodePlace, GameMessage } from './problems';
import type { ProgramDownload, ProgramFiles } from './program-files';
import type { ProgramCommand, ProgramState, ProgramUpdate } from './programs';
import type { InstallResult, ListedFile } from './project-files';
import type {
  AssetFile,
  AssetsWritten,
  CopyResult,
  FileChange,
  FileMove,
  ImportResult,
  ProjectContents,
  ProjectFile,
  ProjectInfo,
  RecentProject,
} from './project';
import type { SceneViewControls, SettingsChange, SettingsState } from './settings';
import type { Changelog } from './updates';
import type {
  ChangedFile,
  Commit,
  ConflictVersions,
  FileComparison,
  VersionControlAction,
  VersionControlState,
} from './version-control';

/** Number of independent players in one Play window. */
export type PlayInstances = 1 | 2;

/** Commands the native application menu sends to the editor. */
export type MenuCommand =
  /** Opens the New Project screen, also in the list of projects. */
  | { kind: 'new-project' }
  | { kind: 'new-scene' }
  | { kind: 'open-scene' }
  | { kind: 'save-scene' }
  | { kind: 'save-scene-as' }
  | { kind: 'create-empty' }
  | { kind: 'create-primitive'; mesh: string }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'cut' }
  | { kind: 'copy' }
  | { kind: 'paste' }
  | { kind: 'select-all' }
  | { kind: 'duplicate' }
  | { kind: 'delete' }
  | { kind: 'frame-selected' }
  | { kind: 'object-action'; action: ObjectAction }
  | { kind: 'toggle-space' }
  | { kind: 'play' }
  /** Starts the game in the Game panel, or stops it. */
  | { kind: 'play-in-editor' }
  /**
   * `Shift`+`Space` was pressed in the game of Play in Editor, which has the keys.
   * @property pointer Where the mouse is in the page of the editor.
   */
  | { kind: 'game-fill-window'; pointer: { x: number; y: number } }
  | { kind: 'game-settings' }
  | { kind: 'scene-settings' }
  | { kind: 'build' }
  | { kind: 'packages' }
  /** One of the commands of {@link EaselBridge.setPackageCommands}. */
  | { kind: 'package-command'; id: string }
  | { kind: 'version-control' }
  | { kind: 'claude' }
  | { kind: 'console' }
  | { kind: 'find-action' }
  | { kind: 'reset-layout' };

/** An item of the native menu, for the list of all actions. */
export interface MenuAction {
  /** For {@link EaselBridge.runMenuAction}. */
  id: string;
  label: string;
  /** The menus it is in, from the outside in. */
  path: string[];
  /** Such as `Ctrl+S`. Empty without one. */
  shortcut: string;
}

/** A command that a package adds to the editor. */
export interface PackageCommand {
  /** The package and its own name for the command, such as `maps/fill`. */
  id: string;
  title: string;
  /** The title of the package. */
  group: string;
  /** Such as `Ctrl+Alt+B`. Empty without one. */
  shortcut: string;
  /** The menu of the window that it is in. */
  menu: 'packages' | 'file';
}

export interface OpenedFile {
  path: string;
  contents: string;
}

/** Changes of materials and other assets that the user did not save yet. */
export interface UnsavedAssets {
  /** What their files will have, with paths below `public`. */
  files: ProjectFile[];
  /** The assets that were changed. Several can have their tags or settings in the same file. */
  assets: string[];
}

/**
 * What a copy of unsaved changes is of: the open scene, the prefab open in prefab mode, or all
 * materials and other assets.
 */
export type RecoveryKind = 'scene' | 'prefab' | 'assets';

/** Where unsaved changes were made. */
export interface RecoveryInfo {
  /** The name of the scene or prefab, or those of the assets, for the user. */
  name: string;
  /** Its file: that of a prefab relative to the project. Null for a scene that was never saved. */
  path: string | null;
  /** The id of the prefab. Null for anything else. */
  prefab: string | null;
  /** The id of the instance in the scene that the prefab was opened from, if any. */
  instance: string | null;
}

/** One of the parts in which a copy of unsaved changes is sent, so that none of them takes long. */
export interface RecoveryPart {
  kind: RecoveryKind;
  /** Only with the first part, which starts a new copy. */
  info: RecoveryInfo | null;
  text: string;
  /** Whether the copy is complete, and replaces the one before. */
  isLast: boolean;
}

/** Changes that were not saved before Easel closed. */
export interface RecoveredDocument extends RecoveryInfo {
  kind: RecoveryKind;
  /** In the format of a scene file, also for a prefab. For assets, a list of files as JSON. */
  contents: string;
}

/**
 * Copies of unsaved changes, in case Easel closes unexpectedly. They are apart from the files of the
 * project, which only change when the user saves. Rejects if the project cannot be written to.
 */
export interface RecoveryBridge {
  /** Send the next part once this one resolved. */
  write(part: RecoveryPart): Promise<void>;
  /** Forgets the copy, also one that is not complete, because everything is saved or discarded. */
  clear(kind: RecoveryKind): Promise<void>;
}

/** What the editor needs to show a project. */
export interface OpenProject {
  project: ProjectInfo;
  contents: ProjectContents;
  /** The scene to start with, usually the one that was open last. Null if there is none. */
  scene: OpenedFile | null;
  /** Unsaved changes from last time that the user wants back. */
  recovered: RecoveredDocument[];
  /**
   * What {@link EaselBridge.saveUserSettings} was given last for this project, also before a
   * restart. Comes from a file, so it can be anything: the editor has to check it.
   */
  userSettings: unknown;
}

/** A `File` of the browser. Only the preload script can tell where on the computer it is. */
export interface DroppedFile {
  readonly name: string;
}

/** What the launcher does with projects. The main process shows dialogs, also when it fails. */
export interface ProjectsBridge {
  /** Projects that were opened or created before, most recently opened first. */
  list: () => Promise<RecentProject[]>;
  /** What the New Project screen shows when it opens. */
  readNew: () => Promise<NewProjectState>;
  /** Where a new project would be, and what is wrong with that, if anything. */
  checkNew: (name: string, folder: string) => Promise<NewProjectPlace>;
  /** Asks for the folder to make a project in, starting at one. Null means cancelled. */
  chooseNewFolder: (folder: string) => Promise<string | null>;
  /** Creates a project and opens it. Also resolves if that was cancelled or did not work. */
  create: (request: NewProjectRequest) => Promise<void>;
  /** Asks for the folder of a project and opens it. */
  choose: () => Promise<void>;
  /** Opens a project from the list. */
  open: (path: string) => Promise<void>;
  /** Takes a project off the list. Its files are not touched. */
  remove: (path: string) => Promise<void>;
  /** Moves the folder of a project to the Recycle Bin or Trash, and takes it off the list. */
  delete: (path: string) => Promise<void>;
  /**
   * Asks for the folder to move a project into. Resolves to the path that the project would get, or
   * null if it was cancelled or cannot go there. Nothing is moved yet.
   */
  chooseMove: (path: string) => Promise<string | null>;
  /** Moves the folder of a project to the path from {@link chooseMove}. */
  move: (path: string, to: string) => Promise<void>;
  /** Asks where the folder of a project is now, if it is not where the list says. */
  locate: (path: string) => Promise<void>;
  /** Opens the project's folder in the system's file manager. */
  showFolder: (path: string) => Promise<void>;
}

/** The versions of Easel itself. */
export interface UpdatesBridge {
  /** What is known already, without looking for new versions. */
  read(): Promise<Changelog>;
  /** Looks for new versions on the internet. Rejects with a message for the user if it cannot. */
  check(): Promise<Changelog>;
}

/** The Settings window: preferences of the user, and settings of the open project. */
export interface SettingsBridge {
  /** Opens the Settings window above the window that asks, or brings it to the front. */
  open(): Promise<void>;
  /** What the Settings window shows. Only the Settings window may ask. */
  read(): Promise<SettingsState>;
  /**
   * Saves one change right away, then resolves to what the window shows now. Rejects with a message
   * for the user if it is not valid or cannot be written.
   */
  change(change: SettingsChange): Promise<SettingsState>;
  /** Asks for the program of a code editor. Resolves to its path, or null when cancelled. */
  chooseProgram(): Promise<string | null>;
}

export interface PackagesBridge {
  list(): Promise<CatalogPackage[]>;
  /** Folder selection stays in the main process. Null means cancelled. */
  change(change: PackageChange): Promise<PackageChangeResult | null>;
}

/**
 * Programs that packages run. Each call names the package, which has to be allowed to, and its own
 * name for the program. All reject with a message for the author of the package.
 */
export interface ProgramsBridge {
  /** Where a program is. Null if it is not on this computer. */
  find(name: string, command: string): Promise<string | null>;
  /** Resolves once it was started. {@link onUpdate} tells how it goes on. */
  start(name: string, id: string, command: ProgramCommand): Promise<void>;
  /** Null if there is no such program, or if it was started with `RUN_PREFIX` and has ended. */
  read(name: string, id: string): Promise<ProgramState | null>;
  write(name: string, id: string, text: string): Promise<void>;
  /** Resolves when it has ended. */
  stop(name: string, id: string): Promise<void>;
  onUpdate(listener: (update: ProgramUpdate) => void): () => void;
  /**
   * Downloads files, unless they are there. {@link onDownload} tells how far it is.
   * @param id Any text that no other download has.
   * @returns The folder with the files. Rejects with a message for the user.
   */
  download(name: string, id: string, files: ProgramFiles): Promise<string>;
  /** Cancels a download, which then rejects. */
  stopDownload(name: string, id: string): Promise<void>;
  onDownload(listener: (download: ProgramDownload) => void): () => void;
}

/**
 * Files of the project outside of `public/`, for packages. Each call names the package, which has to be
 * allowed to, and paths are relative to the project. All reject with a message for the author of the
 * package.
 */
export interface ProjectFilesBridge {
  /** @param isDeep Whether files in the folders of that one are listed too. */
  list(name: string, folder: string, isDeep: boolean): Promise<ListedFile[]>;
  read(name: string, path: string): Promise<Uint8Array>;
  write(name: string, path: string, contents: string | Uint8Array): Promise<void>;
  /** Moves a file or folder to the Recycle Bin or Trash. */
  remove(name: string, path: string): Promise<void>;
  /** The files in a folder of a package that the project links, relative to that package. */
  listPackage(name: string, other: string, folder: string): Promise<ListedFile[]>;
  readPackage(name: string, other: string, path: string): Promise<Uint8Array>;
  /**
   * Copies a folder of a package to the project.
   * @param source The package that has it: the one that asks, or another that the project links.
   * @param replaces Whether files that someone made or changed are replaced too.
   */
  install(
    name: string,
    source: string,
    from: string,
    to: string,
    replaces: boolean,
  ): Promise<InstallResult>;
  /** Puts scripts of the project together for a program of the package. */
  bundleScripts(name: string, options: ScriptBundleOptions): Promise<ScriptBundle>;
  /** Called each time the project was read again. Its files outside of `public` can be others then. */
  onRead(listener: () => void): () => void;
}

/** Lets packages take part in Play. */
export interface PackagePlayBridge {
  /**
   * Shows something of packages in all Play windows, also those that open later. The game of Play in
   * Editor counts as one here.
   */
  show(state: PackagesInPlay): void;
  /** How many Play windows there are. */
  countWindows(): Promise<number>;
  onWindows(listener: (count: number) => void): () => void;
  /** Called when the user starts a game that waits for packages. */
  onSkip(listener: () => void): () => void;
}

/** What a `<webview>` in the Game panel has to show. No other address works in one. */
export interface EditorGame {
  url: string;
  partition: string;
}

/** The game of Play in Editor, of which there is one at most. */
export interface EditorPlayBridge {
  /**
   * @param path The file of the scene, or null if it was never saved.
   * @returns Null if the game was stopped in the meantime.
   */
  start(scene: string, path: string | null): Promise<EditorGame | null>;
  /** Call when the panel does not show the game anymore. */
  stop(): void;
  setPaused(isPaused: boolean): void;
  /** Runs one frame of the game while it is paused. */
  step(): void;
  /** Starts the game over, also when it crashed. */
  restart(): void;
  /**
   * Asks the game what is in it. It answers each request once, but one that hangs or starts over does not.
   * @param session What the game called itself when it started.
   */
  ask(session: string, request: LiveRequest): void;
  /** Tells the game how to draw its picture in the Scene view, and asks about that. */
  look(session: string, request: LivePictureRequest): void;
  /** Called when the game has started, also when it started over, and with its answers. */
  onLive(listener: (message: LiveMessage) => void): () => void;
  /** Called when something else stopped the game, such as opening another project. */
  onStopped(listener: () => void): () => void;
}

/** Steps of packages in a build. Those that change or read files reject once the step is over. */
export interface BuildStepsBridge {
  /** Called when a step has to run. Answer each call. */
  onCall(listener: (call: BuildStepCall) => void): () => void;
  /** Called with the id of a call that nobody waits for anymore. */
  onStop(listener: (id: string) => void): () => void;
  answer(id: string, answer: BuildStepAnswer): Promise<void>;
  /** @param part How much is done, from 0 to 1. Null if nobody knows. */
  progress(id: string, message: string, part: number | null): void;
  list(id: string, folder: StepFolder): Promise<ListedFile[]>;
  read(id: string, folder: StepFolder, path: string): Promise<Uint8Array>;
  /** Writes a file into the output of the step. */
  write(id: string, path: string, contents: string | Uint8Array): Promise<void>;
  /** Copies a file or folder into the output of the step. */
  copy(id: string, from: string, to: string): Promise<void>;
}

/** Build Game: finished web builds and desktop apps of the open project. */
export interface BuildBridge {
  /** The scenes there are, and the choices of the last build. */
  read(): Promise<BuildState>;
  /** Asks for the folder or zip file to make. Resolves to null when cancelled. */
  chooseDestination(
    kind: keyof BuildDestinations | 'step',
    current: string,
  ): Promise<string | null>;
  /** Builds the game from the saved files. Rejects with a message for the user. Null if cancelled. */
  run(options: BuildOptions): Promise<BuildResult | null>;
  /** Stops the build that is running. Does nothing once it replaces the last one. */
  cancel(): Promise<void>;
  onProgress(listener: (progress: BuildProgress) => void): () => void;
  /**
   * Shows what was built last in the system's file manager.
   * @param what `game`, `server` or the key of a step.
   */
  show(what: string): Promise<void>;
  /** Shows the folder of a build that is kept. */
  showStored(version: string): Promise<void>;
  /** Deletes a build that is kept, for good. Rejects with a message for the user. */
  removeStored(version: string): Promise<void>;
}

/** The project in Git. Paths are relative to the project. All reject with a message for the user. */
export interface VersionControlBridge {
  read(): Promise<VersionControlState>;
  /** Installed programs that can suggest a message, without starting them. */
  commitAgents(): Promise<AgentId[]>;
  commitMessage(agent: AgentId, paths: string[]): Promise<string>;
  /** Up to `HISTORY_PAGE` commits, the latest first. @param skip How many are known already. */
  history(skip: number): Promise<Commit[]>;
  /** The files that a commit changed. */
  commitFiles(hash: string): Promise<ChangedFile[]>;
  /** Compares a file with the version before a commit, or with the last commit if it is null. */
  compare(path: string, commit: string | null): Promise<FileComparison>;
  /** The versions of a file that a merge needs a decision about. */
  conflict(path: string): Promise<ConflictVersions>;
  /**
   * Does something and sends what changed. Returns the original message for uncommit,
   * otherwise a status message for the user.
   */
  run(action: VersionControlAction): Promise<string>;
}

/** The AI Code panel: chats about the project. All reject with a message for the user. */
export interface ClaudeBridge {
  /** Looks for the programs, and lists the chats of the project. */
  read(): Promise<ClaudeState>;
  /** Asks a program which models there are, unless it said so already. */
  readModels(agent: AgentId): Promise<ClaudeModel[]>;
  open(id: string): Promise<Chat>;
  /**
   * Sends a message or queues it while the chat is busy. What Claude says arrives with
   * {@link onUpdate}.
   * @param id Null starts a new chat.
   */
  send(id: string | null, message: ChatMessage, options: ChatOptions): Promise<Chat>;
  /** Does nothing if the message has already started. */
  deleteQueued(id: string, message: string): Promise<void>;
  /**
   * Chooses what happens with a chat that is paused, because little or nothing is left of the plan.
   * Does nothing if it went on already. Cancelling empties the queue, and deletes a chat in which
   * nothing was said yet.
   */
  answerPause(id: string, answer: PauseAnswer): Promise<void>;
  /** Chooses the model and such, from the next message on. */
  configure(id: string, options: ChatOptions): Promise<void>;
  stop(id: string): Promise<void>;
  /** Answers a permission request. */
  answer(id: string, request: string, answer: PermissionAnswer): Promise<void>;
  /** Deletes a chat, which stops it. */
  remove(id: string): Promise<void>;
  /** The versions of the project from before and after the messages. */
  history(): Promise<ProjectHistory>;
  /**
   * Makes the files of the project those of a version, and sends what changed in it before this
   * resolves. The version of now is kept as well. Not while Claude works.
   */
  goBack(point: HistoryPoint): Promise<ProjectHistory>;
  /** Chooses how many messages have versions, one of `HISTORY_LIMITS`. */
  setHistoryLimit(limit: number): Promise<ProjectHistory>;
  /** Deletes all versions. */
  clearHistory(): Promise<ProjectHistory>;
  onUpdate(listener: (update: ChatUpdate) => void): () => void;
  /**
   * Changes the task list, or has Claude plan it or work through it. Resolves right away to the list
   * as it is then; {@link onTasks} tells how it goes on.
   */
  changeTasks(change: TaskChange): Promise<TaskList>;
  onTasks(listener: (list: TaskList) => void): () => void;
  /** Runs the tools that Claude has in the editor UI. Returns a function that ends that. */
  runTools(run: (name: string, input: Record<string, unknown>) => Promise<ToolResult>): () => void;
}

/** What is wrong in the project's code, and what its games print, for the Console panel. */
export interface ProblemsBridge {
  /** What is known now about the code. It is checked by itself, also when a file is saved. */
  read(): Promise<CodeCheckState>;
  onCodeChecked(listener: (state: CodeCheckState) => void): () => void;
  /** Messages of the Play windows, the oldest first. */
  onGameMessages(listener: (messages: GameMessage[]) => void): () => void;
}

/** API the preload script exposes on `window.easel`. */
export interface EaselBridge {
  readonly problems: ProblemsBridge;
  readonly claude: ClaudeBridge;
  readonly build: BuildBridge;
  readonly versions: VersionControlBridge;
  readonly packages: PackagesBridge;
  readonly programs: ProgramsBridge;
  readonly projectFiles: ProjectFilesBridge;
  readonly packagePlay: PackagePlayBridge;
  readonly editorPlay: EditorPlayBridge;
  readonly buildSteps: BuildStepsBridge;
  readonly projects: ProjectsBridge;
  readonly settings: SettingsBridge;
  readonly updates: UpdatesBridge;
  readonly recovery: RecoveryBridge;
  /** The project this editor was opened for. Null if the window is no longer the open editor. */
  getProject(): Promise<OpenProject | null>;
  /** Subscribes to changes found in the project's folder. Returns an unsubscribe function. */
  onProjectChanged(listener: (contents: ProjectContents) => void): () => void;
  /** Shows an open dialog for scene files. Resolves to null when cancelled. */
  openScene(): Promise<OpenedFile | null>;
  /**
   * Reads a scene file of the project, given relative to the project, and remembers it as the one
   * to open next time. Rejects if it cannot be read.
   */
  openSceneFile(path: string): Promise<OpenedFile>;
  /** Writes a scene to a known path. */
  saveScene(path: string, contents: string): Promise<void>;
  /** Shows a save dialog, then writes the scene. Resolves to the chosen path, or null. */
  saveSceneAs(suggestedName: string, contents: string): Promise<string | null>;
  /** Reads the project's scenes that have prefabs in them. Paths are relative to the project. */
  readScenesWithPrefabs(): Promise<ProjectFile[]>;
  /**
   * Writes a prefab, scene, material or animation graph of the project, or the file with the tags of
   * assets or the settings of images. Its path is relative to the project.
   */
  writeProjectFile(file: ProjectFile): Promise<void>;
  /**
   * Tells what is not saved of materials and other assets, instead of what was told before. Games
   * get it, and it is kept in case Easel closes unexpectedly.
   */
  setUnsavedAssets(unsaved: UnsavedAssets): Promise<void>;
  /** Creates a folder. Its path, like the others here, is relative to the `public` folder. */
  createFolder(path: string): Promise<FileChange>;
  /**
   * Creates a script from the template of Easel, or from one of a package. Its path is relative to the
   * `public` folder like the others, and in the scripts folder.
   */
  createScript(path: string, from?: NewScriptTemplate): Promise<FileChange>;
  /**
   * Writes a new document below public. A new sprite can include a matching PNG atlas.
   */
  createFile(path: string, contents: string, atlas?: Uint8Array): Promise<FileChange>;
  /**
   * Writes assets of any kind below public, or replaces them, and then reads the project once. For
   * packages that extend the editor.
   */
  writeAssets(files: readonly AssetFile[]): Promise<AssetsWritten>;
  /**
   * Copies files and folders that were dropped on the window into a folder, which is relative to
   * `public` like the others. Models are split into meshes, materials, images, clips and a prefab.
   */
  importFiles(files: readonly DroppedFile[], folder: string): Promise<ImportResult>;
  /** Copies entries to a folder, or next to each original when the folder is null. */
  copyFiles(paths: readonly string[], folder: string | null): Promise<CopyResult>;
  /** Splits a model that is in the project already, like {@link importFiles} does. */
  splitModel(path: string): Promise<ImportResult>;
  /** Moves or renames files and folders. */
  moveFiles(moves: FileMove[]): Promise<FileChange>;
  /**
   * Finds out what to ask the user before files and folders are deleted, such as what uses them.
   * @param open The open scene, which may not be saved.
   */
  askBeforeDelete(paths: string[], open?: OpenScene): Promise<DeleteQuestion>;
  /** Moves files and folders to the trash, without asking. */
  deleteFiles(paths: string[]): Promise<FileChange>;
  /**
   * Shows a file or folder of the project, given relative to it, selected in the system's file
   * manager. If it is not on disk, the closest folder above it that is.
   */
  showInExplorer(path: string): Promise<void>;
  /**
   * Opens the project in the user's code editor (Visual Studio Code unless they chose another), and
   * a file of it, given relative to the project, if there is one. Rejects with a message for the
   * user if the editor cannot be started.
   * @param place Where in the file to go, which not every editor can be told.
   */
  openInCodeEditor(path: string | null, place?: CodePlace): Promise<void>;
  /**
   * Remembers how the user left the editor, for the next time the project is opened. Only for this
   * user: it is kept in the project, but out of version control.
   */
  saveUserSettings(settings: object): void;
  /** Keeps a picture of the project for the list of projects. @param picture A small JPEG. */
  savePicture(picture: Uint8Array): Promise<void>;
  /** The controls of the Scene view the user chose in the Settings window, for all projects. */
  readSceneViewControls(): Promise<SceneViewControls>;
  /**
   * Plays a scene in a new window, with the scripts of the project.
   * @param document Any name for the scene that is open in the editor, for {@link updatePlay}.
   * @param path Its file, or null if it was never saved.
   */
  play(
    scene: string,
    instances: PlayInstances,
    document: string,
    path: string | null,
  ): Promise<void>;
  /**
   * Shows the scene as it is now in the windows that play the same document.
   * @param pause True holds the games until one of their windows gets the focus, false lets them
   *   go on, and null leaves that as it is.
   * @returns Whether there are such windows.
   */
  updatePlay(scene: string, document: string, pause: boolean | null): Promise<boolean>;
  /**
   * Serves a scene to phones on the same network, or replaces the scene that is served already.
   * Resolves to the addresses of the game, one for each network of this computer, the one that most
   * likely works first. The server stops with {@link stopPhoneTest} or when the editor closes.
   */
  startPhoneTest(scene: string, path: string | null): Promise<string[]>;
  /** Stops the server for phones, if it runs. */
  stopPhoneTest(): Promise<void>;
  /** Tells the main process the window title and whether there are unsaved changes. */
  setDocumentState(state: { title: string; dirty: boolean }): void;
  /**
   * While true, a bare Alt press does not activate the window menu bar. Set while the pointer
   * is over the scene view, where Alt is a navigation modifier (Alt+drag orbits), so pressing
   * it mid-navigation does not turn W/A/S/D into menu shortcuts.
   */
  setAltMenuSuppressed(suppressed: boolean): void;
  /** Shows the commands of packages in the native menu, instead of those from before. */
  setPackageCommands(commands: PackageCommand[]): void;
  /** Tells which tools packages have for the AI of the AI Code panel, each time there are others. */
  setPackageTools(tools: PackageTool[]): void;
  /** What the native menu has now, without the item that opens the list of all actions. */
  readMenu(): Promise<MenuAction[]>;
  /** Does what a click on an item of {@link readMenu} does. */
  runMenuAction(id: string): Promise<void>;
  /** Subscribes to native menu commands. Returns an unsubscribe function. */
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
}

export const IpcChannel = {
  ListProjects: 'easel:list-projects',
  ReadNewProject: 'easel:read-new-project',
  CheckNewProject: 'easel:check-new-project',
  ChooseNewProjectFolder: 'easel:choose-new-project-folder',
  CreateProject: 'easel:create-project',
  ChooseProject: 'easel:choose-project',
  OpenProject: 'easel:open-project',
  RemoveProject: 'easel:remove-project',
  DeleteProject: 'easel:delete-project',
  ChooseProjectMove: 'easel:choose-project-move',
  MoveProject: 'easel:move-project',
  LocateProject: 'easel:locate-project',
  ShowProjectFolder: 'easel:show-project-folder',
  ReadChangelog: 'easel:read-changelog',
  CheckForUpdates: 'easel:check-for-updates',
  OpenSettings: 'easel:open-settings',
  ReadSettings: 'easel:read-settings',
  ChangeSettings: 'easel:change-settings',
  ChooseCodeEditorProgram: 'easel:choose-code-editor-program',
  GetProject: 'easel:get-project',
  ListPackages: 'easel:list-packages',
  ChangePackage: 'easel:change-package',
  FindProgram: 'easel:find-program',
  StartProgram: 'easel:start-program',
  ReadProgram: 'easel:read-program',
  WriteProgram: 'easel:write-program',
  StopProgram: 'easel:stop-program',
  ProgramUpdated: 'easel:program-updated',
  DownloadProgram: 'easel:download-program',
  StopDownload: 'easel:stop-download',
  DownloadProgress: 'easel:download-progress',
  ListProjectFiles: 'easel:list-project-files',
  ReadProjectFile: 'easel:read-project-file',
  WriteAnyProjectFile: 'easel:write-any-project-file',
  RemoveProjectFile: 'easel:remove-project-file',
  ListPackageFiles: 'easel:list-package-files',
  ReadPackageFile: 'easel:read-package-file',
  InstallProjectFiles: 'easel:install-project-files',
  BundleScripts: 'easel:bundle-scripts',
  SetPackageTools: 'easel:set-package-tools',
  ShowInPlay: 'easel:show-in-play',
  CountPlayWindows: 'easel:count-play-windows',
  PlayWindowsChanged: 'easel:play-windows-changed',
  PlaySkipped: 'easel:play-skipped',
  ProjectChanged: 'easel:project-changed',
  ProjectRead: 'easel:project-read',
  OpenScene: 'easel:open-scene',
  OpenSceneFile: 'easel:open-scene-file',
  WriteRecovery: 'easel:write-recovery',
  ClearRecovery: 'easel:clear-recovery',
  SaveScene: 'easel:save-scene',
  SaveSceneAs: 'easel:save-scene-as',
  ReadScenesWithPrefabs: 'easel:read-scenes-with-prefabs',
  WriteProjectFile: 'easel:write-project-file',
  CreateFolder: 'easel:create-folder',
  CreateScript: 'easel:create-script',
  CreateFile: 'easel:create-file',
  WriteAssets: 'easel:write-assets',
  ImportFiles: 'easel:import-files',
  CopyFiles: 'easel:copy-files',
  SplitModel: 'easel:split-model',
  MoveFiles: 'easel:move-files',
  AskBeforeDelete: 'easel:ask-before-delete',
  DeleteFiles: 'easel:delete-files',
  ShowInExplorer: 'easel:show-in-explorer',
  OpenInCodeEditor: 'easel:open-in-code-editor',
  ReadCodeProblems: 'easel:read-code-problems',
  CodeChecked: 'easel:code-checked',
  GameMessages: 'easel:game-messages',
  SaveUserSettings: 'easel:save-user-settings',
  SavePicture: 'easel:save-picture',
  ReadSceneViewControls: 'easel:read-scene-view-controls',
  Play: 'easel:play',
  UpdatePlay: 'easel:update-play',
  PlayInEditor: 'easel:play-in-editor',
  StopPlayInEditor: 'easel:stop-play-in-editor',
  PausePlayInEditor: 'easel:pause-play-in-editor',
  StepPlayInEditor: 'easel:step-play-in-editor',
  RestartPlayInEditor: 'easel:restart-play-in-editor',
  AskLiveGame: 'easel:ask-live-game',
  LookAtLiveGame: 'easel:look-at-live-game',
  LiveGameTold: 'easel:live-game-told',
  PlayInEditorStopped: 'easel:play-in-editor-stopped',
  ReadBuild: 'easel:read-build',
  ChooseBuildDestination: 'easel:choose-build-destination',
  RunBuild: 'easel:run-build',
  CancelBuild: 'easel:cancel-build',
  BuildProgress: 'easel:build-progress',
  ShowBuild: 'easel:show-build',
  ShowStoredBuild: 'easel:show-stored-build',
  RemoveStoredBuild: 'easel:remove-stored-build',
  RunBuildStep: 'easel:run-build-step',
  StopBuildStep: 'easel:stop-build-step',
  AnswerBuildStep: 'easel:answer-build-step',
  BuildStepProgress: 'easel:build-step-progress',
  ListBuildFiles: 'easel:list-build-files',
  ReadBuildFile: 'easel:read-build-file',
  WriteBuildFile: 'easel:write-build-file',
  CopyBuildFile: 'easel:copy-build-file',
  ReadVersionControl: 'easel:read-version-control',
  CommitAgents: 'easel:commit-agents',
  CommitMessage: 'easel:commit-message',
  ReadHistory: 'easel:read-history',
  ReadCommitFiles: 'easel:read-commit-files',
  CompareFile: 'easel:compare-file',
  ReadConflict: 'easel:read-conflict',
  RunVersionControl: 'easel:run-version-control',
  ReadClaude: 'easel:read-claude',
  ReadModels: 'easel:read-models',
  OpenChat: 'easel:open-chat',
  SendChatMessage: 'easel:send-chat-message',
  DeleteQueuedMessage: 'easel:delete-queued-message',
  AnswerPause: 'easel:answer-pause',
  ConfigureChat: 'easel:configure-chat',
  StopChat: 'easel:stop-chat',
  AnswerClaude: 'easel:answer-claude',
  DeleteChat: 'easel:delete-chat',
  ReadProjectHistory: 'easel:read-project-history',
  GoBack: 'easel:go-back',
  SetHistoryLimit: 'easel:set-history-limit',
  ClearProjectHistory: 'easel:clear-project-history',
  ChatUpdated: 'easel:chat-updated',
  ChangeTasks: 'easel:change-tasks',
  TasksChanged: 'easel:tasks-changed',
  ClaudeTool: 'easel:claude-tool',
  ClaudeToolResult: 'easel:claude-tool-result',
  StartPhoneTest: 'easel:start-phone-test',
  StopPhoneTest: 'easel:stop-phone-test',
  SetUnsavedAssets: 'easel:set-unsaved-assets',
  SetDocumentState: 'easel:set-document-state',
  SetAltMenuSuppressed: 'easel:set-alt-menu-suppressed',
  SetPackageCommands: 'easel:set-package-commands',
  ReadMenu: 'easel:read-menu',
  RunMenuAction: 'easel:run-menu-action',
  MenuCommand: 'easel:menu-command',
} as const;

export const SCENE_FILE_EXTENSION = 'scene.json';
