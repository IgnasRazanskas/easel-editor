import type { BuildDestinations } from '../../../shared/build';
import {
  DEFAULT_NEW_CHAT_OPTIONS,
  readNewChatOptions,
  type NewChatOptions,
} from '../../../shared/claude';
import {
  movedPath,
  toAssetPath,
  toProjectPath,
  type FileMove,
  type ProjectInfo,
} from '../../../shared/project';
import type { PlayInstances } from '../../../shared/ipc';
import { TRANSFORM_SPACES, type ToolMode, type TransformSpace } from '../core/editor';
import { Emitter } from '../core/events';
import { DEFAULT_SNAP, parseSnapSettings, type SnapSettings } from '../core/snapping';
import { parseUiSize, type UiSize } from '../core/ui-size';
import { valuesEqual } from '../core/values';
import { clampSidebarWidth, DEFAULT_SIDEBAR, type SidebarView } from './scene-sidebar';
import { clampSpeed, parseOrbit, type OrbitState } from '../viewport/camera-math';
import { DEFAULT_VIEW_OPTIONS, type DrawMode, type ViewOptions } from '../viewport/view-options';
import {
  clampFolderWidth,
  DEFAULT_PANEL_VIEW,
  ZOOM_LEVELS,
  type ProjectPanelView,
} from './project-panel';

/** How one scene was left. */
export interface SceneView {
  /** Null if it was not shown yet. */
  camera: OrbitState | null;
  /** Ids of the objects whose children are hidden in the Hierarchy. */
  collapsed: string[];
  /** Ids of the objects that were hidden with their eye in the Hierarchy. */
  hidden: string[];
}

/**
 * How the user left the editor, which is remembered for each project. Nothing in here is of use to
 * others who work on the project, or to the game. (Settings that are: `main/projects/settings.ts`.)
 */
export interface UserSettings {
  tool: ToolMode;
  space: TransformSpace;
  snap: SnapSettings;
  sceneView: ViewOptions;
  projectPanel: ProjectPanelView;
  /** How fast the scene view camera flies, as a multiple of the normal rate. */
  cameraSpeed: number;
  /** Whether the scene view camera is orthographic (Iso) rather than in perspective. */
  orthographic: boolean;
  /** Whether the scene view shows only the UI that covers the window. */
  uiView: boolean;
  /** The window it shows that for. Null for the Resolution of each Screen. */
  uiSize: UiSize | null;
  /** How many games each Play window starts. */
  playInstances: PlayInstances;
  /** Whether open Play windows wait while the scene is edited. */
  pausePlayWhileEditing: boolean;
  /** By the file of the scene, see {@link UserSettingsStore.sceneKey}. */
  scenes: Record<string, SceneView>;
  /** Where Build Game puts its builds, relative to the project or absolute. Empty by default. */
  buildDestinations: BuildDestinations;
  /** The same for steps of packages, by their keys. Only those that are not the default. */
  buildStepDestinations: Record<string, string>;
  /** The sidebar of the Scene view, with the sections of packages. */
  sceneSidebar: SidebarView;
  /** What new chats in the AI Code panel begin with. */
  newChat: NewChatOptions;
  /** What is written in the AI Code panel and was not sent yet. */
  chatDraft: string;
  /** What packages that extend the editor remember, by the name of the package and their keys. */
  packages: Record<string, Record<string, unknown>>;
}

export const DEFAULT_USER_SETTINGS: Readonly<UserSettings> = {
  tool: 'translate',
  space: 'world',
  snap: DEFAULT_SNAP,
  sceneView: DEFAULT_VIEW_OPTIONS,
  projectPanel: DEFAULT_PANEL_VIEW,
  cameraSpeed: 1,
  orthographic: false,
  uiView: false,
  uiSize: null,
  playInstances: 1,
  pausePlayWhileEditing: true,
  scenes: {},
  buildDestinations: { folder: '', zip: '', windows: '' },
  buildStepDestinations: {},
  sceneSidebar: DEFAULT_SIDEBAR,
  newChat: DEFAULT_NEW_CHAT_OPTIONS,
  chatDraft: '',
  packages: {},
};

const TOOLS: readonly ToolMode[] = ['translate', 'rotate', 'scale'];
const DRAW_MODES: readonly DrawMode[] = ['wireframe', 'solid', 'material', 'rendered'];

/**
 * Older files have `"shaded"`, which was lit materials, with shadows if `shadows` was on. Older
 * files without `shadows` had them off.
 */
function parseDrawMode(value: unknown, shadows: boolean, fallback: DrawMode): DrawMode {
  if (value === 'shaded') return shadows ? 'rendered' : 'material';
  return oneOf(DRAW_MODES, value, fallback);
}

/** Holds the settings of the user for the open project, and saves them when they change. */
export class UserSettingsStore {
  /** Emitted once, when the project is opened. */
  readonly events = new Emitter<{ loaded: UserSettings }>();
  private settings = DEFAULT_USER_SETTINGS;
  private project: ProjectInfo | null = null;

  constructor(private readonly save: (settings: UserSettings) => void) {}

  get current(): Readonly<UserSettings> {
    return this.settings;
  }

  /** @param saved What was saved for this project, or anything else if nothing was. */
  load(project: ProjectInfo, saved: unknown): void {
    this.project = project;
    this.settings = parseUserSettings(saved);
    this.events.emit('loaded', this.settings);
  }

  /** Changes some settings. Does nothing before the project is loaded, when there are none yet. */
  update(changes: Partial<UserSettings>): void {
    const next = { ...this.settings, ...changes };
    if (!this.project || valuesEqual(next, this.settings)) return;
    this.settings = next;
    this.save(next);
  }

  /** What {@link UserSettings.scenes} calls a scene: its path in the project, or `''` if unsaved. */
  sceneKey(path: string | null): string {
    if (path === null) return '';
    const file = path.replaceAll('\\', '/');
    const folder = `${this.project?.path.replaceAll('\\', '/').replace(/\/$/, '')}/`;
    // Windows paths ignore case, and those from a dialog can start with `F:` or `f:`.
    const isInside = file.toLowerCase().startsWith(folder.toLowerCase());
    return isInside ? file.slice(folder.length) : file;
  }

  /** Keeps the views of scenes that were moved. Paths of moves are like those of assets. */
  followMoves(moves: readonly FileMove[]): void {
    const follow = (key: string): string => {
      const path = toAssetPath(key);
      return path === null ? key : toProjectPath(movedPath(path, moves));
    };
    const scenes = Object.entries(this.settings.scenes);
    this.update({
      scenes: Object.fromEntries(scenes.map(([key, view]) => [follow(key), view] as const)),
    });
  }
}

/** Reads settings from a file. What is missing or not valid gets its default. */
export function parseUserSettings(value: unknown): UserSettings {
  const {
    tool,
    space,
    snap,
    sceneView,
    projectPanel,
    cameraSpeed,
    orthographic,
    uiView,
    uiSize,
    playInstances,
    pausePlayWhileEditing,
    scenes,
    buildDestinations,
    buildStepDestinations,
    sceneSidebar,
    newChat,
    chatDraft,
    packages,
  } = asRecord(value);
  const { folder, zip, windows } = asRecord(buildDestinations);
  const sidebar = asRecord(sceneSidebar);
  const {
    drawMode,
    shadows,
    postProcessing,
    grid,
    gizmos,
    transformGizmos,
    parentDots,
    parentDotOpacity,
    objectIcons,
    cameraIcons,
    lightIcons,
    particleIcons,
    soundIcons,
    audioListenerIcons,
    cameraFrustums,
    colliders,
    childColliderOpacity,
    particleShapes,
    viewGizmo,
  } = asRecord(sceneView);
  const { zoom, openFolder, collapsed, folderWidth } = asRecord(projectPanel);
  const defaults = DEFAULT_USER_SETTINGS;
  const shadowsOn = booleanOr(shadows, defaults.sceneView.shadows);
  return {
    tool: oneOf(TOOLS, tool, defaults.tool),
    space: oneOf(TRANSFORM_SPACES, space, defaults.space),
    snap: parseSnapSettings(snap),
    sceneView: {
      drawMode: parseDrawMode(drawMode, shadows === true, defaults.sceneView.drawMode),
      shadows: shadowsOn,
      postProcessing: booleanOr(postProcessing, defaults.sceneView.postProcessing),
      grid: booleanOr(grid, defaults.sceneView.grid),
      gizmos: booleanOr(gizmos, defaults.sceneView.gizmos),
      transformGizmos: booleanOr(transformGizmos, defaults.sceneView.transformGizmos),
      parentDots: booleanOr(parentDots, defaults.sceneView.parentDots),
      parentDotOpacity: opacityOr(parentDotOpacity, defaults.sceneView.parentDotOpacity),
      objectIcons: booleanOr(objectIcons, defaults.sceneView.objectIcons),
      cameraIcons: booleanOr(cameraIcons, defaults.sceneView.cameraIcons),
      lightIcons: booleanOr(lightIcons, defaults.sceneView.lightIcons),
      particleIcons: booleanOr(particleIcons, defaults.sceneView.particleIcons),
      soundIcons: booleanOr(soundIcons, defaults.sceneView.soundIcons),
      audioListenerIcons: booleanOr(audioListenerIcons, defaults.sceneView.audioListenerIcons),
      cameraFrustums: booleanOr(cameraFrustums, defaults.sceneView.cameraFrustums),
      colliders: booleanOr(colliders, defaults.sceneView.colliders),
      childColliderOpacity: opacityOr(
        childColliderOpacity,
        defaults.sceneView.childColliderOpacity,
      ),
      particleShapes: booleanOr(particleShapes, defaults.sceneView.particleShapes),
      viewGizmo: booleanOr(viewGizmo, defaults.sceneView.viewGizmo),
    },
    projectPanel: {
      zoom: oneOf(ZOOM_LEVELS, zoom, defaults.projectPanel.zoom),
      openFolder: typeof openFolder === 'string' ? openFolder : defaults.projectPanel.openFolder,
      collapsed: strings(collapsed),
      folderWidth:
        typeof folderWidth === 'number' && Number.isFinite(folderWidth)
          ? clampFolderWidth(folderWidth)
          : defaults.projectPanel.folderWidth,
    },
    cameraSpeed:
      typeof cameraSpeed === 'number' && Number.isFinite(cameraSpeed)
        ? clampSpeed(cameraSpeed)
        : defaults.cameraSpeed,
    orthographic: booleanOr(orthographic, defaults.orthographic),
    uiView: booleanOr(uiView, defaults.uiView),
    uiSize: parseUiSize(uiSize),
    playInstances: oneOf([1, 2] as const, playInstances, defaults.playInstances),
    pausePlayWhileEditing: booleanOr(pausePlayWhileEditing, defaults.pausePlayWhileEditing),
    scenes: Object.fromEntries(
      Object.entries(asRecord(scenes)).map(([key, view]) => {
        const { camera, collapsed, hidden } = asRecord(view);
        const parsed: SceneView = {
          camera: parseOrbit(camera),
          collapsed: strings(collapsed),
          hidden: strings(hidden),
        };
        return [key, parsed];
      }),
    ),
    buildDestinations: {
      folder: typeof folder === 'string' ? folder : defaults.buildDestinations.folder,
      zip: typeof zip === 'string' ? zip : defaults.buildDestinations.zip,
      windows: typeof windows === 'string' ? windows : defaults.buildDestinations.windows,
    },
    buildStepDestinations: Object.fromEntries(
      Object.entries(asRecord(buildStepDestinations)).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
    sceneSidebar: {
      open: booleanOr(sidebar.open, defaults.sceneSidebar.open),
      tab: typeof sidebar.tab === 'string' ? sidebar.tab : defaults.sceneSidebar.tab,
      width:
        typeof sidebar.width === 'number' && Number.isFinite(sidebar.width)
          ? clampSidebarWidth(sidebar.width)
          : defaults.sceneSidebar.width,
      sections: Object.fromEntries(
        Object.entries(asRecord(sidebar.sections)).filter(
          (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
        ),
      ),
    },
    newChat: readNewChatOptions(newChat),
    chatDraft: typeof chatDraft === 'string' ? chatDraft : defaults.chatDraft,
    // Only the packages know what they are.
    packages: Object.fromEntries(
      Object.entries(asRecord(packages)).map(([name, values]) => [name, asRecord(values)]),
    ),
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function oneOf<T>(values: readonly T[], value: unknown, fallback: T): T {
  return values.find((v) => v === value) ?? fallback;
}

/** A number kept between 0 and 1, or the fallback for anything else. */
function opacityOr(value: unknown, fallback: number): number {
  return typeof value === 'number' ? Math.min(1, Math.max(0, value)) : fallback;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}
