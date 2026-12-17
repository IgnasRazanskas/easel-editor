/** Extensions of the files a code editor is for: code, markup, styles, shaders, data and text. */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set([
  // Scripts
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'vue',
  // Data and text, which includes scenes and prefabs
  'json',
  'txt',
  'md',
  'yaml',
  'yml',
  'xml',
  // Pages and styles
  'html',
  'htm',
  'css',
  'scss',
  'sass',
  'less',
  // Shaders
  'glsl',
  'vert',
  'frag',
  'wgsl',
  'hlsl',
]);

/** True for a file that is opened in the code editor from the Project panel. */
export function isCodeFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && CODE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}
