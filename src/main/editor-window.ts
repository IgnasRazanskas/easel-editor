import {
  app,
  dialog,
  nativeImage,
  net,
  screen,
  shell,
  type BaseWindow,
  type BrowserWindow,
} from 'electron';
import { join } from 'node:path';
import type { DeleteQuestion, OpenScene } from '../shared/asset-uses';
import {
  appSystem,
  type BuildOptions,
  type BuildProgress,
  type BuildResult,
  type BuildStepChoice,
} from '../shared/build';
import {
  IpcChannel,
  type EditorGame,
  type PlayInstances,
  type PrefabChangesChoice,
  type RecoveredDocument,
  type UnsavedAssets,
} from '../shared/ipc';
import { GAME_SETTINGS_PATH, gameSettings, scriptPaths } from '../shared/game-settings';
import { packageTitle } from '../shared/packages';
import { NOTHING_IN_PLAY, type PackagesInPlay } from '../shared/package-play';
import type { PackageTool } from '../shared/package-tools';
import type { CodePlace, CodePosition, GameMessage } from '../shared/problems';
import { isRun } from '../shared/programs';
import { isMaterialPath } from '../shared/materials';
import { isPostProcessingPath } from '../shared/post-processing';
import { PUBLIC_FOLDER, type ProjectInfo } from '../shared/project';
import { isBareAltKey } from './alt-key';
import { checkBuild, type BuildHost } from './build/build-game';
import { BuildSteps } from './build/build-steps';
import type { AppDetails } from './build/desktop-app';
import { runBuild } from './build/run-build';
import { ClaudeService } from './claude/claude-service';
import { EditorTools } from './claude/editor-tools';
import { playedGame, type PlayedGame } from './claude/game-messages';
import claudeInstructions from './claude/instructions.md?raw';
import { GameView } from './play/game-view';
import { createGameWindow, type GameWindow } from './play/game-window';
import { PhoneServer } from './play/phone-server';
import { PlayServer, type Game, type ServedGame } from './play/play-server';
import { appIconFile, favicon, PROGRAM_SIZES } from './projects/app-icon';
import startCodeCheck from './projects/check-code-worker?nodeWorker';
import { CodeCheck } from './projects/code-check';
import { readJson } from './projects/json-file';
import { packageInstructions, packagePages } from './projects/package-ai';
import { belowPublic } from './projects/paths';
import { packageCan, requirePackage } from './projects/package-permission';
import { updateGameFiles } from './projects/game-files';
import { describeCopies, nameAssets, RecoveryFiles } from './projects/recovery';
import { checkSceneNeeds, questionAboutNeeds } from './projects/scene-needs';
import type { ProjectSession } from './projects/session';
import { PackagePrograms } from './programs/package-programs';
import { ProgramDownloads } from './programs/program-downloads';
import { createWindow } from './window';
import { WindowPlacer } from './window-place';

/** How long changes of assets wait, in milliseconds, before a copy of them is written. */
const RECOVERY_WAIT = 1000;

const NOTHING_UNSAVED: UnsavedAssets = { files: [], assets: [] };

/** The editor, with the project that is open in it. */
export class EditorWindow {
  readonly window: BrowserWindow;
  /** While true, a bare Alt press does not reach the menu bar. */
  altMenuSuppressed = false;
  private documentDirty = false;
  private unsavedAssets = NOTHING_UNSAVED;
  /** The contents of their files, by the path below `public`. */
  private unsavedFiles: ReadonlyMap<string, string> = new Map();
  /** Waits for more changes before a copy of them is written. */
  private keeping: NodeJS.Timeout | undefined;
  /** Whether the editor got the contents of the project, and listens for changes. */
  isProjectShown = false;
  /** Copies of the unsaved changes, for when Easel closes unexpectedly. */
  readonly recovery: RecoveryFiles;
  /** Whether copies from last time may still wait for {@link offerRecovery}. */
  private isRecoveryOpen = true;
  /** Whether the editor crashed or hangs, so closing it does not mean that changes can go. */
  private isFailing = false;
  private readonly playServer: PlayServer;
  private readonly phoneServer: PhoneServer;
  /** The programs that packages run. */
  readonly programs: PackagePrograms;
  /** The files that packages downloaded, in this project or another. */
  readonly downloads: ProgramDownloads;
  /** Finds what is wrong in the code of the project. */
  readonly codeCheck: CodeCheck;
  /** Windows that play the game, in the order they were opened. */
  private readonly games = new Map<
    BaseWindow,
    { players: ServedGame[]; document: string; pages: PlayedGame[] }
  >();
  /** The game of Play in Editor. */
  readonly gameView: GameView;
  /** Waits for more changes before the project is read again. */
  private reloading: NodeJS.Timeout | undefined;
  /** Stops the build that is running, if one is. */
  private building: AbortController | null = null;
  /** Whether that build replaces the last one now, which it has to finish. */
  private isPlacingBuild = false;
  /** The steps of packages in that build. */
  buildSteps: BuildSteps | null = null;
  /** The chats of the AI Code panel, with Claude and ChatGPT. */
  readonly claude: ClaudeService;
  /** What they can do in the editor. */
  readonly claudeTools: EditorTools;
  /** What packages add to that, as the editor UI told. */
  private addedTools: PackageTool[] = [];
  /** Where the windows were, for all projects. */
  private readonly placesFile = join(app.getPath('userData'), 'windows.json');

  /** @param openFile Shows a place in a file of the project in the user's code editor. */
  constructor(
    readonly session: ProjectSession,
    openFile: (path: string, place: CodePlace) => Promise<void>,
  ) {
    const { path } = session.project;
    const playCache = join(app.getPath('userData'), 'play-cache');
    const send = (channel: string, message: unknown): void => {
      if (!this.window.isDestroyed()) this.window.webContents.send(channel, message);
    };
    const readUnsaved = (path: string): string | undefined => this.unsavedFiles.get(path);
    const playConsole = {
      onMessages: (messages: GameMessage[]) => send(IpcChannel.GameMessages, messages),
      openFile: async ({ path, line, column }: CodePosition) => {
        // Only for a click: a script could ask for it too, but not while the user is elsewhere.
        if (this.isInGame() || this.gameView.isFocused) await openFile(path, { line, column });
      },
      onSkip: () => send(IpcChannel.PlaySkipped, undefined),
    };
    this.playServer = new PlayServer(path, playCache, false, playConsole, readUnsaved);
    this.phoneServer = new PhoneServer(path, playCache, undefined, readUnsaved);
    this.recovery = new RecoveryFiles(path);

    const placer = new WindowPlacer(this.placesFile, 'editor', { width: 1440, height: 900 });
    const win = createWindow('editor', { minWidth: 900, minHeight: 600 }, placer);
    this.window = win;
    this.gameView = new GameView(win, {
      toggle: () => send(IpcChannel.MenuCommand, { kind: 'play-in-editor' }),
      fillWindow: () =>
        send(IpcChannel.MenuCommand, { kind: 'game-fill-window', pointer: this.pointer() }),
      onChange: () => this.tellPlayWindows(),
      onStopped: () => send(IpcChannel.PlayInEditorStopped, undefined),
    });

    this.codeCheck = new CodeCheck(
      path,
      () => startCodeCheck({ workerData: { root: path } }),
      (state) => send(IpcChannel.CodeChecked, state),
    );
    this.codeCheck.request();
    this.programs = new PackagePrograms(path, (update) => send(IpcChannel.ProgramUpdated, update));
    this.downloads = new ProgramDownloads(
      join(app.getPath('userData'), 'program-downloads'),
      (url, init) => net.fetch(url, init),
    );
    this.claudeTools = new EditorTools({
      send: (call) => send(IpcChannel.ClaudeTool, call),
      reloadProject: () => this.reloadProject(),
      playWindows: () => [
        ...[...this.games].map(([game, { pages }]) => ({
          key: game,
          players: pages,
          close: () => game.destroy(),
        })),
        ...(this.gameView.window ? [this.gameView.window] : []),
      ],
      packagePages: () => packagePages(session.packages),
      packageTools: () => this.packageTools,
    });
    this.claude = new ClaudeService({
      root: path,
      folder: join(app.getPath('userData'), 'claude'),
      home: app.getPath('home'),
      instructions: claudeInstructions,
      packageInstructions: () => packageInstructions(session.packages),
      packageTools: () => this.packageTools,
      send: (update) => send(IpcChannel.ChatUpdated, update),
      callTool: (name, input) => this.claudeTools.call(name, input),
      reloadProject: () => void this.reloadProject().catch(console.error),
      saveProject: () => this.claudeTools.saveAfterChange(),
      describeEditor: (save) => this.claudeTools.describeEditor(save),
      sendTasks: (list) => send(IpcChannel.TasksChanged, list),
      inTurn: (action) => session.inTurn(action),
    });

    // Pressing Alt on its own focuses the menu bar on Windows and Linux, after which letters
    // pick menu items. The scene view uses Alt for navigation, so swallow it there.
    win.webContents.on('before-input-event', (event, input) => {
      if (isBareAltKey(input, this.altMenuSuppressed)) event.preventDefault();
    });

    // Like in Unity: edit a script elsewhere, come back, and the editor knows about it.
    win.on('focus', () => void this.reloadProject());

    win.on('close', (event) => {
      if (!this.documentDirty) return;
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        defaultId: 1,
        cancelId: 1,
        ...(this.isFailing
          ? {
              buttons: ['Close', 'Cancel'],
              message: 'The editor does not respond, and there are unsaved changes.',
              detail: 'Close it? You can restore them when you open the project again.',
            }
          : {
              buttons: ['Discard Changes', 'Cancel'],
              // The scene, the prefab open in prefab mode, or assets.
              message: 'There are unsaved changes.',
              detail: this.aboutUnsaved('Close the editor and discard them?'),
            }),
      });
      if (choice !== 0) event.preventDefault();
    });

    win.on('unresponsive', () => (this.isFailing = true));
    win.on('responsive', () => (this.isFailing = false));
    // Windows shuts down or logs off, without waiting for an answer.
    win.on('session-end', () => (this.isFailing = true));
    win.webContents.on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit') return;
      this.isFailing = true;
      this.documentDirty = false; // nothing is lost by closing it
    });

    win.on('closed', () => {
      clearTimeout(this.keeping);
      // The user saved the changes or chose to discard them, unless something went wrong.
      this.recovery.close(this.isRecoveryOpen || this.isFailing);
      session.settings.flush();
      this.claudeTools.reset();
      this.claude.dispose();
      this.codeCheck.dispose();
      this.gameView.end();
      for (const game of [...this.games.keys()]) game.destroy();
      this.playServer.close().catch(console.error);
      this.stopPhoneTest().catch(console.error);
      this.programs.close().catch(console.error);
      this.cancelBuild();
    });

    // An editor that starts over does not know about the server, so nobody could stop it anymore.
    const stopPhoneTest = (): void => void this.stopPhoneTest().catch(console.error);
    win.webContents.on('did-navigate', stopPhoneTest);
    win.webContents.on('render-process-gone', stopPhoneTest);
    // It does not know what Claude asked it either, which would wait forever. Nobody waits for the
    // programs either that packages ran to their end. Those that go on by themselves do so.
    const forget = (): void => {
      this.isProjectShown = false;
      if (this.keeping) this.keepUnsavedAssets(); // it offers them when it is back
      this.unsavedAssets = NOTHING_UNSAVED;
      this.unsavedFiles = new Map();
      this.gameView.end();
      this.claudeTools.reset();
      this.programs.drop(isRun).catch(console.error);
      this.showInPlay(NOTHING_IN_PLAY);
      this.setPackageTools([]);
      this.cancelBuild(); // nobody could anymore
    };
    win.webContents.on('did-navigate', forget);
    win.webContents.on('render-process-gone', forget);
  }

  /**
   * Plays a scene in a window of its own, next to the ones that are open already.
   * @param scene Contents of the scene file, which may not be saved yet.
   * @param document What {@link updatePlay} calls the scene.
   * @param path That file, or null if it was never saved.
   */
  async play(
    scene: string,
    instances: PlayInstances,
    document: string,
    path: string | null,
  ): Promise<void> {
    const snapshot = await this.snapshot(scene, path);
    if (this.window.isDestroyed()) return;
    const players = await Promise.all(
      Array.from({ length: instances }, () => this.playServer.add(snapshot)),
    );
    const remove = (): void => players.forEach((player) => player.remove());
    if (this.window.isDestroyed()) {
      remove();
      return;
    }
    let game: GameWindow;
    try {
      const previous = [...this.games.keys()].at(-1);
      game = createGameWindow(players, previous, this.session.settings, this.placesFile);
    } catch (error) {
      remove();
      throw error;
    }
    const { win } = game;
    this.games.set(win, { players, document, pages: game.pages.map(playedGame) });
    this.tellPlayWindows();
    win.on('closed', () => {
      this.games.delete(win);
      remove();
      this.tellPlayWindows();
    });
    // Whoever turns to a game wants to play. All go on, as they can be players of one match.
    win.on('focus', () => {
      for (const { players } of this.games.values()) {
        for (const player of players) player.update({ paused: false });
      }
    });
  }

  /**
   * Shows the scene as it is now in the windows that play it.
   * @param pause Whether the games wait or go on from now. Null leaves that as it is.
   * @returns Whether there are any.
   */
  updatePlay(scene: string, document: string, pause: boolean | null): boolean {
    const games = [...this.games.values()].filter((game) => game.document === document);
    // The last change can arrive when the user is back in a game already.
    const paused = pause && this.isInGame() ? null : pause;
    const changes = paused === null ? { scene } : { scene, paused };
    for (const player of games.flatMap(({ players }) => players)) player.update(changes);
    return games.length > 0;
  }

  /**
   * Starts the game of Play in Editor, instead of the one that runs. It keeps this scene until it stops.
   * @returns Null if it was stopped in the meantime.
   */
  playInEditor(scene: string, path: string | null): Promise<EditorGame | null> {
    return this.gameView.start(async () => {
      const game = await this.snapshot(scene, path);
      return this.playServer.add({
        ...game,
        inEditor: true,
        onLive: (message) => {
          if (this.window.isDestroyed()) return;
          this.window.webContents.send(IpcChannel.LiveGameTold, message);
        },
        onMouseLock: (isLocked) => (this.gameView.isMouseLocked = isLocked),
      });
    });
  }

  /** How many windows play a game, with the one of Play in Editor. */
  get playWindows(): number {
    return this.games.size + (this.gameView.window ? 1 : 0);
  }

  /** Where the mouse is in the page of the editor, which does not see it while it is over a game. */
  private pointer(): { x: number; y: number } {
    const mouse = screen.getCursorScreenPoint();
    const content = this.window.getContentBounds();
    const zoom = this.window.webContents.getZoomFactor();
    return { x: (mouse.x - content.x) / zoom, y: (mouse.y - content.y) / zoom };
  }

  private tellPlayWindows(): void {
    if (this.window.isDestroyed()) return;
    this.window.webContents.send(IpcChannel.PlayWindowsChanged, this.playWindows);
  }

  /** Shows something of packages in the games, or has them wait. */
  showInPlay(state: PackagesInPlay): void {
    this.playServer.showPackages(state);
  }

  setPackageTools(tools: PackageTool[]): void {
    this.addedTools = tools;
  }

  /** The tools for the AI of the packages that may have some. */
  private get packageTools(): PackageTool[] {
    const { packages } = this.session;
    return this.addedTools.filter((tool) => packageCan(packages, tool.package, 'ai'));
  }

  private isInGame(): boolean {
    return [...this.games.keys()].some((win) => win.isFocused());
  }

  /** Takes over what the user changed of assets and did not save, for games and after a crash. */
  setUnsavedAssets(unsaved: UnsavedAssets): void {
    const before = this.unsavedFiles;
    const files = new Map(unsaved.files.map(({ path, contents }) => [path, contents]));
    this.unsavedAssets = unsaved;
    this.unsavedFiles = files;
    for (const path of new Set([...before.keys(), ...files.keys()])) {
      if (before.get(path) !== files.get(path)) this.updatePlayFile(PUBLIC_FOLDER + path);
    }
    if (files.size > 0) {
      this.keeping ??= setTimeout(() => this.keepUnsavedAssets(), RECOVERY_WAIT);
      return;
    }
    clearTimeout(this.keeping);
    this.keeping = undefined;
    this.recovery.clear('assets').catch(console.error);
  }

  private keepUnsavedAssets(): void {
    clearTimeout(this.keeping);
    this.keeping = undefined;
    const { files, assets } = this.unsavedAssets;
    const info = { name: nameAssets(assets), path: null, prefab: null, instance: null };
    const part = { kind: 'assets' as const, info, text: JSON.stringify(files), isLast: true };
    this.recovery.write(part).catch(console.error);
  }

  /** A question about all unsaved changes, with the names of the assets that have some. */
  private aboutUnsaved(question: string): string {
    const { assets } = this.unsavedAssets;
    return assets.length > 0 ? `Changed files: ${nameAssets(assets)}.\n\n${question}` : question;
  }

  /** Call after a file of the project changed in the editor, for the games that use it. */
  updatePlayFile(path: string): void {
    if (this.games.size === 0 || !path.startsWith(PUBLIC_FOLDER)) return;
    if (!isMaterialPath(path) && !isPostProcessingPath(path)) return;
    this.playServer.updateAsset(path.slice(PUBLIC_FOLDER.length)).catch(console.error);
  }

  /**
   * Serves a scene to phones on the same network until {@link stopPhoneTest}, or until the editor
   * closes. While it does already, phones get this scene from now on.
   * @returns The addresses of the game, the one that most likely works first.
   */
  startPhoneTest(scene: string, path: string | null): Promise<string[]> {
    return this.phoneServer.start(() => this.snapshot(scene, path));
  }

  stopPhoneTest(): Promise<void> {
    return this.phoneServer.stop();
  }

  /**
   * Makes a finished build of the game, with what packages add to it, one at a time.
   * @returns Null if it was cancelled.
   */
  async build(options: BuildOptions): Promise<BuildResult | null> {
    if (this.building) throw new Error('The game is being built already.');
    const building = new AbortController();
    this.building = building;
    this.isPlacingBuild = false;
    const { signal } = building;
    const progress = (title: string, message = '', part: number | null = null): void => {
      if (this.window.isDestroyed()) return;
      const state: BuildProgress = { title, message, part, canCancel: !this.isPlacingBuild };
      this.window.webContents.send(IpcChannel.BuildProgress, state);
    };
    const root = this.session.project.path;
    const send = (channel: string, message: unknown): void => {
      if (!this.window.isDestroyed()) this.window.webContents.send(channel, message);
    };
    const host: BuildHost = {
      progress,
      runSteps: (game, output) => this.buildSteps!.run(game, output),
      beforePlacing: () => {
        signal.throwIfAborted();
        this.isPlacingBuild = true;
        progress('Replacing the last build');
        return Promise.resolve();
      },
    };
    try {
      // Writes of the editor that are still going on come first.
      await this.session.contents();
      if (!(await this.updateForScenes(options.scenes))) return null;
      signal.throwIfAborted();
      const { packages } = this.session;
      const packageOf = ({ key }: BuildStepChoice): string => key.slice(0, key.lastIndexOf('/'));
      const isApp = appSystem(options.format) !== null;
      // Those that are off are only asked which files the game needs, and never keep it from being built.
      const steps = options.steps
        .filter(({ app }) => isApp || app === null)
        .filter((step) => step.isOn || packageCan(packages, packageOf(step), 'build'));
      this.buildSteps = new BuildSteps(
        root,
        steps.map((step) => {
          const item = requirePackage(packages, packageOf(step), 'build');
          const folders = [item.folder, this.downloads.folderOf(item.name)];
          return { ...step, packageTitle: packageTitle(item), folders };
        }),
        options,
        signal,
        {
          send: (call) => send(IpcChannel.RunBuildStep, call),
          stop: (id) => send(IpcChannel.StopBuildStep, id),
          progress,
        },
      );
      const checked = {
        ...{ ...options, steps, root, favicon: readIcon(root) },
        ...(isApp ? { app: appDetails(this.session.project) } : {}),
      };
      // Packages can take minutes, so what else is wrong is told before.
      if (steps.length > 0) await checkBuild(checked);
      const job = { ...checked, needed: await this.buildSteps.prepare() };
      return await runBuild(job, signal, host);
    } catch (error) {
      if (signal.aborted) return null;
      throw error;
    } finally {
      this.building = null;
      this.buildSteps = null;
    }
  }

  /**
   * Offers newer files of Easel to a game whose own ones do not know all that its scenes have.
   * @returns False if there should be no build.
   */
  private async updateForScenes(scenes: readonly string[]): Promise<boolean> {
    const root = this.session.project.path;
    const needs = await checkSceneNeeds(root, scenes);
    if (!needs) return true;
    const { buttons, ...texts } = questionAboutNeeds(needs);
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question',
      ...{ ...texts, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true },
    });
    if (response === 0) {
      const left = await updateGameFiles(root, needs.outdated, (path) => shell.trashItem(path));
      if (left) await dialog.showMessageBox(this.window, { type: 'info', message: left });
    }
    return response !== buttons.length - 1;
  }

  /** Stops the build that is running, unless it replaces the last one already. */
  cancelBuild(): void {
    if (!this.isPlacingBuild) this.building?.abort(new Error('The build was cancelled.'));
  }

  /** What a server needs to play a scene with the scripts the project has now. */
  private async snapshot(scene: string, path: string | null): Promise<Game> {
    const { scripts, files } = await this.session.contents();
    return {
      project: this.session.project.name,
      scene,
      path: path && belowPublic(this.session.project.path, path),
      scripts: scriptPaths(
        files.map((file) => file.path),
        scripts.map((script) => script.path),
      ),
    };
  }

  setDocumentState(title: string, dirty: boolean): void {
    this.window.setTitle(title);
    this.documentDirty = dirty;
  }

  /**
   * Asks whether to restore unsaved changes from before Easel closed unexpectedly, if there are any.
   * @param lastScene The scene that was open last, which can be outside of the project.
   * @returns What to restore.
   */
  async offerRecovery(lastScene: string | null): Promise<RecoveredDocument[]> {
    this.isRecoveryOpen = true; // also when the window was loaded again
    const copies = await this.recovery.read(lastScene);
    if (this.window.isDestroyed()) return [];
    if (copies.length > 0) {
      const { response } = await dialog.showMessageBox(this.window, {
        type: 'question',
        buttons: ['Restore', 'Discard Changes'],
        defaultId: 0,
        cancelId: 0, // which loses nothing
        noLink: true,
        ...describeCopies(copies),
      });
      if (this.window.isDestroyed()) return [];
      if (response === 1) {
        for (const { kind } of copies) await this.recovery.clear(kind).catch(console.error);
        copies.length = 0;
      }
    }
    this.isRecoveryOpen = false;
    this.isFailing = false;
    return copies;
  }

  /** Asks whether to discard all unsaved changes. Resolves to true right away if there are none. */
  async canDiscard(): Promise<boolean> {
    if (!this.documentDirty) return true;
    // Opening another project in prefab mode can also drop the prefab's changes.
    return this.askToDiscard('There are unsaved changes.', this.aboutUnsaved('Discard them?'));
  }

  /** Asks whether to discard the changes of the open scene, for another scene. */
  canDiscardScene(): Promise<boolean> {
    return this.askToDiscard('The open scene has unsaved changes.', 'Discard them?');
  }

  private async askToDiscard(message: string, detail: string): Promise<boolean> {
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning',
      buttons: ['Discard Changes', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message,
      detail,
    });
    return response === 0;
  }

  /** Asks what to do with the unsaved changes of the prefab open in prefab mode. */
  async askAboutPrefabChanges(name: string): Promise<PrefabChangesChoice> {
    const choices = ['save', 'discard', 'cancel'] as const;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning',
      buttons: ['Save', 'Discard Changes', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      message: `${name} has unsaved changes.`,
      detail: 'Save them to the prefab before leaving it?',
    });
    return choices[response] ?? 'cancel';
  }

  /** What the editor asks with before it deletes files and folders of the project. */
  async deleteQuestion(paths: readonly string[], open?: OpenScene): Promise<DeleteQuestion> {
    return {
      fileCount: await this.session.countFiles(paths),
      trash: process.platform === 'win32' ? 'Recycle Bin' : 'Trash',
      users: await this.session.findAssetUses(paths, open, this.unsavedFiles),
    };
  }

  /**
   * Call after a package changed files, which can be many in a row.
   * @param delay In milliseconds.
   */
  reloadSoon(delay = 200): void {
    clearTimeout(this.reloading);
    this.reloading = setTimeout(() => {
      if (!this.window.isDestroyed()) this.reloadProject().catch(console.error);
    }, delay);
  }

  async reloadProject(): Promise<void> {
    this.codeCheck.request();
    const contents = await this.session.refresh();
    // Those of packages that are gone, turned off, or not allowed to anymore.
    const { packages } = this.session;
    const isLeft = (key: string): boolean => !packageCan(packages, key.split('/')[0]!, 'programs');
    this.programs.drop(isLeft).catch(console.error);
    if (this.window.isDestroyed()) return;
    if (contents) {
      this.window.webContents.send(IpcChannel.ProjectChanged, contents);
      if (this.isProjectShown) this.session.modelsShown(contents);
    }
    if (this.session.isModelUnfinished) this.reloadSoon(1000);
    this.window.webContents.send(IpcChannel.ProjectRead);
  }
}

/** What makes a desktop app one of this game. */
function appDetails({ path, name }: ProjectInfo): AppDetails {
  const { width, height } = gameSettings(readJson(join(path, GAME_SETTINGS_PATH)));
  const icon = readIcon(path, PROGRAM_SIZES);
  return { name, electron: process.execPath, icon, width, height };
}

/**
 * An `.ico` file of the app icon, or nothing for a project without one.
 * @param sizes By default those of a favicon.
 */
function readIcon(root: string, sizes?: readonly number[]): Uint8Array | undefined {
  const file = appIconFile(root);
  if (file === null) return undefined;
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) {
    throw new Error(`Cannot read the app icon ${file}. Choose a PNG or JPEG in Game Settings.`);
  }
  return favicon(image, sizes);
}
