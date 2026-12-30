import { screen } from 'electron';
import { relative, sep } from 'node:path';
import { SCENE_FILE_EXTENSION } from '../shared/ipc';
import {
  isInPackages,
  toAssetPath,
  type ProjectContents,
  type ProjectInfo,
} from '../shared/project';
import {
  DEFAULT_LOOK_SENSITIVITY,
  parseLookSensitivity,
  type ProjectSettingsState,
  type SettingsChange,
  type SettingsState,
} from '../shared/settings';
import { codeEditorCommand, findProgram } from './code-editor';
import {
  readCodeEditor,
  readMonitorId,
  readSceneViewControls,
  savePreferences,
} from './preferences';
import { STARTER_SCENE } from './projects/create-project';
import { resolveInside } from './projects/paths';
import type { ProjectSettings } from './projects/settings';

/** What the Settings window needs of the open project. */
export interface SettingsProject {
  readonly project: ProjectInfo;
  readonly settings: ProjectSettings;
  contents(): Promise<ProjectContents>;
}

/** What the Settings window shows: the preferences of the user, and those of the open project. */
export async function readSettings(
  preferencesFile: string,
  open: SettingsProject | null,
): Promise<SettingsState> {
  const value = readCodeEditor(preferencesFile);
  const command = codeEditorCommand({ codeEditor: value });
  const primary = screen.getPrimaryDisplay().id;
  return {
    codeEditor: { value, command, found: findProgram(command) },
    sceneView: readSceneViewControls(preferencesFile),
    monitorId: readMonitorId(preferencesFile),
    monitors: screen
      .getAllDisplays()
      .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
      .map(({ id, label, size, scaleFactor }) => ({
        id,
        label,
        width: Math.round(size.width * scaleFactor),
        height: Math.round(size.height * scaleFactor),
        primary: id === primary,
      })),
    project: open && (await readProjectSettings(open)),
  };
}

async function readProjectSettings(open: SettingsProject): Promise<ProjectSettingsState> {
  const { project, settings } = open;
  const { startScene } = settings.readShared();
  const { files } = await open.contents();
  const scenes = files
    .map((file) => file.path)
    .filter(
      (path) => path.endsWith(`.${SCENE_FILE_EXTENSION}`) && !isInPackages(toAssetPath(path) ?? ''),
    )
    .sort((a, b) => a.localeCompare(b));
  return {
    name: project.name,
    path: project.path,
    startScene: startScene ?? null,
    defaultStartScene: STARTER_SCENE,
    scenes,
  };
}

/**
 * Saves one change of the Settings window. Throws with a message for the user if it is not valid
 * or cannot be saved.
 */
export function applySettingsChange(
  preferencesFile: string,
  open: SettingsProject | null,
  change: SettingsChange,
): void {
  switch (change.kind) {
    case 'monitor':
      savePreferences(preferencesFile, { monitorId: change.value ?? undefined });
      return;
    case 'code-editor': {
      const value = change.value.trim();
      // Empty text is the default, which needs nothing in the file.
      savePreferences(preferencesFile, { codeEditor: value === '' ? undefined : value });
      return;
    }
    case 'look-sensitivity': {
      const value = parseLookSensitivity(change.value);
      savePreferences(preferencesFile, {
        lookSensitivity: value === DEFAULT_LOOK_SENSITIVITY ? undefined : value,
      });
      return;
    }
    case 'draw-less-in-background':
      // On is the default, which needs nothing in the file.
      savePreferences(preferencesFile, { drawLessInBackground: change.value ? undefined : false });
      return;
    case 'start-scene': {
      if (!open) throw new Error('No project is open.');
      if (change.path === null) {
        open.settings.setStartScene(null);
        return;
      }
      const file = resolveInside(open.project.path, change.path);
      if (!file?.endsWith(`.${SCENE_FILE_EXTENSION}`)) {
        throw new Error(`${change.path} is not a scene of this project.`);
      }
      open.settings.setStartScene(relative(open.project.path, file).split(sep).join('/'));
      return;
    }
  }
}

/** True if a message from the renderer is a change the Settings window can make. */
export function isSettingsChange(value: unknown): value is SettingsChange {
  const change = (value ?? {}) as Partial<Record<string, unknown>>;
  if (change['kind'] === 'monitor') {
    return change['value'] === null || Number.isSafeInteger(change['value']);
  }
  if (change['kind'] === 'code-editor') return typeof change['value'] === 'string';
  if (change['kind'] === 'look-sensitivity') return Number.isFinite(change['value']);
  if (change['kind'] === 'draw-less-in-background') return typeof change['value'] === 'boolean';
  if (change['kind'] === 'start-scene') {
    return change['path'] === null || typeof change['path'] === 'string';
  }
  return false;
}
