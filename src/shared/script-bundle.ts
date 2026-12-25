/** Scripts of a game in one file, for a program of a package that runs them without a page. */
export interface ScriptBundle {
  /** A script, not a module. Any engine that knows the language of today can run it. */
  readonly code: string;
  /** Its source map, with the files as the user knows them. */
  readonly map: string;
  /** Where Easel put it on this computer, with the map next to it, until the package asks again. */
  readonly file: string;
  /** The classes in it, with their files. */
  readonly scripts: readonly { readonly name: string; readonly path: string }[];
}

export interface ScriptBundleOptions {
  /** A module of the package that starts them. */
  entry: string;
  /** The name of a class that the package exports. */
  extends: string;
  /** Functions of the scripts whose contents are left out. */
  without?: readonly string[];
  mode?: 'play' | 'build';
}

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Whether something that a package said are options, and stay in its folder. */
export function isScriptBundleOptions(value: unknown): value is ScriptBundleOptions {
  if (typeof value !== 'object' || value === null) return false;
  const { entry, extends: base, without, mode } = value as Record<string, unknown>;
  return (
    typeof entry === 'string' &&
    /^[\w-][\w./-]*\.[cm]?[jt]s$/.test(entry) &&
    !entry.includes('..') &&
    typeof base === 'string' &&
    /^[A-Za-z_$][\w$]*$/.test(base) &&
    (without === undefined ||
      (isTexts(without) && without.every((name) => /^@?[\w$*-]+$/.test(name)))) &&
    (mode === undefined || mode === 'play' || mode === 'build')
  );
}
