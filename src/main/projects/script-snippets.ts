import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/*
 * What lets a code editor complete the JSDoc tags of script attributes. TypeScript, which suggests
 * the tags in a comment, has a fixed list without the ones that only PlayCanvas and Easel know.
 * Visual Studio Code and the editors built on it add the snippets of a project to that list.
 */

/** Relative to the project. */
export const SCRIPT_SNIPPETS_FILE = '.vscode/easel.code-snippets';

/** Starts a file that Easel may replace. Without it, the file is the user's. */
const MARKER = '// Written by Easel, which replaces this file.';

interface Snippet {
  prefix: string;
  /** Lines, with places to fill in such as `${1:0}`. */
  body: string[];
  description: string;
}

/**
 * Tags are suggested as soon as `@` is typed, which needs a prefix that starts with it. The tags
 * that TypeScript has itself, such as `@type` and `@default`, are left out, or they would be
 * listed twice.
 */
export const SCRIPT_SNIPPETS: readonly Snippet[] = [
  tag('attribute', '', 'Makes the property a field in the Inspector.'),
  tag('required', '', 'Has to be set in the Inspector: for entities, assets, texts and lists.'),
  tag('title', '${1:Title}', 'The label in the Inspector, instead of the name of the property.'),
  tag('header', '${1:Header}', 'A bold heading above the field in the Inspector.'),
  tag('space', '', 'An empty line above the field in the Inspector.'),
  tag('range', '[${1:0}, ${2:10}]', 'The minimum and maximum of a number.'),
  tag('step', '${1:0.1}', 'How much a number changes per step.'),
  tag('precision', '${1:2}', 'The number of decimals, when there is no @step.'),
  tag('placeholder', '${1:Text}', 'Grey text in an empty text field.'),
  tag(
    'resource',
    '${1|texture,material,audio,json,container,render,animation,animstategraph,sprite,font,css,html,text,shader,gsplat|}',
    'The type of asset that an asset attribute accepts. A prefab is json.',
  ),
  tag('visibleif', '{$1}', 'Shows the field only when the condition holds: {enabled && count > 1}'),
  tag('enabledif', '{$1}', 'Lets the field be edited only when the condition holds: {!locked}'),
  tag(
    'from',
    '${1|collider.size,collider.middle,rigidbody.mass|}',
    'Easel sets the value from another component of the object.',
  ),
  {
    prefix: 'attribute',
    body: ['/**', ' * ${1:What it does.}', ' *', ' * @attribute', ' */', '${2:speed} = ${3:1};'],
    description: 'A property that is a field in the Inspector.',
  },
];

function tag(name: string, value: string, description: string): Snippet {
  return { prefix: `@${name}`, body: [value ? `@${name} ${value}` : `@${name}`], description };
}

/** The contents of {@link SCRIPT_SNIPPETS_FILE}. */
export function scriptSnippetsFile(): string {
  const snippets = SCRIPT_SNIPPETS.map((snippet) => [
    `Easel ${snippet.prefix}`,
    { scope: 'javascript,typescript', ...snippet },
  ]);
  return [
    MARKER,
    '// Put your own snippets in another file, or delete the line above to keep changes to this one.',
    JSON.stringify(Object.fromEntries(snippets), null, 2),
    '',
  ].join('\n');
}

/**
 * Makes a code editor complete the tags of script attributes in a project. Replaces the file of
 * another version of Easel, and leaves one that the user has made their own.
 * @returns True if the file was written. False if it was up to date or is the user's, or the folder
 *   cannot be written to, which is no reason to stop the editor from opening.
 */
export async function ensureScriptSnippets(root: string): Promise<boolean> {
  const file = join(root, SCRIPT_SNIPPETS_FILE);
  const contents = scriptSnippetsFile();
  try {
    const existing = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (existing !== null) {
      if (!existing.startsWith(MARKER)) return false;
      // Git can have changed the line endings.
      if (existing.replaceAll('\r\n', '\n') === contents) return false;
    }
    // Only this folder, so a project that is gone does not come back.
    await mkdir(dirname(file)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    await writeFile(file, contents, 'utf8');
    return true;
  } catch {
    return false;
  }
}
