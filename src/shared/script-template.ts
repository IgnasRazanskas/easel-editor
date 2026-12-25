/**
 * What **New Script** in the Project panel writes: a script with a class named after its file.
 * Both sides use it: the panel to check what the user typed, the main process to write the file.
 */

/** The extension a new script gets when its name has none that makes it a script. */
export const DEFAULT_SCRIPT_EXTENSION = 'mjs';

/** Extensions the template is written in: JavaScript, or TypeScript for the last two. */
const SCRIPT_EXTENSIONS = ['js', 'mjs', 'ts', 'mts'] as const;

/** The name `Script`, from the engine, cannot also be the name of the class. */
const TAKEN_CLASS_NAME = 'Script';
const REPLACEMENT_CLASS_NAME = 'CustomScript';

/** The extension of a file name in lower case, without the dot. Empty if it has none. */
function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/** Whether a template can be in a file: a script, and not only the types of one. */
export function isScriptFile(path: string): boolean {
  const extension = extensionOf(path);
  return (SCRIPT_EXTENSIONS as readonly string[]).includes(extension) && !/\.d\.m?ts$/i.test(path);
}

const isTypeScriptFile = (path: string): boolean => extensionOf(path).endsWith('ts');

/**
 * The name of the file for what a user typed: it gets an extension unless it already ends in that of
 * a script (`.js`, `.mjs`, `.ts`, `.mts`).
 * @param template The file of the template, whose extension it gets. Without one, it is
 *   {@link DEFAULT_SCRIPT_EXTENSION}.
 */
export function scriptFileName(typed: string, template = `.${DEFAULT_SCRIPT_EXTENSION}`): string {
  const name = typed.trim();
  const extension = extensionOf(name);
  return (SCRIPT_EXTENSIONS as readonly string[]).includes(extension)
    ? name
    : name + template.slice(template.lastIndexOf('.'));
}

/** Why a script cannot have a name, in words for the user. Null if it can. */
export function scriptNameProblem(fileName: string, template?: string): string | null {
  if (scriptClassName(fileName) === null) return 'A script name needs a letter or a digit.';
  if (template === undefined || isTypeScriptFile(fileName) === isTypeScriptFile(template)) {
    return null;
  }
  const [language, end] = isTypeScriptFile(template)
    ? ['TypeScript', '.ts']
    : ['JavaScript', '.mjs'];
  return `This kind of script is written in ${language}, so its name has to end in ${end}.`;
}

/**
 * The name of the class for a file name: words are joined with a capital letter each, and what
 * cannot be in a name is left out, so `enemy-spawner.mjs` has `EnemySpawner`. Null if nothing is
 * left.
 */
export function scriptClassName(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  const base = dot < 0 ? fileName : fileName.slice(0, dot);
  const words = base.split(/[^\p{L}\p{N}_$]+/u).filter((word) => word !== '');
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  if (name === '' || !/[\p{L}\p{N}]/u.test(name)) return null;
  const valid = /^[\p{L}_$]/u.test(name) ? name : `Script${name}`;
  return valid === TAKEN_CLASS_NAME ? REPLACEMENT_CLASS_NAME : valid;
}

/** The name a script is registered under: the class name, starting with a lower-case letter. */
export function scriptRegisteredName(className: string): string {
  return className.charAt(0).toLowerCase() + className.slice(1);
}

/**
 * The contents of a new script file from the template of a package: a script with the class
 * `NewScript` and the name `newScript`, which get those of the file.
 */
export function fillScriptTemplate(contents: string, fileName: string): string {
  const wanted = scriptClassName(fileName) ?? REPLACEMENT_CLASS_NAME;
  // Such as a script called like the class that it extends.
  const words: string[] = contents.match(/[\p{L}\p{N}_$]+/gu) ?? [];
  const className = wanted !== 'NewScript' && words.includes(wanted) ? `Custom${wanted}` : wanted;
  return contents
    .replace(/\bNewScript\b/g, () => className)
    .replace(/\bnewScript\b/g, () => scriptRegisteredName(className));
}

/**
 * The contents of a new script file. Null if no class can be named after the file, or if the file
 * is not a script.
 */
export function scriptTemplate(fileName: string): string | null {
  const extension = extensionOf(fileName);
  if (!(SCRIPT_EXTENSIONS as readonly string[]).includes(extension)) return null;
  const className = scriptClassName(fileName);
  if (className === null) return null;
  const isTypeScript = extension === 'ts' || extension === 'mts';
  const parameter = isTypeScript ? 'dt: number' : 'dt';
  const returns = isTypeScript ? ': void' : '';
  return `import { Script } from 'playcanvas';

/** Describe what this script does. */
export class ${className} extends Script {
  static scriptName = '${scriptRegisteredName(className)}';

  /**
   * Units per second. Properties with @attribute are fields in the Inspector, and this text is
   * shown when the mouse is over the field.
   *
   * @attribute
   * @range [0, 10]
   */
  speed = 1;

  /** Runs once, when the object is created. */
  initialize()${returns} {
    // this.entity is the object the script is on.
  }

  /** Runs every frame. @param dt The time since the last frame, in seconds. */
  update(${parameter})${returns} {
    // this.entity.translateLocal(0, 0, -this.speed * dt);
  }
}
`;
}
