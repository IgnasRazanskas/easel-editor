import type { PackageAction } from '../../shared/packages';
import { isPackageAsset } from '../../shared/project';
import { Editor } from './core/editor';
import type { GameObject } from './core/game-object';
import { ActionFinder } from './ui/action-finder';
import './ui/action-finder.css';
import { AnimGraphEditor } from './ui/anim-graph-editor';
import { Autosave } from './ui/autosave';
import { BuildDialog } from './ui/build-dialog';
import './ui/build-dialog.css';
import { describeEditor, describeProject, labelEditor } from './ui/claude-context';
import { ClaudePanel } from './ui/claude-panel';
import './ui/claude-panel.css';
import { runClaudeTool } from './ui/claude-tools';
import { handleShortcut, runCommand, type CommandContext } from './ui/commands';
import { compactWhenNarrow } from './ui/compact-bar';
import { ConsoleLog, packageEntry, type ConsoleEntry } from './ui/console-log';
import { ConsolePanel, StatusLine } from './ui/console-panel';
import './ui/console-panel.css';
import { closeContextMenu } from './ui/context-menu';
import { DocumentController } from './ui/document-controller';
import { hideDragImages, ignoreStrayFiles } from './ui/drag-types';
import { editorActions } from './ui/editor-actions';
import type { EditorLoading } from './ui/editor-loading';
import type { PanelId } from './ui/dock-tree';
import { EditorPlay } from './ui/editor-play';
import { editorPlayButtons } from './ui/editor-play-buttons';
import { FocusTracker, type FocusArea } from './ui/focus-area';
import { HierarchyPanel } from './ui/hierarchy-panel';
import { startExtensions } from './extensions/start-extensions';
import { openSceneSettings } from './ui/scene-settings';
import { GamePanel } from './ui/game-panel';
import './ui/game-panel.css';
import { openGameSettings } from './ui/game-settings';
import './ui/game-settings.css';
import './ui/delete-question.css';
import { InspectorSections } from './extensions/inspector-sections';
import { InspectorPanel } from './ui/inspector-panel';
import { createLayout } from './ui/layout';
import { LivePanels } from './ui/live-panels';
import { openNewProject } from './ui/new-project';
import { showNotification } from './ui/notifications';
import { PhoneTest } from './ui/phone-test';
import './ui/phone-test.css';
import { PlayController, sceneToPlay } from './ui/play-controller';
import { closePopoversOnPress } from './ui/popovers';
import { showObjectRadialMenu } from './ui/object-actions';
import { acceptPackageLinks } from './ui/package-drop';
import { PackageManager } from './ui/package-manager';
import './ui/package-manager.css';
import './ui/asset-picker.css';
import { PrefabModeBar } from './ui/prefab-mode';
import { ProjectController } from './ui/project-controller';
import { keepProjectPicture } from './ui/project-picture';
import { ProjectPanel } from './ui/project-panel';
import { rememberView } from './ui/remember-view';
import { watchSceneProblems } from './ui/scene-problems';
import { SceneViewOptions } from './ui/scene-view-options';
import { Toolbar } from './ui/toolbar';
import { transformTools } from './ui/transform-tools';
import { UserSettingsStore } from './ui/user-settings';
import { VersionControlPanel } from './ui/version-control';
import './ui/version-control.css';
import { UiSizeControl } from './ui/ui-size-control';
import { UiViewButton } from './ui/ui-view-button';
import { Viewport } from './viewport/viewport';

/** What can give a package other files. */
const REPLACES_FILES: readonly PackageAction[] = ['add', 'use', 'remove', 'locate', 'use-folder'];

/** Where commands act on the objects of the game that runs in the editor. */
const GAME_AREAS: readonly FocusArea[] = ['scene', 'hierarchy', 'inspector', 'project', 'game'];

/** A scene with more to load than fits in this time, in milliseconds, is shown without the rest. */
const MAX_SCENE_WAIT = 10_000;

/**
 * Shows the editor in the window and loads the project it was opened for.
 * @param loading Covers the window. It is closed once the scene can be seen.
 */
export function startEditor(root: HTMLElement, loading: EditorLoading): void {
  const editor = new Editor();
  const layout = createLayout(root);
  const bridge = window.easel;
  const notify = (message: string): void => showNotification(message);
  // Before it asks about unsaved changes.
  const stopGame = (): void => editorPlay.stop();
  const documents = new DocumentController(editor, bridge, notify, stopGame);
  const settings = new UserSettingsStore((changed) => bridge?.saveUserSettings(changed));
  const packages =
    bridge &&
    new PackageManager(bridge.packages, async (action) => {
      const { path = '' } = editor.prefabs.focused() ?? {};
      // Changing one package can change others. A copy has the same prefabs as its version.
      if (REPLACES_FILES.includes(action) && isPackageAsset(path)) {
        throw new Error('Leave prefab mode before changing packages.');
      }
      await controller?.settled();
    });
  const log = new ConsoleLog();
  const controller =
    bridge &&
    new ProjectController(
      editor,
      documents,
      bridge,
      notify,
      settings,
      (links) => {
        packages?.update(links);
        extensions.host.update(links);
      },
      (problems) => log.setProject(problems),
    );
  const openEntry = ({ target }: ConsoleEntry): void => {
    if (!target) return;
    if ('path' in target) return void controller?.openInCodeEditor(target.path, target);
    if (panels.isLive) {
      if (!panels.editor.scene.findById(target.id)) {
        return notify('This object is not in the running game.');
      }
      panels.selectSame([target]);
    } else {
      if (target.scene !== editor.scene) {
        if (target.scene) notify('Leave prefab mode to go to this object.');
        return;
      }
      editor.select(target);
    }
    layout.show('inspector');
    panels.editor.frameSelected();
  };
  const consolePanel = new ConsolePanel(log, openEntry, () => layout.isActive('console'));
  layout.consoleView.replaceChildren(consolePanel.element);
  layout.onShow('console', () => queueMicrotask(() => consolePanel.refresh()));
  const statusLine = new StatusLine(log, (entry) => {
    layout.show('console');
    if (entry) consolePanel.reveal(entry);
  });
  layout.statusBar.replaceChildren(statusLine.element);
  watchSceneProblems(editor, (entries) => log.setScene(entries));
  if (bridge) {
    bridge.problems.onCodeChecked((state) => log.setCode(state));
    bridge.problems.onGameMessages((messages) => log.addGame(messages));
    void bridge.problems.read().then((state) => log.setCode(state));
  }
  let viewport: Viewport | null = null;
  const hierarchy = new HierarchyPanel(
    editor,
    documents,
    () => viewport,
    () => extensions.commands.objectEntries(),
    (parent) => extensions.commands.createEntries(parent),
  );
  hierarchy.events.on('reveal-requested', () => layout.show('hierarchy'));
  const project = new ProjectPanel(editor, controller, documents);
  if (packages) project.toolbar.append(packages.button);
  const play = (): void => void game.play(toolbar.playInstances);
  const settled = (): Promise<void> => controller?.settled() ?? Promise.resolve();
  const readScene = async (): Promise<{ scene: string; path: string | null }> => {
    const scene = editor.serialize();
    const { path } = editor.document;
    await settled();
    return { scene, path };
  };
  const gamePanel = new GamePanel(layout.gameView, () => bridge?.editorPlay.restart());
  layout.gameView.replaceChildren(gamePanel.note);
  root.append(gamePanel.frame);
  const editorPlay = new EditorPlay({
    bridge: bridge?.editorPlay,
    panel: gamePanel,
    readScene: () => sceneToPlay(editor, notify, settled),
    open: (start) => extensions.play.open(start),
    showPanel: () => {
      // The messages of the game before are about something that may be solved by now.
      log.clearGame();
      const { area } = focus;
      const goBack = layout.showForNow('game');
      return () => {
        goBack();
        if (area && focus.area === 'game') focus.moveTo(area);
      };
    },
    notify,
  });
  const isPlayingInEditor = (): boolean => editorPlay.state !== 'stopped';
  editorPlay.events.on('changed', () => {
    root.classList.toggle('is-playing', isPlayingInEditor());
    if (!isPlayingInEditor()) panels.stop();
  });
  bridge?.editorPlay.onLive((message) => {
    if (isPlayingInEditor()) panels.receive(message);
  });
  layout.onClose('game', stopGame);
  // For what opens a scene without asking, such as an older version of the project.
  editor.events.on('scene-replaced', stopGame);
  const toolbar = new Toolbar(
    play,
    (playInstances) => settings.update({ playInstances }),
    [new PhoneTest(bridge, readScene, notify).element],
    (pausePlayWhileEditing) => {
      game.pauseWhileEditing = pausePlayWhileEditing;
      settings.update({ pausePlayWhileEditing });
    },
    editorPlayButtons(editorPlay),
  );
  settings.events.on('loaded', ({ playInstances, pausePlayWhileEditing }) => {
    toolbar.playInstances = playInstances;
    toolbar.pauseWhileEditing = game.pauseWhileEditing = pausePlayWhileEditing;
  });
  const showSceneSettings = (): void => {
    if (!bridge) return;
    openSceneSettings(editor, async (settings) => {
      if (!viewport) throw new Error('Baking needs a working Scene view.');
      const file = await viewport.bake(settings);
      const path = 'lightmaps/' + crypto.randomUUID() + '.lightmap.json';
      await bridge.writeProjectFile({
        path: 'public/' + path,
        contents: JSON.stringify(file) + '\n',
      });
      return path;
    });
  };
  const builds =
    bridge &&
    new BuildDialog(
      bridge.build,
      {
        isDirty: () => documents.hasUnsaved,
        save: () => documents.save(),
        settled,
        destinations: () => settings.current.buildDestinations,
        steps: () => extensions.build.steps,
        stepDestinations: () => settings.current.buildStepDestinations,
        remember: (buildDestinations, buildStepDestinations) =>
          settings.update({ buildDestinations, buildStepDestinations }),
      },
      notify,
    );
  const showStarting = (isStarting: boolean): void => {
    // The messages of the game before are about something that may be solved by now.
    if (isStarting) log.clearGame();
    toolbar.setStarting(isStarting);
  };
  const game = new PlayController(editor, bridge, notify, showStarting, settled, (openWindow) =>
    extensions.play.open(openWindow),
  );
  game.pauseWhileEditing = toolbar.pauseWhileEditing;
  const inspectorSections = new InspectorSections();
  const inspector = new InspectorPanel(editor, project, controller, inspectorSections, packages);
  layout.mount({
    toolbar: toolbar.element,
    hierarchy: hierarchy.element,
    inspector: inspector.element,
    project: project.element,
  });
  const showsObjects = (id: PanelId): boolean =>
    layout.isActive(id) && (layout.fullscreen ?? id) === id;
  /** The same for the Scene view of the open scene and the one of a game. */
  const viewListeners = {
    onAltSuppressionChange: (suppressed: boolean) => bridge?.setAltMenuSuppressed(suppressed),
    onMenu: (x: number, y: number) => panels.hierarchy.showMenu(x, y),
    onPick: (objects: readonly GameObject[]) => panels.hierarchy.expandTo(objects),
  };
  /** Settings that every Scene view gets, also one that is made later. */
  let setUpView: (view: Viewport) => void = () => undefined;
  let lockViewOptions: (isLocked: boolean) => void = () => undefined;
  const panels = new LivePanels({
    editor,
    hierarchy,
    inspector,
    project,
    files: controller,
    packageManager: packages,
    ask: (session, request) => bridge?.editorPlay.ask(session, request),
    isShown: () =>
      !document.hidden && (['hierarchy', 'inspector', 'scene'] as const).some(showsObjects),
    revealHierarchy: () => layout.show('hierarchy'),
    sceneView: layout.sceneView,
    view: () => viewport,
    createView: (container, live, picture) => {
      const view = new Viewport(container, live, { ...viewListeners, picture });
      setUpView(view);
      return view;
    },
    look: (session, request) => bridge?.editorPlay.look(session, request),
    showPicture: (area) => {
      gamePanel.showScene(area);
      lockViewOptions(area !== null);
    },
  });
  for (const id of ['hierarchy', 'inspector', 'scene'] as const)
    layout.onShow(id, () => panels.refresh());
  window.addEventListener('focus', () => panels.refresh());
  editor.library.prefabs.events.on('reveal-requested', () => layout.show('project'));
  const focus = new FocusTracker();
  /** File shortcuts also work while the Inspector shows the Project selection. */
  const focusArea = (): FocusArea | null =>
    focus.area === 'inspector' && panels.editor.inspected === 'project' ? 'project' : focus.area;
  /** While a game plays, the panels of packages still are about the open scene. */
  const actsOnGame = (): boolean =>
    panels.isLive && (focus.area === null || GAME_AREAS.includes(focus.area));

  try {
    const view = new Viewport(layout.sceneView, editor, {
      ...viewListeners,
      gameView: layout.gameView,
    });
    viewport = view;
    const readControls = async (views: readonly Viewport[]): Promise<void> => {
      const controls = await bridge?.readSceneViewControls();
      if (!controls) return;
      for (const each of views) {
        each.lookSensitivity = controls.lookSensitivity;
        each.drawsLessInBackground = controls.drawLessInBackground;
      }
    };
    // They change in the Settings window or in its file, so again when the editor is back.
    const views = (): Viewport[] => [...new Set([view, panels.view ?? view])];
    window.addEventListener('focus', () => void readControls(views()));
    void readControls([view]);
    const viewOptions = new SceneViewOptions((options) => {
      for (const each of views()) each.setViewOptions(options);
      settings.update({ sceneView: options });
    });
    setUpView = (added) => {
      added.setViewOptions(settings.current.sceneView);
      void readControls([added]);
    };
    const uiSize = new UiSizeControl(editor);
    const uiView = new UiViewButton(editor, (isShown) => {
      viewOptions.showForUi(isShown);
      uiSize.show(isShown);
    });
    lockViewOptions = (isLocked) => {
      viewOptions.lock(isLocked);
      uiView.lock(isLocked);
    };
    settings.events.on('loaded', ({ sceneView }) => viewOptions.change(sceneView));
    layout.sceneToolbar.append(
      new PrefabModeBar(editor, documents).element,
      transformTools(editor),
      uiView.element,
      uiSize.element,
      viewOptions.element,
    );
    compactWhenNarrow(layout.sceneToolbar, layout.sceneToolbar.parentElement!);
  } catch (error) {
    console.error(error);
    layout.sceneView.append(`The scene view could not start: ${String(error)}`);
    layout.sceneView.classList.add('scene-view-error');
  }
  rememberView(settings, editor, viewport, hierarchy, project);
  const extensions = startExtensions({
    editor,
    layout,
    viewport,
    gameView: () => (panels.isLive ? panels.view : null),
    settings,
    bridge,
    toolbar,
    inspector: inspectorSections,
    writeAsset: (path, contents) => controller!.writeAsset(path, contents),
    openCode: (place) => void controller?.openInCodeEditor(place.path, place),
    showProblems: (problems) =>
      log.setPackages(problems.map(({ title, text }) => packageEntry(title, text))),
    notify,
  });

  // Where the radial menu opens.
  const pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    },
    { capture: true },
  );

  const toggleFullscreen = (game?: { x: number; y: number }): boolean => {
    const isToggled = layout.toggleFullscreen(game);
    // Delete and the like must not act on a panel that cannot be seen.
    if (layout.fullscreen) focus.moveTo(layout.fullscreen);
    return isToggled;
  };

  const ctx: CommandContext = {
    get editor() {
      return actsOnGame() ? panels.editor : editor;
    },
    sceneEditor: editor,
    documents,
    onSaved: () => {
      if (isPlayingInEditor()) notify('Changes made while playing are not saved.');
    },
    renameSelected: () => (actsOnGame() ? panels.hierarchy : hierarchy).renameSelected(),
    isNavigating: () => panels.view?.isNavigating ?? false,
    actionView: () => (actsOnGame() ? panels.view : viewport),
    openRadialMenu: () => showObjectRadialMenu(ctx.editor, ctx.actionView(), pointer.x, pointer.y),
    focusArea,
    selectAllAssets: () => project.selectAll(),
    copyAssets: () => project.copySelected(),
    pasteAssets: () => project.paste(),
    duplicateAssets: () => project.duplicateSelected(),
    deleteAssets: () => project.deleteSelected(),
    renameAsset: () => {
      layout.show('project');
      return project.renameSelected();
    },
    play,
    resetLayout: () => layout.reset(),
    toggleFullscreen: () => toggleFullscreen(),
    exitFullscreen: () => layout.fullscreen !== null && layout.toggleFullscreen(),
  };

  if (packages) acceptPackageLinks(window, (url) => packages.offer(url), notify);
  ignoreStrayFiles(window);
  hideDragImages(window);
  const graphEditor = new AnimGraphEditor(editor, layout, focus, (paths) =>
    documents.saveAssets(paths),
  );
  const finder = new ActionFinder();
  let isFinderOpening = false;
  const findAction = async (): Promise<void> => {
    if (finder.isOpen) return finder.close();
    // The same keys close it, also when they are pressed again before it is there.
    isFinderOpening = !isFinderOpening;
    if (!isFinderOpening) return;
    const actions = await editorActions({
      editor: panels.editor,
      layout,
      root,
      view: panels.view,
      bridge,
      toolbar: toolbar.element,
      hierarchy: panels.hierarchy,
      project,
      inspector: panels.inspector,
      renameSelected: () => ctx.renameSelected(),
    });
    if (!isFinderOpening) return;
    isFinderOpening = false;
    if (document.querySelector('dialog[open]')) return;
    closeContextMenu();
    const { area } = focus;
    // The focus goes back to where it was, which can be another panel than the one clicked last.
    finder.open(actions, () => area && focus.moveTo(area));
  };
  bridge?.onMenuCommand((command) => {
    const isDialogOpen = !!document.querySelector('.game-settings[open], .sprite-editor[open]');
    // Works while the project still opens, or cannot.
    if (command.kind === 'new-project') {
      if (!isDialogOpen) void openNewProject(bridge.projects);
      return;
    }
    if (loading.isOpen || isDialogOpen) return;
    if (command.kind === 'find-action') return void findAction();
    if (command.kind === 'packages') return packages?.open();
    if (command.kind === 'package-command') return extensions.runCommand(command.id);
    if (command.kind === 'play-in-editor') return editorPlay.toggle();
    if (command.kind === 'game-fill-window') {
      toggleFullscreen(command.pointer);
      // A game that another panel covers must not keep the keys.
      if (layout.fullscreen && layout.fullscreen !== 'game') gamePanel.returnKeys();
      return;
    }
    // It can open something to type in, also when the user chose it with the mouse during a game.
    gamePanel.returnKeys();
    if (command.kind === 'version-control') return layout.show('versionControl');
    if (command.kind === 'console') return layout.show('console');
    if (command.kind === 'claude') {
      layout.show('claude');
      return claude.focus();
    }
    if (command.kind === 'game-settings') return openGameSettings(editor, bridge);
    if (command.kind === 'scene-settings') {
      // A prefab has no scene settings of its own.
      if (editor.focus) return notify('Leave prefab mode to change the scene settings.');
      return showSceneSettings();
    }
    if (command.kind === 'build') {
      // A save in prefab mode leaves the scene as it is, so a build would miss its changes.
      if (editor.focus) return notify('Leave prefab mode to build the game.');
      return void builds?.open();
    }
    if (!graphEditor.runCommand(command)) runCommand(ctx, command);
  });
  const versions = new VersionControlPanel(bridge?.versions, {
    agent: () => claude.selectedAgent,
    isShown: () => layout.isActive('versionControl'),
    isDirty: () => documents.hasUnsaved,
    save: () => documents.save(),
    settled,
    replaceFiles: (action) => controller!.replaceFiles(action),
    openInCodeEditor: (path) => controller!.openInCodeEditor(path),
  });
  layout.versionControlView.replaceChildren(versions.element);
  const refreshVersions = (): void => void versions.refresh();
  layout.onShow('versionControl', refreshVersions);
  bridge?.onProjectChanged(refreshVersions);
  window.addEventListener('focus', refreshVersions);
  for (const event of [
    'document-changed',
    'prefab-mode-changed',
    'prefab-focus-changed',
  ] as const) {
    editor.events.on(event, () => versions.updateDirty());
  }
  editor.library.events.on('unsaved-changed', () => versions.updateDirty());
  refreshVersions();

  const claude = new ClaudePanel(bridge?.claude, {
    isShown: () => layout.isActive('claude'),
    label: () => labelEditor(editor),
    describe: async () => {
      // So that going back to before the message brings back what the user did until then.
      await documents.saveAll();
      await settled();
      return { editor: describeEditor(editor), project: describeProject(editor) };
    },
    openInCodeEditor: (path) => controller!.openInCodeEditor(path),
    replaceFiles: async (action) => {
      // The version of now is kept, with what is not saved yet.
      if (await documents.saveAll()) editor.leavePrefabMode();
      return controller!.replaceFiles(action);
    },
    notify,
    saveNewChat: (newChat) => settings.update({ newChat }),
    saveDraft: (chatDraft) => settings.update({ chatDraft }),
  });
  settings.events.on('loaded', ({ newChat, chatDraft }) => {
    claude.setNewChat(newChat);
    claude.setDraft(chatDraft);
  });
  layout.claudeView.replaceChildren(claude.element);
  const refreshClaude = (): void => void claude.refresh();
  layout.onShow('claude', refreshClaude);
  // It may have been installed in the meantime.
  window.addEventListener('focus', refreshClaude);
  for (const event of ['document-changed', 'prefab-mode-changed', 'selection-changed'] as const) {
    editor.events.on(event, () => claude.updateContext());
  }
  refreshClaude();
  if (controller) {
    bridge.claude.runTools((name, input) =>
      runClaudeTool(
        {
          editor,
          documents,
          files: controller,
          view: viewport,
          settled,
          play: () => game.play(1),
          packageTool: (name) => extensions.ai.find(name),
          offerPackage: (url) => packages?.offer(url),
        },
        name,
        input,
      ),
    );
  }
  const loaded = controller?.load().then((isOpen) => {
    if (isOpen && bridge) new Autosave(editor, bridge.recovery, notify).start();
  });
  void loaded?.catch(console.error).then(() => extensions.host.start());
  const showScene = async (): Promise<void> => {
    try {
      await loaded;
      loading.show('Loading the scene…');
      const timeout = new Promise((resolve) => setTimeout(resolve, MAX_SCENE_WAIT));
      await Promise.race([viewport?.settled(), timeout]);
    } finally {
      loading.close();
    }
    if (viewport && bridge) {
      keepProjectPicture(editor, viewport, (picture) => bridge.savePicture(picture));
    }
  };
  void showScene();
  closePopoversOnPress();
  window.addEventListener('keydown', (e) => {
    if (loading.isOpen) return;
    if (document.querySelector('.game-settings[open], .sprite-editor[open]')) return;
    if (graphEditor.handleShortcut(e)) return;
    const hierarchyHandled =
      focus.area === 'hierarchy' &&
      layout.isActive('hierarchy') &&
      panels.hierarchy.handleNavigation(e);
    if (hierarchyHandled || handleShortcut(ctx, e) || extensions.handleShortcut(e)) {
      e.preventDefault();
    }
  });
}
