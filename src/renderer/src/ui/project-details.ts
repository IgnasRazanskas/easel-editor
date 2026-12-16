import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import { PUBLIC_FOLDER, type FileInfo } from '../../../shared/project';
import type { ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import { getComponentDefinition } from '../core/components/registry';
import { scriptNameFromType } from '../core/components/script';
import { TransformComponent } from '../core/components/transform';
import { labelFromName } from '../core/naming';
import type { Prefab } from '../core/prefabs/prefab';
import type { ProjectLibrary } from '../core/project-library';
import { h } from './dom';
import { countContents, type ProjectEntry, type ProjectFolder } from './project-entries';

/** A label with its value, and what to show when hovering them. */
type Row = [label: string, value: string, tip?: string];

const BUILT_IN_NOTE = 'Comes with the editor. You can use it, but not change it.';

const ASSET_TYPE_NAMES: Readonly<Record<string, string>> = {
  texture: 'Texture',
  container: 'Model',
  audio: 'Audio',
  css: 'Stylesheet',
  html: 'HTML',
  json: 'JSON',
  text: 'Text',
  shader: 'Shader',
  gsplat: 'Gaussian splat',
};

/** Describes what is selected in the Project panel, or the open folder if nothing is. */
export function projectDetails(
  library: ProjectLibrary,
  open: ProjectFolder,
  selected: readonly ProjectEntry[],
): HTMLElement[] {
  const [first] = selected;
  if (!first) return folderDetails(library, open);
  if (selected.length > 1) return severalDetails(library, selected);
  switch (first.kind) {
    case 'folder':
      return pathDetails(library, first.name, first.path);
    case 'file': {
      const file = library.files.find(({ path }) => path === first.path);
      return [title(first.name), rows([['Type', fileType(library, first.path)], ...about(file)])];
    }
    case 'prefab':
      return prefabDetails(library, first.prefab);
    case 'script':
      return scriptDetails(library, first.script);
    case 'mesh':
      return [title(first.name), rows([['Type', 'Built-in mesh']]), note(BUILT_IN_NOTE)];
  }
}

function folderDetails(library: ProjectLibrary, folder: ProjectFolder): HTMLElement[] {
  if (folder.path !== null) return pathDetails(library, folder.name, folder.path);
  const count = folder.entries().length;
  if (folder.isBuiltIn) {
    return [title(folder.name), rows([['Contains', plural(count, 'mesh')]]), note(BUILT_IN_NOTE)];
  }
  return [
    title(folder.name),
    rows([['Contains', plural(count, 'script')]]),
    note('All scripts of the project, wherever their files are.'),
  ];
}

function pathDetails(library: ProjectLibrary, name: string, path: string): HTMLElement[] {
  const { folders, files, size } = countContents(library, [path]);
  const contents = [
    ...(folders > 0 ? [plural(folders, 'folder')] : []),
    ...(files > 0 ? [plural(files, 'file')] : []),
  ];
  return [
    title(name),
    rows([
      ['Type', 'Folder'],
      ['Contains', contents.join(', ') || 'Nothing'],
      ['Size', formatSize(size)],
      location(PUBLIC_FOLDER + path),
    ]),
  ];
}

function severalDetails(library: ProjectLibrary, selected: readonly ProjectEntry[]): HTMLElement[] {
  const heading = title(`${selected.length} selected`);
  const paths = selected.flatMap((entry) => ('path' in entry ? [entry.path] : []));
  if (paths.length === 0) return [heading];
  const { folders, files, size } = countContents(library, paths);
  const all = folders + selected.filter((entry) => entry.kind === 'folder').length;
  const list: Row[] = [
    ['Files', String(files)],
    ['Size', formatSize(size)],
  ];
  if (all > 0) list.unshift(['Folders', String(all)]);
  return [heading, rows(list)];
}

function prefabDetails(library: ProjectLibrary, prefab: Prefab): HTMLElement[] {
  const types = new Set(prefab.objects.flatMap((o) => o.components.map((c) => c.type)));
  types.delete(TransformComponent.type); // every object has one
  const list: Row[] = [
    ['Type', prefab.base === null ? 'Prefab' : 'Prefab variant'],
    ...about(library.files.find(({ path }) => path === prefab.path)),
    ['Objects', String(prefab.objects.length)],
  ];
  if (prefab.base !== null) {
    list.splice(1, 0, ['Variant of', library.prefabs.find(prefab.base)?.name ?? 'Missing prefab']);
  }
  if (types.size > 0) list.push(['Components', [...types].map(componentName).join(', ')]);
  return [title(prefab.name), rows(list)];
}

function scriptDetails(library: ProjectLibrary, script: ScriptInfo): HTMLElement[] {
  const { name, path, attributes } = script;
  const file = library.findScriptFile(path);
  const details = [
    title(labelFromName(name)),
    rows([
      ['Type', 'Script'],
      ['Name in code', name],
      ...(file ? about(file, '') : [location(path)]),
    ]),
  ];
  if (attributes.length === 0) return [...details, note('No attributes')];
  const heading = h('div', { class: 'details-heading', text: 'Attributes' });
  return [...details, heading, rows(attributes.map(attributeRow))];
}

function attributeRow(attribute: ScriptAttribute): Row {
  const type = attribute.type + (attribute.array ? ' list' : '');
  const value = attribute.default === null ? '' : JSON.stringify(attribute.default);
  const isEmpty = value === '' || value === '""' || value === '[]' || value === '{}';
  const text = isEmpty ? type : `${type}, ${value}`;
  return [attribute.title ?? labelFromName(attribute.name), text, attribute.description];
}

function componentName(type: string): string {
  const script = scriptNameFromType(type);
  return script === null
    ? (getComponentDefinition(type)?.displayName ?? type)
    : labelFromName(script);
}

/** `Texture (PNG)`. */
function fileType(library: ProjectLibrary, path: string): string {
  if (path.endsWith(`.${SCENE_FILE_EXTENSION}`)) return 'Scene';
  const asset = library.assets.find((a) => a.path === path);
  const isScript = /\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path);
  const type = isScript ? 'Code' : ASSET_TYPE_NAMES[asset?.type ?? ''];
  const extension = /[^/]\.([^./]+)$/.exec(path)?.[1]?.toUpperCase();
  if (!extension || extension === type) return type ?? 'File';
  return `${type ?? 'File'} (${extension})`;
}

// --- Parts of the details ----------------------------------------------------------------------

/** @param base What the path of the file is relative to, itself relative to the project. */
function about(file: FileInfo | undefined, base = PUBLIC_FOLDER): Row[] {
  if (!file) return [];
  return [
    ['Size', formatSize(file.size), `${file.size.toLocaleString()} bytes`],
    [
      'Modified',
      new Date(file.modified).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    ],
    location(base + file.path),
  ];
}

function location(path: string): Row {
  const text = path.replace(/\/$/, '');
  return ['Location', text, text];
}

function title(text: string): HTMLElement {
  return h('div', { class: 'details-title', text, title: text });
}

function note(text: string): HTMLElement {
  return h('div', { class: 'details-note', text });
}

function rows(list: readonly Row[]): HTMLElement {
  const cells = list.flatMap(([label, value, tip]) => [
    h('dt', { text: label, title: tip }),
    h('dd', { text: value, title: tip }),
  ]);
  return h('dl', { class: 'details-rows' }, ...cells);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : noun.endsWith('sh') ? 'es' : 's'}`;
}

/** `1536` → `1.5 KB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return plural(bytes, 'byte');
  let size = bytes;
  let unit = '';
  for (unit of ['KB', 'MB', 'GB']) {
    size /= 1024;
    // Not 1024 either, which is what 1023.9 would be rounded to.
    if (size < 1023.5) break;
  }
  return `${size < 10 ? Number(size.toFixed(1)) : Math.round(size)} ${unit}`;
}
