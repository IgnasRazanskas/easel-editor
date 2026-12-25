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

/**
 * The name of the file for what a user typed: it gets {@link DEFAULT_SCRIPT_EXTENSION} unless it
 * already ends in the extension of a script (`.js`, `.mjs`, `.ts`, `.mts`).
 */
export function scriptFileName(typed: string): string {
  const name = typed.trim();
  const extension = extensionOf(name);
  return (SCRIPT_EXTENSIONS as readonly string[]).includes(extension)
    ? name
    : `${name}.${DEFAULT_SCRIPT_EXTENSION}`;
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
