/**
 * What the Settings window shows and changes. The main process reads and writes the files; the
 * window only shows them.
 */

/** A code editor Easel knows by name. `name` is what `codeEditor` in `preferences.json` holds. */
export interface KnownCodeEditor {
  name: string;
  /** What the Settings window calls it. */
  label: string;
  /** The command that starts it, which has to be on the PATH. */
  command: string;
}

/** The code editor Easel opens when the user has not chosen another: Visual Studio Code. */
export const DEFAULT_CODE_EDITOR = 'vscode';

/** Names that can be used for `codeEditor` in the preferences file, in the order the window lists them. */
export const KNOWN_CODE_EDITORS: readonly KnownCodeEditor[] = [
  { name: 'vscode', label: 'Visual Studio Code', command: 'code' },
  { name: 'vscode-insiders', label: 'Visual Studio Code Insiders', command: 'code-insiders' },
  { name: 'vscodium', label: 'VSCodium', command: 'codium' },
  { name: 'cursor', label: 'Cursor', command: 'cursor' },
  { name: 'windsurf', label: 'Windsurf', command: 'windsurf' },
  { name: 'zed', label: 'Zed', command: 'zed' },
  { name: 'sublime', label: 'Sublime Text', command: 'subl' },
  { name: 'webstorm', label: 'WebStorm', command: 'webstorm' },
];

/**
 * The known editor that `codeEditor` names, whatever its case, or null for a command or the path of
 * a program. Empty text names the default.
 */
export function knownCodeEditor(codeEditor: string): KnownCodeEditor | null {
  const name = codeEditor.trim() === '' ? DEFAULT_CODE_EDITOR : codeEditor.trim().toLowerCase();
  return KNOWN_CODE_EDITORS.find((editor) => editor.name === name) ?? null;
}

/** Everything the Settings window shows. */
export interface SettingsState {
  /** Preferences of the user, for all projects, from `preferences.json`. */
  codeEditor: {
    /** As written in the file: a name from {@link KNOWN_CODE_EDITORS}, a command or a path. */
    value: string;
    /** The command or program that is started. */
    command: string;
    /** Where the command was found, or null if it was not found on the PATH or does not exist. */
    found: string | null;
  };
  /** Settings of the project that is open, from `.easel/project.json`. Null in the launcher. */
  project: ProjectSettingsState | null;
}

export interface ProjectSettingsState {
  name: string;
  path: string;
  /** `startScene` of the file, relative to the project. Null if it has none. */
  startScene: string | null;
  /** The scene that opens when there is no `startScene`: `public/scenes/Main.scene.json`. */
  defaultStartScene: string;
  /** The scene files of the project, relative to it, in order. */
  scenes: string[];
}

/** What the Settings window can change. Each one is saved right away. */
export type SettingsChange =
  | { kind: 'code-editor'; value: string }
  /** Null goes back to the default, by taking `startScene` out of the file. */
  | { kind: 'start-scene'; path: string | null };
