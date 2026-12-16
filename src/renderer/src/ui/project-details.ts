import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import { toProjectPath, type FileInfo } from '../../../shared/project';
import type { ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import { getComponentDefinition } from '../core/components/registry';
import { scriptNameFromType } from '../core/components/script';
import { TransformComponent } from '../core/components/transform';
import { labelFromName } from '../core/naming';
import type { Prefab } from '../core/prefabs/prefab';
import type { ProjectLibrary } from '../core/project-library';
import { h } from './dom';
import { icon, meshIcon } from './icons';
import { countContents, outermost, type ProjectEntry, type ProjectFolder } from './project-entries';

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

/** The icon for something in the Project panel. */
export function entryIcon(entry: ProjectEntry): SVGSVGElement {
  switch (entry.kind) {
    case 'folder':
      return icon('folder');
    case 'file':
      return icon(entry.path.endsWith(`.${SCENE_FILE_EXTENSION}`) ? 'scene' : 'file');
    case 'prefab':
      return icon(entry.prefab.base === null ? 'prefab' : 'prefabVariant');
    case 'script':
      return icon('script');
    case 'mesh':
      return meshIcon(entry.mesh.primitive);
  }
}

/** Describes what is selected in the Project panel, or the open folder if nothing is. */
export function projectDetails(
  library: ProjectLibrary,
  open: ProjectFolder,
  selected: readonly ProjectEntry[],
): HTMLElement[] {
  const [first] = selected;
  if (!first) return folderDetails(library, open);
  if (selected.length > 1) return severalDetails(library, selected);
  return [title(first.name, entryIcon(first)), ...entryDetails(library, first)];
}

function entryDetails(library: ProjectLibrary, entry: ProjectEntry): HTMLElement[] {
  switch (entry.kind) {
    case 'folder':
      return pathDetails(library, entry.path);
    case 'file': {
      const type = fileType(library, entry.path);
      return [rows([['Type', type], ...aboutAsset(library, entry.path)])];
    }
    case 'prefab':
      return prefabDetails(library, entry.prefab);
    case 'script':
      return scriptDetails(library, entry.scripts);
    case 'mesh':
      return [rows([['Type', 'Built-in mesh']]), note(BUILT_IN_NOTE)];
  }
}

function folderDetails(library: ProjectLibrary, folder: ProjectFolder): HTMLElement[] {
  const heading = title(folder.name, icon('folder'));
  if (folder.path !== null) return [heading, ...pathDetails(library, folder.path)];
  const meshes = plural(folder.entries().length, 'mesh');
  return [heading, rows([['Contains', meshes]]), note(BUILT_IN_NOTE)];
}

function pathDetails(library: ProjectLibrary, path: string): HTMLElement[] {
  const { folders, files, size } = countContents(library, [path]);
  const contents = [
    ...(folders > 0 ? [plural(folders, 'folder')] : []),
    ...(files > 0 ? [plural(files, 'file')] : []),
  ];
  return [
    rows([
      ['Type', 'Folder'],
      ['Contains', contents.join(', ') || 'Nothing'],
      ['Size', formatSize(size)],
      location(toProjectPath(path)),
    ]),
  ];
}

function severalDetails(library: ProjectLibrary, selected: readonly ProjectEntry[]): HTMLElement[] {
  const heading = title(`${selected.length} selected`);
  // Search results can have a folder and something in it, which must not be counted twice.
  const paths = outermost(selected.flatMap((entry) => ('path' in entry ? [entry.path] : [])));
  if (paths.length === 0) return [heading];
  const { folders, files, size } = countContents(library, paths);
  const isCounted = (entry: ProjectEntry): boolean =>
    entry.kind === 'folder' && paths.includes(entry.path);
  const all = folders + selected.filter(isCounted).length;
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
    ...aboutAsset(library, prefab.path),
    ['Objects', String(prefab.objects.length)],
  ];
  if (prefab.base !== null) {
    list.splice(1, 0, ['Variant of', library.prefabs.find(prefab.base)?.name ?? 'Missing prefab']);
  }
  if (types.size > 0) list.push(['Components', [...types].map(componentName).join(', ')]);
  return [rows(list)];
}

/** A file, and the scripts in it under the names they have as components. */
function scriptDetails(library: ProjectLibrary, scripts: readonly ScriptInfo[]): HTMLElement[] {
  const path = scripts[0]?.path ?? '';
  return [
    rows([['Type', 'Script'], ...about(library.findScriptFile(path), path)]),
    ...scripts.flatMap(({ name, attributes }) => {
      const list = attributes.map(attributeRow);
      if (list.length === 0) list.push(['Attributes', 'None']);
      const heading = h('div', { class: 'details-heading', text: labelFromName(name) });
      return [heading, rows([['Name in code', name], ...list])];
    }),
  ];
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

function aboutAsset(library: ProjectLibrary, path: string): Row[] {
  const file = library.files.find((f) => f.path === path);
  return about(file, toProjectPath(path));
}

/** @param path Where the file is, relative to the project. */
function about(file: FileInfo | undefined, path: string): Row[] {
  if (!file) return [location(path)];
  return [
    ['Size', formatSize(file.size), `${file.size.toLocaleString()} bytes`],
    [
      'Modified',
      new Date(file.modified).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    ],
    location(path),
  ];
}

function location(path: string): Row {
  const text = path.replace(/\/$/, '');
  return ['Location', text, text];
}

/** Looks like the header of an object. */
function title(text: string, image?: SVGSVGElement): HTMLElement {
  const name = h('div', { class: 'details-title', text, title: text });
  return h('div', { class: 'inspector-header' }, image, name);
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
