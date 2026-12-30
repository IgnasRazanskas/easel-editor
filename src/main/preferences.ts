import { app } from 'electron';
import { join } from 'node:path';
import { parseLookSensitivity, type SceneViewControls } from '../shared/settings';
import { readJson, writeJson } from './projects/json-file';

/**
 * The user's own choices for Easel, for all projects, in `preferences.json` next to
 * `projects.json`. The Settings window writes it; the user may also edit it.
 */
export interface Preferences {
  /** Which display to open new windows on. Omitted for automatic placement. */
  monitorId?: number;
  /** A name of a known code editor, or the command or path of a program. */
  codeEditor?: string;
  /** How fast the mouse turns the Scene view camera, see {@link SceneViewControls}. */
  lookSensitivity?: number;
  /** `false` draws every frame of the Scene view, see {@link SceneViewControls}. */
  drawLessInBackground?: boolean;
}

export function getPreferencesFile(): string {
  return join(app.getPath('userData'), 'preferences.json');
}

export function readMonitorId(file: string): number | null {
  const { monitorId } = readPreferences(file);
  return typeof monitorId === 'number' && Number.isSafeInteger(monitorId) ? monitorId : null;
}

/** What is in the file, whatever it is, as an object. Empty if it is missing or damaged. */
export function readPreferences(file: string): Record<string, unknown> {
  const data = readJson(file);
  return typeof data === 'object' && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : {};
}

/** The `codeEditor` in the file as it was written, or `''` if there is none. */
export function readCodeEditor(file: string): string {
  const { codeEditor } = readPreferences(file);
  return typeof codeEditor === 'string' ? codeEditor : '';
}

/** The controls of the Scene view in the file, or their defaults. */
export function readSceneViewControls(file: string): SceneViewControls {
  const { lookSensitivity, drawLessInBackground } = readPreferences(file);
  return {
    lookSensitivity: parseLookSensitivity(lookSensitivity),
    drawLessInBackground: drawLessInBackground !== false,
  };
}

/**
 * Changes some preferences and keeps the rest of the file, which can be from a newer version of
 * Easel. A value that is undefined is taken out of the file.
 */
export function savePreferences(file: string, changes: Preferences): void {
  const next: Record<string, unknown> = { ...readPreferences(file), ...changes };
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) delete next[key];
  }
  writeJson(file, next);
}
