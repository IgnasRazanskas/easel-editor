import * as playcanvas from 'playcanvas';
import { EDITOR_MODULES } from '../../../shared/editor-modules';
import type { EaselBridge } from '../../../shared/ipc';
import { isMenuOpen } from '../ui/context-menu';
import { isTyping } from '../ui/dom';
import type { Layout } from '../ui/layout';
import { SceneSidebar } from '../ui/scene-sidebar';
import { SceneTools } from '../ui/scene-tools';
import type { UserSettingsStore } from '../ui/user-settings';
import type { Viewport } from '../viewport/viewport';
import { PackageAi } from './ai';
import { PackageBuild } from './build';
import { PackageCommands } from './commands';
import { PackageConsoles } from './consoles';
import { createEasel, type EditorParts } from './create-easel';
import { ExtensionHost, type ExtensionHostOptions, type PackageProblem } from './extension-host';
import { LinkedPackages } from './linked-packages';
import { PackagePlay } from './play';
import { PlayNews } from './play-news';
import { ProgramUpdates } from './programs';
import './extensions.css';

export interface Extensions {
  readonly host: ExtensionHost;
  readonly commands: PackageCommands;
  /** What they do when the user presses Play. */
  play: PackagePlay;
  /** What they add to Build Game. */
  readonly build: PackageBuild;
  /** The tools that they give the AI. */
  readonly ai: PackageAi;
  /** Runs a command from a menu of the window. */
  runCommand(id: string): void;
  /** @returns Whether the keys are for packages, or for the sidebar with their sections. */
  handleShortcut(e: KeyboardEvent): boolean;
}

export interface ExtensionsOptions
  extends
    Pick<EditorParts, 'editor' | 'toolbar' | 'inspector' | 'writeAsset' | 'openCode' | 'notify'>,
    Pick<ExtensionHostOptions, 'showProblems'> {
  layout: Layout;
  viewport: Viewport | null;
  /** The Scene view of a running game, while it is in front of that one. */
  gameView: () => Pick<Viewport, 'isNavigating'> | null;
  settings: UserSettingsStore;
  bridge:
    | Pick<
        EaselBridge,
        | 'packages'
        | 'programs'
        | 'projectFiles'
        | 'packagePlay'
        | 'buildSteps'
        | 'setPackageCommands'
        | 'setPackageTools'
      >
    | undefined;
}

/** Makes room for what packages add to the editor. They start with the {@link ExtensionHost}. */
export function startExtensions(options: ExtensionsOptions): Extensions {
  const { editor, layout, viewport, settings, bridge, notify, showProblems } = options;
  // The classes of the engine have to be the same ones that the Scene view uses.
  Object.assign(globalThis, { [EDITOR_MODULES.global]: { playcanvas } });

  const sidebar = new SceneSidebar(layout.sceneView, editor, (sceneSidebar) =>
    settings.update({ sceneSidebar }),
  );
  settings.events.on('loaded', ({ sceneSidebar }) => sidebar.restore(sceneSidebar));
  const tools = new SceneTools(layout.sceneView, editor, (tool) => {
    if (viewport) viewport.packages.tool = tool;
  });
  const commands = new PackageCommands((shown) => bridge?.setPackageCommands(shown));
  const packages = new LinkedPackages();
  const programs = new ProgramUpdates(bridge?.programs);
  let problems: PackageProblem[] = [];
  const showAllProblems = (): void => showProblems([...problems, ...consoles.problems]);
  const playNews = new PlayNews(
    () => {
      const { inPlay } = consoles;
      const wrong = inPlay.filter(({ problem }) => problem !== null);
      const problems = wrong.map(({ title, problem }) => `${title}: ${problem}`);
      return {
        waiting: play.waiting,
        problems: [...play.failures, ...problems],
        consoles: inPlay,
      };
    },
    (state) => bridge?.packagePlay.show(state),
  );
  // At once, as the window that has to wait opens right after.
  const play: PackagePlay = new PackagePlay(() => playNews.flush());
  bridge?.packagePlay.onSkip(() => play.skip());
  bridge?.packagePlay.onWindows((count) => play.setWindows(count));
  // The windows stay open when the editor is loaded again.
  bridge?.packagePlay
    .countWindows()
    .then((count) => play.setWindows(count))
    .catch(console.error);
  const consoles: PackageConsoles = new PackageConsoles(showAllProblems, playNews.changed);
  const build = new PackageBuild(bridge?.buildSteps);
  const ai = new PackageAi((tools) => bridge?.setPackageTools(tools));
  const runCommand = (id: string): void => {
    if (!commands.run(id)) notify('This command cannot be used now.');
  };
  const parts: EditorParts = {
    ...options,
    ...{ sidebar, tools, commands, runCommand, packages, programs, consoles, play, build, ai },
    projectFiles: bridge?.projectFiles,
  };

  const host = new ExtensionHost({
    createEasel: (about, scope) => createEasel(about, scope, parts),
    packages,
    load: (url) => import(/* @vite-ignore */ url),
    ask: async (name) => bridge?.packages.change({ action: 'ask-editor', name }),
    showProblems: (next) => {
      problems = next;
      showAllProblems();
    },
    notify,
  });

  return {
    host,
    commands,
    play,
    build,
    ai,
    runCommand,
    handleShortcut: (e) => {
      const gameView = options.gameView();
      const isNavigating = (gameView ?? viewport)?.isNavigating;
      if (e.defaultPrevented || isTyping(e.target) || isNavigating) return false;
      if (document.querySelector('dialog[open]') || isMenuOpen()) return false;
      // The tools and the sidebar are for the Scene view of the open scene, which is behind the game.
      if (gameView) return commands.handleShortcut(e);
      const isPlain = !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
      if (e.code === 'KeyN' && isPlain) return e.repeat || sidebar.toggle();
      return tools.handleShortcut(e) || commands.handleShortcut(e);
    },
  };
}
