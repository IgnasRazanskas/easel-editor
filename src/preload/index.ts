import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import {
  IpcChannel,
  type EaselBridge,
  type EditorGame,
  type MenuAction,
  type OpenedFile,
  type OpenProject,
  type ProjectsBridge,
  type SettingsBridge,
} from '../shared/ipc';
import type { DeleteQuestion } from '../shared/asset-uses';
import type { BuildResult, BuildState } from '../shared/build';
import type {
  AgentId,
  Chat,
  ClaudeModel,
  ClaudeState,
  ClaudeToolCall,
  ProjectHistory,
} from '../shared/claude';
import type { TaskList } from '../shared/claude-tasks';
import type { NewProjectPlace, NewProjectState } from '../shared/new-project';
import type { CatalogPackage, PackageChangeResult } from '../shared/packages';
import type { CodeCheckState } from '../shared/problems';
import type { ProgramState } from '../shared/programs';
import type { InstallResult, ListedFile } from '../shared/project-files';
import type { ScriptBundle } from '../shared/script-bundle';
import type {
  AssetsWritten,
  CopyResult,
  FileChange,
  ImportResult,
  ProjectFile,
  RecentProject,
} from '../shared/project';
import type { SceneViewControls, SettingsState } from '../shared/settings';
import type { Changelog } from '../shared/updates';
import type {
  ChangedFile,
  Commit,
  ConflictVersions,
  FileComparison,
  VersionControlState,
} from '../shared/version-control';

/** Listens to a channel. Returns a function that stops listening. */
function subscribe<T>(channel: string, listener: (message: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, message: T): void => listener(message);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const projects: ProjectsBridge = {
  list: () => ipcRenderer.invoke(IpcChannel.ListProjects) as Promise<RecentProject[]>,
  readNew: () => ipcRenderer.invoke(IpcChannel.ReadNewProject) as Promise<NewProjectState>,
  checkNew: (name, folder) =>
    ipcRenderer.invoke(IpcChannel.CheckNewProject, name, folder) as Promise<NewProjectPlace>,
  chooseNewFolder: (folder) =>
    ipcRenderer.invoke(IpcChannel.ChooseNewProjectFolder, folder) as Promise<string | null>,
  create: (request) => ipcRenderer.invoke(IpcChannel.CreateProject, request) as Promise<void>,
  choose: () => ipcRenderer.invoke(IpcChannel.ChooseProject) as Promise<void>,
  open: (path) => ipcRenderer.invoke(IpcChannel.OpenProject, path) as Promise<void>,
  remove: (path) => ipcRenderer.invoke(IpcChannel.RemoveProject, path) as Promise<void>,
  delete: (path) => ipcRenderer.invoke(IpcChannel.DeleteProject, path) as Promise<void>,
  chooseMove: (path) =>
    ipcRenderer.invoke(IpcChannel.ChooseProjectMove, path) as Promise<string | null>,
  move: (path, to) => ipcRenderer.invoke(IpcChannel.MoveProject, path, to) as Promise<void>,
  locate: (path) => ipcRenderer.invoke(IpcChannel.LocateProject, path) as Promise<void>,
  showFolder: (path) => ipcRenderer.invoke(IpcChannel.ShowProjectFolder, path) as Promise<void>,
};

const settings: SettingsBridge = {
  open: () => ipcRenderer.invoke(IpcChannel.OpenSettings) as Promise<void>,
  read: () => ipcRenderer.invoke(IpcChannel.ReadSettings) as Promise<SettingsState>,
  change: (change) =>
    ipcRenderer.invoke(IpcChannel.ChangeSettings, change) as Promise<SettingsState>,
  chooseProgram: () =>
    ipcRenderer.invoke(IpcChannel.ChooseCodeEditorProgram) as Promise<string | null>,
};

const bridge: EaselBridge = {
  projects,
  settings,
  updates: {
    read: () => ipcRenderer.invoke(IpcChannel.ReadChangelog) as Promise<Changelog>,
    check: () => ipcRenderer.invoke(IpcChannel.CheckForUpdates) as Promise<Changelog>,
  },
  recovery: {
    write: (part) => ipcRenderer.invoke(IpcChannel.WriteRecovery, part) as Promise<void>,
    clear: (kind) => ipcRenderer.invoke(IpcChannel.ClearRecovery, kind) as Promise<void>,
  },
  build: {
    read: () => ipcRenderer.invoke(IpcChannel.ReadBuild) as Promise<BuildState>,
    chooseDestination: (kind, current) =>
      ipcRenderer.invoke(IpcChannel.ChooseBuildDestination, kind, current) as Promise<
        string | null
      >,
    run: (options) =>
      ipcRenderer.invoke(IpcChannel.RunBuild, options) as Promise<BuildResult | null>,
    cancel: () => ipcRenderer.invoke(IpcChannel.CancelBuild) as Promise<void>,
    onProgress: (listener) => subscribe(IpcChannel.BuildProgress, listener),
    show: (what) => ipcRenderer.invoke(IpcChannel.ShowBuild, what) as Promise<void>,
    showStored: (version) =>
      ipcRenderer.invoke(IpcChannel.ShowStoredBuild, version) as Promise<void>,
    removeStored: (version) =>
      ipcRenderer.invoke(IpcChannel.RemoveStoredBuild, version) as Promise<void>,
  },
  buildSteps: {
    onCall: (listener) => subscribe(IpcChannel.RunBuildStep, listener),
    onStop: (listener) => subscribe(IpcChannel.StopBuildStep, listener),
    answer: (id, answer) =>
      ipcRenderer.invoke(IpcChannel.AnswerBuildStep, id, answer) as Promise<void>,
    progress: (id, message, part) => {
      ipcRenderer.invoke(IpcChannel.BuildStepProgress, id, message, part).catch(console.error);
    },
    list: (id, folder) =>
      ipcRenderer.invoke(IpcChannel.ListBuildFiles, id, folder) as Promise<ListedFile[]>,
    read: (id, folder, path) =>
      ipcRenderer.invoke(IpcChannel.ReadBuildFile, id, folder, path) as Promise<
        Uint8Array<ArrayBuffer>
      >,
    write: (id, path, contents) =>
      ipcRenderer.invoke(IpcChannel.WriteBuildFile, id, path, contents) as Promise<void>,
    copy: (id, from, to) =>
      ipcRenderer.invoke(IpcChannel.CopyBuildFile, id, from, to) as Promise<void>,
  },
  problems: {
    read: () => ipcRenderer.invoke(IpcChannel.ReadCodeProblems) as Promise<CodeCheckState>,
    onCodeChecked: (listener) => subscribe(IpcChannel.CodeChecked, listener),
    onGameMessages: (listener) => subscribe(IpcChannel.GameMessages, listener),
  },
  versions: {
    read: () => ipcRenderer.invoke(IpcChannel.ReadVersionControl) as Promise<VersionControlState>,
    commitAgents: () => ipcRenderer.invoke(IpcChannel.CommitAgents) as Promise<AgentId[]>,
    commitMessage: (agent, paths) =>
      ipcRenderer.invoke(IpcChannel.CommitMessage, agent, paths) as Promise<string>,
    history: (skip) => ipcRenderer.invoke(IpcChannel.ReadHistory, skip) as Promise<Commit[]>,
    commitFiles: (hash) =>
      ipcRenderer.invoke(IpcChannel.ReadCommitFiles, hash) as Promise<ChangedFile[]>,
    compare: (path, commit) =>
      ipcRenderer.invoke(IpcChannel.CompareFile, path, commit) as Promise<FileComparison>,
    conflict: (path) =>
      ipcRenderer.invoke(IpcChannel.ReadConflict, path) as Promise<ConflictVersions>,
    run: (action) => ipcRenderer.invoke(IpcChannel.RunVersionControl, action) as Promise<string>,
  },
  claude: {
    read: () => ipcRenderer.invoke(IpcChannel.ReadClaude) as Promise<ClaudeState>,
    readModels: (agent) =>
      ipcRenderer.invoke(IpcChannel.ReadModels, agent) as Promise<ClaudeModel[]>,
    open: (id) => ipcRenderer.invoke(IpcChannel.OpenChat, id) as Promise<Chat>,
    send: (id, message, options) =>
      ipcRenderer.invoke(IpcChannel.SendChatMessage, id, message, options) as Promise<Chat>,
    deleteQueued: (id, message) =>
      ipcRenderer.invoke(IpcChannel.DeleteQueuedMessage, id, message) as Promise<void>,
    answerPause: (id, answer) =>
      ipcRenderer.invoke(IpcChannel.AnswerPause, id, answer) as Promise<void>,
    configure: (id, options) =>
      ipcRenderer.invoke(IpcChannel.ConfigureChat, id, options) as Promise<void>,
    stop: (id) => ipcRenderer.invoke(IpcChannel.StopChat, id) as Promise<void>,
    answer: (id, request, answer) =>
      ipcRenderer.invoke(IpcChannel.AnswerClaude, id, request, answer) as Promise<void>,
    remove: (id) => ipcRenderer.invoke(IpcChannel.DeleteChat, id) as Promise<void>,
    history: () => ipcRenderer.invoke(IpcChannel.ReadProjectHistory) as Promise<ProjectHistory>,
    goBack: (point) => ipcRenderer.invoke(IpcChannel.GoBack, point) as Promise<ProjectHistory>,
    setHistoryLimit: (limit) =>
      ipcRenderer.invoke(IpcChannel.SetHistoryLimit, limit) as Promise<ProjectHistory>,
    clearHistory: () =>
      ipcRenderer.invoke(IpcChannel.ClearProjectHistory) as Promise<ProjectHistory>,
    onUpdate: (listener) => subscribe(IpcChannel.ChatUpdated, listener),
    changeTasks: (change) =>
      ipcRenderer.invoke(IpcChannel.ChangeTasks, change) as Promise<TaskList>,
    onTasks: (listener) => subscribe(IpcChannel.TasksChanged, listener),
    runTools: (run) =>
      subscribe(IpcChannel.ClaudeTool, ({ id, name, input }: ClaudeToolCall) => {
        run(name, input)
          .catch((error: unknown) => ({ text: String(error), isError: true }))
          .then((result) => ipcRenderer.send(IpcChannel.ClaudeToolResult, id, result))
          .catch(console.error);
      }),
  },
  packages: {
    list: () => ipcRenderer.invoke(IpcChannel.ListPackages) as Promise<CatalogPackage[]>,
    change: (change) =>
      ipcRenderer.invoke(IpcChannel.ChangePackage, change) as Promise<PackageChangeResult | null>,
  },
  programs: {
    find: (name, command) =>
      ipcRenderer.invoke(IpcChannel.FindProgram, name, command) as Promise<string | null>,
    start: (name, id, command) =>
      ipcRenderer.invoke(IpcChannel.StartProgram, name, id, command) as Promise<void>,
    read: (name, id) =>
      ipcRenderer.invoke(IpcChannel.ReadProgram, name, id) as Promise<ProgramState | null>,
    write: (name, id, text) =>
      ipcRenderer.invoke(IpcChannel.WriteProgram, name, id, text) as Promise<void>,
    stop: (name, id) => ipcRenderer.invoke(IpcChannel.StopProgram, name, id) as Promise<void>,
    onUpdate: (listener) => subscribe(IpcChannel.ProgramUpdated, listener),
    download: (name, id, files) =>
      ipcRenderer.invoke(IpcChannel.DownloadProgram, name, id, files) as Promise<string>,
    stopDownload: (name, id) =>
      ipcRenderer.invoke(IpcChannel.StopDownload, name, id) as Promise<void>,
    onDownload: (listener) => subscribe(IpcChannel.DownloadProgress, listener),
  },
  projectFiles: {
    list: (...options) =>
      ipcRenderer.invoke(IpcChannel.ListProjectFiles, ...options) as Promise<ListedFile[]>,
    read: (name, path) =>
      ipcRenderer.invoke(IpcChannel.ReadProjectFile, name, path) as Promise<Uint8Array>,
    write: (name, path, contents) =>
      ipcRenderer.invoke(IpcChannel.WriteAnyProjectFile, name, path, contents) as Promise<void>,
    remove: (name, path) =>
      ipcRenderer.invoke(IpcChannel.RemoveProjectFile, name, path) as Promise<void>,
    listPackage: (...options) =>
      ipcRenderer.invoke(IpcChannel.ListPackageFiles, ...options) as Promise<ListedFile[]>,
    readPackage: (...options) =>
      ipcRenderer.invoke(IpcChannel.ReadPackageFile, ...options) as Promise<Uint8Array>,
    install: (...options) =>
      ipcRenderer.invoke(IpcChannel.InstallProjectFiles, ...options) as Promise<InstallResult>,
    bundleScripts: (name, options) =>
      ipcRenderer.invoke(IpcChannel.BundleScripts, name, options) as Promise<ScriptBundle>,
    onRead: (listener) => subscribe(IpcChannel.ProjectRead, listener),
  },
  packagePlay: {
    show: (state) => {
      ipcRenderer.invoke(IpcChannel.ShowInPlay, state).catch(console.error);
    },
    countWindows: () => ipcRenderer.invoke(IpcChannel.CountPlayWindows) as Promise<number>,
    onWindows: (listener) => subscribe(IpcChannel.PlayWindowsChanged, listener),
    onSkip: (listener) => subscribe(IpcChannel.PlaySkipped, listener),
  },
  editorPlay: {
    start: (scene, path) =>
      ipcRenderer.invoke(IpcChannel.PlayInEditor, scene, path) as Promise<EditorGame | null>,
    stop: () => ipcRenderer.send(IpcChannel.StopPlayInEditor),
    setPaused: (isPaused) => ipcRenderer.send(IpcChannel.PausePlayInEditor, isPaused),
    step: () => ipcRenderer.send(IpcChannel.StepPlayInEditor),
    restart: () => ipcRenderer.send(IpcChannel.RestartPlayInEditor),
    ask: (session, request) => ipcRenderer.send(IpcChannel.AskLiveGame, session, request),
    look: (session, request) => ipcRenderer.send(IpcChannel.LookAtLiveGame, session, request),
    onLive: (listener) => subscribe(IpcChannel.LiveGameTold, listener),
    onStopped: (listener) => subscribe(IpcChannel.PlayInEditorStopped, listener),
  },
  getProject: () => ipcRenderer.invoke(IpcChannel.GetProject) as Promise<OpenProject | null>,
  onProjectChanged: (listener) => subscribe(IpcChannel.ProjectChanged, listener),
  openScene: () => ipcRenderer.invoke(IpcChannel.OpenScene) as Promise<OpenedFile | null>,
  openSceneFile: (path) =>
    ipcRenderer.invoke(IpcChannel.OpenSceneFile, path) as Promise<OpenedFile>,
  saveScene: (path, contents) =>
    ipcRenderer.invoke(IpcChannel.SaveScene, path, contents) as Promise<void>,
  saveSceneAs: (suggestedName, contents) =>
    ipcRenderer.invoke(IpcChannel.SaveSceneAs, suggestedName, contents) as Promise<string | null>,
  readScenesWithPrefabs: () =>
    ipcRenderer.invoke(IpcChannel.ReadScenesWithPrefabs) as Promise<ProjectFile[]>,
  writeProjectFile: (file) =>
    ipcRenderer.invoke(IpcChannel.WriteProjectFile, file) as Promise<void>,
  setUnsavedAssets: (unsaved) =>
    ipcRenderer.invoke(IpcChannel.SetUnsavedAssets, unsaved) as Promise<void>,
  createFolder: (path) => ipcRenderer.invoke(IpcChannel.CreateFolder, path) as Promise<FileChange>,
  createScript: (path, from) =>
    ipcRenderer.invoke(IpcChannel.CreateScript, path, from) as Promise<FileChange>,
  createFile: (path, contents, atlas) =>
    ipcRenderer.invoke(IpcChannel.CreateFile, path, contents, atlas) as Promise<FileChange>,
  writeAssets: (files) =>
    ipcRenderer.invoke(IpcChannel.WriteAssets, files) as Promise<AssetsWritten>,
  importFiles: (files, folder) => {
    const paths = files.map((file) => webUtils.getPathForFile(file as File));
    const onDisk = paths.filter((path) => path !== ''); // an image dragged from a page has none
    return ipcRenderer.invoke(IpcChannel.ImportFiles, onDisk, folder) as Promise<ImportResult>;
  },
  copyFiles: (paths, folder) =>
    ipcRenderer.invoke(IpcChannel.CopyFiles, paths, folder) as Promise<CopyResult>,
  splitModel: (path) => ipcRenderer.invoke(IpcChannel.SplitModel, path) as Promise<ImportResult>,
  moveFiles: (moves) => ipcRenderer.invoke(IpcChannel.MoveFiles, moves) as Promise<FileChange>,
  askBeforeDelete: (paths, open) =>
    ipcRenderer.invoke(IpcChannel.AskBeforeDelete, paths, open) as Promise<DeleteQuestion>,
  deleteFiles: (paths) => ipcRenderer.invoke(IpcChannel.DeleteFiles, paths) as Promise<FileChange>,
  showInExplorer: (path) => ipcRenderer.invoke(IpcChannel.ShowInExplorer, path) as Promise<void>,
  openInCodeEditor: (path, place) =>
    ipcRenderer.invoke(IpcChannel.OpenInCodeEditor, path, place) as Promise<void>,
  saveUserSettings: (settings) => ipcRenderer.send(IpcChannel.SaveUserSettings, settings),
  savePicture: (picture) => ipcRenderer.invoke(IpcChannel.SavePicture, picture) as Promise<void>,
  readSceneViewControls: () =>
    ipcRenderer.invoke(IpcChannel.ReadSceneViewControls) as Promise<SceneViewControls>,
  play: (scene, instances, document, path) =>
    ipcRenderer.invoke(IpcChannel.Play, scene, instances, document, path) as Promise<void>,
  updatePlay: (scene, document, pause) =>
    ipcRenderer.invoke(IpcChannel.UpdatePlay, scene, document, pause) as Promise<boolean>,
  startPhoneTest: (scene, path) =>
    ipcRenderer.invoke(IpcChannel.StartPhoneTest, scene, path) as Promise<string[]>,
  stopPhoneTest: () => ipcRenderer.invoke(IpcChannel.StopPhoneTest) as Promise<void>,
  setDocumentState: (state) => ipcRenderer.send(IpcChannel.SetDocumentState, state),
  setAltMenuSuppressed: (suppressed) =>
    ipcRenderer.send(IpcChannel.SetAltMenuSuppressed, suppressed === true),
  setPackageCommands: (commands) => ipcRenderer.send(IpcChannel.SetPackageCommands, commands),
  setPackageTools: (tools) => {
    ipcRenderer.invoke(IpcChannel.SetPackageTools, tools).catch(console.error);
  },
  readMenu: () => ipcRenderer.invoke(IpcChannel.ReadMenu) as Promise<MenuAction[]>,
  runMenuAction: (id) => ipcRenderer.invoke(IpcChannel.RunMenuAction, id) as Promise<void>,
  onMenuCommand: (listener) => subscribe(IpcChannel.MenuCommand, listener),
};

contextBridge.exposeInMainWorld('easel', bridge);
