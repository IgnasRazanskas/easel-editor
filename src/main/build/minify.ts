// Makes the files of a build small that Vite copies as they are: scripts, styles, pages, shaders and
// data from `public` and linked packages. What they do stays the same.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import type * as Vite from 'vite';

/** What is used of Lightning CSS, which Vite brings along. */
interface LightningCss {
  transform: (options: { filename: string; code: Uint8Array; minify: boolean }) => {
    code: Uint8Array;
  };
}

type Minifier = (text: string, path: string) => string;

/** Scripts without a `scriptName` are found by the name of their class. */
export const KEEP_NAMES = {
  compress: { keepNames: { function: false, class: true } },
  mangle: { keepNames: { function: false, class: true } },
};

const CSS_TEXT = /("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\([^)"']*\))|\/\*!/g;
/** Strings, and the white space between everything else. */
const JSON_SPACE = /("(?:\\.|[^"\\])*")|\s+/g;
const SHADER_COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g;
/**
 * White space with a line end and the comments after it, other comments, elements whose text is not
 * markup, and other tags.
 */
const HTML_PART =
  /[^\S\r\n]*[\r\n](?:\s|<!--(?!\[if)[\s\S]*?-->)*|<!--(?!\[if)[\s\S]*?-->|<(script|style|pre|textarea)\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/\1\s*>|<[a-z/!](?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/**
 * Minifies files in place and takes their comments out. One that cannot be read as what its name
 * says stays as it is, because the game may know what to do with it.
 * @param files Paths in the folder. Those of other types are left alone.
 */
export async function minifyFiles(folder: string, files: readonly string[]): Promise<void> {
  const minifiers = await loadMinifiers();
  for (const path of files) {
    const minify = minifiers[extname(path).toLowerCase()];
    if (!minify) continue;
    const file = join(folder, path);
    const text = await readFile(file, 'utf8');
    let small: string;
    try {
      small = minify(text, path);
    } catch {
      continue;
    }
    if (small !== text) await writeFile(file, small, 'utf8');
  }
}

/** Minifiers by the extension of files. */
async function loadMinifiers(): Promise<Partial<Record<string, Minifier>>> {
  // That of Easel, as the one of a project can be too old to have these.
  const vite = await import('vite');
  const requireOfVite = createRequire(createRequire(__filename).resolve('vite/package.json'));
  const { transform } = requireOfVite('lightningcss') as LightningCss;

  const js: Minifier = (text, path) => minifyScript(vite, text, path);
  const css: Minifier = (text, path) => {
    // Those that start with `!` are meant to stay in minified files.
    const code = Buffer.from(text.replace(CSS_TEXT, (_, kept?: string) => kept ?? '/*'));
    return Buffer.from(transform({ filename: path, code, minify: true }).code).toString('utf8');
  };
  const html: Minifier = (text, path) => minifyPage(text, path, { js, css });
  return {
    '.js': js,
    '.mjs': js,
    '.cjs': js,
    '.css': css,
    '.html': html,
    '.htm': html,
    '.json': minifyJson,
    '.gltf': minifyJson,
    '.webmanifest': minifyJson,
    '.svg': minifySvg,
    '.glsl': minifyShader,
    '.vert': minifyShader,
    '.frag': minifyShader,
    '.wgsl': minifyShader,
  };
}

function minifyScript(vite: typeof Vite, text: string, path: string): string {
  const { module, errors } = vite.parseSync(path, text, { sourceType: 'unambiguous' });
  if (errors.length > 0) throw new Error(errors[0]!.message);
  const isModule = module.hasModuleSyntax;
  // Other scripts on the page can use what a classic one declares.
  const result = vite.minifySync(isModule ? 'module.mjs' : 'script.cjs', text, {
    module: isModule,
    compress: { ...KEEP_NAMES.compress, ...(isModule ? {} : { unused: false }) },
    mangle: { ...KEEP_NAMES.mangle, toplevel: isModule },
    codegen: { legalComments: 'none' },
  });
  if (result.errors.length > 0) throw new Error(result.errors[0]!.message);
  return result.code;
}

/** Only takes white space out, so that numbers stay as they were written. */
function minifyJson(text: string): string {
  JSON.parse(text);
  return text.replace(JSON_SPACE, (_, string?: string) => string ?? '');
}

function minifyShader(text: string): string {
  // Lines count in a shader, but not how they are indented.
  return (
    text
      .replace(SHADER_COMMENT, (comment) => (comment.startsWith('/*') ? ' ' : ''))
      .replace(/[^\S\r\n]*(\r?\n)\s*/g, '\n')
      .trim() + '\n'
  );
}

function minifySvg(text: string): string {
  return text.includes('<![CDATA[') ? text : text.replace(/<!--[\s\S]*?-->/g, '');
}

function minifyPage(
  text: string,
  path: string,
  { js, css }: { js: Minifier; css: Minifier },
): string {
  const minifyInside = (tag: string, attributes: string, inside: string): string => {
    if (inside.trim() === '') return inside;
    const type = /\btype\s*=\s*["']?([^\s"'>]+)/i.exec(attributes)?.[1]?.toLowerCase();
    try {
      if (tag === 'style') return css(inside, `${path}.css`).trim();
      if (tag !== 'script') return inside;
      if (type === 'importmap' || type?.endsWith('json')) return minifyJson(inside);
      const isCode = type === undefined || type === 'module' || type === 'text/javascript';
      const code = isCode ? js(inside, `${path}.js`).trim() : inside;
      // In a string, which the script had written in another way.
      return /<\/script|<!--/i.test(code) ? inside : code;
    } catch {
      return inside;
    }
  };
  return text
    .replace(
      HTML_PART,
      (part: string, tag?: string, attributes: string = '', inside: string = '') => {
        if (tag !== undefined) {
          const start = part.slice(0, tag.length + attributes.length + 2);
          const end = part.slice(start.length + inside.length);
          return start + minifyInside(tag.toLowerCase(), attributes, inside) + end;
        }
        if (!part.startsWith('<')) return '\n';
        return part.startsWith('<!--') && !/^<!--\[if/i.test(part) ? '' : part;
      },
    )
    .replace(/^\n+/, '');
}
