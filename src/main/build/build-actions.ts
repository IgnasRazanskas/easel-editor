// What the Build Game dialog asks of the main process, apart from running the build itself.
import { isAbsolute, relative, sep } from 'node:path';
import {
  isVersion,
  type BuildOptions,
  type BuildState,
  type BuildStepAnswer,
  type BuildStepChoice,
} from '../../shared/build';
import { hasServer } from '../projects/add-server';
import { STARTER_SCENE } from '../projects/create-project';
import { toPackageName } from '../projects/project-info';
import type { ProjectSettings } from '../projects/settings';
import type { ProjectInfo } from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import { listScenes } from './build-game';
import { readBuilds } from './build-history';

export interface BuildProject {
  readonly project: ProjectInfo;
  readonly settings: ProjectSettings;
}

/** What the dialog starts with: the scenes there are, and the choices of the last build. */
export async function readBuildState({ project, settings }: BuildProject): Promise<BuildState> {
  const scenes = await listScenes(project.path);
  const saved = settings.readBuild();
  const included = scenes.filter((scene) => !saved.excludedScenes.includes(scene));
  const builds = await readBuilds(project.path);
  const preferred = [saved.startScene, settings.readShared().startScene, STARTER_SCENE];
  return {
    lastVersion: saved.version ?? builds[0]?.version ?? null,
    builds,
    scenes,
    excludedScenes: saved.excludedScenes,
    startScene:
      preferred.find((scene) => scene !== undefined && included.includes(scene)) ??
      included[0] ??
      null,
    format: saved.format,
    minify: saved.minify ?? true,
    server: hasServer(project.path)
      ? { isIncluded: saved.server ?? true, systems: systemNames(process.platform) }
      : null,
    destinations: {
      folder: 'dist',
      zip: `build/${toPackageName(project.name)}.zip`,
      server: 'build/server',
    },
    steps: saved.steps ?? {},
  };
}

function systemNames(platform: NodeJS.Platform): string[] {
  return platform === 'darwin' ? ['macOS', 'Linux', 'Windows'] : ['Windows', 'Linux'];
}

/** Saves the choices of a build for the next one, for everyone on the project. */
export async function rememberBuild(
  { project, settings }: BuildProject,
  options: BuildOptions,
): Promise<void> {
  const scenes = await listScenes(project.path);
  const steps = options.steps.map(({ key, isOn, options }) => [key, { isOn, options }] as const);
  settings.setBuild({
    // Those of packages that are not there now keep theirs.
    ...(steps.length > 0
      ? { steps: { ...settings.readBuild().steps, ...Object.fromEntries(steps) } }
      : {}),
    excludedScenes: scenes.filter((scene) => !options.scenes.includes(scene)),
    ...(options.startScene === null ? {} : { startScene: options.startScene }),
    format: options.format,
    ...(hasServer(project.path) ? { server: options.server !== null } : {}),
    minify: options.minify,
  });
}

/** A path as the dialog shows it: relative to the project if it is inside of it. */
export function shownPath(root: string, path: string): string {
  const inside = relative(root, path);
  const isOutside =
    inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside);
  return isOutside ? path : inside.split(sep).join('/');
}

/** True if a message from the renderer says what to build. */
export function isBuildOptions(value: unknown): value is BuildOptions {
  if (!isRecord(value)) return false;
  const { version, overwrite, scenes, startScene, format, destination, server, minify } = value;
  const { steps } = value;
  const isPath = (path: unknown): boolean => typeof path === 'string' && path.trim() !== '';
  return (
    typeof version === 'string' &&
    isVersion(version) &&
    typeof overwrite === 'boolean' &&
    Array.isArray(scenes) &&
    scenes.every((scene) => typeof scene === 'string') &&
    (startScene === null || typeof startScene === 'string') &&
    (format === 'folder' || format === 'zip') &&
    isPath(destination) &&
    typeof minify === 'boolean' &&
    (server === null || (isRecord(server) && isPath(server['destination']))) &&
    Array.isArray(steps) &&
    steps.every(isStepChoice)
  );
}

/** The key becomes the path of a folder, so it cannot be anything. */
const STEP_KEY = /^[a-z0-9][\w.-]*\/[\w-]+$/i;

function isStepChoice(value: unknown): value is BuildStepChoice {
  const { key, title, isOn, options, destination } = asRecord(value);
  return (
    typeof key === 'string' &&
    STEP_KEY.test(key) &&
    typeof title === 'string' &&
    typeof isOn === 'boolean' &&
    isRecord(options) &&
    Object.values(options).every((v) => ['string', 'number', 'boolean'].includes(typeof v)) &&
    (destination === null || (typeof destination === 'string' && destination.trim() !== ''))
  );
}

/** True for how a window says that a step went. */
export function isStepAnswer(value: unknown): value is BuildStepAnswer {
  const { error, needed, warnings, details } = asRecord(value);
  const isTexts = (list: unknown): boolean =>
    Array.isArray(list) && list.every((text) => typeof text === 'string');
  const isDone = isTexts(needed) && isTexts(warnings) && typeof details === 'string';
  return typeof error === 'string' || isDone;
}
